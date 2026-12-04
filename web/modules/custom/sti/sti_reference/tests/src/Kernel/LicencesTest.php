<?php

declare(strict_types=1);

namespace Drupal\Tests\sti_reference\Kernel;

use Drupal\Core\Config\FileStorage;
use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\KernelTests\KernelTestBase;
use Drupal\Tests\sti_rdf\Kernel\RecordingSynchronizer;
use Drupal\migrate\MigrateExecutable;
use Drupal\migrate\Plugin\MigrationInterface;
use Drupal\node\Entity\Node;
use Drupal\node\Entity\NodeType;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests the licences vocabulary: its import and its projection.
 *
 * Every failure here is silent. If rdf_sync ignored term_uri, licences would
 * get minted STI URIs instead of SPDX ones. If an update created new terms,
 * collections would keep pointing at the old duplicates. If a licence term had
 * no URI, sti-skip-empty-resource-value.diff would drop the dct:license triple
 * without a word.
 *
 * Reads the shipped config (module config/install and config/sync), so run it
 * after `drush cex`.
 */
#[Group('sti_reference')]
final class LicencesTest extends KernelTestBase {

  private const CC_BY = 'http://spdx.org/licenses/CC-BY-4.0';

  /**
   * {@inheritdoc}
   */
  protected static $modules = [
    'system',
    'user',
    'field',
    'text',
    'filter',
    'node',
    'taxonomy',
    'serialization',
    'migrate',
    'migrate_plus',
    'rdf_sync',
    'sti_rdf',
  ];

  /**
   * {@inheritdoc}
   */
  public function register(ContainerBuilder $container): void {
    parent::register($container);
    $container->register('rdf_sync.synchronizer', RecordingSynchronizer::class)->setPublic(TRUE);
  }

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    $this->installEntitySchema('user');
    $this->installEntitySchema('node');
    $this->installEntitySchema('taxonomy_term');
    $this->installSchema('rdf_sync', ['rdf_sync_uri']);

    $this->createFromShipped($this->moduleDir() . '/config/install', [
      'taxonomy.vocabulary.licences',
      'field.storage.taxonomy_term.term_uri',
      'field.field.taxonomy_term.licences.term_uri',
    ]);
  }

  /**
   * Terms carry the SPDX URI, deprecated ids are skipped, updates don't fork.
   */
  public function testMigration(): void {
    (new MigrateExecutable($this->migration()))->import();

    $tids = $this->licenceTids();
    $this->assertCount(2, $tids, 'The deprecated GPL-2.0 is skipped.');
    $resolved = $this->container->get('rdf_sync.mapper')->getEntityByUri(self::CC_BY);
    $this->assertSame('Creative Commons Attribution 4.0 International', $resolved?->label(), 'rdf_sync resolves the SPDX URI to the term.');

    $migration = $this->migration();
    $migration->getIdMap()->prepareUpdate();
    (new MigrateExecutable($migration))->import();
    $this->assertSame($tids, $this->licenceTids(), 'An update reuses the same terms.');
  }

  /**
   * A collection's licence is projected as dct:license to the SPDX URI.
   */
  public function testCollectionProjection(): void {
    (new MigrateExecutable($this->migration()))->import();
    $licence = $this->container->get('rdf_sync.mapper')->getEntityByUri(self::CC_BY);

    NodeType::create(['type' => 'collection', 'name' => 'Collection'])->save();
    $this->config('node.type.collection')
      ->set('third_party_settings.rdf_sync', [
        'type' => 'http://www.w3.org/ns/dcat#Catalog',
        'uri_plugin' => 'sti_namespace:collection',
        'fields' => [],
      ])
      ->set('dependencies.module', ['rdf_sync'])
      ->save();
    $this->container->get('entity_type.manager')->getStorage('node_type')->resetCache(['collection']);
    $this->createFromShipped(dirname($this->root) . '/config/sync', [
      'field.storage.node.field_licence',
      'field.field.node.collection.field_licence',
    ]);
    $this->container->get('entity_type.bundle.info')->clearCachedBundles();

    $collection = Node::create(['type' => 'collection', 'title' => 'A source', 'field_licence' => $licence]);
    $collection->save();

    $this->container->get('serializer');
    $rdf = $this->container->get('rdf_sync.normalizer')->normalize($collection);
    $objects = [];
    foreach ($rdf as $predicates) {
      foreach ($predicates['http://purl.org/dc/terms/license'] ?? [] as $object) {
        $objects[] = $object['value'];
      }
    }
    $this->assertSame([self::CC_BY], $objects);
  }

  /**
   * Builds the shipped migration, reading the test fixture.
   */
  private function migration(): MigrationInterface {
    $definition = (new FileStorage($this->moduleDir() . '/config/install'))->read('migrate_plus.migration.licences_terms');
    $definition['source']['urls'] = [__DIR__ . '/../../fixtures/spdx_licenses.json'];
    return $this->container->get('plugin.manager.migration')->createStubMigration($definition);
  }

  /**
   * Creates config entities from YAML files in a directory.
   *
   * @param string $directory
   *   The directory holding the files.
   * @param string[] $names
   *   Config names, in dependency order.
   */
  private function createFromShipped(string $directory, array $names): void {
    $source = new FileStorage($directory);
    foreach ($names as $name) {
      $record = $source->read($name);
      $this->assertIsArray($record, "$name exists in $directory.");
      $type = $this->container->get('config.manager')->getEntityTypeIdByName($name);
      $this->container->get('entity_type.manager')->getStorage($type)->createFromStorageRecord($record)->save();
    }
  }

  /**
   * Returns the ids of all licence terms, sorted.
   *
   * @return int[]
   *   Term ids.
   */
  private function licenceTids(): array {
    $tids = array_map('intval', array_values($this->container->get('entity_type.manager')->getStorage('taxonomy_term')
      ->getQuery()->accessCheck(FALSE)->condition('vid', 'licences')->execute()));
    sort($tids);
    return $tids;
  }

  /**
   * Returns the sti_reference module directory.
   */
  private function moduleDir(): string {
    return dirname(__DIR__, 3);
  }

}

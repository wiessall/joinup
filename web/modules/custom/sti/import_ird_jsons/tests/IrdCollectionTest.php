<?php

declare(strict_types=1);

namespace Drupal\Tests\import_ird_jsons\Kernel;

use Drupal\KernelTests\KernelTestBase;
use Drupal\field\Entity\FieldConfig;
use Drupal\field\Entity\FieldStorageConfig;
use Drupal\import_ird_jsons\Plugin\migrate\process\IrdCollection;
use Drupal\migrate\MigrateException;
use Drupal\migrate\MigrateExecutableInterface;
use Drupal\migrate\Plugin\MigrationInterface;
use Drupal\migrate\Row;
use Drupal\node\Entity\Node;
use Drupal\node\Entity\NodeType;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * The silent failure this guards against: nodes saved with a collection but without claims, because the
 * migration and ird_claims looked the collection up from different places.
 */
#[CoversClass(IrdCollection::class)]
#[Group('import_ird_jsons')]
#[RunTestsInSeparateProcesses]
final class IrdCollectionTest extends KernelTestBase {

  protected static $modules = ['system', 'user', 'node', 'field', 'text', 'filter', 'migrate', 'migrate_plus', 'import_ird_jsons'];

  protected function setUp(): void {
    parent::setUp();
    $this->installEntitySchema('user');
    $this->installEntitySchema('node');
    NodeType::create(['type' => 'collection', 'name' => 'Collection'])->save();
    FieldStorageConfig::create(['field_name' => 'short_id', 'entity_type' => 'node', 'type' => 'string'])->save();
    FieldConfig::create(['field_name' => 'short_id', 'entity_type' => 'node', 'bundle' => 'collection'])->save();
  }

  private function collectionFor(string $collectionId): int {
    $file = $this->siteDirectory . '/intake.json';
    file_put_contents($file, json_encode(['meta' => ['collection_id' => $collectionId, 'field_config' => []], 'records' => []]));
    $migration = $this->createMock(MigrationInterface::class);
    $migration->method('id')->willReturn('test_' . $collectionId);
    $migration->method('getSourceConfiguration')->willReturn(['data_fetcher_plugin' => 'file', 'urls' => [$file]]);
    $plugin = $this->container->get('plugin.manager.migrate.process')->createInstance('ird_collection', [], $migration);
    return $plugin->transform(NULL, $this->createMock(MigrateExecutableInterface::class), new Row(), 'og_audience');
  }

  public function testFindsTheCollectionNamedByTheFile(): void {
    Node::create(['type' => 'collection', 'title' => 'Other', 'short_id' => 'other-col'])->save();
    $node = Node::create(['type' => 'collection', 'title' => 'STF', 'short_id' => 'stf-test']);
    $node->save();
    $this->assertSame((int) $node->id(), $this->collectionFor('stf-test'));
  }

  public function testMissingCollectionFailsTheRow(): void {
    $this->expectException(MigrateException::class);
    $this->expectExceptionMessageMatches('/no collection with short_id "stf"/');
    $this->collectionFor('stf');
  }

}

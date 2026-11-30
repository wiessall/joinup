<?php

declare(strict_types=1);

namespace Drupal\import_ird_jsons\Plugin\migrate\process;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Plugin\ContainerFactoryPluginInterface;
use Drupal\import_ird_jsons\IntakeFile;
use Drupal\migrate\Attribute\MigrateProcess;
use Drupal\migrate\MigrateException;
use Drupal\migrate\MigrateExecutableInterface;
use Drupal\migrate\Plugin\MigrationInterface;
use Drupal\migrate\ProcessPluginBase;
use Drupal\migrate\Row;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Returns the nid of the collection named by the intake file's meta.collection_id.
 *
 * The same lookup as ird_claims (exact short_id), so og_audience and the claims' sti:claimedBy cannot name
 * different collections. No source needed:
 *
 * @code
 * og_audience:
 *   plugin: ird_collection
 * @endcode
 *
 * A missing collection or unreadable meta fails the row with a message (migrate:messages) instead of saving a
 * node without claims.
 */
#[MigrateProcess(id: 'ird_collection')]
final class IrdCollection extends ProcessPluginBase implements ContainerFactoryPluginInterface {

  public function __construct(
    array $configuration,
    $plugin_id,
    $plugin_definition,
    private readonly EntityTypeManagerInterface $entityTypeManager,
    private readonly IntakeFile $intakeFile,
    private readonly ?MigrationInterface $migration,
  ) {
    parent::__construct($configuration, $plugin_id, $plugin_definition);
  }

  public static function create(ContainerInterface $container, array $configuration, $plugin_id, $plugin_definition, ?MigrationInterface $migration = NULL): self {
    return new self($configuration, $plugin_id, $plugin_definition, $container->get('entity_type.manager'), $container->get('import_ird_jsons.intake_file'), $migration);
  }

  public function transform($value, MigrateExecutableInterface $migrate_executable, Row $row, $destination_property): string {
    if (!$this->migration) {
      throw new MigrateException('ird_collection: no migration context.');
    }
    try {
      $short_id = $this->intakeFile->meta($this->migration)->collectionId;
    }
    catch (\Throwable $e) {
      throw new MigrateException('ird_collection: cannot read the intake file meta: ' . $e->getMessage());
    }
    $ids = $this->entityTypeManager->getStorage('node')->getQuery()->accessCheck(FALSE)
      ->condition('type', 'collection')
      ->condition('short_id', $short_id)
      ->range(0, 1)
      ->execute();
    if (!$ids) {
      throw new MigrateException(sprintf('ird_collection: no collection with short_id "%s" (meta.collection_id of the intake file).', $short_id));
    }
    return (string) reset($ids);   // as entity_lookup does; Joinup's getGroupId() is typed string
  }

}

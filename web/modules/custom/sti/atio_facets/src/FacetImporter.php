<?php

declare(strict_types=1);

namespace Drupal\atio_facets;

use Drupal\migrate\MigrateExecutable;
use Drupal\migrate\MigrateMessage;
use Drupal\migrate\Plugin\MigrationInterface;
use Drupal\migrate\Plugin\MigrationPluginManagerInterface;

/**
 * Takes a register file through check, storage and term import.
 */
final class FacetImporter {

  /**
   * Builds the importer with its services.
   *
   * @param \Drupal\atio_facets\RegisterConverter $converter
   *   Checks and converts a register file.
   * @param \Drupal\atio_facets\ReleaseStore $store
   *   Keeps the converted releases.
   * @param \Drupal\migrate\Plugin\MigrationPluginManagerInterface $migrations
   *   Gives the six term migrations.
   */
  public function __construct(
    private readonly RegisterConverter $converter,
    private readonly ReleaseStore $store,
    private readonly MigrationPluginManagerInterface $migrations,
  ) {}

  /**
   * Checks a register file against the release now in the portal.
   *
   * @param string $csv
   *   Path of the register.
   * @param string $release
   *   Label of the release.
   *
   * @return array
   *   Result of RegisterConverter::convert().
   */
  public function check(string $csv, string $release): array {
    return $this->converter->convert($csv, $release, $this->store->currentTerms());
  }

  /**
   * Checks a register file and, when it has no errors, imports it.
   *
   * @param string $csv
   *   Path of the register.
   * @param string $release
   *   Label of the release.
   * @param string $source
   *   Name of the uploaded file, for the history.
   *
   * @return array{conversion: array, imported: bool, vocabularies: array<string, array{processed: int, failed: int, messages: string[]}>}
   *   The check result, whether terms were imported and the outcome per
   *   vocabulary id.
   */
  public function import(string $csv, string $release, string $source): array {
    $conversion = $this->check($csv, $release);
    if ($conversion['errors']) {
      return ['conversion' => $conversion, 'imported' => FALSE, 'vocabularies' => []];
    }
    $this->store->activate($conversion, $csv, $source);
    return ['conversion' => $conversion, 'imported' => TRUE, 'vocabularies' => $this->runMigrations()];
  }

  /**
   * Runs the six term migrations on the current release.
   *
   * Every term is saved again, so changed labels, definitions and retired
   * flags reach terms that exist already.
   *
   * @return array<string, array{processed: int, failed: int, messages: string[]}>
   *   Per vocabulary id: terms saved, terms that failed and the messages of
   *   the failures.
   */
  public function runMigrations(): array {
    $outcome = [];
    foreach (RegisterConverter::FACETS as [$vid]) {
      /** @var \Drupal\migrate\Plugin\MigrationInterface $migration */
      $migration = $this->migrations->createInstance("{$vid}_terms");
      if ($migration->getStatus() !== MigrationInterface::STATUS_IDLE) {
        // Left behind by a run that was interrupted.
        $migration->setStatus(MigrationInterface::STATUS_IDLE);
      }
      $map = $migration->getIdMap();
      $map->prepareUpdate();
      (new MigrateExecutable($migration, new MigrateMessage()))->import();
      $messages = [];
      foreach ($map->getMessages() as $message) {
        $messages[] = (string) $message->message;
      }
      $outcome[$vid] = [
        'processed' => (int) $map->importedCount(),
        'failed' => (int) $map->errorCount(),
        'messages' => array_slice(array_values(array_unique($messages)), 0, 20),
      ];
    }
    return $outcome;
  }

}

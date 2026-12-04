<?php

declare(strict_types=1);

namespace Drupal\atio_facets\Drush\Commands;

use Drupal\atio_facets\FacetImporter;
use Drupal\atio_facets\RegisterConverter;
use Drupal\atio_facets\ReleaseStore;
use Drush\Attributes as CLI;
use Drush\Commands\AutowireTrait;
use Drush\Commands\DrushCommands;

/**
 * Checks and imports ATIO's vocabulary register from the command line.
 */
final class AtioFacetsCommands extends DrushCommands {

  use AutowireTrait;

  /**
   * Builds the commands with their services.
   *
   * @param \Drupal\atio_facets\FacetImporter $importer
   *   Checks and imports a register file.
   * @param \Drupal\atio_facets\RegisterConverter $converter
   *   Reads the release label from a file name.
   * @param \Drupal\atio_facets\ReleaseStore $store
   *   Knows the current release and the earlier imports.
   */
  public function __construct(
    private readonly FacetImporter $importer,
    private readonly RegisterConverter $converter,
    private readonly ReleaseStore $store,
  ) {
    parent::__construct();
  }

  /**
   * Checks a vocabulary register file without changing anything.
   */
  #[CLI\Command(name: 'atio-facets:check')]
  #[CLI\Argument(name: 'csv', description: 'Path of the vocabulary register (CSV).')]
  #[CLI\Option(name: 'release', description: 'Label of the release; read from the file name when left out.')]
  #[CLI\Usage(name: 'drush atio-facets:check modules/custom/sti/atio_facets/data/vocabulary_register_v1.0.csv', description: 'Check the register shipped with the module.')]
  public function check(string $csv, array $options = ['release' => NULL]): int {
    $conversion = $this->importer->check($csv, $this->release($csv, $options['release']));
    $this->report($conversion);
    return $conversion['errors'] ? self::EXIT_FAILURE : self::EXIT_SUCCESS;
  }

  /**
   * Checks a vocabulary register file and imports its terms.
   */
  #[CLI\Command(name: 'atio-facets:import')]
  #[CLI\Argument(name: 'csv', description: 'Path of the vocabulary register (CSV).')]
  #[CLI\Option(name: 'release', description: 'Label of the release; read from the file name when left out.')]
  #[CLI\Usage(name: 'drush atio-facets:import modules/custom/sti/atio_facets/data/vocabulary_register_v1.0.csv', description: 'Import the register shipped with the module.')]
  public function import(string $csv, array $options = ['release' => NULL]): int {
    $outcome = $this->importer->import($csv, $this->release($csv, $options['release']), basename($csv));
    $this->report($outcome['conversion']);
    if (!$outcome['imported']) {
      $this->logger()->error('Nothing was imported.');
      return self::EXIT_FAILURE;
    }
    $failed = 0;
    foreach ($outcome['vocabularies'] as $vid => $result) {
      $this->output()->writeln(sprintf('%s: %d terms saved, %d failed', $vid, $result['processed'], $result['failed']));
      foreach ($result['messages'] as $message) {
        $this->output()->writeln("  $message");
      }
      $failed += $result['failed'];
    }
    return $failed ? self::EXIT_FAILURE : self::EXIT_SUCCESS;
  }

  /**
   * Shows which release is in the portal and the earlier imports.
   */
  #[CLI\Command(name: 'atio-facets:status')]
  public function status(): void {
    $current = $this->store->current();
    if (!$current) {
      $this->output()->writeln('No release has been imported yet.');
      return;
    }
    foreach ($this->store->history() as $entry) {
      $terms = array_sum(array_column($entry['counts'], 'terms'));
      $this->output()->writeln(sprintf('%s  release %s  %d terms  from %s', date('Y-m-d H:i', $entry['time']), $entry['release'], $terms, $entry['source']));
    }
  }

  /**
   * The release label to use for a file.
   *
   * @param string $csv
   *   Path of the register.
   * @param string|null $given
   *   Label given on the command line.
   *
   * @return string
   *   The given label, else the version in the file name, else today's date.
   */
  private function release(string $csv, ?string $given): string {
    return $given ?: ($this->converter->releaseFromFilename(basename($csv)) ?? date('Y-m-d'));
  }

  /**
   * Prints the result of a check.
   *
   * @param array $conversion
   *   Result of RegisterConverter::convert().
   */
  private function report(array $conversion): void {
    $out = $this->output();
    $out->writeln(sprintf('Release %s', $conversion['release']));
    foreach ($conversion['counts'] as $vid => $count) {
      $out->writeln(sprintf('  %s: %d terms, %d active, %d retired', $vid, $count['terms'], $count['active'], $count['retired']));
    }
    foreach ($conversion['changes'] as $kind => $items) {
      if ($items) {
        $out->writeln(sprintf('  %s: %d', $kind, count($items)));
        foreach (array_slice($items, 0, 15) as $item) {
          $out->writeln("    $item");
        }
      }
    }
    foreach ($conversion['warnings'] as $warning) {
      $this->logger()->warning($warning);
    }
    foreach ($conversion['errors'] as $error) {
      $this->logger()->error($error);
    }
  }

}

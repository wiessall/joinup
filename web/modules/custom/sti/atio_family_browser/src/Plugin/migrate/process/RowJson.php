<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser\Plugin\migrate\process;

use Drupal\migrate\Attribute\MigrateProcess;
use Drupal\migrate\MigrateExecutableInterface;
use Drupal\migrate\ProcessPluginBase;
use Drupal\migrate\Row;

/**
 * Puts columns of the source row into one JSON object.
 *
 * Empty cells are left out.
 *
 * @code
 * atio_registry_data:
 *   plugin: atio_row_json
 *   columns: [status, kind, size_floor]
 * @endcode
 */
#[MigrateProcess(id: 'atio_row_json')]
final class RowJson extends ProcessPluginBase {

  /**
   * {@inheritdoc}
   */
  public function transform($value, MigrateExecutableInterface $migrate_executable, Row $row, $destination_property): string {
    $cells = [];
    foreach ($this->configuration['columns'] as $column) {
      $cell = (string) $row->getSourceProperty($column);
      if ($cell !== '') {
        $cells[$column] = $cell;
      }
    }
    return json_encode($cells, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_FORCE_OBJECT);
  }

}

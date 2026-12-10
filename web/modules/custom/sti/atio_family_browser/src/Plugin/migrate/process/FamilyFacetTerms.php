<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser\Plugin\migrate\process;

use Drupal\migrate\Attribute\MigrateProcess;
use Drupal\migrate\MigrateExecutableInterface;
use Drupal\migrate\ProcessPluginBase;
use Drupal\migrate\Row;

/**
 * Gives the notations of the terms of one facet that define a family.
 *
 * A family names one term of a facet in the column of that facet. A combined
 * family names two terms of one facet in "combined_value_1" and
 * "combined_value_2" and leaves the column of that facet empty.
 *
 * @code
 * atio_facet_method:
 *   - plugin: atio_family_facet_terms
 *     facet: method
 *   - plugin: migration_lookup
 *     migration: atio_facet_terms
 *     no_stub: true
 * @endcode
 */
#[MigrateProcess(id: 'atio_family_facet_terms', handle_multiples: TRUE)]
final class FamilyFacetTerms extends ProcessPluginBase {

  /**
   * {@inheritdoc}
   */
  public function transform($value, MigrateExecutableInterface $migrate_executable, Row $row, $destination_property): array {
    $facet = $this->configuration['facet'];
    $notations = [$row->getSourceProperty($facet)];
    if ($row->getSourceProperty('combined_facet') === $facet) {
      $notations[] = $row->getSourceProperty('combined_value_1');
      $notations[] = $row->getSourceProperty('combined_value_2');
    }
    return array_values(array_filter($notations, fn($notation): bool => (string) $notation !== ''));
  }

  /**
   * {@inheritdoc}
   */
  public function multiple(): bool {
    return TRUE;
  }

}

<?php

declare(strict_types=1);

namespace Drupal\atio_facets;

/**
 * The six facets of ATIO's registry and their vocabularies.
 */
final class Facets {

  /**
   * Name of the facet in ATIO's files, by vocabulary id.
   */
  public const VOCABULARIES = [
    'atio_facet_form_type' => 'Form-Type',
    'atio_facet_method' => 'Method',
    'atio_facet_approach' => 'Ideological approach',
    'atio_facet_use_case' => 'Use case',
    'atio_facet_application_area' => 'Application area',
    'atio_facet_output_property' => 'Output property',
  ];

}

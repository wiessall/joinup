<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser\Controller;

use Drupal\Core\Asset\AssetQueryStringInterface;
use Drupal\Core\Cache\CacheableJsonResponse;
use Drupal\Core\Cache\CacheableMetadata;
use Drupal\Core\Controller\ControllerBase;
use Drupal\Core\Url;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * The family browser page and the data it reads.
 *
 * The families and the records are read from ATIO's release files in data/;
 * they are not stored in the portal. The terms come from the facet
 * vocabularies of atio_facets.
 */
final class BrowserController extends ControllerBase {

  /**
   * Cache tag of the families and records answers.
   *
   * Invalidate it after replacing the files in data/: drush cache:tags
   * atio_family_browser (a cache rebuild does it too).
   */
  public const CACHE_TAG = 'atio_family_browser';

  /**
   * Letter of each facet in the browser, by vocabulary id.
   */
  private const LETTERS = [
    'atio_facet_form_type' => 'f',
    'atio_facet_method' => 'm',
    'atio_facet_approach' => 'p',
    'atio_facet_output_property' => 'r',
    'atio_facet_use_case' => 'u',
    'atio_facet_application_area' => 'a',
  ];

  /**
   * Columns of a family that are in every answer, even when empty.
   */
  private const FAMILY_KEY_COLUMNS = ['notation', 'name', 'definition', 'broader_notation'];

  /**
   * Further columns of a family the browser reads, left out when empty.
   *
   * The facet columns, then the other columns of ATIO's registry file that
   * the browser shows. A combined family leaves its combined facet empty and
   * names the two terms in combined_value_1 and combined_value_2.
   */
  private const FAMILY_COLUMNS = [
    'form_type',
    'method',
    'ideological_approach',
    'output_property',
    'use_case',
    'application_area',
    'n_facets',
    'form_type_name',
    'use_case_name',
    'method_name',
    'ideological_approach_name',
    'output_property_name',
    'application_area_name',
    'innovations_in_kb',
    'innovations_direct',
    'ess_nodes',
    'status',
    'size_floor',
    'specialization_factor',
    'redundant_with',
    'extension_overlap',
    'facet_path',
    'provenance',
    'ess_role',
    'ess_original_labels',
    'ess_external_weight',
    'kb_gap',
    'floor_waived',
    'hierarchy_completion',
    'kind',
    'admission_route',
    'nomination_reason',
    'combined_facet',
    'combined_value_1',
    'combined_value_1_name',
    'combined_value_2',
    'combined_value_2_name',
    'gate_lift',
    'r6_curator_decision',
    'r6_decision_reason',
  ];

  /**
   * Columns of a record, in the order of the answer.
   */
  private const RECORD_COLUMNS = [
    'record_no',
    'title',
    'form_type',
    'defining_methods',
    'defining_ideological_approaches',
    'defining_output_properties',
    'defining_use_cases',
    'application_areas',
  ];

  /**
   * Weight of a synonym and of a former label in the browser's search.
   */
  private const WEIGHT_SYNONYM = 0.7;
  private const WEIGHT_FORMER = 0.2;

  /**
   * Builds the controller.
   *
   * @param \Drupal\Core\Asset\AssetQueryStringInterface $assetQueryString
   *   Changes when caches are cleared, so that browsers fetch the stylesheet
   *   again after a deployment.
   * @param string $dataDirectory
   *   Folder with the release files innovation_families.csv and
   *   innovation_facet_assignments.csv.
   */
  public function __construct(
    private readonly AssetQueryStringInterface $assetQueryString,
    private readonly string $dataDirectory,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): self {
    // Families are rebuilt after every bulk import, so on a server the files
    // live outside the code: $settings['atio_family_browser_data_directory'].
    return new self(
      $container->get('asset.query_string'),
      $container->get('settings')->get('atio_family_browser_data_directory')
        ?? $container->getParameter('app.root') . '/' . $container->get('extension.list.module')->getPath('atio_family_browser') . '/data',
    );
  }

  /**
   * Renders the browser.
   *
   * The page is only the host element and a template; js/browser.js fetches
   * the data and draws.
   *
   * @return array
   *   Render array.
   */
  public function page(): array {
    $module_path = $this->moduleHandler()->getModule('atio_family_browser')->getPath();
    return [
      '#theme' => 'atio_family_browser',
      '#attached' => [
        'library' => ['atio_family_browser/browser'],
        'drupalSettings' => [
          'atioFamilyBrowser' => [
            'cssUrl' => base_path() . $module_path . '/css/browser.css?' . $this->assetQueryString->get(),
            'dataUrl' => Url::fromRoute('atio_family_browser.browser')->toString() . '/api',
            // NOTATION is replaced in the page.
            'termUrl' => Url::fromRoute('atio_facets.term_by_notation', ['notation' => 'NOTATION'])->toString(),
          ],
        ],
      ],
    ];
  }

  /**
   * Returns one part of the browser's data as JSON.
   *
   * @param string $part
   *   Which part: "terms", "families" or "records".
   *
   * @return \Drupal\Core\Cache\CacheableJsonResponse
   *   The terms by facet and notation with the release, the families as a
   *   list, or the records as columns and rows.
   */
  public function data(string $part): CacheableJsonResponse {
    $tags = [self::CACHE_TAG];
    if ($part === 'terms') {
      $data = $this->terms();
      $tags[] = 'config:migrate_plus.migration_group.atio_facets';
      foreach (array_keys(self::LETTERS) as $vid) {
        $tags[] = 'taxonomy_term_list:' . $vid;
      }
    }
    elseif ($part === 'families') {
      $data = $this->families();
    }
    else {
      $data = $this->records();
    }
    $response = new CacheableJsonResponse($data);
    return $response->addCacheableDependency((new CacheableMetadata())->setCacheTags($tags));
  }

  /**
   * The families of the release.
   *
   * @return array[]
   *   One entry per family, sorted by notation, keyed by the column names of
   *   ATIO's registry file: notation, name, definition and broader_notation
   *   (notations joined by "|") always, the other columns of FAMILY_COLUMNS
   *   when they are not empty.
   */
  private function families(): array {
    $families = [];
    foreach ($this->readCsv('innovation_families.csv', [...self::FAMILY_KEY_COLUMNS, ...self::FAMILY_COLUMNS]) as $row) {
      $key = array_slice($row, 0, count(self::FAMILY_KEY_COLUMNS));
      $families[] = $key + array_filter($row, fn(string $cell): bool => $cell !== '');
    }
    usort($families, fn(array $a, array $b): int => strcmp($a['notation'], $b['notation']));
    return $families;
  }

  /**
   * The records of ATIO's knowledge base with their facet values.
   *
   * @return array{columns: string[], rows: array[]}
   *   Column names and the rows as lists, in the order of the file.
   */
  private function records(): array {
    $rows = [];
    foreach ($this->readCsv('innovation_facet_assignments.csv', self::RECORD_COLUMNS) as $row) {
      $rows[] = array_values($row);
    }
    return ['columns' => self::RECORD_COLUMNS, 'rows' => $rows];
  }

  /**
   * Reads some columns of a release file.
   *
   * @param string $file
   *   File name in the data folder.
   * @param string[] $columns
   *   Columns to return, by header name.
   *
   * @return \Generator<array<string, string>>
   *   One row per line after the header, keyed and ordered as $columns.
   *
   * @throws \RuntimeException
   *   When the file cannot be read or lacks one of the columns, so that a
   *   release with a renamed column fails instead of losing data.
   */
  private function readCsv(string $file, array $columns): \Generator {
    $path = $this->dataDirectory . '/' . $file;
    $handle = is_readable($path) ? fopen($path, 'r') : FALSE;
    if ($handle === FALSE) {
      throw new \RuntimeException("Cannot read the release file $path.");
    }
    try {
      // Skip the byte order mark of files saved from Excel, before the parser
      // sees it: it would keep the quotes of the first column name.
      if (fread($handle, 3) !== "\u{FEFF}") {
        rewind($handle);
      }
      $header = fgetcsv($handle, escape: '') ?: [];
      $index = array_flip($header);
      $missing = array_diff($columns, $header);
      if ($missing) {
        throw new \RuntimeException(sprintf('The release file %s lacks the columns %s.', $path, implode(', ', $missing)));
      }
      while (($cells = fgetcsv($handle, escape: '')) !== FALSE) {
        if ($cells === [NULL]) {
          continue;
        }
        $row = [];
        foreach ($columns as $column) {
          $row[$column] = (string) ($cells[$index[$column]] ?? '');
        }
        yield $row;
      }
    }
    finally {
      fclose($handle);
    }
  }

  /**
   * The terms of the six facet vocabularies and the release they belong to.
   *
   * @return array{release: array{v: string, d: string}, taxonomies: array}
   *   Per facet letter and notation: label (n), broader notations (b),
   *   definition (d), retired (ret), other labels with a search weight (sy),
   *   former labels (fm), records in ATIO's knowledge base (rc), AGROVOC
   *   concept (ag) and up to 24 narrower notations (nw).
   */
  private function terms(): array {
    $storage = $this->entityTypeManager()->getStorage('taxonomy_term');
    $ids = $storage->getQuery()->accessCheck(TRUE)->condition('vid', array_keys(self::LETTERS), 'IN')->sort('tid')->execute();
    $terms = $storage->loadMultiple($ids);
    $notations = array_map(fn($term): string => (string) $term->get('atio_notation')->value, $terms);
    $values = fn($term, string $field): array => array_column($term->get($field)->getValue(), 'value');

    $taxonomies = array_fill_keys(self::LETTERS, []);
    $narrower = [];
    foreach ($terms as $tid => $term) {
      $letter = self::LETTERS[$term->bundle()];
      $broader = array_filter(array_map(fn(array $item): ?string => $notations[$item['target_id']] ?? NULL, $term->get('parent')->getValue()));
      $broader = [...$broader, ...$values($term, 'atio_other_broader')];
      foreach ($broader as $parent) {
        $narrower[$letter][$parent][] = $notations[$tid];
      }
      $former = $values($term, 'atio_former_labels');
      $entry = [
        'n' => $term->get('atio_label_full')->value ?: $term->label(),
        'b' => $broader,
        'd' => (string) $term->get('atio_definition')->value,
        'sy' => [
          ...array_map(fn(string $label): array => [$label, self::WEIGHT_SYNONYM], $values($term, 'atio_synonyms')),
          ...array_map(fn(string $label): array => [$label, self::WEIGHT_FORMER], $former),
        ],
        'rc' => (int) $term->get('atio_records_in_kb')->value,
        'fm' => $former,
        'ag' => $term->get('atio_agrovoc_uri')->value,
        'ret' => (bool) $term->get('atio_retired')->value,
      ];
      // The browser expects an absent key, not an empty value.
      foreach (['sy', 'fm', 'ag', 'ret'] as $optional) {
        if (!$entry[$optional]) {
          unset($entry[$optional]);
        }
      }
      $taxonomies[$letter][$notations[$tid]] = $entry;
    }
    foreach ($narrower as $letter => $by_parent) {
      foreach ($by_parent as $parent => $children) {
        if (isset($taxonomies[$letter][$parent])) {
          sort($children, SORT_STRING);
          $taxonomies[$letter][$parent]['nw'] = array_slice($children, 0, 24);
        }
      }
    }

    $release = $this->config('migrate_plus.migration_group.atio_facets')->get('shared_configuration.source.constants') ?? [];
    return [
      'release' => ['v' => (string) ($release['release'] ?? ''), 'd' => (string) ($release['release_date'] ?? '')],
      'taxonomies' => $taxonomies,
    ];
  }

}

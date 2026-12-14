<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser\Controller;

use Drupal\Core\Asset\AssetQueryStringInterface;
use Drupal\Core\Cache\CacheableJsonResponse;
use Drupal\Core\Cache\CacheableMetadata;
use Drupal\Core\Controller\ControllerBase;
use Drupal\Core\Database\Connection;
use Drupal\Core\Url;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * The family browser page and the data it reads.
 */
final class BrowserController extends ControllerBase {

  /**
   * Cache tag of the records table; invalidate it after an import.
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
   * Column of each facet in ATIO's registry file, by vocabulary id.
   */
  private const COLUMNS = [
    'atio_facet_form_type' => 'form_type',
    'atio_facet_method' => 'method',
    'atio_facet_approach' => 'ideological_approach',
    'atio_facet_output_property' => 'output_property',
    'atio_facet_use_case' => 'use_case',
    'atio_facet_application_area' => 'application_area',
  ];

  /**
   * Weight of a synonym and of a former label in the browser's search.
   */
  private const WEIGHT_SYNONYM = 0.7;
  private const WEIGHT_FORMER = 0.2;

  /**
   * Builds the controller.
   *
   * @param \Drupal\Core\Database\Connection $database
   *   Holds the table of the records.
   * @param \Drupal\Core\Asset\AssetQueryStringInterface $assetQueryString
   *   Changes when caches are cleared, so that browsers fetch the stylesheet
   *   again after a deployment.
   */
  public function __construct(
    private readonly Connection $database,
    private readonly AssetQueryStringInterface $assetQueryString,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): self {
    return new self($container->get('database'), $container->get('asset.query_string'));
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
      $tags[] = 'taxonomy_term_list:atio_family';
    }
    else {
      $data = $this->table('atio_family_record');
    }
    $response = new CacheableJsonResponse($data);
    return $response->addCacheableDependency((new CacheableMetadata())->setCacheTags($tags));
  }

  /**
   * The families of the vocabulary "atio_family".
   *
   * @return array[]
   *   One entry per family, sorted by notation, keyed by the column names of
   *   ATIO's registry file: notation, name, definition, broader_notation
   *   (notations joined by "|"), the notation of the term of each facet, and
   *   the columns kept in "atio_registry_data". The facet of a combined
   *   family has no column of its own; its two terms are in combined_value_1
   *   and combined_value_2.
   */
  private function families(): array {
    $storage = $this->entityTypeManager()->getStorage('taxonomy_term');
    $ids = $storage->getQuery()->accessCheck(TRUE)->condition('vid', 'atio_family')->execute();
    $families = [];
    $parents = [];
    // In parts, so that 12,000 terms are not held in memory at once.
    foreach (array_chunk($ids, 500) as $chunk) {
      foreach ($storage->loadMultiple($chunk) as $tid => $term) {
        $family = json_decode((string) $term->get('atio_registry_data')->value, TRUE) ?: [];
        $family['notation'] = (string) $term->get('atio_notation')->value;
        $family['name'] = $term->label();
        $family['definition'] = (string) $term->get('atio_definition')->value;
        foreach (self::COLUMNS as $field => $column) {
          $facet_term = $term->get($field)->entity;
          if ($facet_term && ($family['combined_facet'] ?? '') !== $column) {
            $family[$column] = (string) $facet_term->get('atio_notation')->value;
          }
        }
        $parents[$tid] = array_column($term->get('parent')->getValue(), 'target_id');
        $families[$tid] = $family;
      }
      $storage->resetCache($chunk);
    }
    foreach ($parents as $tid => $broader) {
      $notations = array_map(fn($parent): string => $families[$parent]['notation'] ?? '', $broader);
      $families[$tid]['broader_notation'] = implode('|', array_filter($notations));
    }
    usort($families, fn(array $a, array $b): int => strcmp($a['notation'], $b['notation']));
    return $families;
  }

  /**
   * All rows of a table.
   *
   * @param string $table
   *   Table name.
   *
   * @return array{columns: string[], rows: array[]}
   *   Column names and the rows as lists, in the order of the import.
   */
  private function table(string $table): array {
    $rows = $this->database->select($table, 't')->fields('t')->execute()->fetchAll(\PDO::FETCH_ASSOC);
    return [
      'columns' => array_keys($rows[0] ?? []),
      'rows' => array_map('array_values', $rows),
    ];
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

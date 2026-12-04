<?php

declare(strict_types=1);

namespace Drupal\atio_facets;

/**
 * Checks ATIO's vocabulary register (CSV) and converts it for the import.
 *
 * ATIO publishes the six facet vocabularies of a release as one CSV file, the
 * vocabulary register, with one row per term. This class reads that file,
 * checks it, compares it with the release that is currently in the portal and
 * produces one list of terms per vocabulary in the shape the term migrations
 * read. It does not touch Drupal: no entities, no files written, so it can be
 * tested and run on its own.
 */
final class RegisterConverter {

  /**
   * Facet name in the register => [vocabulary id, notation prefix].
   */
  public const FACETS = [
    'Form-Type' => ['atio_facet_form_type', 'F'],
    'Method' => ['atio_facet_method', 'M'],
    'Ideological approach' => ['atio_facet_approach', 'V'],
    'Use case' => ['atio_facet_use_case', 'U'],
    'Application area' => ['atio_facet_application_area', 'A'],
    'Output property' => ['atio_facet_output_property', 'Q'],
  ];

  /**
   * Columns the register must have.
   */
  public const REQUIRED_COLUMNS = ['facet', 'notation', 'preferred_label', 'broader_notation', 'level'];

  /**
   * Longest term name Drupal stores; the full label is kept in a field.
   */
  private const NAME_LENGTH = 255;

  /**
   * Separator of several values in one cell of the register.
   */
  private const LIST_SEPARATOR = ';;';

  /**
   * Reads the release label from a register file name.
   *
   * @param string $filename
   *   File name such as "vocabulary_register_v1.0.csv".
   *
   * @return string|null
   *   "1.0", or NULL when the name carries no version.
   */
  public function releaseFromFilename(string $filename): ?string {
    return preg_match('/_v(\d+(?:\.\d+)*)/i', $filename, $m) ? $m[1] : NULL;
  }

  /**
   * Checks a register file and converts it.
   *
   * @param string $path
   *   Path of the CSV file.
   * @param string $release
   *   Label of the release, stored on every term.
   * @param array<string, array{name: string, retired: bool}> $current
   *   Terms of the release now in the portal, keyed by notation; empty when
   *   there is none.
   *
   * @return array{release: string, errors: string[], warnings: string[], vocabularies: array<string, array>, counts: array<string, array{terms: int, active: int, retired: int}>, changes: array{new: string[], relabelled: string[], retired: string[], restored: string[], missing: string[]}}
   *   The terms per vocabulary id (each with "release", "vocabulary", "facet"
   *   and "terms"), what is wrong with the file and how it differs from the
   *   current release. With errors the result must not be imported.
   */
  public function convert(string $path, string $release, array $current = []): array {
    $result = [
      'release' => $release,
      'errors' => [],
      'warnings' => [],
      'vocabularies' => [],
      'counts' => [],
      'changes' => ['new' => [], 'relabelled' => [], 'retired' => [], 'restored' => [], 'missing' => []],
    ];
    $rows = $this->readCsv($path, $result['errors']);
    if ($result['errors']) {
      return $result;
    }

    $terms = [];
    foreach ($rows as $line => $row) {
      $term = $this->term($row, $line, $release, $result);
      if ($term === NULL) {
        continue;
      }
      if (isset($terms[$term['notation']])) {
        $result['errors'][] = sprintf('Line %d: notation %s appears twice.', $line, $term['notation']);
        continue;
      }
      $terms[$term['notation']] = $term;
    }
    $this->checkHierarchy($terms, $result);
    $this->compare($terms, $current, $result);

    foreach (self::FACETS as $facet => [$vid]) {
      $own = array_filter($terms, static fn(array $t): bool => $t['vocabulary'] === $vid);
      if (!$own) {
        $result['errors'][] = sprintf('The file has no terms for the facet "%s".', $facet);
        continue;
      }
      // Parents first, so that a term's parent exists when the term is saved.
      uasort($own, static fn(array $a, array $b): int => [$a['level'], 0] <=> [$b['level'], 0] ?: strnatcmp($a['notation'], $b['notation']));
      $list = [];
      foreach (array_values($own) as $weight => $t) {
        unset($t['vocabulary'], $t['level']);
        $list[] = $t + ['weight' => $weight];
      }
      $retired = count(array_filter($list, static fn(array $t): bool => $t['retired']));
      $result['vocabularies'][$vid] = ['release' => $release, 'vocabulary' => $vid, 'facet' => $facet, 'terms' => $list];
      $result['counts'][$vid] = ['terms' => count($list), 'active' => count($list) - $retired, 'retired' => $retired];
    }
    return $result;
  }

  /**
   * Reads the CSV into rows keyed by column name.
   *
   * @param string $path
   *   Path of the file.
   * @param string[] $errors
   *   Receives what is wrong with the file as a whole.
   *
   * @return array<int, array<string, string>>
   *   Rows keyed by their line number in the file.
   */
  private function readCsv(string $path, array &$errors): array {
    $handle = @fopen($path, 'r');
    if ($handle === FALSE) {
      $errors[] = 'The file cannot be read.';
      return [];
    }
    $header = fgetcsv($handle, NULL, ',', '"', '');
    if (!$header) {
      fclose($handle);
      $errors[] = 'The file is empty.';
      return [];
    }
    // A byte order mark in front of the first column name.
    $header[0] = preg_replace('/^\xEF\xBB\xBF/', '', (string) $header[0]);
    $header = array_map(static fn($name): string => trim((string) $name), $header);
    $missing = array_diff(self::REQUIRED_COLUMNS, $header);
    if ($missing) {
      fclose($handle);
      $errors[] = sprintf('This does not look like the vocabulary register: the column(s) %s are missing.', implode(', ', $missing));
      return [];
    }
    $rows = [];
    $line = 1;
    while (($cells = fgetcsv($handle, NULL, ',', '"', '')) !== FALSE) {
      $line++;
      if ($cells === [NULL] || $cells === []) {
        continue;
      }
      if (count($cells) !== count($header)) {
        $errors[] = sprintf('Line %d has %d cells, the header has %d.', $line, count($cells), count($header));
        continue;
      }
      $rows[$line] = array_map(static fn($cell): string => trim((string) $cell), array_combine($header, $cells));
    }
    fclose($handle);
    if (!$rows && !$errors) {
      $errors[] = 'The file has a header but no terms.';
    }
    return $rows;
  }

  /**
   * Turns one row of the register into a term.
   *
   * @param array<string, string> $row
   *   The row, keyed by column name.
   * @param int $line
   *   Its line number, for messages.
   * @param string $release
   *   Label of the release.
   * @param array $result
   *   The conversion result; receives errors and warnings.
   *
   * @return array<string, mixed>|null
   *   The term, or NULL when the row cannot be used.
   */
  private function term(array $row, int $line, string $release, array &$result): ?array {
    $facet = $row['facet'];
    $notation = $row['notation'];
    if (!isset(self::FACETS[$facet])) {
      $result['errors'][] = sprintf('Line %d: unknown facet "%s".', $line, $facet);
      return NULL;
    }
    [$vid, $prefix] = self::FACETS[$facet];
    if ($notation === '') {
      $result['errors'][] = sprintf('Line %d: the notation is empty.', $line);
      return NULL;
    }
    if (!str_starts_with($notation, $prefix)) {
      $result['errors'][] = sprintf('Line %d: notation %s does not start with %s, the letter of the facet "%s".', $line, $notation, $prefix, $facet);
      return NULL;
    }
    $label = $row['preferred_label'];
    if ($label === '') {
      $result['errors'][] = sprintf('Line %d: %s has no label.', $line, $notation);
      return NULL;
    }
    $uri = $row['agrovoc_uri'] ?? '';
    if ($uri !== '' && !preg_match('#^https?://\S+$#', $uri)) {
      $result['warnings'][] = sprintf('%s: the AGROVOC address "%s" is not a web address and was left out.', $notation, $uri);
      $uri = '';
    }
    $retired = strtolower($row['retired'] ?? '') === 'yes';
    return [
      'vocabulary' => $vid,
      'level' => (int) $row['level'],
      'notation' => $notation,
      'name' => mb_strlen($label) > self::NAME_LENGTH ? mb_substr($label, 0, self::NAME_LENGTH - 1) . '…' : $label,
      'label_full' => $label,
      'parent' => $row['broader_notation'] !== '' ? $row['broader_notation'] : NULL,
      'definition' => $row['definition'] ?? '',
      'synonyms' => $this->values($row['synonyms'] ?? '', $notation, 'synonym', $result),
      'former_labels' => $this->values($row['former_labels'] ?? '', $notation, 'former label', $result),
      // The register separates these notations with "|".
      'other_broader' => $this->values(str_replace('|', self::LIST_SEPARATOR, $row['other_broader_notations'] ?? ''), $notation, 'other broader term', $result),
      'part_of_speech' => $row['part_of_speech'] ?? '',
      'source_status' => $row['status'] ?? '',
      'family_plural' => $row['family_name_plural'] ?? '',
      'release' => $release,
      'agrovoc_uri' => $uri !== '' ? $uri : NULL,
      'retired' => $retired,
      // A retired term stays visible, marked as retired, so that old links
      // and assignments still lead somewhere.
      'published' => 1,
      'records_in_kb' => is_numeric($row['records_in_kb'] ?? NULL) ? (int) $row['records_in_kb'] : NULL,
      'families_headed' => is_numeric($row['families_headed'] ?? NULL) ? (int) $row['families_headed'] : NULL,
    ];
  }

  /**
   * Splits a cell holding several values.
   *
   * @param string $cell
   *   Values separated by ";;".
   * @param string $notation
   *   Term the cell belongs to, for messages.
   * @param string $what
   *   What the values are, for messages.
   * @param array $result
   *   The conversion result; receives warnings.
   *
   * @return string[]
   *   The values, without empty ones and duplicates, each at most 255
   *   characters long.
   */
  private function values(string $cell, string $notation, string $what, array &$result): array {
    $values = [];
    foreach (explode(self::LIST_SEPARATOR, $cell) as $value) {
      $value = trim($value);
      if ($value === '') {
        continue;
      }
      if (mb_strlen($value) > 255) {
        $result['warnings'][] = sprintf('%s: a %s is longer than 255 characters and was shortened.', $notation, $what);
        $value = mb_substr($value, 0, 254) . '…';
      }
      $values[$value] = $value;
    }
    return array_values($values);
  }

  /**
   * Checks that every parent exists in the same vocabulary, without loops.
   *
   * @param array<string, array> $terms
   *   Terms keyed by notation.
   * @param array $result
   *   The conversion result; receives errors.
   */
  private function checkHierarchy(array $terms, array &$result): void {
    foreach ($terms as $notation => $term) {
      $parent = $term['parent'];
      if ($parent === NULL) {
        continue;
      }
      if (!isset($terms[$parent])) {
        $result['errors'][] = sprintf('%s: its broader term %s is not in the file.', $notation, $parent);
        continue;
      }
      if ($terms[$parent]['vocabulary'] !== $term['vocabulary']) {
        $result['errors'][] = sprintf('%s: its broader term %s belongs to another facet.', $notation, $parent);
        continue;
      }
      $seen = [$notation => TRUE];
      for ($up = $parent; $up !== NULL && isset($terms[$up]); $up = $terms[$up]['parent']) {
        if (isset($seen[$up])) {
          $result['errors'][] = sprintf('%s: its broader terms form a loop.', $notation);
          break;
        }
        $seen[$up] = TRUE;
      }
      foreach ($term['other_broader'] as $other) {
        if (!isset($terms[$other])) {
          $result['warnings'][] = sprintf('%s: its other broader term %s is not in the file.', $notation, $other);
        }
      }
    }
  }

  /**
   * Compares the file with the release now in the portal.
   *
   * ATIO does not remove or reassign a notation after release 1.0, so a
   * notation that is in the portal and not in the file is an error.
   *
   * @param array<string, array> $terms
   *   Terms of the file, keyed by notation.
   * @param array<string, array{name: string, retired: bool}> $current
   *   Terms now in the portal, keyed by notation.
   * @param array $result
   *   The conversion result; receives the changes and errors.
   */
  private function compare(array $terms, array $current, array &$result): void {
    if (!$current) {
      return;
    }
    foreach ($terms as $notation => $term) {
      $before = $current[$notation] ?? NULL;
      if ($before === NULL) {
        $result['changes']['new'][] = sprintf('%s %s', $notation, $term['label_full']);
        continue;
      }
      if ($before['name'] !== $term['label_full']) {
        $result['changes']['relabelled'][] = sprintf('%s: "%s" is now "%s"', $notation, $before['name'], $term['label_full']);
      }
      if ($term['retired'] && !$before['retired']) {
        $result['changes']['retired'][] = sprintf('%s %s', $notation, $term['label_full']);
      }
      if (!$term['retired'] && $before['retired']) {
        $result['changes']['restored'][] = sprintf('%s %s', $notation, $term['label_full']);
      }
    }
    foreach (array_diff_key($current, $terms) as $notation => $before) {
      $result['changes']['missing'][] = sprintf('%s %s', $notation, $before['name']);
      $result['errors'][] = sprintf('%s (%s) is in the portal but not in the file. A released notation is never removed, only retired.', $notation, $before['name']);
    }
  }

}

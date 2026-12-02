<?php

/**
 * @file
 * Deploy hooks for STI reference vocabularies.
 *
 * Drush deploy runs these after config import, so they can rely on fields
 * that config import creates (update hooks run before it).
 */

declare(strict_types=1);

/**
 * Sets ISO 639-1 codes on language terms from the EU languages authority table.
 *
 * Matches each term by its rdf_sync URI, else by name. Deploy hooks have no
 * injection point, hence \Drupal::.
 */
function sti_reference_deploy_language_iso_639_1(): string {
  $fields = \Drupal::service('entity_field.manager')->getFieldDefinitions('taxonomy_term', 'language');
  if (!isset($fields['iso_639_1'])) {
    throw new \RuntimeException('Field taxonomy_term.language.iso_639_1 is missing; import config first.');
  }

  $path = \Drupal::service('extension.list.module')->getPath('sti_reference') . '/data/language_iso_639_1.json';
  $rows = json_decode((string) file_get_contents($path), TRUE, 512, JSON_THROW_ON_ERROR);
  $byUri = array_column($rows, 'code', 'uri');
  $byName = array_combine(array_map('mb_strtolower', array_column($rows, 'name')), array_column($rows, 'code'));

  $storage = \Drupal::entityTypeManager()->getStorage('taxonomy_term');
  $tids = $storage->getQuery()->accessCheck(FALSE)->condition('vid', 'language')->execute();
  if (!$tids) {
    throw new \RuntimeException('The language vocabulary has no terms.');
  }
  // rdf_sync keeps URIs in its own table; there is no entity API for reading them in bulk.
  $uris = \Drupal::database()->select('rdf_sync_uri', 'u')
    ->fields('u', ['entity_id', 'uri'])
    ->condition('u.entity_type', 'taxonomy_term')
    ->condition('u.entity_id', array_values($tids), 'IN')
    ->execute()
    ->fetchAllKeyed();

  $set = $unchanged = 0;
  $used = [];
  foreach (array_chunk($tids, 200) as $chunk) {
    foreach ($storage->loadMultiple($chunk) as $term) {
      $code = $byUri[$uris[$term->id()] ?? ''] ?? $byName[mb_strtolower($term->getName())] ?? NULL;
      if ($code === NULL) {
        continue;
      }
      $used[$code] = TRUE;
      if ($term->get('iso_639_1')->value === $code) {
        $unchanged++;
        continue;
      }
      $term->set('iso_639_1', $code)->save();
      $set++;
    }
    $storage->resetCache($chunk);
  }

  // Imports look terms up by code, so a code on two terms would silently pick one.
  $duplicates = $storage->getAggregateQuery()
    ->accessCheck(FALSE)
    ->condition('vid', 'language')
    ->exists('iso_639_1')
    ->groupBy('iso_639_1')
    ->aggregate('tid', 'COUNT')
    ->conditionAggregate('tid', 'COUNT', 1, '>')
    ->execute();
  if ($duplicates || !isset($used['en'])) {
    throw new \RuntimeException(sprintf('ISO 639-1 codes are wrong after the update: duplicates %s; "en" %s.',
      json_encode(array_column($duplicates, 'iso_639_1')), isset($used['en']) ? 'set' : 'not set'));
  }

  $missing = array_diff(array_column($rows, 'code'), array_keys($used));
  if ($missing) {
    \Drupal::logger('sti_reference')->warning('No language term for ISO 639-1 codes: @codes', ['@codes' => implode(', ', $missing)]);
  }
  return sprintf('ISO 639-1 codes: %d set, %d unchanged, %d codes without a term.', $set, $unchanged, count($missing));
}

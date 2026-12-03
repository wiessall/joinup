<?php

declare(strict_types=1);

namespace Drupal\sti_dedupe;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\KeyValueStore\KeyValueFactoryInterface;
use Drupal\Core\KeyValueStore\KeyValueStoreInterface;
use Drupal\import_ird_jsons\Resolver\NameMatcher;
use Drupal\node\NodeInterface;

/**
 * Pairs of owners that are probably the same organisation, for a curator to merge or dismiss.
 *
 * Two owners pair up when they share a name (after NameMatcher's folding; name variants count) or an acronym. A
 * shared website host is shown as further evidence but does not pair owners by itself: a programme and the body
 * running it, or a country office and its headquarters, share one. A shared name or acronym does not count when
 * both have a country and the countries differ. Dismissed pairs are remembered and not shown again.
 */
final class OwnerDuplicateFinder {

  /**
   * Hosts many unrelated organisations share.
   */
  private const SHARED_HOSTS = [
    'facebook.com', 'twitter.com', 'x.com', 'linkedin.com', 'instagram.com', 'youtube.com', 'wikipedia.org',
    'google.com', 'sites.google.com', 'medium.com', 'github.com', 'play.google.com', 'apps.apple.com',
  ];

  /**
   * More owners than this under one key means the key is too common to mean anything.
   */
  private const MAX_GROUP = 8;

  private readonly KeyValueStoreInterface $dismissed;

  public function __construct(
    private readonly EntityTypeManagerInterface $entityTypeManager,
    KeyValueFactoryInterface $keyValue,
  ) {
    $this->dismissed = $keyValue->get('sti_dedupe.owner_not_duplicates');
  }

  /**
   * Likely duplicate pairs, lower id first.
   *
   * @return list<array{0: int, 1: int, reasons: string[]}>
   *   Pairs with what they share, e.g. "name: farm africa", "website: farmafrica.org".
   */
  public function pairs(): array {
    $storage = $this->entityTypeManager->getStorage('node');
    $ids = $storage->getQuery()->accessCheck(FALSE)->condition('type', ContentModel::OWNER)->execute();
    $groups = [];
    $countries = [];
    foreach (array_chunk($ids, 200) as $chunk) {
      foreach ($storage->loadMultiple($chunk) as $owner) {
        assert($owner instanceof NodeInterface);
        $id = (int) $owner->id();
        $countries[$id] = $owner->hasField(ContentModel::OWNER_COUNTRY) ? $owner->get(ContentModel::OWNER_COUNTRY)->target_id : NULL;
        foreach ($this->keys($owner) as $key) {
          $groups[$key][$id] = $id;
        }
      }
      $storage->resetCache($chunk);
    }

    $pairs = [];
    foreach ($groups as $key => $members) {
      if (count($members) < 2 || count($members) > self::MAX_GROUP) {
        continue;
      }
      sort($members);
      foreach ($members as $i => $a) {
        foreach (array_slice($members, $i + 1) as $b) {
          $byWebsite = str_starts_with($key, 'website: ');
          if (!$byWebsite && $countries[$a] && $countries[$b] && $countries[$a] !== $countries[$b]) {
            continue;
          }
          if ($this->dismissed->has("$a:$b")) {
            continue;
          }
          $pairs["$a:$b"] ??= [$a, $b, 'reasons' => []];
          $pairs["$a:$b"]['reasons'][] = $key;
        }
      }
    }
    // A shared website alone is not enough.
    return array_values(array_filter($pairs, static fn(array $pair): bool =>
      (bool) array_filter($pair['reasons'], static fn(string $reason): bool => !str_starts_with($reason, 'website: '))));
  }

  /**
   * Remembers that two owners are not the same organisation.
   */
  public function dismiss(int $a, int $b): void {
    $this->dismissed->set(min($a, $b) . ':' . max($a, $b), time());
  }

  /**
   * The keys an owner is grouped under.
   *
   * @return string[]
   *   Keys such as "name: …", "acronym: …", "website: …".
   */
  private function keys(NodeInterface $owner): array {
    [$name, $acronym] = NameMatcher::splitAcronym((string) $owner->label());
    $names = [$name];
    if ($owner->hasField(ContentModel::VARIANT)) {
      $names = [...$names, ...array_column($owner->get(ContentModel::VARIANT)->getValue(), 'value')];
    }
    $acronyms = [$acronym];
    if ($owner->hasField(ContentModel::OWNER_ACRONYM)) {
      $acronyms[] = $owner->get(ContentModel::OWNER_ACRONYM)->value;
    }

    $keys = [];
    foreach ($names as $text) {
      $key = NameMatcher::key((string) $text);
      if ($key !== '' && !NameMatcher::isGeneric($key)) {
        $keys[] = "name: $key";
      }
    }
    foreach (array_filter($acronyms) as $text) {
      $key = NameMatcher::acronymKey((string) $text);
      if (strlen($key) >= 3) {
        $keys[] = "acronym: $key";
      }
    }
    if ($owner->hasField(ContentModel::OWNER_WEBPAGE) && ($uri = $owner->get(ContentModel::OWNER_WEBPAGE)->uri)) {
      $host = preg_replace('/^www\./', '', strtolower((string) parse_url($uri, PHP_URL_HOST)));
      if ($host !== '' && !in_array($host, self::SHARED_HOSTS, TRUE)) {
        $keys[] = "website: $host";
      }
    }
    return array_unique($keys);
  }

}

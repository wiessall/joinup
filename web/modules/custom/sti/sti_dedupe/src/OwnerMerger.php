<?php

declare(strict_types=1);

namespace Drupal\sti_dedupe;

use Drupal\Core\Database\Connection;
use Drupal\Core\Entity\ContentEntityInterface;
use Drupal\Core\Entity\EntityFieldManagerInterface;
use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Entity\RevisionLogInterface;
use Drupal\Core\Session\AccountInterface;
use Drupal\import_ird_jsons\Resolver\NameMatcher;
use Drupal\import_ird_jsons\Resolver\ResolutionStore;
use Drupal\migrate\Plugin\MigrationPluginManagerInterface;
use Drupal\migrate\Plugin\migrate\id_map\Sql;
use Drupal\node\NodeInterface;
use Drupal\sti_dedupe\Exception\InvariantViolationException;
use Psr\Log\LoggerInterface;

/**
 * Folds a duplicate owner into another and deletes it.
 *
 * Everything that pointed at the deleted owner is pointed at the survivor first, in one transaction:
 * - every entity reference field that may hold an owner (solutions, collections, parent organisations, ATIO's
 *   owner, partner and sponsor fields), found from field config rather than listed, so a new field is covered;
 * - the migrate maps of node migrations, so an import's migration_lookup finds the survivor and a re-import does
 *   not create the deleted owner again;
 * - entity_fuzzy_lookup's remembered matches, which would otherwise read the deletion as a rejected stub and leave
 *   that name without an owner from then on.
 * The survivor gets the duplicate's fields where its own are empty, and its title and acronym as name variants, so
 * later imports match them. Afterwards the merge checks storage and rolls back if anything still points at the
 * deleted owner.
 */
final class OwnerMerger {

  /**
   * Parent chains longer than this are treated as broken, not walked.
   */
  private const MAX_DEPTH = 50;

  public function __construct(
    private readonly EntityTypeManagerInterface $entityTypeManager,
    private readonly EntityFieldManagerInterface $entityFieldManager,
    private readonly Connection $database,
    private readonly MigrationPluginManagerInterface $migrations,
    private readonly ResolutionStore $resolutions,
    private readonly AccountInterface $currentUser,
    private readonly LoggerInterface $logger,
  ) {}

  /**
   * Merges $loserId into $survivorId and deletes $loserId.
   *
   * @return int
   *   How many entities referenced the deleted owner and now reference the survivor.
   *
   * @throws \InvalidArgumentException
   *   When the two are the same, not both owners, or the duplicate is a parent of the survivor.
   * @throws \Drupal\sti_dedupe\Exception\InvariantViolationException
   *   When the merge was written but does not check out. Rolled back.
   */
  public function merge(int $survivorId, int $loserId): int {
    if ($survivorId === $loserId) {
      throw new \InvalidArgumentException('An owner cannot be merged into itself.');
    }
    $survivor = $this->loadOwner($survivorId);
    $loser = $this->loadOwner($loserId);
    if (in_array($loserId, $this->ancestors($survivorId), TRUE)) {
      throw new \InvalidArgumentException(sprintf('"%s" is a parent organisation of "%s": merging would make the survivor its own parent.', $loser->label(), $survivor->label()));
    }
    // Found before the transaction: looking up a migration's map table can create it, and DDL commits a
    // transaction in MySQL.
    $mapTables = $this->ownerMapTables();
    $fields = $this->referenceFields();

    $transaction = $this->database->startTransaction();
    try {
      $moved = $this->moveReferences($fields, $loserId, $survivorId);
      $this->absorb($this->loadOwner($survivorId), $loser, $moved);
      foreach ($mapTables as $table) {
        $this->database->update($table)->fields(['destid1' => $survivorId])->condition('destid1', $loserId)->execute();
      }
      $this->resolutions->retarget('node:' . ContentModel::OWNER, (string) $loserId, (string) $survivorId);
      $loser->delete();
      $this->verify($fields, $mapTables, $survivorId, $loserId);
    }
    catch (\Throwable $e) {
      $transaction->rollBack();
      $this->entityTypeManager->getStorage('node')->resetCache([$survivorId, $loserId]);
      throw $e;
    }
    $this->logger->info('Merged duplicate owner @loser "@title" into @survivor; @moved references moved.', [
      '@loser' => $loserId,
      '@title' => $loser->label(),
      '@survivor' => $survivorId,
      '@moved' => $moved,
    ]);
    return $moved;
  }

  /**
   * Entity reference fields that may point at an owner, by entity type.
   *
   * @return array<string, string[]>
   *   Field names keyed by entity type id.
   */
  public function referenceFields(): array {
    $fields = [];
    foreach ($this->entityFieldManager->getFieldMapByFieldType('entity_reference') as $entityType => $map) {
      $storages = $this->entityFieldManager->getFieldStorageDefinitions($entityType);
      foreach ($map as $name => $info) {
        if (($storages[$name] ?? NULL)?->getSetting('target_type') !== 'node') {
          continue;
        }
        foreach ($info['bundles'] as $bundle) {
          $definition = $this->entityFieldManager->getFieldDefinitions($entityType, $bundle)[$name] ?? NULL;
          $targets = $definition?->getSetting('handler_settings')['target_bundles'] ?? NULL;
          // No target bundles means any node, owners included.
          if ($definition && (empty($targets) || isset($targets[ContentModel::OWNER]))) {
            $fields[$entityType][] = $name;
            break;
          }
        }
      }
    }
    return $fields;
  }

  /**
   * Points every reference to $from at $to; a field already holding $to keeps it once.
   *
   * @return int
   *   How many entities were changed.
   */
  private function moveReferences(array $fields, int $from, int $to): int {
    $moved = 0;
    foreach ($fields as $entityType => $names) {
      $storage = $this->entityTypeManager->getStorage($entityType);
      $query = $storage->getQuery()->accessCheck(FALSE);
      $any = $query->orConditionGroup();
      foreach ($names as $name) {
        $any->condition("$name.target_id", $from);
      }
      foreach ($storage->loadMultiple($query->condition($any)->execute()) as $entity) {
        // The duplicate's own parent field: it is deleted anyway.
        if ($entityType === 'node' && (int) $entity->id() === $from) {
          continue;
        }
        $changed = FALSE;
        foreach ($names as $name) {
          if (!$entity instanceof ContentEntityInterface || !$entity->hasField($name)) {
            continue;
          }
          $ids = array_map(static fn(array $item): int => (int) $item['target_id'], $entity->get($name)->getValue());
          if (!in_array($from, $ids, TRUE)) {
            continue;
          }
          $entity->set($name, array_values(array_unique(array_map(static fn(int $id): int => $id === $from ? $to : $id, $ids))));
          $changed = TRUE;
        }
        if ($changed) {
          $this->newRevision($entity, sprintf('Owner %d was a duplicate of owner %d, which replaces it here.', $from, $to));
          $entity->save();
          $moved++;
        }
      }
    }
    return $moved;
  }

  /**
   * Gives the survivor the duplicate's fields where its own are empty, and its names as variants.
   */
  private function absorb(NodeInterface $survivor, NodeInterface $loser, int $moved): void {
    $survivorId = (int) $survivor->id();
    foreach (ContentModel::OWNER_FIELDS as $name) {
      if (!$survivor->hasField($name) || !$loser->hasField($name) || !$survivor->get($name)->isEmpty() || $loser->get($name)->isEmpty()) {
        continue;
      }
      if ($name === ContentModel::OWNER_PARENT) {
        $parent = (int) $loser->get($name)->target_id;
        if ($parent === $survivorId || in_array($survivorId, $this->ancestors($parent), TRUE)) {
          continue;
        }
      }
      $survivor->set($name, $loser->get($name)->getValue());
    }

    if ($survivor->hasField(ContentModel::VARIANT)) {
      $variants = array_column($survivor->get(ContentModel::VARIANT)->getValue(), 'value');
      $known = array_map([NameMatcher::class, 'fold'], [$survivor->label(), ...$this->acronyms($survivor), ...$variants]);
      $loserVariants = $loser->hasField(ContentModel::VARIANT) ? array_column($loser->get(ContentModel::VARIANT)->getValue(), 'value') : [];
      foreach ([$loser->label(), ...$this->acronyms($loser), ...$loserVariants] as $name) {
        $name = trim((string) $name);
        if ($name !== '' && !in_array(NameMatcher::fold($name), $known, TRUE)) {
          $variants[] = $name;
          $known[] = NameMatcher::fold($name);
        }
      }
      $survivor->set(ContentModel::VARIANT, $variants);
    }
    else {
      $this->logger->warning('Owner has no @field field: the names of merged duplicate @loser are not kept for later imports.', [
        '@field' => ContentModel::VARIANT,
        '@loser' => $loser->id(),
      ]);
    }

    $this->newRevision($survivor, sprintf('Merged duplicate owner %d "%s" into this one; %d references moved.', $loser->id(), $loser->label(), $moved));
    $survivor->save();
  }

  /**
   * Map tables of the node migrations that exist.
   *
   * @return string[]
   *   Table names.
   */
  private function ownerMapTables(): array {
    $tables = [];
    foreach ($this->migrations->createInstances([]) as $migration) {
      if (($migration->getDestinationConfiguration()['plugin'] ?? '') !== 'entity:node') {
        continue;
      }
      $map = $migration->getIdMap();
      if ($map instanceof Sql && $this->database->schema()->tableExists($table = $map->mapTableName())) {
        $tables[] = $table;
      }
    }
    return $tables;
  }

  /**
   * Checks storage, not the objects just saved.
   *
   * @throws \Drupal\sti_dedupe\Exception\InvariantViolationException
   */
  private function verify(array $fields, array $mapTables, int $survivorId, int $loserId): void {
    $storage = $this->entityTypeManager->getStorage('node');
    $storage->resetCache([$survivorId, $loserId]);
    $problems = [];
    if ($storage->load($loserId)) {
      $problems[] = "duplicate $loserId still exists";
    }
    if (!$storage->load($survivorId)) {
      $problems[] = "survivor $survivorId no longer exists";
    }
    foreach ($fields as $entityType => $names) {
      foreach ($names as $name) {
        $left = $this->entityTypeManager->getStorage($entityType)->getQuery()->accessCheck(FALSE)
          ->condition("$name.target_id", $loserId)->count()->execute();
        if ($left) {
          $problems[] = "$left $entityType entities still reference $loserId in $name";
        }
      }
    }
    foreach ($mapTables as $table) {
      if ($this->database->select($table)->condition('destid1', $loserId)->countQuery()->execute()->fetchField()) {
        $problems[] = "$table still maps to $loserId";
      }
    }
    if ($problems) {
      $message = 'Owner merge failed its own check: ' . implode('; ', $problems) . '.';
      $this->logger->error($message);
      throw new InvariantViolationException($message);
    }
  }

  /**
   * Ids of an owner's parent, grandparent and so on.
   *
   * @return int[]
   *   Ancestor node ids, nearest first.
   */
  private function ancestors(int $ownerId): array {
    $storage = $this->entityTypeManager->getStorage('node');
    $ids = [];
    $node = $storage->load($ownerId);
    while ($node instanceof NodeInterface && $node->hasField(ContentModel::OWNER_PARENT) && count($ids) < self::MAX_DEPTH) {
      $parent = (int) $node->get(ContentModel::OWNER_PARENT)->target_id;
      if ($parent === 0 || in_array($parent, $ids, TRUE)) {
        break;
      }
      $ids[] = $parent;
      $node = $storage->load($parent);
    }
    return $ids;
  }

  /**
   * The owner's acronym field and an acronym in brackets in its title.
   *
   * @return string[]
   *   Acronyms, possibly none.
   */
  private function acronyms(NodeInterface $owner): array {
    $acronyms = [NameMatcher::splitAcronym((string) $owner->label())[1]];
    if ($owner->hasField(ContentModel::OWNER_ACRONYM)) {
      $acronyms[] = $owner->get(ContentModel::OWNER_ACRONYM)->value;
    }
    return array_values(array_filter($acronyms));
  }

  /**
   * Loads an owner or fails loudly.
   */
  private function loadOwner(int $nid): NodeInterface {
    $storage = $this->entityTypeManager->getStorage('node');
    $storage->resetCache([$nid]);
    $node = $storage->load($nid);
    if (!$node instanceof NodeInterface || $node->bundle() !== ContentModel::OWNER) {
      throw new \InvalidArgumentException("Node $nid is not an owner.");
    }
    return $node;
  }

  /**
   * Starts a new revision, attributed and explained, where the entity keeps revisions.
   */
  private function newRevision(ContentEntityInterface $entity, string $message): void {
    if (!$entity->getEntityType()->isRevisionable()) {
      return;
    }
    $entity->setNewRevision(TRUE);
    if ($entity instanceof RevisionLogInterface) {
      $entity->setRevisionUserId((int) $this->currentUser->id());
      $entity->setRevisionLogMessage($message);
    }
  }

}

<?php

declare(strict_types=1);

namespace Drupal\Tests\sti_dedupe\Kernel;

use Drupal\migrate\Row;
use Drupal\node\Entity\Node;
use Drupal\node\NodeInterface;
use Drupal\sti_dedupe\ContentModel;
use Drupal\sti_dedupe\OwnerMerger;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Merging owners leaves nothing pointing at the deleted one.
 *
 * Every assertion here is about a reference that would otherwise break without an error: a solution or an ATIO
 * partner list losing its owner, a migrate map that re-creates the deleted owner on --update, or a remembered
 * fuzzy match that reads the deletion as a rejected stub.
 */
#[CoversClass(OwnerMerger::class)]
#[Group('sti_dedupe')]
#[RunTestsInSeparateProcesses]
final class OwnerMergerTest extends StiDedupeKernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected static $modules = ['sti_dedupe_owner_test'];

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    // As configured on the site.
    $this->field('node', ContentModel::OWNER, ContentModel::OWNER_ACRONYM, 'string');
    $this->field('node', ContentModel::OWNER, 'description', 'string_long');
    $this->field('node', ContentModel::OWNER, ContentModel::OWNER_PARENT, 'entity_reference', ['target_type' => 'node']);
    $this->field('node', ContentModel::SOLUTION, 'owner', 'entity_reference', ['target_type' => 'node']);
    $this->field('node', ContentModel::INNOVATION, 'atio_partners', 'entity_reference', ['target_type' => 'node'], -1);
  }

  /**
   * References, child owners, migrate map and remembered matches all move; the duplicate is gone.
   */
  public function testMergeMovesEverythingAndDeletesTheDuplicate(): void {
    $survivor = $this->owner('Farm Africa', ['description' => 'Kept.']);
    $loser = $this->owner('FarmAfrica Ltd', ['description' => 'Dropped.', ContentModel::OWNER_ACRONYM => 'FA']);
    $other = $this->owner('Someone else');
    $child = $this->owner('Farm Africa Kenya', [ContentModel::OWNER_PARENT => $loser->id()]);
    $solution = Node::create(['type' => ContentModel::SOLUTION, 'title' => 'Record', 'owner' => $loser->id()]);
    $solution->save();
    $innovation = Node::create(['type' => ContentModel::INNOVATION, 'title' => 'Innovation', 'atio_partners' => [$survivor->id(), $loser->id(), $other->id()]]);
    $innovation->save();

    $migration = $this->container->get('plugin.manager.migration')->createInstance('sti_dedupe_owner_test');
    $migration->getIdMap()->saveIdMapping(new Row(['id' => 'duplicate'], ['id' => ['type' => 'string']]), [$loser->id()]);
    $resolutions = $this->container->get('import_ird_jsons.resolution_store');
    $resolutions->set('node:owner', 'FarmAfrica Limited', (string) $loser->id(), 'fuzzy', 0.95);

    $this->container->get('sti_dedupe.owner_merger')->merge((int) $survivor->id(), (int) $loser->id());

    $this->assertNull(Node::load($loser->id()));
    $this->assertSame((int) $survivor->id(), (int) $this->reload($solution)->get('owner')->target_id);
    $this->assertSame([(int) $survivor->id(), (int) $other->id()], array_map('intval', array_column($this->reload($innovation)->get('atio_partners')->getValue(), 'target_id')));
    $this->assertSame((int) $survivor->id(), (int) $this->reload($child)->get(ContentModel::OWNER_PARENT)->target_id);
    $this->assertSame((int) $survivor->id(), (int) $migration->getIdMap()->lookupDestinationIds(['id' => 'duplicate'])[0][0]);
    $this->assertSame((string) $survivor->id(), $resolutions->get('node:owner', 'FarmAfrica Limited')['target']);

    $survivor = $this->reload($survivor);
    $this->assertSame('Kept.', $survivor->get('description')->value);
    $this->assertSame('FA', $survivor->get(ContentModel::OWNER_ACRONYM)->value);
    // FA became the survivor's acronym, so only the title is a variant.
    $this->assertSame(['FarmAfrica Ltd'], array_column($survivor->get(ContentModel::VARIANT)->getValue(), 'value'));
  }

  /**
   * Merging an owner's parent into it would make it its own parent: refused, nothing changed.
   */
  public function testParentDuplicateIsRefused(): void {
    $parent = $this->owner('CGIAR');
    $survivor = $this->owner('CGIAR System', [ContentModel::OWNER_PARENT => $parent->id()]);

    try {
      $this->container->get('sti_dedupe.owner_merger')->merge((int) $survivor->id(), (int) $parent->id());
      $this->fail('Merging a parent into its child was not refused.');
    }
    catch (\InvalidArgumentException) {
    }
    $this->assertNotNull(Node::load($parent->id()));
  }

  /**
   * Creates an owner.
   */
  private function owner(string $title, array $values = []): NodeInterface {
    $node = Node::create(['type' => ContentModel::OWNER, 'title' => $title, 'status' => 1] + $values);
    $node->save();
    return $node;
  }

}

<?php

declare(strict_types=1);

namespace Drupal\Tests\import_ird_jsons\Kernel;

use Drupal\KernelTests\KernelTestBase;
use Drupal\field\Entity\FieldConfig;
use Drupal\field\Entity\FieldStorageConfig;
use Drupal\import_ird_jsons\Plugin\migrate\process\IrdContacts;
use Drupal\migrate\MigrateExecutableInterface;
use Drupal\migrate\Row;
use Drupal\node\Entity\Node;
use Drupal\node\Entity\NodeType;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * The failures here are silent: two people merged into one contact, a curated value overwritten, a duplicate
 * contact next to an existing one.
 */
#[CoversClass(IrdContacts::class)]
#[Group('import_ird_jsons')]
#[RunTestsInSeparateProcesses]
final class IrdContactsTest extends KernelTestBase {

  protected static $modules = ['system', 'user', 'node', 'field', 'filter', 'text', 'link', 'migrate', 'migrate_plus', 'import_ird_jsons'];

  protected function setUp(): void {
    parent::setUp();
    $this->installEntitySchema('user');
    $this->installEntitySchema('node');
    $this->installSchema('node', ['node_access']);
    $this->installConfig(['node']);
    NodeType::create(['type' => 'contact_information', 'name' => 'Contact'])->save();
    foreach (['email' => 'email', 'webpage' => 'link'] as $name => $type) {
      FieldStorageConfig::create(['field_name' => $name, 'entity_type' => 'node', 'type' => $type])->save();
      FieldConfig::create(['field_name' => $name, 'entity_type' => 'node', 'bundle' => 'contact_information'])->save();
    }
  }

  private function contacts(array $contacts): ?array {
    $plugin = $this->container->get('plugin.manager.migrate.process')->createInstance('ird_contacts', ['default_values' => []]);
    return $plugin->transform($contacts, $this->createMock(MigrateExecutableInterface::class), new Row(), 'contact');
  }

  private function contactCount(): int {
    return (int) \Drupal::entityQuery('node')->accessCheck(FALSE)->count()->execute();
  }

  /**
   * The same email is one contact, whatever its case; no contacts gives NULL so null_coalesce can fall back.
   */
  public function testSameEmailIsOneContact(): void {
    $first = $this->contacts([['email' => 'Info@Example.org']]);
    $this->assertSame($first, $this->contacts([['email' => 'info@example.org', 'name' => 'Info desk']]));
    $this->assertSame(1, $this->contactCount());
    $this->assertNull($this->contacts([[], ['name' => '  ']]));
  }

  /**
   * A url-only contact is found again by its url, gains the email, and its stand-in title gives way to a name.
   */
  public function testUrlContactGainsEmailAndName(): void {
    [$id] = $this->contacts([['url' => 'linkedin.com/in/someone']]);
    $this->assertSame([$id], $this->contacts([['url' => 'https://linkedin.com/in/someone', 'email' => 'some@one.org', 'name' => 'Some One']]));
    $node = Node::load($id);
    $this->assertSame(['some@one.org', 'Some One'], [$node->get('email')->value, $node->label()]);
  }

  /**
   * A name-only contact is found again on re-import, but a name never attaches to a contact with details.
   */
  public function testNameOnlyMatchesOnlyNameOnlyContacts(): void {
    $first = $this->contacts([['name' => 'Maria Garcia']]);
    $this->assertSame($first, $this->contacts([['name' => 'Maria Garcia']]));
    Node::create(['type' => 'contact_information', 'title' => 'Jo Bloggs', 'email' => 'jo@bloggs.org'])->save();
    $this->assertNotSame($this->contacts([['email' => 'jo@bloggs.org']]), $this->contacts([['name' => 'Jo Bloggs']]));
    $this->assertSame(3, $this->contactCount());
  }

  /**
   * A matched contact keeps its values; only empty fields are filled.
   */
  public function testExistingValuesAreNotOverwritten(): void {
    $node = Node::create(['type' => 'contact_information', 'title' => 'Curated Name', 'email' => 'a@b.org', 'webpage' => ['uri' => 'https://kept.org']]);
    $node->save();
    $this->contacts([['email' => 'a@b.org', 'url' => 'https://other.org', 'name' => 'Imported Name']]);
    $node = Node::load($node->id());
    $this->assertSame(['Curated Name', 'https://kept.org'], [$node->label(), $node->get('webpage')->uri]);
  }

}

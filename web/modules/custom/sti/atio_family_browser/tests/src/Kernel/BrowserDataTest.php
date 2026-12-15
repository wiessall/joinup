<?php

declare(strict_types=1);

namespace Drupal\Tests\atio_family_browser\Kernel;

use Drupal\atio_family_browser\Controller\BrowserController;
use Drupal\KernelTests\KernelTestBase;

/**
 * The families and records the browser reads from the release files.
 *
 * A wrong column here shows nowhere but in the browser, so the shape of the
 * two answers is checked against fixtures copied from release 1.1. The
 * records fixture starts with a byte order mark, as files saved from Excel do.
 *
 * @group atio_family_browser
 */
final class BrowserDataTest extends KernelTestBase {

  /**
   * {@inheritdoc}
   */
  protected static $modules = ['atio_family_browser'];

  /**
   * Families: sorted, fixed keys always, other columns only when filled.
   */
  public function testFamilies(): void {
    $families = $this->answer('families');

    $this->assertSame(['F1-M1.4.1', 'F1-M1.4.1&M1.4.2', 'F1-M1.4.2', 'F1.1'], array_column($families, 'notation'));

    [$ai, $combined, , $root] = $families;
    $this->assertSame('M1.4.1', $ai['method']);
    $this->assertSame('F1-M1.4|F1-M1.7', $ai['broader_notation']);
    $this->assertArrayNotHasKey('object_type', $ai, 'A column the browser does not use is not served.');
    $this->assertArrayNotHasKey('gate_lift', $ai, 'An empty column is left out.');

    $this->assertArrayNotHasKey('method', $combined, 'The combined facet has no column of its own.');
    $this->assertSame(['M1.4.1', 'M1.4.2'], [$combined['combined_value_1'], $combined['combined_value_2']]);

    $this->assertSame('', $root['broader_notation'], 'A root keeps its broader_notation key.');
  }

  /**
   * Records: the columns in a fixed order, cells as strings, empty kept.
   */
  public function testRecords(): void {
    $records = $this->answer('records');

    $this->assertSame([
      'record_no',
      'title',
      'form_type',
      'defining_methods',
      'defining_ideological_approaches',
      'defining_output_properties',
      'defining_use_cases',
      'application_areas',
    ], $records['columns']);
    $this->assertSame(['1', '2', '5'], array_column($records['rows'], 0));
    $this->assertSame('', $records['rows'][0][7], 'An empty cell stays in its place.');
    $this->assertStringContainsString(', ', $records['rows'][2][1], 'A quoted comma stays inside the title.');
  }

  /**
   * One part of the browser's data, decoded.
   */
  private function answer(string $part): array {
    $controller = new BrowserController($this->container->get('asset.query_string'), __DIR__ . '/../../fixtures');
    $response = $controller->data($part);
    return json_decode((string) $response->getContent(), TRUE, flags: JSON_THROW_ON_ERROR);
  }

}

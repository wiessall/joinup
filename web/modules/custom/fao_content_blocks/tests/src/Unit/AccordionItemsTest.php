<?php

namespace Drupal\Tests\fao_content_blocks\Unit;

use Drupal\Tests\UnitTestCase;

final class AccordionItemsTest extends UnitTestCase {

  protected function setUp(): void {
    parent::setUp();
    require_once dirname(__DIR__, 3) . '/fao_content_blocks.module';
  }

  public function testAccordionValuesArePairedByDelta(): void {
    $titles = ['First', 'Second'];
    $bodies = ['<p>One</p>', '<p>Two</p>'];
    self::assertSame([
      ['title' => 'First', 'body' => '<p>One</p>'],
      ['title' => 'Second', 'body' => '<p>Two</p>'],
    ], array_values(fao_content_blocks_pair_accordion_items($titles, $bodies)));
  }

  public function testComponentBuildDoesNotKeepFieldGroupPreRenderMetadata(): void {
    self::assertArrayNotHasKey('#pre_render', fao_content_blocks_prepare_component_build([
      '#type' => 'component',
      '#pre_render' => [['FieldGroup', 'entityViewPreRender']],
      '#fieldgroups' => ['content' => []],
      '#group_children' => [],
    ]));
  }
}

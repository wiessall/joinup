<?php

declare(strict_types=1);

namespace Drupal\Tests\fao_design_system\Unit;

use Drupal\fao_design_system\LevelBar;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\Group;

/**
 * Pins the caption and fill math the level bar formatter renders.
 */
#[CoversClass(LevelBar::class)]
#[Group('fao_design_system')]
final class LevelBarTest extends UnitTestCase {

  /**
   * "8. Incubation" is level 8 of 9. The number leaves the caption.
   */
  public function testSplitsTheNumberFromTheCaption(): void {
    $bar = LevelBar::from('8. Incubation', 8);

    $this->assertSame('Incubation', $bar['label']);
    $this->assertSame(8, $bar['value']);
    $this->assertSame(89, $bar['percent']);
  }

  /**
   * A term with no level_no still shows its name, and no bar.
   */
  public function testMissingLevelKeepsTheCaptionOnly(): void {
    $bar = LevelBar::from('NOT INDICATED', NULL);

    $this->assertSame('NOT INDICATED', $bar['label']);
    $this->assertNull($bar['percent']);
  }

}

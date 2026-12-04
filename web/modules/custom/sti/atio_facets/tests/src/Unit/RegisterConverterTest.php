<?php

declare(strict_types=1);

namespace Drupal\Tests\atio_facets\Unit;

use Drupal\Tests\UnitTestCase;
use Drupal\atio_facets\RegisterConverter;
use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\Attributes\Group;

/**
 * Tests the check and conversion of ATIO's vocabulary register.
 */
#[CoversClass(RegisterConverter::class)]
#[Group('atio_facets')]
final class RegisterConverterTest extends UnitTestCase {

  private const HEADER = 'facet,notation,preferred_label,part_of_speech,definition,broader_notation,other_broader_notations,level,synonyms,former_labels,retired,status,agrovoc_uri,records_in_kb,families_headed,family_name_plural';

  /**
   * One valid term per facet, plus a child, a retired term and a co-parent.
   */
  private const ROWS = [
    'Form-Type,F1,Innovation,noun,An innovation.,,,1,,,no,existing,http://aims.fao.org/aos/agrovoc/c_27560,10,3,innovations',
    'Form-Type,F1.1,Product/Tool,noun,A tangible good.,F1,,2,product;;tool;;tool,,no,existing,,5,1,products and tools',
    'Form-Type,F1.9,Old form,noun,,F1,,2,,,yes,existing,,,,',
    'Method,M1,technological,adjective,,,,1,,,,existing,,,,',
    'Method,M1.4,digital,adjective,,M1,,2,,,,existing,,,,',
    'Method,M1.4.1,mobile-based,adjective,,M1.4,M1|M1.4,3,,,,existing,not a link,,,',
    'Ideological approach,V1,agroecological,adjective,,,,1,,,,existing,,,,',
    'Use case,U1,Production,noun,,,,1,,,,existing,,,,',
    'Application area,A0,"Agriculture, forestry and fishery products",noun,,,,1,,,,CPC 2.1,,,,',
    'Output property,Q1,nutritious,adjective,,,,1,,,,existing,,,,',
  ];

  /**
   * Writes a register file and converts it.
   *
   * @param string[] $rows
   *   CSV lines below the header.
   * @param array<string, array{name: string, retired: bool}> $current
   *   Terms now in the portal.
   * @param string $header
   *   Header line.
   *
   * @return array
   *   Result of RegisterConverter::convert().
   */
  private function convert(array $rows, array $current = [], string $header = self::HEADER): array {
    $path = tempnam(sys_get_temp_dir(), 'register');
    file_put_contents($path, "\xEF\xBB\xBF" . $header . "\n" . implode("\n", $rows) . "\n");
    try {
      return (new RegisterConverter())->convert($path, '9.9', $current);
    }
    finally {
      unlink($path);
    }
  }

  /**
   * A valid register gives the terms of each vocabulary, parents first.
   */
  public function testValidRegister(): void {
    $result = $this->convert(self::ROWS);
    $this->assertSame([], $result['errors']);
    $this->assertCount(6, $result['vocabularies']);
    $this->assertSame(['terms' => 3, 'active' => 2, 'retired' => 1], $result['counts']['atio_facet_form_type']);

    $forms = $result['vocabularies']['atio_facet_form_type']['terms'];
    $this->assertSame(['F1', 'F1.1', 'F1.9'], array_column($forms, 'notation'));
    $this->assertNull($forms[0]['parent']);
    $this->assertSame('F1', $forms[1]['parent']);
    $this->assertSame(['product', 'tool'], $forms[1]['synonyms'], 'Values are split and duplicates dropped.');
    $this->assertSame('http://aims.fao.org/aos/agrovoc/c_27560', $forms[0]['agrovoc_uri']);
    $this->assertSame(10, $forms[0]['records_in_kb']);
    $this->assertSame('9.9', $forms[0]['release']);
    $this->assertTrue($forms[2]['retired']);
    $this->assertSame(1, $forms[2]['published'], 'A retired term stays published and carries the flag.');

    $methods = $result['vocabularies']['atio_facet_method']['terms'];
    $this->assertSame(['M1', 'M1.4'], $methods[2]['other_broader'], 'Other broader notations are separated by a bar.');
    $this->assertNull($methods[2]['agrovoc_uri']);
    $this->assertStringContainsString('not a web address', implode(' ', $result['warnings']));
    $this->assertSame('Agriculture, forestry and fishery products', $result['vocabularies']['atio_facet_application_area']['terms'][0]['name']);
  }

  /**
   * A label longer than a term name is shortened, the full label is kept.
   */
  public function testLongLabel(): void {
    $long = str_repeat('Long label ', 30);
    $rows = self::ROWS;
    $rows[] = "Use case,U2,\"$long\",noun,,,,1,,,,existing,,,,";
    $term = $this->convert($rows)['vocabularies']['atio_facet_use_case']['terms'][1];
    $this->assertSame(255, mb_strlen($term['name']));
    $this->assertSame(trim($long), $term['label_full']);
  }

  /**
   * Faults in the file are reported as errors.
   *
   * @param string $row
   *   A faulty CSV line added to the valid rows.
   * @param string $expected
   *   Part of the error it must cause.
   */
  #[DataProvider('faultyRows')]
  public function testFaultyRows(string $row, string $expected): void {
    $result = $this->convert([...self::ROWS, $row]);
    $this->assertStringContainsString($expected, implode(' ', $result['errors']));
  }

  /**
   * Faulty rows and the error each must cause.
   *
   * @return array<string, array{string, string}>
   *   The row and a part of the error message.
   */
  public static function faultyRows(): array {
    return [
      'duplicate notation' => ['Method,M1.4,again,adjective,,M1,,2,,,,existing,,,,', 'appears twice'],
      'unknown facet' => ['Colour,C1,red,adjective,,,,1,,,,existing,,,,', 'unknown facet'],
      'wrong prefix' => ['Method,U9,stray,adjective,,,,1,,,,existing,,,,', 'does not start with M'],
      'no label' => ['Method,M9,,adjective,,,,1,,,,existing,,,,', 'has no label'],
      'missing parent' => ['Method,M9.1,orphan,adjective,,M9,,2,,,,existing,,,,', 'is not in the file'],
      'parent in other facet' => ['Method,M9.2,stray,adjective,,U1,,2,,,,existing,,,,', 'belongs to another facet'],
      'wrong cell count' => ['Method,M9.3,short', 'cells'],
    ];
  }

  /**
   * A file that is not the register is refused as a whole.
   */
  public function testNotTheRegister(): void {
    $result = $this->convert(['a,b'], [], 'notation,name');
    $this->assertStringContainsString('does not look like the vocabulary register', $result['errors'][0]);
    $this->assertSame([], $result['vocabularies']);
  }

  /**
   * A facet without terms is an error.
   */
  public function testMissingFacet(): void {
    $result = $this->convert(array_slice(self::ROWS, 0, 9));
    $this->assertStringContainsString('no terms for the facet "Output property"', implode(' ', $result['errors']));
  }

  /**
   * Differences from the current release are listed; a removal is an error.
   */
  public function testComparisonWithCurrentRelease(): void {
    $current = [
      'F1' => ['name' => 'Innovation', 'retired' => FALSE],
      'F1.1' => ['name' => 'Product', 'retired' => FALSE],
      'F1.9' => ['name' => 'Old form', 'retired' => FALSE],
      'M1' => ['name' => 'technological', 'retired' => TRUE],
      'M7' => ['name' => 'gone', 'retired' => FALSE],
    ];
    $result = $this->convert(self::ROWS, $current);
    $changes = $result['changes'];
    $this->assertContains('M1.4 digital', $changes['new']);
    $this->assertSame(['F1.1: "Product" is now "Product/Tool"'], $changes['relabelled']);
    $this->assertSame(['F1.9 Old form'], $changes['retired']);
    $this->assertSame(['M1 technological'], $changes['restored']);
    $this->assertSame(['M7 gone'], $changes['missing']);
    $this->assertStringContainsString('never removed', implode(' ', $result['errors']));
  }

  /**
   * The release label is read from the file name.
   */
  public function testReleaseFromFilename(): void {
    $converter = new RegisterConverter();
    $this->assertSame('1.0', $converter->releaseFromFilename('vocabulary_register_v1.0.csv'));
    $this->assertSame('2.10.3', $converter->releaseFromFilename('vocabulary_register_V2.10.3 (1).csv'));
    $this->assertNull($converter->releaseFromFilename('register.csv'));
  }

}

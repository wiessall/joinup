<?php

declare(strict_types=1);

namespace Drupal\fao_design_system;

/**
 * Caption and fill for a 1–9 level shown as a thin bar.
 */
final class LevelBar {

  public const SCALE = 9;

  /**
   * @return array{label: string, value: int|null, percent: int|null}
   *   value and percent are NULL when the term has no level number.
   *   A leading "8. " is dropped from the caption; the number is value.
   */
  public static function from(string $name, ?int $level): array {
    $label = preg_replace('/^\d+\.\s*/', '', trim($name)) ?? trim($name);
    if ($level === NULL || $level < 1) {
      return ['label' => $label, 'value' => NULL, 'percent' => NULL];
    }
    $clamped = min($level, self::SCALE);
    return [
      'label' => $label,
      'value' => $clamped,
      'percent' => (int) round($clamped / self::SCALE * 100),
    ];
  }

}

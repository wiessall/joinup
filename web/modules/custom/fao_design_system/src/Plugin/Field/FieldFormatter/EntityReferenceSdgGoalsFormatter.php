<?php

declare(strict_types=1);

namespace Drupal\fao_design_system\Plugin\Field\FieldFormatter;

use Drupal\Core\Field\Attribute\FieldFormatter;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\Plugin\Field\FieldFormatter\EntityReferenceFormatterBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;

/**
 * Displays SDG taxonomy terms as numbered, colour-coded markers.
 */
#[FieldFormatter(
  id: 'entity_reference_sdg_goals',
  label: new TranslatableMarkup('SDG goals'),
  description: new TranslatableMarkup('Displays SDG goals as numbered colour-coded markers.'),
  field_types: ['entity_reference'],
)]
class EntityReferenceSdgGoalsFormatter extends EntityReferenceFormatterBase {

  /**
   * {@inheritdoc}
   */
  public static function defaultSettings(): array {
    return [
      'icon_style' => 'small',
    ] + parent::defaultSettings();
  }

  /**
   * {@inheritdoc}
   */
  public function settingsForm(array $form, FormStateInterface $form_state): array {
    $elements['icon_style'] = [
      '#type' => 'select',
      '#title' => $this->t('SDG icon style'),
      '#options' => [
        'small' => $this->t('Small icons'),
        'icon' => $this->t('Icons'),
      ],
      '#default_value' => $this->getSetting('icon_style'),
    ];

    return $elements;
  }

  /**
   * {@inheritdoc}
   */
  public function settingsSummary(): array {
    return [
      $this->getSetting('icon_style') === 'icon' ? $this->t('Icons') : $this->t('Small icons'),
    ];
  }

  /**
   * Returns the FAO Design System classes for a goal marker.
   *
   * @return string[]
   *   CSS classes.
   */
  public static function iconClasses(string $style, int $number): array {
    return [$style === 'icon' ? 'sdg' : 'sdg-small', 'sdg-' . $number];
  }

  /**
   * Extracts an SDG number from a term name or variant value.
   */
  public static function goalNumber(string $name, string $variant): ?int {
    $value = $variant !== '' ? $variant : $name;
    if (preg_match('/(?:^|,\s*|Goal\s+)(1[0-7]|[1-9])(?:\.|:|,|\s|$)/i', $value, $matches) !== 1) {
      return NULL;
    }

    return (int) $matches[1];
  }

  /**
   * Sorts goal numbers numerically, placing unknown values last.
   *
   * @param array<int|null> $numbers
   *   Goal numbers to sort.
   *
   * @return array<int|null>
   *   Sorted goal numbers.
   */
  public static function sortGoalNumbers(array $numbers): array {
    usort($numbers, [self::class, 'compareGoalNumbers']);

    return $numbers;
  }

  /**
   * Compares two goal numbers, placing unknown values last.
   */
  public static function compareGoalNumbers(?int $a, ?int $b): int {
    if ($a === NULL) {
      return $b === NULL ? 0 : 1;
    }
    if ($b === NULL) {
      return -1;
    }
    return $a <=> $b;
  }

  /**
   * {@inheritdoc}
   */
  public function viewElements(FieldItemListInterface $items, $langcode): array {
    $elements = [];

    $entities = $this->getEntitiesToView($items, $langcode);
    uasort($entities, function ($a, $b): int {
      $a_variant = $a->hasField('variant') ? (string) $a->get('variant')->value : '';
      $b_variant = $b->hasField('variant') ? (string) $b->get('variant')->value : '';
      $a_number = self::goalNumber((string) $a->label(), $a_variant);
      $b_number = self::goalNumber((string) $b->label(), $b_variant);

      return self::compareGoalNumbers($a_number, $b_number);
    });

    foreach ($entities as $delta => $entity) {
      $name = (string) $entity->label();
      $variant = $entity->hasField('variant') ? (string) $entity->get('variant')->value : '';
      $number = self::goalNumber($name, $variant);

      if ($number === NULL) {
        $elements[$delta] = ['#plain_text' => $name];
      }
      else {
        $elements[$delta] = [
          '#type' => 'html_tag',
          '#tag' => 'span',
          '#value' => '',
          '#attributes' => [
            'class' => self::iconClasses((string) $this->getSetting('icon_style'), $number),
            'title' => $name,
            'aria-label' => $name,
            'role' => 'img',
          ],
        ];
      }

      $items[$delta]->_attributes = array_merge(
        (array) ($items[$delta]->_attributes ?? []),
        ['class' => ['d-inline']]
      );
    }

    return $elements;
  }

}

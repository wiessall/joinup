<?php

declare(strict_types=1);

namespace Drupal\fao_design_system\Plugin\Field\FieldFormatter;

use Drupal\Core\Field\Attribute\FieldFormatter;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\FormatterBase;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\fao_design_system\LevelBar;

/**
 * A 3px scale bar plus the referenced term name.
 *
 * The number is the term's level_no field, floated at the end of the fill.
 * The caption is the term name without a leading "8. ". No level_no means
 * the caption only.
 */
#[FieldFormatter(
  id: 'fao_level_bar',
  label: new TranslatableMarkup('Level bar'),
  description: new TranslatableMarkup('A 3px bar filled from the term level number, with the term name below.'),
  field_types: ['entity_reference'],
)]
class LevelBarFormatter extends FormatterBase {

  /**
   * {@inheritdoc}
   */
  public function viewElements(FieldItemListInterface $items, $langcode): array {
    $elements = [];
    foreach ($items as $delta => $item) {
      $entity = $item->entity;
      if ($entity === NULL || !$entity->access('view')) {
        continue;
      }
      $name = (string) $entity->label();
      $level = NULL;
      if ($entity->hasField('level_no') && !$entity->get('level_no')->isEmpty()) {
        $level = (int) $entity->get('level_no')->value;
      }
      $bar = LevelBar::from($name, $level);
      if ($bar['label'] === '' && $bar['percent'] === NULL) {
        continue;
      }
      $element = [
        '#type' => 'container',
        '#attributes' => ['class' => ['fao-level-bar']],
        '#attached' => ['library' => ['fao_design_system/level_bar']],
        '#cache' => ['tags' => $entity->getCacheTags()],
      ];
      if ($bar['percent'] !== NULL) {
        $element['meter'] = [
          '#type' => 'html_tag',
          '#tag' => 'span',
          '#attributes' => [
            'class' => ['fao-level-bar__track'],
            'role' => 'meter',
            'aria-valuemin' => '1',
            'aria-valuemax' => (string) LevelBar::SCALE,
            'aria-valuenow' => (string) $bar['value'],
            'aria-valuetext' => $bar['label'],
          ],
          'fill' => [
            '#type' => 'html_tag',
            '#tag' => 'span',
            '#attributes' => [
              'class' => ['fao-level-bar__fill'],
              'style' => 'width: ' . $bar['percent'] . '%',
            ],
            'value' => [
              '#type' => 'html_tag',
              '#tag' => 'span',
              '#attributes' => ['class' => ['fao-level-bar__value']],
              '#plain_text' => (string) $bar['value'],
            ],
          ],
        ];
      }
      $element['label'] = [
        '#type' => 'html_tag',
        '#tag' => 'span',
        '#attributes' => ['class' => ['fao-level-bar__label']],
        '#plain_text' => $bar['label'],
      ];
      $elements[$delta] = $element;
    }
    return $elements;
  }

}

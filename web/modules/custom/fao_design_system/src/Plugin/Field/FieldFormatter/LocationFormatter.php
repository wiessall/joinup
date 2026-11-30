<?php

declare(strict_types=1);

namespace Drupal\fao_design_system\Plugin\Field\FieldFormatter;

use Drupal\Core\Field\Attribute\FieldFormatter;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\FormatterBase;
use Drupal\Core\StringTranslation\TranslatableMarkup;

/**
 * Prints a string, or a referenced entity label, beside a location pin.
 */
#[FieldFormatter(
  id: 'fao_location',
  label: new TranslatableMarkup('Location'),
  description: new TranslatableMarkup('Displays the value next to a location pin.'),
  field_types: [
    'string',
    'string_long',
    'entity_reference',
  ],
)]
class LocationFormatter extends FormatterBase {

  /**
   * {@inheritdoc}
   */
  public function viewElements(FieldItemListInterface $items, $langcode): array {
    $elements = [];
    foreach ($items as $delta => $item) {
      $text = $this->itemText($item);
      if ($text === NULL) {
        continue;
      }
      $elements[$delta] = [
        '#type' => 'html_tag',
        '#tag' => 'span',
        '#attributes' => ['class' => ['date-location card-date-location location']],
        'icon' => [
          '#type' => 'html_tag',
          '#tag' => 'i',
          '#attributes' => [
            'class' => ['bi', 'bi-geo-alt-fill'],
            'aria-hidden' => 'true',
          ],
        ],
        'text' => [
          '#prefix' => ' ',
          '#plain_text' => $text,
        ],
      ];
    }
    return $elements;
  }

  /**
   * Plain text for one item, or NULL when there is nothing to show.
   */
  private function itemText(object $item): ?string {
    if ($item->getFieldDefinition()->getType() === 'entity_reference') {
      $entity = $item->entity;
      if ($entity === NULL || !$entity->access('view')) {
        return NULL;
      }
      $label = $entity->label();
      return $label === NULL || $label === '' ? NULL : (string) $label;
    }
    $value = $item->value ?? '';
    return $value === '' ? NULL : (string) $value;
  }

}

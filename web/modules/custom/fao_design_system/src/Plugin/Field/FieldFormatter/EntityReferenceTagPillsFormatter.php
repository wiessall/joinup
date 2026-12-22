<?php

declare(strict_types=1);

namespace Drupal\fao_design_system\Plugin\Field\FieldFormatter;

use Drupal\Core\Field\Attribute\FieldFormatter;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\Core\Field\Plugin\Field\FieldFormatter\EntityReferenceLabelFormatter;

/**
 * Plugin implementation of the 'tag pills' formatter.
 */
#[FieldFormatter(
  id: 'entity_reference_tag_pills',
  label: new TranslatableMarkup('Tag pills'),
  description: new TranslatableMarkup('Displays referenced entities as FAO DS tag pills.'),
  field_types: ['entity_reference'],
)]
class EntityReferenceTagPillsFormatter extends EntityReferenceLabelFormatter {

  /**
   * {@inheritdoc}
   */
  public function viewElements(FieldItemListInterface $items, $langcode): array {
    $elements = parent::viewElements($items, $langcode);

    if ($elements === []) {
      return [];
    }

    // Range runs in field preprocess, which only sees this formatter's single
    // collapsed item. Apply it here, while each reference is still its own item.
    $range = $this->getThirdPartySettings('field_formatter_range');
    if ($range !== [] && function_exists('field_formatter_range_apply_settings')) {
      field_formatter_range_apply_settings($range, $elements);
    }
    if ($elements === []) {
      return [];
    }

    // Collect all pills into a single item so the field template doesn't
    // wrap each value in its own div, and tag that item as a tags-list so
    // the FAO DS pill styles apply without an extra wrapper element.
    $pills = [];
    foreach ($elements as $element) {
      // Label formatter emits a link only when "Link label to the referenced
      // entity" is on. With it off, the value is #plain_text and the pill
      // class never landed, so FAO .tags-list .badge styles did not apply.
      if (($element['#type'] ?? '') === 'link') {
        $element['#attributes']['class'][] = 'badge fw-bold';
        $element['#attributes']['class'][] = 'text-bg-secondary';
        $pills[] = $element;
        continue;
      }
      $pills[] = [
        '#type' => 'html_tag',
        '#tag' => 'span',
        '#value' => $element['#plain_text'] ?? $element['#markup'] ?? '',
        '#attributes' => ['class' => ['badge', 'text-bg-secondary', 'fw-bold']],
      ];
    }

    // Mark the first (and only) item's wrapper as the tags-list container.
    if (isset($items[0])) {
      $items[0]->_attributes = array_merge(
        (array) ($items[0]->_attributes ?? []),
        ['class' => ['tags-list']]
      );
    }

    return [0 => $pills];
  }

}

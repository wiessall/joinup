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

    // Collect all pills into a single item so the field template doesn't
    // wrap each value in its own div, and tag that item as a tags-list so
    // the FAO DS pill styles apply without an extra wrapper element.
    $pills = [];
    foreach ($elements as $delta => $element) {
      if (isset($element['#type']) && $element['#type'] === 'link') {
        $element['#attributes']['class'][] = 'badge bg-secondary';
      }
      $pills[] = $element;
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

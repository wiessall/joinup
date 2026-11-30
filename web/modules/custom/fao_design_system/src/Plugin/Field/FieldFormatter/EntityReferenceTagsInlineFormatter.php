<?php

declare(strict_types=1);

namespace Drupal\fao_design_system\Plugin\Field\FieldFormatter;

use Drupal\Core\Field\Attribute\FieldFormatter;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\StringTranslation\TranslatableMarkup;
use Drupal\Core\Field\Plugin\Field\FieldFormatter\EntityReferenceLabelFormatter;

/**
 * Plugin implementation of the 'tags inline' formatter.
 */
#[FieldFormatter(
  id: 'entity_reference_tags_inline',
  label: new TranslatableMarkup('Tags inline'),
  description: new TranslatableMarkup('Displays referenced entities as inline links with a smaller font.'),
  field_types: ['entity_reference'],
)]
class EntityReferenceTagsInlineFormatter extends EntityReferenceLabelFormatter {

  /**
   * {@inheritdoc}
   */
  public function viewElements(FieldItemListInterface $items, $langcode): array {
    $elements = parent::viewElements($items, $langcode);

    if ($elements === []) {
      return [];
    }

    // Keep one render item per reference. The field_delimiter module adds its
    // delimiter between render items during preprocess_field().
    foreach (array_keys($elements) as $delta) {
      $items[$delta]->_attributes = array_merge(
        (array) ($items[$delta]->_attributes ?? []),
        ['class' => ['d-inline', 'small', 'tags-inline', 'text-decoration-none']]
      );
    }

    return $elements;
  }

}

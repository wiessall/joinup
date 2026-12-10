<?php

declare(strict_types=1);

namespace Drupal\fao_design_system\Plugin\Field\FieldFormatter;

use Drupal\Core\Field\Attribute\FieldFormatter;
use Drupal\Core\Field\FieldItemListInterface;
use Drupal\Core\Field\Plugin\Field\FieldFormatter\EntityReferenceEntityFormatter;
use Drupal\Core\StringTranslation\TranslatableMarkup;

/**
 * Referenced entities as one fao_design_system:accordion.
 */
#[FieldFormatter(
  id: 'fao_accordion',
  label: new TranslatableMarkup('Accordion'),
  description: new TranslatableMarkup('Displays each referenced item as an accordion section.'),
  field_types: ['entity_reference', 'entity_reference_revisions'],
)]
class AccordionFormatter extends EntityReferenceEntityFormatter {

  /**
   * {@inheritdoc}
   */
  public function viewElements(FieldItemListInterface $items, $langcode): array {
    $view_mode = $this->getSetting('view_mode');
    $sections = [];
    foreach ($this->getEntitiesToView($items, $langcode) as $delta => $entity) {
      $view_builder = $this->entityTypeManager->getViewBuilder($entity->getEntityTypeId());
      $sections[] = [
        '#type' => 'component',
        '#component' => 'fao_design_system:accordion_item',
        '#props' => [
          'title' => $entity->label(),
          'content' => $view_builder->view($entity, $view_mode, $entity->language()->getId()),
          'opened' => $delta === 0,
        ],
      ];
    }
    if ($sections === []) {
      return [];
    }
    return [
      [
        '#type' => 'component',
        '#component' => 'fao_design_system:accordion',
        '#slots' => ['content' => $sections],
      ],
    ];
  }

}

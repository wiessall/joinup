<?php

declare(strict_types=1);

namespace Drupal\atio_facets\Hook;

use Drupal\Component\Utility\Html;
use Drupal\Core\Entity\Display\EntityViewDisplayInterface;
use Drupal\Core\Entity\EntityInterface;
use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Extension\ModuleHandlerInterface;
use Drupal\Core\Hook\Attribute\Hook;
use Drupal\Core\StringTranslation\StringTranslationTrait;
use Drupal\Core\Url;
use Drupal\atio_facets\RegisterConverter;
use Drupal\taxonomy\TermInterface;

/**
 * Provides two pseudo-fields on the terms of the facet vocabularies.
 *
 * "Place in the facet" shows the facet, the path from its top-level term and
 * the narrower terms. "Also under" links the other broader terms, which the
 * register gives as notations. Both are placed in Manage display like any
 * field.
 */
final class TermDisplayHooks {

  use StringTranslationTrait;

  private const HIERARCHY = 'atio_facets_hierarchy';

  private const OTHER_BROADER = 'atio_facets_other_broader';

  /**
   * Builds the hooks with their services.
   *
   * @param \Drupal\Core\Entity\EntityTypeManagerInterface $entityTypeManager
   *   Gives the term storage.
   * @param \Drupal\Core\Extension\ModuleHandlerInterface $moduleHandler
   *   Tells whether the family browser is installed.
   */
  public function __construct(
    private readonly EntityTypeManagerInterface $entityTypeManager,
    private readonly ModuleHandlerInterface $moduleHandler,
  ) {}

  /**
   * Implements hook_entity_extra_field_info().
   */
  #[Hook('entity_extra_field_info')]
  public function entityExtraFieldInfo(): array {
    $extra = [];
    foreach (RegisterConverter::FACETS as [$vid]) {
      $extra['taxonomy_term'][$vid]['display'][self::HIERARCHY] = [
        'label' => $this->t('Place in the facet'),
        'description' => $this->t('The facet, the path from its top-level term and the narrower terms.'),
        'weight' => 0,
        'visible' => TRUE,
      ];
      $extra['taxonomy_term'][$vid]['display'][self::OTHER_BROADER] = [
        'label' => $this->t('Also under'),
        'description' => $this->t('Links to the other broader terms.'),
        'weight' => 50,
        'visible' => TRUE,
      ];
    }
    return $extra;
  }

  /**
   * Implements hook_ENTITY_TYPE_view() for taxonomy terms.
   */
  #[Hook('taxonomy_term_view')]
  public function termView(array &$build, EntityInterface $term, EntityViewDisplayInterface $display, string $view_mode): void {
    $facet = $this->facetOf($term->bundle());
    if ($facet === NULL || !$term instanceof TermInterface) {
      return;
    }
    if ($display->getComponent(self::HIERARCHY)) {
      $build[self::HIERARCHY] = $this->hierarchy($term, $facet);
    }
    if ($display->getComponent(self::OTHER_BROADER) && !$term->get('atio_other_broader')->isEmpty()) {
      $build[self::OTHER_BROADER] = $this->otherBroader($term);
    }
  }

  /**
   * The facet a vocabulary holds.
   *
   * @param string $vid
   *   Vocabulary id.
   *
   * @return string|null
   *   Name of the facet, or NULL for any other vocabulary.
   */
  private function facetOf(string $vid): ?string {
    foreach (RegisterConverter::FACETS as $facet => [$facet_vid]) {
      if ($facet_vid === $vid) {
        return $facet;
      }
    }
    return NULL;
  }

  /**
   * Render array of a term's place in its facet.
   *
   * @param \Drupal\taxonomy\TermInterface $term
   *   The term.
   * @param string $facet
   *   Name of its facet.
   *
   * @return array
   *   The facet, the full label when the term name is a shortened one, the
   *   path from the top-level term, the narrower terms and, with the family
   *   browser installed, a link to the families that use the term.
   */
  private function hierarchy(TermInterface $term, string $facet): array {
    /** @var \Drupal\taxonomy\TermStorageInterface $storage */
    $storage = $this->entityTypeManager->getStorage('taxonomy_term');
    // The term itself first, then its broader terms up to the top.
    $path = [];
    foreach (array_reverse($storage->loadAllParents($term->id())) as $ancestor) {
      $path[] = (string) $ancestor->id() === (string) $term->id()
        ? ['#plain_text' => $ancestor->label()]
        : $this->link($ancestor);
    }
    $narrower = array_map(fn(TermInterface $child): array => $this->link($child, TRUE), array_values($storage->loadChildren($term->id())));

    $build = [
      '#type' => 'container',
      '#attributes' => ['class' => ['atio-facet-place']],
      '#cache' => ['tags' => ['taxonomy_term_list:' . $term->bundle()]],
      'facet' => [
        '#type' => 'html_tag',
        '#tag' => 'p',
        '#attributes' => ['class' => ['atio-facet-name']],
        '#value' => $this->t('Facet: @facet', ['@facet' => $facet]),
      ],
    ];
    $full = (string) $term->get('atio_label_full')->value;
    if ($full !== '' && $full !== $term->label()) {
      $build['full_label'] = ['#type' => 'html_tag', '#tag' => 'p', '#value' => $full];
    }
    if (count($path) > 1) {
      $build['path'] = [
        '#theme' => 'item_list',
        '#title' => $this->t('Broader terms'),
        '#items' => $path,
        '#attributes' => ['class' => ['atio-facet-path']],
      ];
    }
    if ($narrower) {
      $build['narrower'] = [
        '#theme' => 'item_list',
        '#title' => $this->t('Narrower terms (@count)', ['@count' => count($narrower)]),
        '#items' => $narrower,
        '#attributes' => ['class' => ['atio-facet-narrower']],
      ];
    }
    // The registry browser, filtered by this term. A retired term heads no
    // family, so there is nothing to show for it.
    if ($this->moduleHandler->moduleExists('atio_family_browser') && !$term->get('atio_retired')->value) {
      $build['families'] = [
        '#type' => 'link',
        '#title' => $this->t('Innovation families that use this term'),
        '#url' => Url::fromRoute('atio_family_browser.browser', [], [
          'fragment' => 'view=list&term=' . rawurlencode((string) $term->get('atio_notation')->value),
        ]),
        '#prefix' => '<p class="atio-facet-families">',
        '#suffix' => '</p>',
      ];
    }
    return $build;
  }

  /**
   * Render array of the links to a term's other broader terms.
   *
   * @param \Drupal\taxonomy\TermInterface $term
   *   The term.
   *
   * @return array
   *   A list of links; a notation without a term is shown as text.
   */
  private function otherBroader(TermInterface $term): array {
    $notations = array_column($term->get('atio_other_broader')->getValue(), 'value');
    $storage = $this->entityTypeManager->getStorage('taxonomy_term');
    $found = [];
    foreach ($storage->loadByProperties(['vid' => $term->bundle(), 'atio_notation' => $notations]) as $other) {
      $found[(string) $other->get('atio_notation')->value] = $other;
    }
    $items = [];
    foreach ($notations as $notation) {
      $items[] = isset($found[$notation]) ? $this->link($found[$notation], TRUE) : ['#plain_text' => $notation];
    }
    return [
      '#theme' => 'item_list',
      '#title' => $this->t('Also under'),
      '#items' => $items,
      '#attributes' => ['class' => ['atio-facet-other-broader']],
      '#cache' => ['tags' => ['taxonomy_term_list:' . $term->bundle()]],
    ];
  }

  /**
   * Render array of a link to a term.
   *
   * @param \Drupal\taxonomy\TermInterface $term
   *   The term to link.
   * @param bool $with_notation
   *   Put the notation after the label.
   *
   * @return array
   *   The link, followed by the notation and "retired" for a retired term.
   */
  private function link(TermInterface $term, bool $with_notation = FALSE): array {
    $suffix = $with_notation ? ' (' . $term->get('atio_notation')->value . ')' : '';
    if ($term->get('atio_retired')->value) {
      $suffix .= ' ' . $this->t('retired');
    }
    $link = $term->toLink()->toRenderable();
    $link['#suffix'] = Html::escape($suffix);
    return $link;
  }

}

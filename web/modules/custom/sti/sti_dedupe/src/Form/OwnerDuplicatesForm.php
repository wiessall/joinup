<?php

declare(strict_types=1);

namespace Drupal\sti_dedupe\Form;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Form\FormBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Link;
use Drupal\Core\Url;
use Drupal\node\NodeInterface;
use Drupal\sti_dedupe\OwnerDuplicateFinder;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Owners that are probably the same organisation: review one pair, or mark many as different at once.
 *
 * Merging stays one pair at a time: it cannot be undone and the curator picks which owner remains.
 */
final class OwnerDuplicatesForm extends FormBase {

  public function __construct(
    private readonly EntityTypeManagerInterface $entityTypeManager,
    private readonly OwnerDuplicateFinder $finder,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): static {
    return new static(
      $container->get('entity_type.manager'),
      $container->get('sti_dedupe.owner_finder'),
    );
  }

  /**
   * {@inheritdoc}
   */
  public function getFormId(): string {
    return 'sti_dedupe_owner_duplicates_form';
  }

  /**
   * {@inheritdoc}
   */
  public function buildForm(array $form, FormStateInterface $form_state): array {
    $pairs = $this->finder->pairs();
    $ids = [];
    foreach ($pairs as $pair) {
      $ids[] = $pair[0];
      $ids[] = $pair[1];
    }
    $owners = $this->entityTypeManager->getStorage('node')->loadMultiple(array_unique($ids));
    $cell = static fn(?NodeInterface $owner): array => ['data' => $owner ? ['#markup' => $owner->toLink()->toString() . ($owner->isPublished() ? '' : ' <em>(unpublished)</em>')] : []];

    $options = [];
    foreach ($pairs as $pair) {
      $options["$pair[0]:$pair[1]"] = [
        'a' => $cell($owners[$pair[0]] ?? NULL),
        'b' => $cell($owners[$pair[1]] ?? NULL),
        'shared' => implode('; ', $pair['reasons']),
        'review' => ['data' => Link::fromTextAndUrl($this->t('Review'), Url::fromRoute('sti_dedupe.owner_merge', ['a' => $pair[0], 'b' => $pair[1]]))->toRenderable()],
      ];
    }
    $form['pairs'] = [
      '#type' => 'tableselect',
      '#caption' => $this->t('Owners sharing a name or an acronym, in the same country or where one has none. A shared website is shown but is not enough by itself.'),
      '#header' => ['a' => $this->t('Owner'), 'b' => $this->t('Owner'), 'shared' => $this->t('Shared'), 'review' => ''],
      '#options' => $options,
      '#empty' => $this->t('No likely duplicates.'),
    ];
    $form['actions'] = ['#type' => 'actions'];
    $form['actions']['different'] = ['#type' => 'submit', '#value' => $this->t('Mark selected as different organisations')];
    $form['#cache']['max-age'] = 0;
    return $form;
  }

  /**
   * {@inheritdoc}
   */
  public function submitForm(array &$form, FormStateInterface $form_state): void {
    $selected = array_keys(array_filter($form_state->getValue('pairs')));
    foreach ($selected as $key) {
      [$a, $b] = array_map('intval', explode(':', (string) $key));
      $this->finder->dismiss($a, $b);
    }
    $this->messenger()->addStatus($this->formatPlural(count($selected), 'One pair marked as different.', '@count pairs marked as different.'));
  }

}

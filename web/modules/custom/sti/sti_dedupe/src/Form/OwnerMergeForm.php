<?php

declare(strict_types=1);

namespace Drupal\sti_dedupe\Form;

use Drupal\Core\Entity\EntityTypeManagerInterface;
use Drupal\Core\Field\EntityReferenceFieldItemListInterface;
use Drupal\Core\Form\FormBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\node\NodeInterface;
use Drupal\sti_dedupe\ContentModel;
use Drupal\sti_dedupe\OwnerDuplicateFinder;
use Drupal\sti_dedupe\OwnerMerger;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Two owners side by side: merge one into the other, or mark them as different.
 */
final class OwnerMergeForm extends FormBase {

  public function __construct(
    private readonly EntityTypeManagerInterface $entityTypeManager,
    private readonly OwnerMerger $merger,
    private readonly OwnerDuplicateFinder $finder,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): static {
    return new static(
      $container->get('entity_type.manager'),
      $container->get('sti_dedupe.owner_merger'),
      $container->get('sti_dedupe.owner_finder'),
    );
  }

  /**
   * {@inheritdoc}
   */
  public function getFormId(): string {
    return 'sti_dedupe_owner_merge_form';
  }

  /**
   * {@inheritdoc}
   */
  public function buildForm(array $form, FormStateInterface $form_state, ?NodeInterface $a = NULL, ?NodeInterface $b = NULL): array {
    if (!$a || !$b || $a->id() === $b->id()) {
      return ['#markup' => $this->t('Two different owners are needed.')];
    }
    $form_state->set('owners', [(int) $a->id(), (int) $b->id()]);
    $references = $this->referenceCounts([(int) $a->id(), (int) $b->id()]);

    $rows = [];
    $labels = ['title' => $this->t('Name')] + array_combine(ContentModel::OWNER_FIELDS, ContentModel::OWNER_FIELDS);
    foreach ($labels as $name => $label) {
      if ($name !== 'title' && !$a->hasField($name)) {
        continue;
      }
      $rows[] = [
        $name === 'title' ? $label : $a->get($name)->getFieldDefinition()->getLabel(),
        $this->display($a, $name),
        $this->display($b, $name),
      ];
    }
    $rows[] = [$this->t('Published'), $a->isPublished() ? $this->t('yes') : $this->t('no'), $b->isPublished() ? $this->t('yes') : $this->t('no')];
    $rows[] = [$this->t('Referenced by'), $references[$a->id()], $references[$b->id()]];
    $form['compare'] = [
      '#type' => 'table',
      '#header' => ['', $a->toLink()->toString(), $b->toLink()->toString()],
      '#rows' => $rows,
    ];

    // Suggest keeping the published one, else the older one.
    $default = $a->isPublished() !== $b->isPublished() ? ($a->isPublished() ? $a : $b) : ($a->id() < $b->id() ? $a : $b);
    $form['survivor'] = [
      '#type' => 'radios',
      '#title' => $this->t('Owner that remains'),
      '#description' => $this->t('The other one is deleted. Its references move to the remaining owner, which also takes its fields where its own are empty and keeps its name for later imports. This cannot be undone.'),
      '#options' => [$a->id() => $a->label(), $b->id() => $b->label()],
      '#default_value' => $default->id(),
      '#required' => TRUE,
    ];
    $form['actions'] = ['#type' => 'actions'];
    $form['actions']['merge'] = ['#type' => 'submit', '#value' => $this->t('Merge'), '#button_type' => 'primary'];
    $form['actions']['different'] = [
      '#type' => 'submit',
      '#value' => $this->t('Not the same organisation'),
      '#submit' => ['::dismiss'],
      '#limit_validation_errors' => [],
    ];
    return $form;
  }

  /**
   * {@inheritdoc}
   */
  public function submitForm(array &$form, FormStateInterface $form_state): void {
    $survivor = (int) $form_state->getValue('survivor');
    $loser = (int) current(array_diff($form_state->get('owners'), [$survivor]));
    try {
      $moved = $this->merger->merge($survivor, $loser);
      $this->messenger()->addStatus($this->t('Merged. @count references moved.', ['@count' => $moved]));
      $form_state->setRedirect('sti_dedupe.owner_duplicates');
    }
    catch (\InvalidArgumentException $e) {
      $this->messenger()->addError($e->getMessage());
    }
  }

  /**
   * Remembers the pair as two different organisations.
   */
  public function dismiss(array &$form, FormStateInterface $form_state): void {
    [$a, $b] = $form_state->get('owners');
    $this->finder->dismiss($a, $b);
    $this->messenger()->addStatus($this->t('Marked as different; the pair will not be suggested again.'));
    $form_state->setRedirect('sti_dedupe.owner_duplicates');
  }

  /**
   * A field's value as plain text for the comparison table.
   */
  private function display(NodeInterface $owner, string $name): string {
    if ($name === 'title') {
      return (string) $owner->label();
    }
    $field = $owner->get($name);
    $values = [];
    if ($field instanceof EntityReferenceFieldItemListInterface) {
      foreach ($field->referencedEntities() as $entity) {
        $values[] = $entity->label();
      }
    }
    else {
      foreach ($field->getValue() as $item) {
        $values[] = strip_tags((string) ($item['uri'] ?? $item['value'] ?? ''));
      }
    }
    return mb_strimwidth(implode('; ', array_filter($values)), 0, 200, '…');
  }

  /**
   * How many entities reference each owner.
   *
   * @return array<int, int>
   *   Counts keyed by owner id.
   */
  private function referenceCounts(array $ownerIds): array {
    $counts = array_fill_keys($ownerIds, 0);
    foreach ($this->merger->referenceFields() as $entityType => $names) {
      foreach ($ownerIds as $id) {
        $query = $this->entityTypeManager->getStorage($entityType)->getQuery()->accessCheck(FALSE);
        $any = $query->orConditionGroup();
        foreach ($names as $name) {
          $any->condition("$name.target_id", $id);
        }
        $counts[$id] += (int) $query->condition($any)->count()->execute();
      }
    }
    return $counts;
  }

}

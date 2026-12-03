<?php

declare(strict_types=1);

namespace Drupal\sti_dedupe\Controller;

use Drupal\Core\Controller\ControllerBase;
use Drupal\Core\Link;
use Drupal\Core\Url;
use Drupal\node\NodeInterface;
use Drupal\sti_dedupe\OwnerDuplicateFinder;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Lists owners that are probably the same organisation.
 */
final class OwnerDuplicatesController extends ControllerBase {

  public function __construct(private readonly OwnerDuplicateFinder $finder) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): static {
    return new static($container->get('sti_dedupe.owner_finder'));
  }

  /**
   * The list of likely duplicate pairs.
   */
  public function list(): array {
    $pairs = $this->finder->pairs();
    $ids = [];
    foreach ($pairs as $pair) {
      $ids[] = $pair[0];
      $ids[] = $pair[1];
    }
    $owners = $this->entityTypeManager()->getStorage('node')->loadMultiple(array_unique($ids));
    $cell = static fn(?NodeInterface $owner): array => $owner ? [
      'data' => [
        '#markup' => $owner->toLink()->toString() . ($owner->isPublished() ? '' : ' <em>(unpublished)</em>'),
      ],
    ] : [];

    $rows = [];
    foreach ($pairs as $pair) {
      $rows[] = [
        $cell($owners[$pair[0]] ?? NULL),
        $cell($owners[$pair[1]] ?? NULL),
        implode('; ', $pair['reasons']),
        Link::fromTextAndUrl($this->t('Review'), Url::fromRoute('sti_dedupe.owner_merge', ['a' => $pair[0], 'b' => $pair[1]])),
      ];
    }
    return [
      '#type' => 'table',
      '#caption' => $this->t('Owners sharing a name, an acronym or a website. Shared names and acronyms in different countries are left out.'),
      '#header' => [$this->t('Owner'), $this->t('Owner'), $this->t('Shared'), ''],
      '#rows' => $rows,
      '#empty' => $this->t('No likely duplicates.'),
      '#cache' => ['max-age' => 0],
    ];
  }

}

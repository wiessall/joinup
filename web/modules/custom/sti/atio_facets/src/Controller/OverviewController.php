<?php

declare(strict_types=1);

namespace Drupal\atio_facets\Controller;

use Drupal\Core\Controller\ControllerBase;
use Drupal\atio_facets\RegisterConverter;
use Drupal\atio_facets\ReleaseStore;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * Read-only overview of the six facet vocabularies.
 *
 * A first page to see what is in the portal: the release and, per facet, the
 * number of terms and its top-level terms. It is a placeholder for the
 * taxonomy dashboard, which will replace it.
 */
final class OverviewController extends ControllerBase {

  /**
   * Builds the controller with its services.
   *
   * @param \Drupal\atio_facets\ReleaseStore $store
   *   Knows the current release.
   */
  public function __construct(private readonly ReleaseStore $store) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): static {
    return new static($container->get('atio_facets.release_store'));
  }

  /**
   * The overview page.
   *
   * @return array
   *   Render array: the release and one table row per facet.
   */
  public function overview(): array {
    $storage = $this->entityTypeManager()->getStorage('taxonomy_term');
    $rows = [];
    foreach (RegisterConverter::FACETS as $facet => [$vid]) {
      $count = static fn(bool $retired): int => (int) $storage->getQuery()
        ->accessCheck(FALSE)
        ->condition('vid', $vid)
        ->condition('atio_retired', (int) $retired)
        ->count()
        ->execute();
      $top = [];
      $ids = $storage->getQuery()
        ->accessCheck(TRUE)
        ->condition('vid', $vid)
        ->condition('atio_retired', 0)
        ->condition('parent', 0)
        ->sort('weight')
        ->execute();
      foreach ($storage->loadMultiple($ids) as $term) {
        $top[] = $term->label();
      }
      $rows[] = [$facet, $count(FALSE), $count(TRUE), implode(', ', $top)];
    }
    $current = $this->store->current();
    return [
      'release' => [
        '#markup' => '<p>' . ($current
          ? $this->t('Release @release of ATIO’s vocabulary register.', ['@release' => $current['release']])
          : $this->t('No release has been imported yet.')) . '</p>',
      ],
      'facets' => [
        '#type' => 'table',
        '#header' => [
          $this->t('Facet'),
          $this->t('Active terms'),
          $this->t('Retired terms'),
          $this->t('Top-level terms'),
        ],
        '#rows' => $rows,
      ],
      '#cache' => ['tags' => ['taxonomy_term_list'], 'contexts' => ['user.permissions']],
    ];
  }

}

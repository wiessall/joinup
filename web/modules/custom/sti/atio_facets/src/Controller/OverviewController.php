<?php

declare(strict_types=1);

namespace Drupal\atio_facets\Controller;

use Drupal\Core\Controller\ControllerBase;
use Drupal\Core\Url;
use Drupal\atio_facets\RegisterConverter;
use Drupal\atio_facets\ReleaseStore;
use Symfony\Component\DependencyInjection\ContainerInterface;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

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

  /**
   * Leads from a notation to the page of its term.
   *
   * @param string $notation
   *   Notation of a facet term, for example "M1.4".
   *
   * @return \Symfony\Component\HttpFoundation\RedirectResponse
   *   Redirect to the term page. Not permanent: the term id belongs to this
   *   installation, the notation is the stable address.
   *
   * @throws \Symfony\Component\HttpKernel\Exception\NotFoundHttpException
   *   When no facet term has the notation.
   */
  public function termByNotation(string $notation): RedirectResponse {
    $vids = array_map(static fn(array $facet): string => $facet[0], array_values(RegisterConverter::FACETS));
    $ids = $this->entityTypeManager()->getStorage('taxonomy_term')->getQuery()
      ->accessCheck(TRUE)
      ->condition('vid', $vids, 'IN')
      ->condition('atio_notation', $notation)
      ->range(0, 1)
      ->execute();
    if (!$ids) {
      throw new NotFoundHttpException();
    }
    return new RedirectResponse(Url::fromRoute('entity.taxonomy_term.canonical', ['taxonomy_term' => reset($ids)])->toString());
  }

}

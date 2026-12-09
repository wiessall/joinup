<?php

declare(strict_types=1);

namespace Drupal\atio_facets\Controller;

use Drupal\Core\Controller\ControllerBase;
use Drupal\Core\Url;
use Drupal\atio_facets\RegisterConverter;
use Symfony\Component\HttpFoundation\RedirectResponse;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Leads from the notation of a facet term to its page.
 */
final class TermController extends ControllerBase {

  /**
   * Redirects to the page of the term with a notation.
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
  public function byNotation(string $notation): RedirectResponse {
    $ids = $this->entityTypeManager()->getStorage('taxonomy_term')->getQuery()
      ->accessCheck(TRUE)
      ->condition('vid', array_column(RegisterConverter::FACETS, 0), 'IN')
      ->condition('atio_notation', $notation)
      ->range(0, 1)
      ->execute();
    if (!$ids) {
      throw new NotFoundHttpException();
    }
    return new RedirectResponse(Url::fromRoute('entity.taxonomy_term.canonical', ['taxonomy_term' => reset($ids)])->toString());
  }

}

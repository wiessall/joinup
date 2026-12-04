<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser\Controller;

use Drupal\Core\Controller\ControllerBase;
use Drupal\Core\Url;
use Drupal\atio_family_browser\ReleaseManager;
use Symfony\Component\DependencyInjection\ContainerInterface;

/**
 * The family browser page.
 */
class BrowserController extends ControllerBase {

  /**
   * Constructs the controller.
   */
  public function __construct(protected ReleaseManager $releases) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container) {
    return new static($container->get('atio_family_browser.release_manager'));
  }

  /**
   * Renders the browser for the published release.
   *
   * The page itself is only the host element and a template; the browser
   * fetches the data files of the release and draws itself (js/browser.js).
   *
   * @return array
   *   Render array.
   */
  public function page(): array {
    $release = $this->releases->active();
    $module_path = $this->moduleHandler()->getModule('atio_family_browser')->getPath();
    $settings = [
      'cssUrl' => base_path() . $module_path . '/css/browser.css',
      'dataUrl' => $release ? $this->releases->dataUrl($release['id']) : '',
      'release' => $release ? ['label' => $release['label'], 'date' => $release['date']] : NULL,
    ];
    // With the facet vocabularies in the portal, a term in the browser links
    // to its term page; NOTATION is replaced in the page.
    if ($this->moduleHandler()->moduleExists('atio_facets')) {
      $settings['termUrl'] = Url::fromRoute('atio_facets.term_by_notation', ['notation' => 'NOTATION'])->toString();
    }
    return [
      '#theme' => 'atio_family_browser',
      '#release' => $settings['release'],
      '#attached' => [
        'library' => ['atio_family_browser/browser'],
        'drupalSettings' => ['atioFamilyBrowser' => $settings],
      ],
      '#cache' => ['tags' => [ReleaseManager::CACHE_TAG]],
    ];
  }

}

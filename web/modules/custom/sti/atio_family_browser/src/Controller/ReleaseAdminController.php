<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser\Controller;

use Drupal\Core\Controller\ControllerBase;
use Drupal\Core\Datetime\DateFormatterInterface;
use Drupal\Core\Url;
use Drupal\atio_family_browser\ReleaseManager;
use Symfony\Component\DependencyInjection\ContainerInterface;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;

/**
 * Release page of the family browser and the upload API behind it.
 *
 * The CSV files of a release are converted and checked in the curator's
 * browser (js/release-converter.js, js/release-admin.js). The API below stores
 * the five resulting data files; publishing is a separate, confirmed step.
 */
class ReleaseAdminController extends ControllerBase {

  /**
   * Constructs the controller.
   */
  public function __construct(
    protected ReleaseManager $releases,
    protected DateFormatterInterface $dateFormatter,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container) {
    return new static(
      $container->get('atio_family_browser.release_manager'),
      $container->get('date.formatter'),
    );
  }

  /**
   * Lists the releases and shows the upload form.
   *
   * @return array
   *   Render array.
   */
  public function overview(): array {
    $active_id = $this->releases->activeId();
    $rows = [];
    foreach ($this->releases->all() as $id => $release) {
      $account = $this->entityTypeManager()->getStorage('user')->load($release['uid'] ?? 0);
      if ($id === $active_id) {
        $status = $this->t('Published');
      }
      elseif (empty($release['complete'])) {
        $status = $this->t('Upload not finished');
      }
      else {
        $status = $this->t('Uploaded, not published');
      }
      $operations = [];
      if ($id !== $active_id && !empty($release['complete'])) {
        $operations['publish'] = [
          'title' => $this->t('Publish'),
          'url' => Url::fromRoute('atio_family_browser.release_activate', ['release' => $id]),
        ];
      }
      if ($id !== $active_id) {
        $operations['delete'] = [
          'title' => $this->t('Delete'),
          'url' => Url::fromRoute('atio_family_browser.release_delete', ['release' => $id]),
        ];
      }
      $rows[] = [
        $release['label'] !== '' ? $release['label'] : $this->t('(no number)'),
        $release['date'],
        number_format($release['stats']['families'] ?? 0),
        number_format($release['stats']['terms'] ?? 0),
        number_format($release['stats']['records'] ?? 0),
        $this->dateFormatter->format($release['uploaded'] ?? 0, 'short'),
        $account ? $account->getDisplayName() : '',
        $status,
        ['data' => ['#type' => 'operations', '#links' => $operations]],
      ];
    }
    $active = $this->releases->active();
    return [
      'intro' => [
        '#markup' => '<p>' . $this->t('The family browser at <a href=":url">/collection/atio/families</a> shows one release of the registry at a time. Upload the CSV files of a new release below, check the summary, then publish it. Earlier releases stay here, so a published release can be taken back by publishing the previous one again.', [':url' => Url::fromRoute('atio_family_browser.browser')->toString()]) . '</p>',
      ],
      'table' => [
        '#type' => 'table',
        '#header' => [
          $this->t('Release'),
          $this->t('Release date'),
          $this->t('Families'),
          $this->t('Facet terms'),
          $this->t('Innovations'),
          $this->t('Uploaded'),
          $this->t('By'),
          $this->t('Status'),
          $this->t('Operations'),
        ],
        '#rows' => $rows,
        '#empty' => $this->t('No release has been uploaded yet.'),
      ],
      'upload' => [
        '#theme' => 'atio_family_browser_release_upload',
        '#active' => $active ? ['label' => $active['label'], 'date' => $active['date']] : NULL,
      ],
      '#attached' => [
        'library' => ['atio_family_browser/release_admin'],
        'drupalSettings' => [
          'atioFamilyBrowserAdmin' => [
            'beginUrl' => Url::fromRoute('atio_family_browser.api_begin')->toString(),
            'fileUrl' => Url::fromRoute('atio_family_browser.api_file', ['release' => 'RELEASE', 'name' => 'name'])->toString(),
            'finishUrl' => Url::fromRoute('atio_family_browser.api_finish', ['release' => 'RELEASE'])->toString(),
            'registerUrl' => Url::fromRoute('atio_family_browser.api_register', ['release' => 'RELEASE'])->toString(),
            'publishUrl' => Url::fromRoute('atio_family_browser.release_activate', ['release' => 'RELEASE'])->toString(),
            'tokenUrl' => Url::fromRoute('system.csrftoken')->toString(),
            'activeDataUrl' => $active ? $this->releases->dataUrl($active['id']) : '',
          ],
        ],
      ],
      '#cache' => ['max-age' => 0],
    ];
  }

  /**
   * API: starts a release upload.
   *
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   JSON body: label, date, note, stats.
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   {"id": "..."} or {"error": "..."}.
   */
  public function apiBegin(Request $request): JsonResponse {
    $body = json_decode($request->getContent(), TRUE);
    if (!is_array($body)) {
      return new JsonResponse(['error' => 'Invalid request.'], 400);
    }
    try {
      $id = $this->releases->begin(
        (string) ($body['label'] ?? ''),
        (string) ($body['date'] ?? ''),
        (string) ($body['note'] ?? ''),
        is_array($body['stats'] ?? NULL) ? $body['stats'] : [],
      );
    }
    catch (\Throwable $e) {
      return new JsonResponse(['error' => $e->getMessage()], 500);
    }
    return new JsonResponse(['id' => $id]);
  }

  /**
   * API: stores one data file of a release that is being uploaded.
   *
   * The body is the JSON text, gzip-compressed when the request carries the
   * header "X-Atio-Encoding: gzip" (the families file is about 10 MB plain,
   * under 1 MB compressed, which keeps it below common request size limits).
   *
   * @param string $release
   *   Release id.
   * @param string $name
   *   Data file name without extension.
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   The request.
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   {"stored": bytes} or {"error": "..."}.
   */
  public function apiFile(string $release, string $name, Request $request): JsonResponse {
    $content = $request->getContent();
    if ($request->headers->get('X-Atio-Encoding') === 'gzip') {
      $content = function_exists('gzdecode') ? @gzdecode($content, ReleaseManager::MAX_FILE_BYTES) : FALSE;
      if ($content === FALSE) {
        return new JsonResponse(['error' => 'The compressed data file could not be read.'], 400);
      }
    }
    try {
      $this->releases->storeFile($release, $name, (string) $content);
    }
    catch (\InvalidArgumentException $e) {
      return new JsonResponse(['error' => $e->getMessage()], 400);
    }
    catch (\Throwable $e) {
      return new JsonResponse(['error' => 'The data file could not be stored.'], 500);
    }
    return new JsonResponse(['stored' => strlen((string) $content)]);
  }

  /**
   * API: stores the vocabulary register of a release that is being uploaded.
   *
   * @param string $release
   *   Release id.
   * @param \Symfony\Component\HttpFoundation\Request $request
   *   The register (CSV) as body; gzip when X-Atio-Encoding says so.
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   {"stored": bytes} or {"error": "..."}.
   */
  public function apiRegister(string $release, Request $request): JsonResponse {
    $content = $request->getContent();
    if ($request->headers->get('X-Atio-Encoding') === 'gzip') {
      $content = function_exists('gzdecode') ? @gzdecode($content, ReleaseManager::MAX_FILE_BYTES) : FALSE;
      if ($content === FALSE) {
        return new JsonResponse(['error' => 'The compressed register could not be read.'], 400);
      }
    }
    try {
      $this->releases->storeRegister($release, (string) $content);
    }
    catch (\InvalidArgumentException $e) {
      return new JsonResponse(['error' => $e->getMessage()], 400);
    }
    catch (\Throwable $e) {
      return new JsonResponse(['error' => 'The register could not be stored.'], 500);
    }
    return new JsonResponse(['stored' => strlen((string) $content)]);
  }

  /**
   * API: closes a release upload.
   *
   * @param string $release
   *   Release id.
   *
   * @return \Symfony\Component\HttpFoundation\JsonResponse
   *   {"complete": true} or {"error": "..."}.
   */
  public function apiFinish(string $release): JsonResponse {
    try {
      $this->releases->finish($release);
    }
    catch (\InvalidArgumentException $e) {
      return new JsonResponse(['error' => $e->getMessage()], 400);
    }
    return new JsonResponse(['complete' => TRUE]);
  }

}

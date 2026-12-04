<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser;

use Drupal\Component\Datetime\TimeInterface;
use Drupal\Core\Cache\CacheTagsInvalidatorInterface;
use Drupal\Core\File\FileSystemInterface;
use Drupal\Core\File\FileUrlGeneratorInterface;
use Drupal\Core\Session\AccountProxyInterface;
use Drupal\Core\State\StateInterface;

/**
 * Stores the releases of the family browser and knows which one is published.
 *
 * A release is a folder with five JSON data files (families, taxonomies,
 * members, records, meta) under public://atio_family_browser/<id>. The list of
 * releases and the id of the published one are kept in State: they are content
 * that differs per environment, not configuration to be deployed.
 *
 * A release is a unit. Files are written only while it is being uploaded; once
 * finished it is never changed, only published, replaced by another one, or
 * deleted.
 */
class ReleaseManager {

  /**
   * Folder that holds one sub-folder per release.
   */
  const BASE_URI = 'public://atio_family_browser';

  /**
   * Data files of a release, without extension.
   */
  const FILES = ['families', 'taxonomies', 'members', 'records', 'meta'];

  /**
   * Cache tag of everything that depends on the published release.
   */
  const CACHE_TAG = 'atio_family_browser:release';

  /**
   * Largest accepted data file after decompression, in bytes.
   */
  const MAX_FILE_BYTES = 67108864;

  /**
   * State key of the release list.
   */
  const STATE_RELEASES = 'atio_family_browser.releases';

  /**
   * State key of the published release id.
   */
  const STATE_ACTIVE = 'atio_family_browser.active';

  /**
   * Constructs the manager.
   */
  public function __construct(
    protected StateInterface $state,
    protected FileSystemInterface $fileSystem,
    protected FileUrlGeneratorInterface $fileUrlGenerator,
    protected TimeInterface $time,
    protected AccountProxyInterface $currentUser,
    protected CacheTagsInvalidatorInterface $cacheTagsInvalidator,
  ) {}

  /**
   * All releases, newest upload first.
   *
   * @return array[]
   *   Release records keyed by id: id, label, date, note, stats, uploaded,
   *   uid, complete, files.
   */
  public function all(): array {
    $releases = $this->state->get(self::STATE_RELEASES, []);
    uasort($releases, fn(array $a, array $b) => ($b['uploaded'] ?? 0) <=> ($a['uploaded'] ?? 0));
    return $releases;
  }

  /**
   * One release record.
   *
   * @param string $id
   *   Release id.
   *
   * @return array|null
   *   The record, or NULL when there is no such release.
   */
  public function get(string $id): ?array {
    return $this->state->get(self::STATE_RELEASES, [])[$id] ?? NULL;
  }

  /**
   * Id of the published release.
   *
   * @return string|null
   *   The id, or NULL when nothing is published.
   */
  public function activeId(): ?string {
    $id = $this->state->get(self::STATE_ACTIVE);
    return ($id && $this->get($id)) ? $id : NULL;
  }

  /**
   * The published release record.
   *
   * @return array|null
   *   The record, or NULL when nothing is published.
   */
  public function active(): ?array {
    $id = $this->activeId();
    return $id ? $this->get($id) : NULL;
  }

  /**
   * Public URL of the folder of a release, without trailing slash.
   *
   * @param string $id
   *   Release id.
   *
   * @return string
   *   Root-relative URL.
   */
  public function dataUrl(string $id): string {
    return rtrim($this->fileUrlGenerator->generateString(self::BASE_URI . '/' . $id), '/');
  }

  /**
   * Starts the upload of a release.
   *
   * @param string $label
   *   Release number as the curators name it, e.g. "1.1".
   * @param string $date
   *   Release date, YYYY-MM-DD, or an empty string.
   * @param string $note
   *   Free note of the person uploading.
   * @param array $stats
   *   Counts reported by the converter (families, records, terms per facet).
   *
   * @return string
   *   Id of the new, still incomplete release.
   */
  public function begin(string $label, string $date, string $note, array $stats): string {
    $id = gmdate('Ymd-His', $this->time->getRequestTime()) . '-' . bin2hex(random_bytes(3));
    $dir = self::BASE_URI . '/' . $id;
    if (!$this->fileSystem->prepareDirectory($dir, FileSystemInterface::CREATE_DIRECTORY | FileSystemInterface::MODIFY_PERMISSIONS)) {
      throw new \RuntimeException('The folder for the release could not be created.');
    }
    $releases = $this->state->get(self::STATE_RELEASES, []);
    $releases[$id] = [
      'id' => $id,
      'label' => mb_substr(trim($label), 0, 60),
      'date' => preg_match('/^\d{4}-\d{2}-\d{2}$/', $date) ? $date : '',
      'note' => mb_substr(trim($note), 0, 500),
      'stats' => $this->cleanStats($stats),
      'uploaded' => $this->time->getRequestTime(),
      'uid' => (int) $this->currentUser->id(),
      'complete' => FALSE,
      'files' => [],
    ];
    $this->state->set(self::STATE_RELEASES, $releases);
    return $id;
  }

  /**
   * Stores one data file of a release that is being uploaded.
   *
   * @param string $id
   *   Release id.
   * @param string $name
   *   One of self::FILES.
   * @param string $json
   *   The file content, JSON text.
   *
   * @throws \InvalidArgumentException
   *   When the release, the name or the content is not acceptable.
   */
  public function storeFile(string $id, string $name, string $json): void {
    $release = $this->get($id);
    if (!$release || !empty($release['complete'])) {
      throw new \InvalidArgumentException('This release is not open for upload.');
    }
    if (!in_array($name, self::FILES, TRUE)) {
      throw new \InvalidArgumentException('Unknown data file.');
    }
    if ($json === '' || strlen($json) > self::MAX_FILE_BYTES) {
      throw new \InvalidArgumentException('The data file is empty or too large.');
    }
    if (!$this->isJson($json)) {
      throw new \InvalidArgumentException('The data file is not valid JSON.');
    }
    $expected_first = $name === 'families' ? '[' : '{';
    if (ltrim($json)[0] !== $expected_first) {
      throw new \InvalidArgumentException('The data file does not have the expected structure.');
    }
    $this->write(self::BASE_URI . '/' . $id . '/' . $name . '.json', $json);
    $releases = $this->state->get(self::STATE_RELEASES, []);
    $releases[$id]['files'][$name] = strlen($json);
    $this->state->set(self::STATE_RELEASES, $releases);
  }

  /**
   * Name of the vocabulary register kept with a release.
   */
  const REGISTER_FILE = 'vocabulary_register.csv';

  /**
   * Stores the vocabulary register (CSV) of a release that is being uploaded.
   *
   * The register is not shown by the browser. It is kept so that publishing
   * the release can also update the facet vocabularies of the portal.
   *
   * @param string $id
   *   Release id.
   * @param string $csv
   *   The register as uploaded.
   *
   * @throws \InvalidArgumentException
   *   When the release is not open or the content is not acceptable.
   */
  public function storeRegister(string $id, string $csv): void {
    $release = $this->get($id);
    if (!$release || !empty($release['complete'])) {
      throw new \InvalidArgumentException('This release is not open for upload.');
    }
    if ($csv === '' || strlen($csv) > self::MAX_FILE_BYTES) {
      throw new \InvalidArgumentException('The vocabulary register is empty or too large.');
    }
    $this->write(self::BASE_URI . '/' . $id . '/' . self::REGISTER_FILE, $csv);
    $releases = $this->state->get(self::STATE_RELEASES, []);
    $releases[$id]['register'] = strlen($csv);
    $this->state->set(self::STATE_RELEASES, $releases);
  }

  /**
   * Where the vocabulary register of a release is kept.
   *
   * @param string $id
   *   Release id.
   *
   * @return string|null
   *   URI of the register, or NULL when the release was uploaded without it.
   */
  public function registerPath(string $id): ?string {
    $path = self::BASE_URI . '/' . $id . '/' . self::REGISTER_FILE;
    return is_file($path) ? $path : NULL;
  }

  /**
   * Writes a file of a release.
   *
   * Written directly: FileSystem::saveData() goes through the temporary
   * folder, which is not configured on every installation.
   *
   * @param string $uri
   *   Target URI inside the release folder.
   * @param string $content
   *   The content.
   *
   * @throws \RuntimeException
   *   When the file cannot be written.
   */
  protected function write(string $uri, string $content): void {
    if (file_put_contents($uri, $content) === FALSE) {
      throw new \RuntimeException('The file could not be written.');
    }
  }

  /**
   * Closes the upload of a release once all of its files are stored.
   *
   * @param string $id
   *   Release id.
   *
   * @throws \InvalidArgumentException
   *   When a file is missing.
   */
  public function finish(string $id): void {
    $release = $this->get($id);
    if (!$release) {
      throw new \InvalidArgumentException('Unknown release.');
    }
    $missing = array_diff(self::FILES, array_keys($release['files'] ?? []));
    if ($missing) {
      throw new \InvalidArgumentException('Data files missing: ' . implode(', ', $missing));
    }
    $releases = $this->state->get(self::STATE_RELEASES, []);
    $releases[$id]['complete'] = TRUE;
    $this->state->set(self::STATE_RELEASES, $releases);
  }

  /**
   * Publishes a release: the browser page reads it from now on.
   *
   * @param string $id
   *   Id of a complete release.
   *
   * @throws \InvalidArgumentException
   *   When the release does not exist or is incomplete.
   */
  public function activate(string $id): void {
    $release = $this->get($id);
    if (!$release || empty($release['complete'])) {
      throw new \InvalidArgumentException('Only a completely uploaded release can be published.');
    }
    $this->state->set(self::STATE_ACTIVE, $id);
    $this->cacheTagsInvalidator->invalidateTags([self::CACHE_TAG]);
  }

  /**
   * Deletes a release and its files. The published release cannot be deleted.
   *
   * @param string $id
   *   Release id.
   *
   * @throws \InvalidArgumentException
   *   When the release is the published one.
   */
  public function delete(string $id): void {
    if ($id === $this->activeId()) {
      throw new \InvalidArgumentException('The published release cannot be deleted. Publish another one first.');
    }
    $releases = $this->state->get(self::STATE_RELEASES, []);
    if (!isset($releases[$id])) {
      return;
    }
    $this->fileSystem->deleteRecursive(self::BASE_URI . '/' . $id);
    unset($releases[$id]);
    $this->state->set(self::STATE_RELEASES, $releases);
  }

  /**
   * Whether a string is syntactically valid JSON, without building the value.
   *
   * @param string $json
   *   Candidate text.
   *
   * @return bool
   *   TRUE when valid.
   */
  protected function isJson(string $json): bool {
    if (function_exists('json_validate')) {
      return json_validate($json);
    }
    json_decode($json);
    return json_last_error() === JSON_ERROR_NONE;
  }

  /**
   * Keeps the scalar counts of the converter's statistics, nothing else.
   *
   * @param array $stats
   *   Statistics as sent by the upload page.
   *
   * @return array
   *   families, records, combined, terms (total number of facet terms).
   */
  protected function cleanStats(array $stats): array {
    $terms = 0;
    foreach (($stats['facets'] ?? []) as $facet) {
      $terms += (int) ($facet['terms'] ?? 0);
    }
    return [
      'families' => (int) ($stats['families'] ?? 0),
      'records' => (int) ($stats['records'] ?? 0),
      'combined' => (int) ($stats['combined'] ?? 0),
      'terms' => $terms,
    ];
  }

}

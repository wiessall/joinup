<?php

declare(strict_types=1);

namespace Drupal\atio_facets;

use Drupal\Component\Datetime\TimeInterface;
use Drupal\Core\File\FileExists;
use Drupal\Core\File\FileSystemInterface;
use Drupal\Core\Session\AccountProxyInterface;
use Drupal\Core\State\StateInterface;

/**
 * Keeps the converted releases of the vocabulary register on disk.
 *
 * Every release that was imported is kept in its own folder, with the uploaded
 * CSV beside the converted files. The folder "current" holds the files the
 * term migrations read. Which release is current and the list of earlier
 * imports are kept in State.
 */
final class ReleaseStore {

  /**
   * Folder of all releases.
   */
  public const BASE = 'public://atio_facets';

  private const STATE_CURRENT = 'atio_facets.current';

  private const STATE_HISTORY = 'atio_facets.history';

  /**
   * Builds the store with its services.
   *
   * @param \Drupal\Core\File\FileSystemInterface $fileSystem
   *   Creates folders and copies files.
   * @param \Drupal\Core\State\StateInterface $state
   *   Holds the current release and the history.
   * @param \Drupal\Component\Datetime\TimeInterface $time
   *   Gives the time of an import.
   * @param \Drupal\Core\Session\AccountProxyInterface $currentUser
   *   The user who imports.
   */
  public function __construct(
    private readonly FileSystemInterface $fileSystem,
    private readonly StateInterface $state,
    private readonly TimeInterface $time,
    private readonly AccountProxyInterface $currentUser,
  ) {}

  /**
   * The release the portal's terms come from.
   *
   * @return array{release: string, time: int, uid: int, source: string, counts: array}|null
   *   The entry of the last import, or NULL before the first import.
   */
  public function current(): ?array {
    return $this->state->get(self::STATE_CURRENT);
  }

  /**
   * All imports, newest first.
   *
   * @return array<int, array{release: string, time: int, uid: int, source: string, counts: array}>
   *   One entry per import.
   */
  public function history(): array {
    return $this->state->get(self::STATE_HISTORY, []);
  }

  /**
   * The terms of the current release, for the comparison with a new file.
   *
   * @return array<string, array{name: string, retired: bool}>
   *   Label and retired flag keyed by notation; empty before the first
   *   import.
   */
  public function currentTerms(): array {
    $terms = [];
    foreach (RegisterConverter::FACETS as [$vid]) {
      $file = self::BASE . "/current/$vid.json";
      if (!is_file($file)) {
        continue;
      }
      $data = json_decode((string) file_get_contents($file), TRUE);
      foreach ($data['terms'] ?? [] as $term) {
        $terms[$term['notation']] = ['name' => $term['label_full'], 'retired' => (bool) $term['retired']];
      }
    }
    return $terms;
  }

  /**
   * Stores a converted release and makes it the current one.
   *
   * @param array $conversion
   *   Result of RegisterConverter::convert() without errors.
   * @param string $csv
   *   Path of the uploaded register; a copy is kept with the release.
   * @param string $source
   *   Name of the uploaded file, for the history.
   *
   * @return array{release: string, time: int, uid: int, source: string, counts: array}
   *   The entry written to the history.
   *
   * @throws \RuntimeException
   *   When the conversion has errors or a file cannot be written.
   */
  public function activate(array $conversion, string $csv, string $source): array {
    if ($conversion['errors']) {
      throw new \RuntimeException('A register with errors cannot be stored.');
    }
    $folder = self::BASE . '/releases/' . $this->folderName($conversion['release']);
    $current = self::BASE . '/current';
    foreach ([$folder, $current] as $directory) {
      if (!$this->fileSystem->prepareDirectory($directory, FileSystemInterface::CREATE_DIRECTORY | FileSystemInterface::MODIFY_PERMISSIONS)) {
        throw new \RuntimeException("The folder $directory cannot be created or written.");
      }
    }
    $this->fileSystem->copy($csv, "$folder/vocabulary_register.csv", FileExists::Replace);
    foreach ($conversion['vocabularies'] as $vid => $vocabulary) {
      $json = json_encode($vocabulary, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
      // Written directly: saveData() goes through the temporary folder, which
      // is not configured on every installation.
      foreach (["$folder/$vid.json", "$current/$vid.json"] as $target) {
        if (file_put_contents($target, $json) === FALSE) {
          throw new \RuntimeException("The file $target cannot be written.");
        }
      }
    }
    $entry = [
      'release' => $conversion['release'],
      'time' => $this->time->getRequestTime(),
      'uid' => (int) $this->currentUser->id(),
      'source' => $source,
      'counts' => $conversion['counts'],
    ];
    $this->state->set(self::STATE_CURRENT, $entry);
    $this->state->set(self::STATE_HISTORY, array_slice(array_merge([$entry], $this->history()), 0, 50));
    return $entry;
  }

  /**
   * Where a user's checked, not yet imported register is kept.
   *
   * @param int $uid
   *   The user.
   *
   * @return string
   *   URI of the file; its folder is created when missing.
   *
   * @throws \RuntimeException
   *   When the folder cannot be created or written.
   */
  public function pendingPath(int $uid): string {
    $directory = self::BASE . '/pending';
    if (!$this->fileSystem->prepareDirectory($directory, FileSystemInterface::CREATE_DIRECTORY | FileSystemInterface::MODIFY_PERMISSIONS)) {
      throw new \RuntimeException("The folder $directory cannot be created or written.");
    }
    return "$directory/register_$uid.csv";
  }

  /**
   * Makes a release label safe as a folder name.
   *
   * @param string $release
   *   Label as typed or read from the file name.
   *
   * @return string
   *   The label with only letters, digits, dot, dash and underscore.
   */
  private function folderName(string $release): string {
    $name = trim((string) preg_replace('/[^A-Za-z0-9._-]+/', '-', $release), '.-');
    return $name !== '' ? $name : 'unnamed';
  }

}

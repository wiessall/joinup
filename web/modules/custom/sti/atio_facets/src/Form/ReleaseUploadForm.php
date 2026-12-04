<?php

declare(strict_types=1);

namespace Drupal\atio_facets\Form;

use Drupal\Core\Datetime\DateFormatterInterface;
use Drupal\Core\File\FileExists;
use Drupal\Core\File\FileSystemInterface;
use Drupal\Core\Form\FormBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\TempStore\PrivateTempStoreFactory;
use Drupal\atio_facets\FacetImporter;
use Drupal\atio_facets\RegisterConverter;
use Drupal\atio_facets\ReleaseStore;
use Symfony\Component\DependencyInjection\ContainerInterface;
use Symfony\Component\HttpFoundation\File\UploadedFile;

/**
 * Upload of a release of ATIO's vocabulary register, in two steps.
 *
 * Step one checks the uploaded file and shows what it contains and how it
 * differs from the release now in the portal. Step two, offered only for a
 * file without errors, imports it. The checked file is kept in the temporary
 * folder between the two steps, so it does not have to be uploaded twice.
 */
final class ReleaseUploadForm extends FormBase {

  private const PENDING = 'pending_upload';

  /**
   * Builds the form with its services.
   *
   * @param \Drupal\atio_facets\FacetImporter $importer
   *   Checks and imports a register file.
   * @param \Drupal\atio_facets\RegisterConverter $converter
   *   Reads the release label from a file name.
   * @param \Drupal\atio_facets\ReleaseStore $store
   *   Knows the current release and the earlier imports.
   * @param \Drupal\Core\File\FileSystemInterface $fileSystem
   *   Copies the upload to the pending folder.
   * @param \Drupal\Core\TempStore\PrivateTempStoreFactory $tempStoreFactory
   *   Remembers the checked file for this user.
   * @param \Drupal\Core\Datetime\DateFormatterInterface $dateFormatter
   *   Formats the import times.
   */
  public function __construct(
    private readonly FacetImporter $importer,
    private readonly RegisterConverter $converter,
    private readonly ReleaseStore $store,
    private readonly FileSystemInterface $fileSystem,
    private readonly PrivateTempStoreFactory $tempStoreFactory,
    private readonly DateFormatterInterface $dateFormatter,
  ) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container): static {
    return new static(
      $container->get('atio_facets.importer'),
      $container->get('atio_facets.converter'),
      $container->get('atio_facets.release_store'),
      $container->get('file_system'),
      $container->get('tempstore.private'),
      $container->get('date.formatter'),
    );
  }

  /**
   * {@inheritdoc}
   */
  public function getFormId(): string {
    return 'atio_facets_release_upload';
  }

  /**
   * {@inheritdoc}
   */
  public function buildForm(array $form, FormStateInterface $form_state): array {
    $current = $this->store->current();
    $form['current'] = [
      '#type' => 'item',
      '#title' => $this->t('In the portal now'),
      '#markup' => $current
        ? $this->t('Release @release, imported on @date from %file (@count terms).', [
          '@release' => $current['release'],
          '@date' => $this->dateFormatter->format($current['time'], 'short'),
          '%file' => $current['source'],
          '@count' => array_sum(array_column($current['counts'], 'terms')),
        ])
        : $this->t('No release has been imported yet.'),
    ];

    $form['register'] = [
      '#type' => 'file',
      '#title' => $this->t('Vocabulary register'),
      '#description' => $this->t('The file <em>vocabulary_register_v….csv</em> of the release: one row per term, all six facets in one file.'),
      '#attributes' => ['accept' => '.csv,text/csv'],
    ];
    $form['release'] = [
      '#type' => 'textfield',
      '#title' => $this->t('Release'),
      '#description' => $this->t('For example 1.1. Leave empty to take the version from the file name.'),
      '#size' => 20,
      '#maxlength' => 64,
    ];

    $pending = $this->pending();
    if ($pending) {
      $form['report'] = $this->report($pending['conversion'], $pending['source']);
    }

    $form['actions'] = ['#type' => 'actions'];
    $form['actions']['check'] = [
      '#type' => 'submit',
      '#value' => $this->t('Check file'),
      '#button_type' => $pending ? 'secondary' : 'primary',
      '#submit' => ['::submitCheck'],
    ];
    if ($pending && !$pending['conversion']['errors']) {
      $form['actions']['import'] = [
        '#type' => 'submit',
        '#value' => $this->t('Import release @release', ['@release' => $pending['conversion']['release']]),
        '#button_type' => 'primary',
        '#submit' => ['::submitImport'],
        '#limit_validation_errors' => [],
      ];
    }
    if ($pending) {
      $form['actions']['discard'] = [
        '#type' => 'submit',
        '#value' => $this->t('Discard'),
        '#submit' => ['::submitDiscard'],
        '#limit_validation_errors' => [],
      ];
    }

    $form['history'] = $this->historyTable();
    return $form;
  }

  /**
   * {@inheritdoc}
   */
  public function validateForm(array &$form, FormStateInterface $form_state): void {
    if (($form_state->getTriggeringElement()['#submit'][0] ?? '') !== '::submitCheck') {
      return;
    }
    $upload = $this->upload();
    if (!$upload) {
      $form_state->setErrorByName('register', $this->t('Choose the vocabulary register file.'));
    }
    elseif (!$upload->isValid()) {
      $form_state->setErrorByName('register', $this->t('The upload failed: @reason', ['@reason' => $upload->getErrorMessage()]));
    }
    elseif (strtolower($upload->getClientOriginalExtension()) !== 'csv') {
      $form_state->setErrorByName('register', $this->t('The register is a CSV file.'));
    }
  }

  /**
   * {@inheritdoc}
   */
  public function submitForm(array &$form, FormStateInterface $form_state): void {
    $this->submitCheck($form, $form_state);
  }

  /**
   * Checks the uploaded file and keeps it for the import step.
   *
   * @param array $form
   *   The form.
   * @param \Drupal\Core\Form\FormStateInterface $form_state
   *   Its state.
   */
  public function submitCheck(array &$form, FormStateInterface $form_state): void {
    $upload = $this->upload();
    $source = $upload->getClientOriginalName();
    $release = trim((string) $form_state->getValue('release')) ?: ($this->converter->releaseFromFilename($source) ?? date('Y-m-d'));
    $path = $this->fileSystem->copy($upload->getRealPath(), $this->store->pendingPath((int) $this->currentUser()->id()), FileExists::Replace);
    $conversion = $this->importer->check($path, $release);
    // The terms themselves are converted again at import; keep the report.
    unset($conversion['vocabularies']);
    $this->tempStoreFactory->get('atio_facets')->set(self::PENDING, [
      'path' => $path,
      'source' => $source,
      'conversion' => $conversion,
    ]);
    if ($conversion['errors']) {
      $this->messenger()->addError($this->t('The file has @count error(s) and cannot be imported.', ['@count' => count($conversion['errors'])]));
    }
    else {
      $this->messenger()->addStatus($this->t('The file is fine. Review the summary and import it.'));
    }
  }

  /**
   * Imports the file that was checked.
   *
   * @param array $form
   *   The form.
   * @param \Drupal\Core\Form\FormStateInterface $form_state
   *   Its state.
   */
  public function submitImport(array &$form, FormStateInterface $form_state): void {
    $pending = $this->pending();
    if (!$pending) {
      $this->messenger()->addError($this->t('The checked file is no longer available. Upload it again.'));
      return;
    }
    $outcome = $this->importer->import($pending['path'], $pending['conversion']['release'], $pending['source']);
    if (!$outcome['imported']) {
      $this->messenger()->addError($this->t('Nothing was imported: the file no longer passes the check.'));
      return;
    }
    $this->discard();
    $failed = 0;
    foreach ($outcome['vocabularies'] as $vid => $result) {
      $failed += $result['failed'];
      foreach ($result['messages'] as $message) {
        $this->messenger()->addWarning($this->t('@vocabulary: @message', ['@vocabulary' => $vid, '@message' => $message]));
      }
    }
    $saved = array_sum(array_column($outcome['vocabularies'], 'processed'));
    if ($failed) {
      $this->messenger()->addError($this->t('Release @release: @saved terms saved, @failed failed.', [
        '@release' => $outcome['conversion']['release'],
        '@saved' => $saved,
        '@failed' => $failed,
      ]));
    }
    else {
      $this->messenger()->addStatus($this->t('Release @release imported: @saved terms saved.', [
        '@release' => $outcome['conversion']['release'],
        '@saved' => $saved,
      ]));
    }
  }

  /**
   * Drops the checked file without importing it.
   *
   * @param array $form
   *   The form.
   * @param \Drupal\Core\Form\FormStateInterface $form_state
   *   Its state.
   */
  public function submitDiscard(array &$form, FormStateInterface $form_state): void {
    $this->discard();
    $this->messenger()->addStatus($this->t('The checked file was discarded.'));
  }

  /**
   * The uploaded register of this request.
   *
   * @return \Symfony\Component\HttpFoundation\File\UploadedFile|null
   *   The upload, or NULL when no file was chosen.
   */
  private function upload(): ?UploadedFile {
    $files = $this->getRequest()->files->get('files', []);
    return ($files['register'] ?? NULL) instanceof UploadedFile ? $files['register'] : NULL;
  }

  /**
   * The file this user has checked and not yet imported.
   *
   * @return array{path: string, source: string, conversion: array}|null
   *   Its path, original name and check result; NULL when there is none or
   *   the file is gone.
   */
  private function pending(): ?array {
    $pending = $this->tempStoreFactory->get('atio_facets')->get(self::PENDING);
    return $pending && is_file($pending['path']) ? $pending : NULL;
  }

  /**
   * Forgets the checked file and removes its copy.
   */
  private function discard(): void {
    $store = $this->tempStoreFactory->get('atio_facets');
    $pending = $store->get(self::PENDING);
    if ($pending && is_file($pending['path'])) {
      $this->fileSystem->delete($pending['path']);
    }
    $store->delete(self::PENDING);
  }

  /**
   * Render array of a check result.
   *
   * @param array $conversion
   *   Result of RegisterConverter::convert(), without the terms.
   * @param string $source
   *   Name of the uploaded file.
   *
   * @return array
   *   A details element with counts, changes, warnings and errors.
   */
  private function report(array $conversion, string $source): array {
    $names = array_flip(array_map(static fn(array $facet): string => $facet[0], RegisterConverter::FACETS));
    $rows = [];
    foreach ($conversion['counts'] as $vid => $count) {
      $rows[] = [$names[$vid] ?? $vid, $count['terms'], $count['active'], $count['retired']];
    }
    $build = [
      '#type' => 'details',
      '#title' => $this->t('Checked: %file, release @release', [
        '%file' => $source,
        '@release' => $conversion['release'],
      ]),
      '#open' => TRUE,
    ];
    foreach (['errors' => $this->t('Errors'), 'warnings' => $this->t('Warnings')] as $key => $title) {
      if ($conversion[$key]) {
        $build[$key] = ['#theme' => 'item_list', '#title' => $title, '#items' => array_slice($conversion[$key], 0, 100)];
      }
    }
    $build['counts'] = [
      '#type' => 'table',
      '#header' => [$this->t('Facet'), $this->t('Terms'), $this->t('Active'), $this->t('Retired')],
      '#rows' => $rows,
      '#empty' => $this->t('No terms could be read.'),
    ];
    $labels = [
      'new' => $this->t('New terms'),
      'relabelled' => $this->t('Changed labels'),
      'retired' => $this->t('Newly retired'),
      'restored' => $this->t('No longer retired'),
      'missing' => $this->t('In the portal but not in the file'),
    ];
    foreach ($labels as $key => $title) {
      if ($conversion['changes'][$key]) {
        $build["changes_$key"] = [
          '#theme' => 'item_list',
          '#title' => $this->t('@title (@count)', ['@title' => $title, '@count' => count($conversion['changes'][$key])]),
          '#items' => array_slice($conversion['changes'][$key], 0, 200),
        ];
      }
    }
    return $build;
  }

  /**
   * Render array of the earlier imports.
   *
   * @return array
   *   A details element with one table row per import.
   */
  private function historyTable(): array {
    $rows = [];
    foreach ($this->store->history() as $entry) {
      $rows[] = [
        $this->dateFormatter->format($entry['time'], 'short'),
        $entry['release'],
        $entry['source'],
        array_sum(array_column($entry['counts'], 'terms')),
      ];
    }
    return [
      '#type' => 'details',
      '#title' => $this->t('Earlier imports'),
      '#open' => FALSE,
      'table' => [
        '#type' => 'table',
        '#header' => [$this->t('Imported'), $this->t('Release'), $this->t('File'), $this->t('Terms')],
        '#rows' => $rows,
        '#empty' => $this->t('None yet.'),
      ],
    ];
  }

}

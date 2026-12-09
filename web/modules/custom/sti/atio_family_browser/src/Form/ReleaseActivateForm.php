<?php

declare(strict_types=1);

namespace Drupal\atio_family_browser\Form;

use Drupal\Core\Form\ConfirmFormBase;
use Drupal\Core\Form\FormStateInterface;
use Drupal\Core\Url;
use Drupal\atio_family_browser\ReleaseManager;
use Symfony\Component\DependencyInjection\ContainerInterface;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

/**
 * Confirms publishing a release in the browser.
 */
class ReleaseActivateForm extends ConfirmFormBase {

  /**
   * Id of the release the form acts on.
   *
   * @var string
   */
  protected $releaseId = '';

  /**
   * Label of that release.
   *
   * @var string
   */
  protected $releaseLabel = '';

  /**
   * Constructs the form.
   *
   * @param \Drupal\atio_family_browser\ReleaseManager $releases
   *   The stored releases.
   * @param object|null $facetImporter
   *   The importer of the facet vocabularies (module atio_facets), or NULL
   *   when that module is not enabled.
   */
  public function __construct(protected ReleaseManager $releases, protected ?object $facetImporter = NULL) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container) {
    return new static(
      $container->get('atio_family_browser.release_manager'),
      $container->get('atio_facets.importer', ContainerInterface::NULL_ON_INVALID_REFERENCE),
    );
  }

  /**
   * {@inheritdoc}
   */
  public function getFormId() {
    return 'atio_family_browser_release_activate';
  }

  /**
   * {@inheritdoc}
   */
  public function getQuestion() {
    return $this->t('Publish release @label in the family browser?', ['@label' => $this->releaseLabel]);
  }

  /**
   * {@inheritdoc}
   */
  public function getDescription() {
    return $this->t('The browser at /collection/atio/families will show this release at once. The release shown now stays in the list and can be published again.');
  }

  /**
   * {@inheritdoc}
   */
  public function getConfirmText() {
    return $this->t('Publish');
  }

  /**
   * {@inheritdoc}
   */
  public function getCancelUrl() {
    return Url::fromRoute('atio_family_browser.releases');
  }

  /**
   * {@inheritdoc}
   */
  public function buildForm(array $form, FormStateInterface $form_state, ?string $release = NULL) {
    $record = $release ? $this->releases->get($release) : NULL;
    if (!$record) {
      throw new NotFoundHttpException();
    }
    $this->releaseId = $record['id'];
    $this->releaseLabel = $record['label'] !== '' ? $record['label'] : $record['id'];
    return parent::buildForm($form, $form_state);
  }

  /**
   * {@inheritdoc}
   */
  public function submitForm(array &$form, FormStateInterface $form_state) {
    if (!$this->importVocabularies()) {
      $form_state->setRedirectUrl($this->getCancelUrl());
      return;
    }
    try {
      $this->releases->activate($this->releaseId);
      $this->messenger()->addStatus($this->t('Release @label is now published in the family browser.', ['@label' => $this->releaseLabel]));
    }
    catch (\InvalidArgumentException $e) {
      $this->messenger()->addError($e->getMessage());
    }
    $form_state->setRedirectUrl($this->getCancelUrl());
  }

  /**
   * Updates the facet vocabularies of the portal from the release's register.
   *
   * Runs before the release is published, so that the browser and the
   * vocabularies never show different releases. Nothing is done when the
   * release was uploaded without the vocabulary register or the module
   * atio_facets is not enabled.
   *
   * @return bool
   *   FALSE when the register was refused or terms failed to save; the
   *   release must then not be published.
   */
  protected function importVocabularies(): bool {
    $register = $this->releases->registerPath($this->releaseId);
    if (!$this->facetImporter || !$register) {
      if ($this->facetImporter) {
        $this->messenger()->addWarning($this->t('This release was uploaded without the vocabulary register, so the facet vocabularies of the portal were not updated.'));
      }
      return TRUE;
    }
    $outcome = $this->facetImporter->import($register, $this->releaseLabel, ReleaseManager::REGISTER_FILE);
    if (!$outcome['imported']) {
      foreach (array_slice($outcome['conversion']['errors'], 0, 20) as $error) {
        $this->messenger()->addError($error);
      }
      $this->messenger()->addError($this->t('The vocabulary register of release @label was refused. The release was not published.', ['@label' => $this->releaseLabel]));
      return FALSE;
    }
    $saved = array_sum(array_column($outcome['vocabularies'], 'processed'));
    $failed = array_sum(array_column($outcome['vocabularies'], 'failed'));
    if ($failed) {
      $this->messenger()->addError($this->t('@failed terms of the facet vocabularies could not be saved. The release was not published.', ['@failed' => $failed]));
      return FALSE;
    }
    $this->messenger()->addStatus($this->t('Facet vocabularies updated: @saved terms saved.', ['@saved' => $saved]));
    return TRUE;
  }

}

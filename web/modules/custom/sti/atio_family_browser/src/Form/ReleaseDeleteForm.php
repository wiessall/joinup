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
 * Confirms deleting a release that is not published.
 */
class ReleaseDeleteForm extends ConfirmFormBase {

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
   */
  public function __construct(protected ReleaseManager $releases) {}

  /**
   * {@inheritdoc}
   */
  public static function create(ContainerInterface $container) {
    return new static($container->get('atio_family_browser.release_manager'));
  }

  /**
   * {@inheritdoc}
   */
  public function getFormId() {
    return 'atio_family_browser_release_delete';
  }

  /**
   * {@inheritdoc}
   */
  public function getQuestion() {
    return $this->t('Delete release @label?', ['@label' => $this->releaseLabel]);
  }

  /**
   * {@inheritdoc}
   */
  public function getDescription() {
    return $this->t('The data files of this release are removed. This cannot be undone; the release can be uploaded again from its CSV files.');
  }

  /**
   * {@inheritdoc}
   */
  public function getConfirmText() {
    return $this->t('Delete');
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
    try {
      $this->releases->delete($this->releaseId);
      $this->messenger()->addStatus($this->t('Release @label has been deleted.', ['@label' => $this->releaseLabel]));
    }
    catch (\InvalidArgumentException $e) {
      $this->messenger()->addError($e->getMessage());
    }
    $form_state->setRedirectUrl($this->getCancelUrl());
  }

}

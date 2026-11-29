<?php

declare(strict_types=1);

namespace Drupal\fao_design_system\StreamWrapper;

use Drupal\Core\StreamWrapper\LocalReadOnlyStream;
use Drupal\Core\StreamWrapper\StreamWrapperInterface;
use Drupal\Core\StringTranslation\StringTranslationTrait;

/**
 * Serves Canvas's image and video schema definitions without Canvas.
 *
 * Image and video props $ref them for Canvas's media pickers; without this,
 * prop validation (assertions on) can't resolve the reference and the render
 * fails.
 *
 * @see \Drupal\fao_design_system\FaoDesignSystemServiceProvider
 */
final class CanvasSchemaFallbackStream extends LocalReadOnlyStream {

  use StringTranslationTrait;

  // Canvas's schema.json $defs. Image and video also admit the string and NULL
  // their props declare: JSON Schema ignores a $ref's sibling `type`.
  private const DEFINITIONS = [
    'canvas.module/image' => [
      'anyOf' => [
        [
          'title' => 'image',
          'type' => 'object',
          'required' => ['src'],
          'properties' => [
            'src' => ['title' => 'Image URL', '$ref' => 'json-schema-definitions://canvas.module/image-uri'],
            'alt' => ['title' => 'Alternative text', 'type' => 'string'],
            'width' => ['title' => 'Image width', 'type' => 'integer'],
            'height' => ['title' => 'Image height', 'type' => 'integer'],
          ],
        ],
        ['type' => ['string', 'null']],
      ],
    ],
    'canvas.module/image-uri' => [
      'title' => 'Image URL',
      'type' => 'string',
      'format' => 'uri-reference',
      'contentMediaType' => 'image/*',
      'x-allowed-schemes' => ['http', 'https'],
    ],
    'canvas.module/video' => [
      'anyOf' => [
        [
          'title' => 'video',
          'type' => 'object',
          'required' => ['src'],
          'properties' => [
            'src' => [
              'title' => 'Video URL',
              'type' => 'string',
              'format' => 'uri-reference',
              'contentMediaType' => 'video/*',
              'x-allowed-schemes' => ['http', 'https'],
            ],
            'poster' => ['title' => 'Poster image URL', '$ref' => 'json-schema-definitions://canvas.module/image-uri'],
          ],
        ],
        ['type' => ['string', 'null']],
      ],
    ],
  ];

  /**
   * {@inheritdoc}
   */
  public static function getType() {
    return StreamWrapperInterface::LOCAL | StreamWrapperInterface::READ | StreamWrapperInterface::HIDDEN;
  }

  /**
   * {@inheritdoc}
   */
  // phpcs:ignore Drupal.NamingConventions.ValidFunctionName.ScopeNotCamelCaps
  public function stream_open($uri, $mode, $options, &$opened_path) {
    $definition = self::DEFINITIONS[substr($uri, strlen('json-schema-definitions://'))] ?? NULL;
    if ($definition === NULL) {
      return FALSE;
    }
    $this->handle = fopen('php://memory', 'r+');
    fwrite($this->handle, json_encode($definition));
    rewind($this->handle);
    return TRUE;
  }

  /**
   * {@inheritdoc}
   */
  public function getDirectoryPath() {
    return '';
  }

  /**
   * {@inheritdoc}
   */
  public function getName() {
    return $this->t('JSON schema definitions (Canvas fallback)');
  }

  /**
   * {@inheritdoc}
   */
  public function getDescription() {
    return $this->t('Canvas image and video schema definitions, for sites without Canvas.');
  }

  /**
   * {@inheritdoc}
   */
  public function getExternalUrl() {
    return '';
  }

}

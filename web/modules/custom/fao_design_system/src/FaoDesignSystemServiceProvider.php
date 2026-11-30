<?php

declare(strict_types=1);

namespace Drupal\fao_design_system;

use Drupal\fao_design_system\StreamWrapper\CanvasSchemaFallbackStream;
use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\Core\DependencyInjection\ServiceProviderInterface;

/**
 * Registers the Canvas schema fallback stream only when Canvas is absent.
 */
final class FaoDesignSystemServiceProvider implements ServiceProviderInterface {

  /**
   * {@inheritdoc}
   */
  public function register(ContainerBuilder $container): void {
    if (!isset($container->getParameter('container.modules')['canvas'])) {
      $container->register(CanvasSchemaFallbackStream::class, CanvasSchemaFallbackStream::class)
        ->setPublic(TRUE)
        ->addTag('stream_wrapper', ['scheme' => 'json-schema-definitions']);
    }
  }

}

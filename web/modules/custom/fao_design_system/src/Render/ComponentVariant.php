<?php

namespace Drupal\fao_design_system\Render;

use Drupal\Core\Security\TrustedCallbackInterface;

/**
 * Stops core passing an empty variant to Bootstrap Components.
 *
 * Core's component element defaults #variant to '' and passes it on as a
 * variant prop, which fails any component whose variant is an enum.
 */
final class ComponentVariant implements TrustedCallbackInterface {

  /**
   * Pre-render callback: clears an empty #variant on our components only.
   */
  public static function preRender(array $element): array {
    if (($element['#variant'] ?? NULL) === '' && str_starts_with((string) ($element['#component'] ?? ''), 'fao_design_system:')) {
      $element['#variant'] = NULL;
    }
    return $element;
  }

  /**
   * {@inheritdoc}
   */
  public static function trustedCallbacks(): array {
    return ['preRender'];
  }

}

<?php

namespace Drupal\Tests\joinup_test\Unit;

use Drupal\Core\DependencyInjection\ContainerBuilder;
use Drupal\Core\Routing\RouteMatch;
use Drupal\Core\Template\Attribute;
use Drupal\Tests\UnitTestCase;
use PHPUnit\Framework\Attributes\Group;
use Symfony\Component\Routing\Route;
use Twig\Environment;
use Twig\Loader\FilesystemLoader;
use Twig\TwigFilter;

/**
 * Tests FAO Lean layout preprocessing and empty-layout templates.
 */
#[Group('fao_lean')]
final class FaoLeanLayoutPreprocessTest extends UnitTestCase {

  /**
   * {@inheritdoc}
   */
  protected function setUp(): void {
    parent::setUp();
    require_once dirname(__DIR__, 6) . '/themes/custom/fao_lean/fao_lean.theme';
    $this->setRoute(FALSE);
  }

  /**
   * Checks that a non-empty component keeps its layout visible.
   */
  public function testNonEmptyComponentLeavesLayoutVisible(): void {
    $variables = [
      'content' => [
        'content' => [
          'field' => ['#markup' => 'Visible'],
        ],
      ],
    ];

    fao_lean_preprocess_layout($variables);

    self::assertFalse($variables['is_empty']);
  }

  /**
   * Checks that empty components mark a layout as empty.
   */
  public function testEmptyComponentsMarkLayoutEmpty(): void {
    $variables = [
      'content' => [
        'first' => [
          'empty_block' => ['#cache' => ['tags' => ['block:1']]],
        ],
        'second' => [],
      ],
    ];

    fao_lean_preprocess_layout($variables);

    self::assertTrue($variables['is_empty']);
  }

  /**
   * Checks that a component-free layout is considered empty.
   */
  public function testComponentFreeLayoutIsEmpty(): void {
    $variables = [
      'content' => [
        'first' => [],
        'second' => [],
      ],
    ];

    fao_lean_preprocess_layout($variables);

    self::assertTrue($variables['is_empty']);
  }

  /**
   * Checks that missing content marks a layout as empty.
   */
  public function testMissingContentIsEmpty(): void {
    $variables = [];

    fao_lean_preprocess_layout($variables);

    self::assertTrue($variables['is_empty']);
  }

  /**
   * Checks that non-array content marks a layout as empty.
   */
  public function testNonArrayContentIsEmpty(): void {
    $variables = ['content' => 'not a render array'];

    fao_lean_preprocess_layout($variables);

    self::assertTrue($variables['is_empty']);
  }

  /**
   * Checks that an edit route leaves an empty layout visible.
   */
  public function testLayoutBuilderRouteLeavesEmptyLayoutVisible(): void {
    $this->setRoute(TRUE);
    $variables = ['content' => ['content' => []]];

    fao_lean_preprocess_layout($variables);

    self::assertFalse($variables['is_empty']);
  }

  /**
   * Checks that a lazy-built component is treated as non-empty.
   */
  public function testLazyBuilderComponentIsNotConsideredEmpty(): void {
    $variables = [
      'content' => [
        'content' => [
          'lazy_block' => [
            '#lazy_builder' => ['example_lazy_builder', []],
          ],
        ],
      ],
    ];

    fao_lean_preprocess_layout($variables);

    self::assertFalse($variables['is_empty']);
  }

  /**
   * Keeps every non-empty field selected by the Card display available.
   */
  public function testCardFieldsFollowTheRenderedDisplay(): void {
    $content = [
      'description' => [
        0 => ['#markup' => 'Description'],
      ],
      'field_country_origin' => [
        0 => ['#markup' => 'Italy'],
      ],
      'field_organization_type' => [
        0 => ['#markup' => 'Public body'],
      ],
      'hidden_field' => [],
    ];

    self::assertSame([
      'description' => $content['description'],
      'field_country_origin' => $content['field_country_origin'],
      'field_organization_type' => $content['field_organization_type'],
    ], _fao_lean_rendered_fields($content));
  }

  /**
   * Checks layout plugins outside the left-bar list still get processed.
   */
  public function testLayoutWithoutLeftBarCustomizationStillGetsChecked(): void {
    $variables = [
      'theme_hook_original' => 'joinup_layout__twocol_60_40',
      'content' => ['first' => []],
    ];

    fao_lean_preprocess_layout($variables);

    self::assertTrue($variables['is_empty']);
  }

  /**
   * Checks empty templates render and discard content without wrappers.
   */
  public function testEmptyLayoutTemplatesRenderAndDiscardContent(): void {
    $web_root = dirname(__DIR__, 6);
    $theme_path = $web_root . '/themes/custom/fao_lean';
    $loader = new FilesystemLoader();
    $loader->addPath($theme_path . '/templates');
    $loader->addPath($theme_path, 'fao_lean');
    $loader->addPath($web_root . '/modules/custom/joinup_layout/layouts/group', 'joinup_layout');
    $twig = new Environment($loader, ['cache' => FALSE, 'autoescape' => FALSE]);
    $rendered_content = [];
    $twig->addFilter(new TwigFilter('render', static function ($content) use (&$rendered_content): string {
      $rendered_content[] = $content;
      return 'discarded content';
    }));

    $group_template = is_file($theme_path . '/templates/layout/joinup-layout--group-heading.html.twig')
      ? 'layout/joinup-layout--group-heading.html.twig'
      : '@joinup_layout/joinup-layout--group-heading.html.twig';
    $templates = [
      'layout/layout--onecol.html.twig',
      'layout_builder/layout--twocol-section.html.twig',
      'layout_builder/layout--threecol-section.html.twig',
      $group_template,
      'layout/joinup-layout--twocol-50-50.html.twig',
      'layout/joinup-layout--twocol-60-40.html.twig',
    ];

    foreach ($templates as $template) {
      $regions = ['content', 'first', 'second', 'third', 'fourth', 'main', 'left', 'right', 'aside', 'top', 'bottom'];
      $region_attributes = [];
      foreach ($regions as $region) {
        $region_attributes[$region] = new Attribute();
      }

      $variables = [
        'is_empty' => TRUE,
        'content' => 'content to discard',
        'attributes' => new Attribute(),
        'region_attributes' => $region_attributes,
        'settings' => ['title_display' => FALSE],
      ];

      self::assertSame('', trim($twig->render($template, $variables)), $template);
    }

    self::assertSame(array_fill(0, 6, 'content to discard'), $rendered_content);
  }

  /**
   * Sets the current route for the preprocess test.
   */
  private function setRoute(bool $is_layout_builder): void {
    $route = new Route('/test');
    if ($is_layout_builder) {
      $route->setOption('_layout_builder', TRUE);
    }

    $container = new ContainerBuilder();
    $container->set('current_route_match', new RouteMatch('test', $route));
    \Drupal::setContainer($container);
  }

}

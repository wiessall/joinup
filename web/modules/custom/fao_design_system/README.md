# FAO Design System (SDC library)

Machine name: `fao_design_system`. Markup is still the Bootstrap 5 set.

A lightweight collection of **Bootstrap 5 Single Directory Components (SDC)** for Drupal 10/11, covering Bootstrap's core interactive and layout UI patterns.


## Features

- **18 SDC components** spanning Bootstrap's core UI patterns (see [Component Reference](#component-reference) below)
- Clean **`to_attributes` Twig filter/function** for reliable attribute normalization
- Variant & slot patterns consistent with Drupal core SDC direction
- Story YAML files for each component (compatible with UI kit / visual preview tooling)
- Drupal `once()`-based JS behaviors for accordion and carousel
- Zero JS build step required (relies on Bootstrap already present on your site)

## Component Reference

Components are grouped by Bootstrap category. Sub-components marked _(internal)_ are intended for use inside their parent component.

| Component | SDC ID | Group |
|---|---|---|
| Accordion | `fao_design_system:accordion` | Accordion |
| Accordion Item _(internal)_ | `fao_design_system:accordion_item` | Accordion |
| Alert | `fao_design_system:alert` | Alert |
| Blockquote | `fao_design_system:blockquote` | Typography |
| Breadcrumb | `fao_design_system:breadcrumb` | Navigation |
| Button | `fao_design_system:button` | Button |
| Card (default / horizontal / overlay variants) | `fao_design_system:card` | Card |
| Card Group | `fao_design_system:card_group` | Card |
| Carousel | `fao_design_system:carousel` | Carousel |
| Carousel Item _(internal)_ | `fao_design_system:carousel_item` | Carousel |
| Close Button _(internal)_ | `fao_design_system:close_button` | Button |
| Dropdown | `fao_design_system:dropdown` | Dropdown |
| Modal | `fao_design_system:modal` | Dialog |
| Nav | `fao_design_system:nav` | Navs & Tabs |
| Navbar | `fao_design_system:navbar` | Navbar |
| Navbar Nav _(internal)_ | `fao_design_system:navbar_nav` | Navbar |
| Offcanvas | `fao_design_system:offcanvas` | Dialog |
| Pagination | `fao_design_system:pagination` | Navigation |

## Twig Helper: `to_attributes`

Added via `AttributesToolTwigExtension` and exposed as both a filter & function.

Usage examples:
```twig
{# From a space-delimited string #}
<div{{ 'alpha beta'|to_attributes }}></div>

{# From an array of classes #}
<div{{ ['alpha','beta']|to_attributes }}></div>

{# From an associative array #}
<div{{ { class: ['alpha','beta'], id: 'example', 'data-role': 'dialog' }|to_attributes }}></div>
```

It always returns a `Drupal\Core\Template\Attribute` object, making it safe to chain `.addClass()` in Twig.

## Motion targets

Templates mark animatable regions with `data-cb-motion-target="<name>"`, which
Canvas Builder's Motion dock picks up. See Canvas Builder's
[motion documentation](https://project.pages.drupalcode.org/canvas_builder/motion-engine/)
for the vocabulary and rules.

## Installation

1. Place this module in: `docroot/modules/custom/fao_design_system`
2. Ensure Bootstrap (CSS & JS + Popper) is loaded globally (theme or library).
3. Enable the module:
```bash
drush en fao_design_system -y
```
4. Clear caches:
```bash
drush cr
```

## Using Components in Twig

Use Drupal's Single Directory Component (SDC) Twig patterns. Prefer `include` for simple one-off components without slot content, and `embed` when you need to populate slot (block) content.

Official docs: https://www.drupal.org/docs/develop/theming-drupal/using-single-directory-components/using-your-new-single-directory-component

### Simple include (close button)
```twig
{{ include('fao_design_system:close_button', { aria_label: 'Dismiss' }, with_context = false) }}
```

### Button
```twig
{{ include('fao_design_system:button', { variant: 'primary', label: 'Click Me' }, with_context = false) }}
```

### Accordion with items
The `keep_open` prop allows multiple items to be open simultaneously. Items are provided in the `content` slot using `accordion_item` sub-components.

```twig
{% embed 'fao_design_system:accordion' with { keep_open: true } only %}
  {% block content %}
    {{ include('fao_design_system:accordion_item', { title: 'Section One', content: {'#markup': '<p>Content for section one.</p>'} }, with_context = false) }}
    {{ include('fao_design_system:accordion_item', { title: 'Section Two', content: {'#markup': '<p>Content for section two.</p>'} }, with_context = false) }}
  {% endblock %}
{% endembed %}
```

### Alert
```twig
{{ include('fao_design_system:alert', {
  variant: 'warning',
  dismissible: true,
  heading: 'Warning',
  message: {'#markup': '<p>Something needs your attention.</p>'},
}, with_context = false) }}
```

### Modal
The modal exposes `title`, `body`, and `footer` slots. Size is controlled via `variant` (`sm`, `lg`, `xl`). Pass `centered` and `scrollable` as boolean props.

```twig
{% embed 'fao_design_system:modal' with { centered: true, scrollable: true, variant: 'lg' } only %}
  {% block title %}Example Modal{% endblock %}
  {% block body %}
    <p>This is the body content of the modal. You can place arbitrary markup here.</p>
  {% endblock %}
  {% block footer %}
    {{ include('fao_design_system:button', { variant: 'primary', label: 'Save changes' }, with_context = false) }}
    {{ include('fao_design_system:button', { variant: 'secondary', label: 'Close', dismiss: 'modal' }, with_context = false) }}
  {% endblock %}
{% endembed %}
```

### Carousel
Slides are provided via the `slides` slot using `carousel_item` sub-components. The JS behavior makes the first slide active.

```twig
{% embed 'fao_design_system:carousel' with { with_controls: true, with_indicators: true } only %}
  {% block slides %}
    {{ include('fao_design_system:carousel_item', { image_url: '/path/to/image.jpg', image_alt: 'Slide one', title: 'First slide' }, with_context = false) }}
    {{ include('fao_design_system:carousel_item', { image_url: '/path/to/image2.jpg', image_alt: 'Slide two', title: 'Second slide' }, with_context = false) }}
  {% endblock %}
{% endembed %}
```

Guidelines:
- Always use `only` to avoid leaking parent context unexpectedly.
- Use `with_context = false` on `include()` when you want isolation.
- Keep variant logic (e.g. `variant: 'primary'`) explicit rather than implied by surrounding markup.

## Stories

Story YAML files (e.g. `modal.default.story.yml`) live under each component `stories/` folder and are discoverable by a consumer (for example an in-project UI Kit or other rendering tool). They follow this filename pattern:
```
{component}.{key}.story.yml
```

Example excerpt:
```yaml
name: "Default modal"
slots:
  title: "Example"
  body: "<p>Lorem ipsum</p>"
props:
  variant: default
```

## Stories & `library_wrapper`

Component authors can visually wrap rendered stories in a consumer (UI Kit or other) by adding a `library_wrapper:` key to the story YAML. The wrapper may be:

- An inline Twig fragment (must use the available context vars or `{{ _story }}` to render the component):
```yaml
library_wrapper: "<div class='uikit-preview p-3 bg-light'>{{ _story }}</div>"
```

- An @-include reference to a Twig template (recommended for complex wrappers). Example include namespace shown below is illustrative — point at whatever namespace your consumer exposes, e.g. a UI Kit or theme that provides a wrapper template:
```yaml
library_wrapper: "@bootstrap_ui_kit/ui-kit/modal-wrapper.twig"
```

Wrapper context variables available to the fragment/template:
- `_story` — the render array (or markup) of the component
- `_props` — final merged props for the story (story defaults + user overrides)
- `_slots` — transformed slot render arrays
- `_component_id` — full provider:machine component id

Notes:
- Always include a top-level `name:` in your story YAML so discovery will list it.
- If you save a full filesystem path as the component's `_story` prop in a consumer configuration, that path is used directly (it must be readable by PHP).

## Credits

- Heavy inspiration & numerous original patterns: **ui_suite_bootstrap** (thank you!).
- Drupal SDC / Component initiative.

## License

GPL-2.0+

## Roadmap / Ideas

- Toast component
- Optional accessibility audit helper output in dev mode
- Expanded story metadata for automated visual regression harnesses

Pull requests / issues welcome.

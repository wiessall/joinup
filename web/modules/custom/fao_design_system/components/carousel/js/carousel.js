((Drupal, once) => {
  // Activates a slide and builds one indicator per rendered slide; carousel.twig
  // can't count the slides inside a Canvas-supplied slot.
  Drupal.behaviors.fao_design_system_carousel = {
    attach(context) {
      once('carousel', '.carousel', context).forEach((carousel) => {
        const slides = Array.from(
          carousel.querySelectorAll('.carousel-inner .carousel-item'),
        );
        if (slides.length === 0) {
          return;
        }
        const active = Math.max(
          0,
          slides.findIndex((slide) => slide.classList.contains('active')),
        );
        slides[active].classList.add('active');

        const indicators = carousel.querySelector('.carousel-indicators');
        if (!indicators) {
          return;
        }
        indicators.replaceChildren(
          ...slides.map((_, index) => {
            const indicator = document.createElement('button');
            indicator.type = 'button';
            indicator.setAttribute('data-bs-target', `#${carousel.id}`);
            indicator.setAttribute('data-bs-slide-to', `${index}`);
            indicator.setAttribute(
              'aria-label',
              Drupal.t('Slide @slide_number', { '@slide_number': index + 1 }),
            );
            if (index === active) {
              indicator.classList.add('active');
              indicator.setAttribute('aria-current', 'true');
            }
            return indicator;
          }),
        );
      });
    },
  };

  // Pause/play toggle (WCAG 2.2.2). Bootstrap re-cycles on mouseleave and swipe
  // while _config.ride is set, so a persistent pause clears it too.
  Drupal.behaviors.fao_design_system_carousel_pause = {
    attach(context) {
      once('carousel-pause-toggle', '.carousel-control-pause', context).forEach(
        (toggle) => {
          const carouselEl = toggle.closest('.carousel');
          const CarouselClass = window.bootstrap?.Carousel ?? window.Carousel;
          if (!carouselEl || !CarouselClass) {
            return;
          }
          const instance = CarouselClass.getOrCreateInstance(carouselEl);
          const originalRide = instance._config.ride;
          let paused = false;
          toggle.addEventListener('click', () => {
            paused = !paused;
            if (paused) {
              instance._config.ride = false;
              instance.pause();
            } else {
              instance._config.ride = originalRide;
              instance.cycle();
            }
            toggle.setAttribute('aria-pressed', String(paused));
            toggle.classList.toggle('is-paused', paused);
          });
        },
      );
    },
  };
})(Drupal, once);

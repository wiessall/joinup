((Drupal, once) => {
  // Sets the data attribute for the accordion keep-open feature.
  Drupal.behaviors.fao_design_system_accordion = {
    attach(context) {
      once(
        'accordion-keep-open',
        ".accordion[data-usb-keep-open='false']",
        context,
      ).forEach((accordion) => {
        const accordionId = accordion.getAttribute('id');

        once(
          'accordion-item-keep-open',
          '.js-accordion-keep-open',
          accordion,
        ).forEach((accordionItem) => {
          accordionItem.setAttribute('data-bs-parent', `#${accordionId}`);
        });
      });
    },
  };
})(Drupal, once);

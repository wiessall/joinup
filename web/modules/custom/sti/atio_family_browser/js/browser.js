/**
 * @param root
 * @file
 * ATIO family browser: loader.
 *
 * Mounts the browser on its host element: creates a shadow root (so the
 * browser's styles and the portal theme do not affect each other), puts the
 * stylesheet and the markup of the <template> inside it, fetches the data
 * files of the active release and starts the application (browser-app.js).
 *
 * Works with or without Drupal: on a portal page the behaviour below mounts
 * every [data-atio-family-browser] element with the settings the controller
 * passes in drupalSettings.atioFamilyBrowser; a plain page calls
 * AtioFamilyBrowser.mount(host, settings) itself (tests/standalone).
 */

(function (root) {
  const DATA_FILES = ["families", "taxonomies", "members", "records", "meta"];

  /**
   * Fetch one data file of a release as JSON.
   *
   * @param {string} base
   *   URL of the release folder, without trailing slash.
   * @param {string} name
   *   File name without extension.
   * @return {Promise<*>}
   */
  function fetchJson(base, name) {
    return root
      .fetch(`${base}/${name}.json`, { credentials: "same-origin" })
      .then(function (res) {
        if (!res.ok) throw new Error(`${name}.json: HTTP ${res.status}`);
        return res.json();
      });
  }

  /**
   * Show a plain message inside the shadow root (loading, errors).
   *
   * @param {ShadowRoot} shadow
   * @param {string} text
   */
  function message(shadow, text) {
    let box = shadow.getElementById("afb-message");
    if (!box) {
      box = document.createElement("p");
      box.id = "afb-message";
      box.setAttribute("role", "status");
      box.style.cssText =
        "margin:0;padding:24px 16px;font:14px/1.5 system-ui,sans-serif;color:#1d2227";
      shadow.appendChild(box);
    }
    box.textContent = text;
    box.hidden = !text;
  }

  /**
   * Mount the browser on a host element.
   *
   * @param {HTMLElement} host
   *   Element that contains a <template> with the browser markup.
   * @param {{dataUrl: string, cssUrl: string, syncUrl: boolean}} settings
   *   dataUrl: folder of the active release; cssUrl: css/browser.css.
   * @return {Promise<Object|null>}
   *   Resolves to the application handle, or null when it could not start.
   */
  function mount(host, settings) {
    if (!host || host.shadowRoot) return Promise.resolve(null);
    settings = settings || {};
    const template = host.querySelector("template");
    const shadow = host.attachShadow({ mode: "open" });
    if (settings.cssUrl) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = settings.cssUrl;
      shadow.appendChild(link);
    }
    if (!template || !settings.dataUrl) {
      message(shadow, "The family browser has no published release yet.");
      return Promise.resolve(null);
    }
    message(shadow, "Loading the registry…");
    return Promise.all(
      DATA_FILES.map(function (name) {
        return fetchJson(settings.dataUrl, name);
      }),
    )
      .then(function (parts) {
        const data = {};
        DATA_FILES.forEach(function (name, i) {
          data[name] = parts[i];
        });
        message(shadow, "");
        shadow.appendChild(template.content.cloneNode(true));
        return root.AtioFamilyBrowserApp.start(shadow, data, {
          syncUrl: settings.syncUrl !== false,
          termUrl: settings.termUrl || "",
        });
      })
      .catch(function (err) {
        if (root.console) root.console.error("[atio_family_browser]", err);
        message(
          shadow,
          `The registry data could not be loaded (${err.message}).`,
        );
        return null;
      });
  }

  root.AtioFamilyBrowser = { mount };

  if (root.Drupal && root.Drupal.behaviors) {
    root.Drupal.behaviors.atioFamilyBrowser = {
      attach(context, drupalSettings) {
        const settings =
          (drupalSettings && drupalSettings.atioFamilyBrowser) || {};
        const hosts = (
          context.querySelectorAll ? context : document
        ).querySelectorAll("[data-atio-family-browser]");
        Array.prototype.forEach.call(hosts, function (host) {
          mount(host, settings);
        });
      },
    };
  }
})(window);

/**
 * @param root
 * @file
 * ATIO family browser: the release upload page.
 *
 * Reads the CSV files the curator chose, converts and checks them in the
 * browser (release-converter.js), shows what the release contains and what it
 * changes against the published one, and uploads the five resulting data
 * files. A release with errors cannot be uploaded. Publishing is a separate
 * step on the server (a confirmation page).
 */

(function (root) {
  const converter = root.AtioReleaseConverter;
  const DATA_FILES = ["families", "taxonomies", "members", "records", "meta"];

  /**
   * Escape text for insertion into HTML.
   * @param {*} s
   *   The text.
   * @return {string}
   *   The escaped text.
   */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  /**
   * Thousands separators.
   * @param {number} n
   *   A number.
   * @return {string}
   *   The number with thousands separators.
   */
  function num(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  /**
   * Read File objects as text.
   *
   * @param {File[]} fileList
   * @return {Promise<Object<string, string>>} file name -> text
   */
  function readFiles(fileList) {
    return Promise.all(
      fileList.map(function (file) {
        return file.text().then(function (text) {
          return [file.name, text];
        });
      }),
    ).then(function (pairs) {
      const out = {};
      pairs.forEach(function ([name, text]) {
        out[name] = text;
      });
      return out;
    });
  }

  /**
   * Files of a drop, including the CSV files of a dropped folder (one level).
   *
   * @param {DataTransfer} transfer
   * @return {Promise<File[]>}
   */
  function droppedFiles(transfer) {
    const items = Array.prototype.slice.call(transfer.items || []);
    const entries = items
      .map(function (it) {
        return it.webkitGetAsEntry ? it.webkitGetAsEntry() : null;
      })
      .filter(Boolean);
    if (!entries.length)
      return Promise.resolve(Array.prototype.slice.call(transfer.files || []));
    const fileOf = function (entry) {
      return new Promise(function (resolve) {
        entry.file(resolve, function () {
          resolve(null);
        });
      });
    };
    const readDir = function (dir) {
      return new Promise(function (resolve) {
        const reader = dir.createReader();
        let all = [];
        (function next() {
          reader.readEntries(
            function (batch) {
              if (!batch.length) {
                resolve(all);
                return;
              }
              all = all.concat(batch);
              next();
            },
            function () {
              resolve(all);
            },
          );
        })();
      });
    };
    return Promise.all(
      entries.map(function (entry) {
        if (entry.isFile)
          return fileOf(entry).then(function (f) {
            return [f];
          });
        return readDir(entry).then(function (children) {
          return Promise.all(
            children
              .filter(function (c) {
                return c.isFile;
              })
              .map(fileOf),
          );
        });
      }),
    ).then(function (groups) {
      return [].concat(...groups).filter(Boolean);
    });
  }

  /**
   * HTML of the validation report.
   *
   * @param {{errors: string[], warnings: string[], stats: Object}} report
   * @param {Object|null} changes result of converter.diff(), or null
   * @return {string}
   */
  function reportHtml(report, changes) {
    let h = "";
    if (report.errors.length) {
      h += `<h3 class="afb-upload__errors">This release cannot be uploaded</h3><ul class="afb-upload__errors">${report.errors
        .map(function (e) {
          return `<li>${esc(e)}</li>`;
        })
        .join("")}</ul>`;
    } else {
      h +=
        '<p class="afb-upload__ok">The files are consistent. The release can be uploaded.</p>';
    }
    if (report.warnings.length) {
      h += `<h3>Please note</h3><ul>${report.warnings
        .map(function (w) {
          return `<li>${esc(w)}</li>`;
        })
        .join("")}</ul>`;
    }
    const s = report.stats || {};
    if (s.families != null) {
      h +=
        `<h3>What the release contains</h3><table><tbody>` +
        `<tr><th>Families</th><td>${num(s.families)} (${num(
          s.combined,
        )} combined)</td></tr>` +
        `<tr><th>Innovations</th><td>${
          s.records ? num(s.records) : "not included"
        }</td></tr>`;
      Object.keys(s.facets || {}).forEach(function (d) {
        const f = s.facets[d];
        h += `<tr><th>${esc(f.label)}</th><td>${num(f.terms)} terms${
          f.retired ? `, ${num(f.retired)} retired` : ""
        }</td></tr>`;
      });
      Object.keys(s.bands || {}).forEach(function (b) {
        h += `<tr><th>${esc(b)}</th><td>${num(s.bands[b])} families</td></tr>`;
      });
      h += "</tbody></table>";
    }
    if (changes) {
      const line = function (label, list) {
        return `<tr><th>${label}</th><td>${num(list.length)}${
          list.length
            ? ` <small>(${list.slice(0, 6).map(esc).join(", ")}${
                list.length > 6 ? ", …" : ""
              })</small>`
            : ""
        }</td></tr>`;
      };
      h += `<h3>Changes against the published release</h3><table><tbody>${line(
        "Families added",
        changes.families.added,
      )}${line("Families removed", changes.families.removed)}${line(
        "Families renamed",
        changes.families.renamed,
      )}${line("Terms added", changes.terms.added)}${line(
        "Terms removed",
        changes.terms.removed,
      )}${line("Terms relabelled", changes.terms.relabelled)}</tbody></table>`;
    }
    return h;
  }

  /**
   * Gzip a string when the browser can; otherwise return it unchanged.
   *
   * @param {string} text
   * @return {Promise<{body: (Blob|string), gzip: boolean}>}
   */
  function compress(text) {
    if (typeof root.CompressionStream !== "function")
      return Promise.resolve({ body: text, gzip: false });
    const stream = new Blob([text])
      .stream()
      .pipeThrough(new root.CompressionStream("gzip"));
    return new Response(stream).blob().then(function (blob) {
      return { body: blob, gzip: true };
    });
  }

  /**
   * POST to the upload API.
   *
   * @param {string} url
   * @param {string} token CSRF token
   * @param {(Blob|string)} body
   * @param {Object<string, string>} headers
   * @return {Promise<Object>} parsed JSON response; rejects with the server's message
   */
  function post(url, token, body, headers) {
    headers = { "X-CSRF-Token": token, ...(headers || {}) };
    return root
      .fetch(url, {
        method: "POST",
        credentials: "same-origin",
        headers,
        body,
      })
      .then(function (res) {
        return res
          .json()
          .catch(function () {
            return {};
          })
          .then(function (json) {
            if (!res.ok || json.error)
              throw new Error(json.error || `HTTP ${res.status}`);
            return json;
          });
      });
  }

  /**
   * Upload a converted release: begin, the five data files, finish.
   *
   * @param {Object} data result of converter.convert().data
   * @param {Object} info {label, date, note, stats}
   * @param {Object} settings drupalSettings.atioFamilyBrowserAdmin
   * @param {function(string)} progress called with a status text
   * @param {?string} register text of the vocabulary register CSV, when the release has one
   * @return {Promise<string>} id of the stored release
   */
  function uploadRelease(data, info, settings, progress, register) {
    let token;
    let id;
    return root
      .fetch(settings.tokenUrl, { credentials: "same-origin" })
      .then(function (res) {
        return res.text();
      })
      .then(function (t) {
        token = t;
        return post(settings.beginUrl, token, JSON.stringify(info), {
          "Content-Type": "application/json",
        });
      })
      .then(function (begun) {
        id = begun.id;
        return DATA_FILES.reduce(function (chain, name, i) {
          return chain.then(function () {
            progress(`Uploading ${i + 1} of ${DATA_FILES.length} (${name})…`);
            return compress(JSON.stringify(data[name])).then(function (packed) {
              const url = settings.fileUrl
                .replace("RELEASE", id)
                .replace(/\/file\/name$/, `/file/${name}`);
              const headers = { "Content-Type": "application/octet-stream" };
              if (packed.gzip) headers["X-Atio-Encoding"] = "gzip";
              return post(url, token, packed.body, headers);
            });
          });
        }, Promise.resolve());
      })
      .then(function () {
        if (!register || !settings.registerUrl) return null;
        progress("Uploading the vocabulary register…");
        return compress(register).then(function (packed) {
          const headers = { "Content-Type": "application/octet-stream" };
          if (packed.gzip) headers["X-Atio-Encoding"] = "gzip";
          return post(
            settings.registerUrl.replace("RELEASE", id),
            token,
            packed.body,
            headers,
          );
        });
      })
      .then(function () {
        return post(settings.finishUrl.replace("RELEASE", id), token, "", {});
      })
      .then(function () {
        return id;
      });
  }

  /**
   * Wire the upload form.
   *
   * @param {HTMLElement} box the [data-atio-release-upload] element
   * @param {Object} settings drupalSettings.atioFamilyBrowserAdmin
   */
  function init(box, settings) {
    if (box.dataset.afbReady) return;
    box.dataset.afbReady = "1";
    const input = box.querySelector("#afb-files");
    const drop = box.querySelector("[data-afb-drop]");
    const list = box.querySelector("[data-afb-filelist]");
    const reportBox = box.querySelector("[data-afb-report]");
    const checkBtn = box.querySelector("#afb-check");
    const uploadBtn = box.querySelector("#afb-upload");
    const progressBox = box.querySelector("[data-afb-progress]");
    const versionInput = box.querySelector("#afb-version");
    const dateInput = box.querySelector("#afb-date");
    const noteInput = box.querySelector("#afb-note");
    let chosen = [];
    let converted = null;
    let registerText = null;

    function reset() {
      converted = null;
      registerText = null;
      uploadBtn.disabled = true;
      reportBox.innerHTML = "";
      progressBox.textContent = "";
    }

    function setFiles(files) {
      chosen = files.filter(function (f) {
        return /\.csv$/i.test(f.name);
      });
      const names = {};
      chosen.forEach(function (f) {
        names[f.name] = "";
      });
      const found = converter.identifyFiles(names);
      const used = {};
      Object.keys(found.roles).forEach(function (r) {
        used[found.roles[r]] = 1;
      });
      list.innerHTML = chosen
        .map(function (f) {
          return `<li class="${used[f.name] ? "" : "is-unknown"}">${esc(
            f.name,
          )}${used[f.name] ? "" : " (not used)"}</li>`;
        })
        .join("");
      checkBtn.disabled = !chosen.length;
      reset();
    }

    input.addEventListener("change", function () {
      setFiles(Array.prototype.slice.call(input.files));
    });
    ["dragenter", "dragover"].forEach(function (ev) {
      drop.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.classList.add("is-over");
      });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      drop.addEventListener(ev, function (e) {
        e.preventDefault();
        drop.classList.remove("is-over");
      });
    });
    drop.addEventListener("drop", function (e) {
      droppedFiles(e.dataTransfer).then(setFiles);
    });
    [versionInput, dateInput].forEach(function (el) {
      el.addEventListener("input", reset);
    });

    checkBtn.addEventListener("click", function () {
      reset();
      reportBox.textContent = "Reading the files…";
      readFiles(chosen)
        .then(function (texts) {
          const result = converter.convert(texts, {
            version: versionInput.value,
            date: dateInput.value,
          });
          const { roles } = converter.identifyFiles(texts);
          const checkedRegister = roles.register ? texts[roles.register] : null;
          if (result.report.stats.version && !versionInput.value)
            versionInput.value = result.report.stats.version;
          if (result.report.stats.date && !dateInput.value)
            dateInput.value = result.report.stats.date;
          const previous =
            settings.activeDataUrl && result.data
              ? Promise.all(
                  ["families", "taxonomies"].map(function (n) {
                    return root
                      .fetch(`${settings.activeDataUrl}/${n}.json`, {
                        credentials: "same-origin",
                      })
                      .then(function (r) {
                        return r.ok ? r.json() : null;
                      });
                  }),
                )
                  .then(function (p) {
                    return p[0] && p[1]
                      ? { families: p[0], taxonomies: p[1] }
                      : null;
                  })
                  .catch(function () {
                    return null;
                  })
              : Promise.resolve(null);
          return previous.then(function (prev) {
            reportBox.innerHTML = reportHtml(
              result.report,
              prev && result.data ? converter.diff(prev, result.data) : null,
            );
            converted = result.data ? result : null;
            registerText = converted ? checkedRegister : null;
            uploadBtn.disabled = !converted;
          });
        })
        .catch(function (err) {
          reportBox.innerHTML = `<p class="afb-upload__errors">The files could not be read: ${esc(
            err.message,
          )}</p>`;
        });
    });

    uploadBtn.addEventListener("click", function () {
      if (!converted) return;
      uploadBtn.disabled = true;
      checkBtn.disabled = true;
      const info = {
        label: converted.data.meta.v || versionInput.value,
        date: converted.data.meta.d || dateInput.value,
        note: noteInput.value,
        stats: converted.report.stats,
      };
      uploadRelease(
        converted.data,
        info,
        settings,
        function (text) {
          progressBox.textContent = text;
        },
        registerText,
      )
        .then(function (id) {
          progressBox.innerHTML = `Uploaded. <a href="${esc(
            settings.publishUrl.replace("RELEASE", id),
          )}">Publish this release</a> or reload the page to see it in the list.`;
        })
        .catch(function (err) {
          progressBox.innerHTML = `<span class="afb-upload__errors">Upload failed: ${esc(
            err.message,
          )}</span>`;
          uploadBtn.disabled = false;
          checkBtn.disabled = false;
        });
    });
  }

  root.AtioReleaseAdmin = {
    init,
    reportHtml,
    uploadRelease,
  };

  if (root.Drupal && root.Drupal.behaviors) {
    root.Drupal.behaviors.atioFamilyBrowserReleaseAdmin = {
      attach(context, drupalSettings) {
        const box = (context.querySelector ? context : document).querySelector(
          "[data-atio-release-upload]",
        );
        if (box)
          init(
            box,
            (drupalSettings && drupalSettings.atioFamilyBrowserAdmin) || {},
          );
      },
    };
  }
})(window);

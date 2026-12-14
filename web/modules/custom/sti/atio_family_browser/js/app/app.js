/**
 * @param root
 * @file
 * The family browser: header, filter bar, the three views and the address
 * of the page. Started by js/browser.js with the data of a release.
 */

(function (root) {
  const C = root.AtioFamilyBrowserCore;
  const { esc, fmt, FACETS, FACET, ORDER, BANDS, BAND, NO_CONTENT } = C;
  root.AtioFamilyBrowserParts = root.AtioFamilyBrowserParts || {};
  const parts = root.AtioFamilyBrowserParts;

  const VIEWS = ["list", "explore", "map"];
  const TRAIL_LENGTH = 8;
  const LINEAGE_KIDS_NAMED = 4;
  const MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
  ];
  const COUNT_WORDS = ["", "one", "two", "three", "four", "five", "six"];

  /**
   * A date as "13 December 2026".
   *
   * @param {string} iso
   *   "YYYY-MM-DD".
   * @return {string}
   *   The date in words, or "" when it cannot be read.
   */
  function longDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
  }

  /**
   * Start the browser.
   *
   * @param {ShadowRoot} shadow
   *   Where the browser is drawn.
   * @param {Object} data
   *   The release, as built by registry-data.js.
   * @param {{syncUrl: boolean, termUrl: string}} [options]
   *   syncUrl: keep the view and the selected family in the fragment of the
   *   address; termUrl: address of a term page with the placeholder NOTATION.
   * @return {{show: Function, open: Function, route: Function}}
   *   show(view) switches to "list", "explore" or "map"; open(notation)
   *   selects a family and says whether it exists; route() gives the view
   *   and the notation of the selected family.
   */
  function start(shadow, data, options) {
    const model = C.createModel(data);
    const bands = BANDS.map((b) => b.id).filter((id) =>
      model.families.some((f) => f.s === id),
    );
    model.families.forEach(function (f) {
      if (!bands.includes(f.s)) bands.push(f.s);
    });
    const state = {
      view: "list",
      sel: null,
      trail: [],
      detail: Math.min(3, model.maxFacets),
      railOpen: {},
      filter: {
        q: "",
        maxf: model.maxFacets,
        fac: {},
        depth: model.maxDepth,
        st: {},
        picks: [],
        lin: new Set(),
        linQ: null,
        sort: "n",
        shown: 60,
      },
      explore: {
        anchor: null,
        anchorQ: null,
        group: null,
        all: false,
        open: {},
        more: {},
      },
      map: { on: {}, auto: null },
    };
    const ctx = {
      root: shadow,
      host: shadow.host,
      model,
      state,
      options: {
        syncUrl: !options || options.syncUrl !== false,
        termUrl: (options && options.termUrl) || "",
      },
      $: (id) => shadow.getElementById(id),
    };
    const { $ } = ctx;
    const s = state.filter;
    let applyingUrl = false;

    /**
     * The dial that sets how many facets a family may combine in the Map and
     * in Explore.
     *
     * @param {string} label
     *   Accessible name of the dial.
     * @return {string}
     *   HTML of the dial and its caption.
     */
    ctx.detailDial = (label) =>
      `<input type="range" class="dial" data-detail min="1" max="${model.maxFacets}" step="1" value="${state.detail}" aria-label="${esc(label)}">
       <p class="hint" data-detail-label></p>`;

    const views = {
      list: parts.registry(ctx),
      explore: parts.explore(ctx),
      map: parts.map(ctx),
    };
    const dialogs = parts.dialogs(ctx);
    ctx.openFamily = dialogs.openFamily;
    ctx.openTerm = dialogs.openTerm;
    ctx.openTree = dialogs.openTree;

    // ---- markup ----------------------------------------------------------

    const n = model.families.length;
    const records = ((data.records && data.records.t) || []).length;
    const without = model.families.filter((f) => f.c === 0).length;
    const terms = ORDER.reduce(
      (sum, d) =>
        sum + Object.values(model.tax[d] || {}).filter((t) => !t.ret).length,
      0,
    );
    const stat = (value, caption, flag) =>
      `<div class="stat${flag ? " stat--flag" : ""}"><strong>${fmt(value)}</strong><span>${esc(caption)}</span></div>`;
    const built = longDate(data.meta && data.meta.d);
    const version = data.meta && data.meta.v;
    const facetRows = FACETS.map(function (facet) {
      const used = new Set(
        model.families.map((f) => f.fx[facet.d] && f.fx[facet.d][0]),
      );
      used.delete(undefined);
      const live = Object.values(model.tax[facet.d] || {}).filter(
        (t) => !t.ret,
      );
      return `<tr>
          <th scope="row"><span class="dot" style="background:${facet.color}"></span>${esc(facet.label)}
            <button type="button" class="toggle" data-tree="${facet.d}" aria-label="Open the ${esc(
              facet.label,
            )} taxonomy as a tree">☰ tree</button></th>
          <td>${esc(facet.question)}</td><td class="num">${fmt(live.length)}</td><td class="num">${fmt(used.size)}</td>
          <td>${esc(facet.source)}</td><td>${esc(facet.owner)}</td>
        </tr>`;
    }).join("");

    const wrapper = document.createElement("div");
    wrapper.className = "afb";
    wrapper.innerHTML = `<header class="top">
        <h1>Innovation families${version ? `, version ${esc(version)}` : ""}</h1>
        <p class="top__lede">An innovation family groups agrifood innovations that share what they are, how they work and what they are for. Each family combines values from up to six facets. This is ATIO’s registry${
          built ? ` as built on ${built}` : ""
        }: <strong>${fmt(n)} families</strong>${
          records
            ? ` over ${fmt(records)} innovations of the ATIO knowledge base`
            : ""
        }. A broad family counts every innovation of the narrower families beneath it, so the numbers do not add up. <strong>${fmt(
          without,
        )} families have no innovation in the knowledge base yet</strong>; their status says what they rest on.</p>
        <div class="stats">
          ${stat(n, "Families")}${records ? stat(records, "ATIO KB innovations") : ""}${stat(terms, "Facet terms")}
          ${bands
            .map((id) =>
              stat(
                model.families.filter((f) => f.s === id).length,
                BAND[id] ? BAND[id].label : id,
              ),
            )
            .join("")}
          ${stat(without, "Without members", true)}
          ${stat(model.families.filter((f) => !f.dr).length, "Never the narrowest class", true)}
          ${stat(model.families.filter((f) => f.kind === "combined").length, "Combined families")}
        </div>
      </header>
      <div class="bar">
        <div class="tabs" role="tablist" aria-label="View">
          <button type="button" role="tab" data-view="list" aria-selected="true">Registry</button>
          <button type="button" role="tab" data-view="explore" aria-selected="false">Explore a topic</button>
          <button type="button" role="tab" data-view="map" aria-selected="false">Map</button>
        </div>
        <div class="search">
          <input type="search" id="query" autocomplete="off" placeholder="Search family names, facet values, notations…" aria-label="Search families">
          <span id="search-note" class="muted" aria-live="polite" hidden></span>
        </div>
        <div class="lineages" id="lineages" aria-label="Matched lineages" hidden></div>
        <div class="filters" id="filters">
          <div class="control"><span class="control__label">Defined by</span>
            <div class="toggles" id="filter-facets" title="Show only families that are defined by the chosen facets">${FACETS.map(
              (facet) =>
                `<button type="button" class="toggle" data-facet-on="${facet.d}" aria-pressed="true"${
                  facet.d === "f"
                    ? ' aria-disabled="true" title="Form is part of every family"'
                    : ""
                }>${esc(facet.label)}</button>`,
            ).join("")}</div></div>
          <div class="control"><label class="control__label" for="filter-facet-count" title="How many facets a family may combine">Facets combined</label>
            <input type="range" id="filter-facet-count" min="1" max="${model.maxFacets}" step="1" value="${model.maxFacets}">
            <span id="filter-facet-count-label"></span></div>
          <div class="control"><label class="control__label" for="filter-depth" title="How far down its hierarchy a facet value may go">Depth of values</label>
            <input type="range" id="filter-depth" min="1" max="${model.maxDepth}" step="1" value="${model.maxDepth}">
            <span id="filter-depth-label"></span></div>
          <div class="control"><span class="control__label">Status</span>
            <div class="toggles" id="filter-status">${bands
              .concat(NO_CONTENT)
              .map(function (id) {
                let label = BAND[id] ? BAND[id].label : id;
                if (id === NO_CONTENT) label = "No KB content";
                return `<button type="button" class="toggle" data-status="${esc(id)}" aria-pressed="true">${esc(label)}</button>`;
              })
              .join("")}</div></div>
          <div class="control"><label class="control__label" for="filter-sort">Sort</label>
            <select id="filter-sort">
              <option value="n">Members, most first</option>
              <option value="nf">Fewest facets first</option>
              <option value="az">Name A–Z</option>
              <option value="k">Notation</option>
            </select></div>
        </div>
      </div>
      ${views.list.markup}${views.map.markup}${views.explore.markup}
      <section class="reference">
        <h2>The six facets and where their terms come from</h2>
        <p>Every facet value in this registry belongs to one of six facets, each answering a different question about an innovation.</p>
        <div class="reference__scroll"><table>
          <thead><tr><th>Facet</th><th>The question it answers</th><th>Terms</th><th>Used by families</th><th>Source vocabulary</th><th>Owner</th></tr></thead>
          <tbody>${facetRows}</tbody>
        </table></div>
        <p class="muted">The terms are those of the six ATIO facet vocabularies of the portal, imported from the vocabulary register of the release. The commodity facet is <a href="https://unstats.un.org/unsd/classifications/Econ/cpc" target="_blank" rel="noopener">CPC 2.1</a>.</p>
      </section>
      ${dialogs.markup}`;
    shadow.appendChild(wrapper);

    // ---- address of the page ---------------------------------------------

    /**
     * Write the view, the selected family and a single facet filter to the
     * fragment of the address, without adding a history entry.
     */
    function writeUrl() {
      if (!ctx.options.syncUrl || applyingUrl) return;
      const bits = [`view=${state.view}`];
      if (state.sel) bits.push(`family=${encodeURIComponent(state.sel.k)}`);
      if (state.view === "list" && s.picks.length === 1)
        bits.push(`term=${encodeURIComponent(s.picks[0].k)}`);
      const hash = `#${bits.join("&")}`;
      if (root.location.hash !== hash)
        root.history.replaceState(null, "", hash);
    }

    /**
     * Apply the fragment of the address: view, family and term.
     */
    function applyUrl() {
      const params = {};
      root.location.hash
        .replace(/^#/, "")
        .split("&")
        .forEach(function (bit) {
          const cut = bit.indexOf("=");
          if (cut > 0) {
            try {
              params[bit.slice(0, cut)] = decodeURIComponent(
                bit.slice(cut + 1),
              );
            } catch (e) {
              // A value that cannot be decoded is ignored.
            }
          }
        });
      applyingUrl = true;
      let view = VIEWS.includes(params.view) ? params.view : null;
      if (params.term) {
        const d = ORDER.find((x) => model.tax[x] && model.tax[x][params.term]);
        const term = d && model.tax[d][params.term];
        if (term && !term.ret) {
          const same = s.picks.length === 1 && s.picks[0].k === params.term;
          if (!same) {
            s.picks = [{ d, k: params.term, n: term.n }];
            s.q = "";
            $("query").value = "";
          }
          view = view || "list";
        }
      }
      // Known before the view is shown, so that the map does not first
      // centre on its default family.
      if (model.byKey.has(params.family))
        state.sel = model.byKey.get(params.family);
      if (view) ctx.show(view);
      ctx.refresh();
      if (params.family) ctx.select(params.family);
      applyingUrl = false;
    }

    // ---- shared actions --------------------------------------------------

    /**
     * Draw the lineages a query matches, for choosing among them.
     */
    function renderLineages() {
      const strip = $("lineages");
      const heads = s.q ? model.search(s.q).heads : [];
      strip.hidden = heads.length < 2;
      if (strip.hidden) return;
      const chosen = heads.filter((h) => s.lin.has(h.key)).length;
      const pills = heads.map(
        (h) =>
          `<button type="button" class="pill" data-lineage="${esc(h.key)}" aria-pressed="${s.lin.has(
            h.key,
          )}" title="${esc(h.type)}: “${esc(h.label)}”"><span class="muted">${esc(
            FACET[h.d].label,
          )} ›</span> ${esc(h.n)} <code>${esc(h.k)}</code> · ${fmt(h.reach)}</button>`,
      );
      if (chosen && chosen < heads.length)
        pills.push(
          `<button type="button" class="pill pill--all" data-all-lineages>Show all ${heads.length}</button>`,
        );
      const also = heads
        .filter((h) => h.kids.length)
        .map(
          (h) =>
            `${esc(h.n)} also matches ${h.kids.length} narrower: ${h.kids
              .slice(0, LINEAGE_KIDS_NAMED)
              .map((k) => esc(k.n))
              .join(", ")}${h.kids.length > LINEAGE_KIDS_NAMED ? ", …" : ""}`,
        )
        .join(" · ");
      strip.innerHTML = `<span class="lineages__lead">${heads.length} lineages match “${esc(s.q)}” — ${
        chosen
          ? `showing ${chosen} of ${heads.length}`
          : `all ${heads.length} shown`
      }:</span> ${pills.join(" ")}${also ? `<p class="muted">${also}</p>` : ""}`;
    }

    /**
     * Redraw everything that depends on the filters and the query.
     */
    ctx.refresh = function () {
      s.shown = views.list.PAGE_FIRST;
      if (s.linQ !== s.q) {
        s.lin = model.defaultLineages(s.q);
        s.linQ = s.q;
      }
      views.list.render();
      renderLineages();
      if (state.view === "map") views.map.search();
      if (state.view === "explore") views.explore.render();
      writeUrl();
    };

    /**
     * Set the search query.
     *
     * @param {string} text
     *   The query as typed.
     * @param {boolean} [typed]
     *   True when it comes from the search box, which is then left alone.
     */
    ctx.setQuery = function (text, typed) {
      s.q = String(text).trim().toLowerCase();
      if (!typed) $("query").value = text;
      ctx.refresh();
    };

    /**
     * Make a family the selected one, in every view.
     *
     * @param {string} notation
     *   Notation of the family.
     * @param {{keepTrail: boolean}} [how]
     *   keepTrail: do not move the family to the end of the trail.
     * @return {boolean}
     *   False when no family has the notation.
     */
    ctx.select = function (notation, how) {
      const f = model.byKey.get(notation);
      if (!f) return false;
      state.sel = f;
      if (!how || !how.keepTrail) {
        state.trail = state.trail.filter((x) => x !== f).concat(f);
        if (state.trail.length > TRAIL_LENGTH) state.trail.shift();
      }
      views[state.view].onSelect();
      writeUrl();
      return true;
    };

    /**
     * Write the caption of the detail dials.
     */
    function labelDetail() {
      const g = state.detail;
      let words = `${COUNT_WORDS[g - 1] || g - 1} aspects combined`;
      if (g === 1) words = "the kind of thing only";
      if (g === 2) words = "one aspect besides the kind of thing";
      const shown = model.families.filter((f) => f.nf <= g).length;
      const text = `<strong>${words}</strong>: ${fmt(shown)} of ${fmt(n)} families${
        g < model.maxFacets ? ". Finer ones are hidden, not removed." : "."
      }`;
      shadow.querySelectorAll("[data-detail]").forEach(function (dial) {
        dial.value = g;
      });
      shadow.querySelectorAll("[data-detail-label]").forEach(function (label) {
        label.innerHTML = text;
      });
    }

    /**
     * Switch to a view.
     *
     * @param {string} view
     *   "list", "explore" or "map".
     */
    ctx.show = function (view) {
      state.view = VIEWS.includes(view) ? view : "list";
      VIEWS.forEach(function (v) {
        $(`view-${v}`).hidden = v !== state.view;
      });
      shadow.querySelectorAll("[data-view]").forEach(function (tab) {
        tab.setAttribute(
          "aria-selected",
          String(tab.dataset.view === state.view),
        );
      });
      const listOnly = state.view !== "list";
      $("filters").inert = listOnly;
      $("filters").title = listOnly
        ? "These filters apply to the registry list"
        : "";
      $("search-note").hidden = state.view !== "map";
      if (state.view === "map") {
        const fresh = !state.sel;
        if (fresh) ctx.select(model.mostConnected().k);
        else views.map.onSelect();
        if (s.q && (fresh || state.sel === state.map.auto)) views.map.search();
      } else {
        if (state.view === "explore") views.explore.render();
        views[state.view].onSelect();
      }
      writeUrl();
    };

    // ---- controls of the bar ---------------------------------------------

    /**
     * Write the captions of the two sliders of the registry filters.
     */
    function labelSliders() {
      $("filter-facet-count-label").textContent =
        s.maxf === 1 ? "1 facet only" : `up to ${s.maxf} facets`;
      let depth = `up to level ${s.depth}`;
      if (s.depth >= model.maxDepth) depth = "all levels";
      else if (s.depth === 1) depth = "top level only";
      $("filter-depth-label").textContent = depth;
    }

    /**
     * Apply a click in the bar or in the reference table.
     *
     * @param {MouseEvent} event
     *   The click.
     */
    function onClick(event) {
      C.dispatch(event, {
        view(el) {
          ctx.show(el.dataset.view);
        },
        "facet-on": function (el) {
          const d = el.dataset.facetOn;
          // Form is part of every family and cannot be switched off.
          if (d === "f") return;
          s.fac[d] = s.fac[d] === false;
          el.setAttribute("aria-pressed", String(s.fac[d]));
          ctx.refresh();
        },
        status(el) {
          const id = el.dataset.status;
          s.st[id] = s.st[id] === false;
          el.setAttribute("aria-pressed", String(s.st[id]));
          ctx.refresh();
        },
        lineage(el) {
          const key = el.dataset.lineage;
          if (s.lin.has(key)) s.lin.delete(key);
          else s.lin.add(key);
          ctx.refresh();
        },
        "all-lineages": function () {
          s.lin = new Set();
          ctx.refresh();
        },
        tree(el) {
          ctx.openTree(el.dataset.tree, "");
        },
      });
    }

    wrapper.querySelector(".bar").addEventListener("click", onClick);
    wrapper.querySelector(".reference").addEventListener("click", onClick);
    $("query").addEventListener("input", function (event) {
      ctx.setQuery(event.target.value, true);
    });
    ["input", "change"].forEach(function (type) {
      $("filter-facet-count").addEventListener(type, function (event) {
        s.maxf = Number(event.target.value);
        labelSliders();
        ctx.refresh();
      });
      $("filter-depth").addEventListener(type, function (event) {
        s.depth = Number(event.target.value);
        labelSliders();
        ctx.refresh();
      });
    });
    $("filter-sort").addEventListener("change", function (event) {
      s.sort = event.target.value;
      ctx.refresh();
    });
    wrapper.addEventListener("input", function (event) {
      if (!event.target.matches("[data-detail]")) return;
      state.detail = Number(event.target.value) || model.maxFacets;
      state.explore.more = {};
      labelDetail();
      if (state.view === "explore") views.explore.render();
      if (state.view === "map") views.map.render();
    });

    VIEWS.forEach((v) => views[v].bind());
    dialogs.bind();
    labelSliders();
    labelDetail();
    // The first drawing must not overwrite the address the page was opened
    // with; it is read right after.
    applyingUrl = true;
    ctx.refresh();
    views.map.renderTrail();
    applyingUrl = false;
    if (ctx.options.syncUrl) {
      applyUrl();
      root.addEventListener("hashchange", applyUrl);
    }

    return {
      show: ctx.show,
      open: (notation) => ctx.select(notation),
      route: () => ({
        view: state.view,
        family: state.sel ? state.sel.k : null,
      }),
    };
  }

  root.AtioFamilyBrowserApp = { start };
})(window);

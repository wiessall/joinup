/**
 * @param root
 * @file
 * The registry view: the filtered list of families, the facet values to
 * filter by and the description of the selected family.
 */

(function (root) {
  const C = root.AtioFamilyBrowserCore;
  const { esc, fmt, FACETS, FACET, BAND } = C;
  root.AtioFamilyBrowserParts = root.AtioFamilyBrowserParts || {};
  const parts = root.AtioFamilyBrowserParts;

  const PAGE_FIRST = 60;
  const PAGE_MORE = 120;
  const RAIL_VALUES = 40;
  const RAIL_OPEN_UP_TO = 14;
  const ORPHANS_SHOWN = 12;
  const NARROW_WINDOW = 760;

  /**
   * Create the registry view.
   *
   * @param {Object} ctx
   *   The application: root, $ (element by id), model, state, select(),
   *   openFamily(), openTree(), refresh() and setQuery().
   * @return {{render: Function, onSelect: Function, markup: string}}
   *   markup is the HTML of the view; render() redraws it from the state;
   *   onSelect() shows the selected family.
   */
  parts.registry = function (ctx) {
    const { model, state, $ } = ctx;
    const s = state.filter;
    let result = [];

    const markup = `<div class="view view--list" id="view-list">
        <aside class="panel rail" id="rail" aria-label="Filter by facet value">
          <h2 class="panel__title">Filter by facet value</h2>
          <div id="rail-facets"></div>
        </aside>
        <section class="results">
          <div class="chips" id="chips"></div>
          <p class="results__count"><strong id="count">…</strong> <span id="count-of" class="muted"></span></p>
          <div class="orphans" id="orphans" aria-live="polite" hidden></div>
          <div class="panel list" id="list"></div>
        </section>
        <aside class="panel detail" id="detail"><p class="muted">Select a family</p></aside>
      </div>`;

    /**
     * Draw the chips of the active filters.
     */
    function renderChips() {
      const chips = s.picks.map(
        (p, i) =>
          `<span class="chip"><span class="dot" style="background:${FACET[p.d].color}"></span>${esc(
            p.n,
          )}<button type="button" data-unpick="${i}" aria-label="Remove filter">×</button></span>`,
      );
      if (s.q)
        chips.push(
          `<span class="chip">“${esc(s.q)}”<button type="button" data-unquery aria-label="Clear search">×</button></span>`,
        );
      $("chips").innerHTML = chips.join("");
    }

    /**
     * Draw the facet terms the query names that head no family.
     */
    function renderOrphans() {
      const box = $("orphans");
      const orphans = s.q ? model.search(s.q).orphans : [];
      box.hidden = !orphans.length;
      if (!orphans.length) return;
      const items = orphans.slice(0, ORPHANS_SHOWN).map(function (t) {
        let records = "no records yet";
        if (t.rc === 1) records = "1 record";
        else if (t.rc > 1) records = `${fmt(t.rc)} records`;
        const via =
          t.label.toLowerCase() !== t.n.toLowerCase()
            ? ` · matched its ${t.type} “${esc(t.label)}”`
            : "";
        return `<li><span class="dot" style="background:${FACET[t.d].color}"></span>
          <button type="button" class="link" data-orphan="${esc(t.k)}" data-facet="${t.d}">${esc(t.n)}</button>
          <code>${esc(t.k)}</code> · ${esc(FACET[t.d].label)} · ${records}${via}</li>`;
      });
      if (orphans.length > ORPHANS_SHOWN)
        items.push(
          `<li class="muted">and ${orphans.length - ORPHANS_SHOWN} more</li>`,
        );
      const lead =
        orphans.length === 1
          ? `1 facet value matches “${esc(s.q)}” but heads no family`
          : `${orphans.length} facet values match “${esc(s.q)}” but head no family`;
      box.innerHTML = `<p>${lead} <span class="muted">(too few records to reach a size floor, or no content yet)</span></p><ul>${items.join("")}</ul>`;
    }

    /**
     * Draw the facet values of the current result, most used first.
     */
    function renderRail() {
      $("rail-facets").innerHTML = FACETS.map(function (facet) {
        const { d } = facet;
        const counts = new Map();
        result.forEach(function (f) {
          model.values(f, d).forEach(function (k) {
            counts.set(k, (counts.get(k) || 0) + 1);
          });
        });
        const ranked = Array.from(counts).sort((x, y) => y[1] - x[1]);
        const picked = s.picks.find((p) => p.d === d);
        const open =
          state.railOpen[d] !== undefined
            ? state.railOpen[d]
            : !!picked ||
              (ranked.length > 0 && ranked.length <= RAIL_OPEN_UP_TO);
        const values = ranked
          .slice(0, RAIL_VALUES)
          .map(function ([k, n]) {
            const term = model.tax[d] && model.tax[d][k];
            const on = !!picked && picked.k === k;
            return `<button type="button" class="railvalue" data-value="${esc(k)}" data-facet="${d}" aria-pressed="${on}"><span>${esc(
              term ? term.n : k,
            )}</span><span class="num">${fmt(n)}</span></button>`;
          })
          .join("");
        const rest =
          ranked.length > RAIL_VALUES
            ? `<p class="muted railmore">+ ${fmt(ranked.length - RAIL_VALUES)} more — narrow the search to see them</p>`
            : "";
        return `<section class="railfacet">
            <div class="railfacet__head">
              <button type="button" class="railfacet__toggle" data-rail="${d}" aria-expanded="${open}">
                <span class="dot" style="background:${facet.color}"></span>${esc(facet.label)}
                <span class="num">${fmt(ranked.length)}</span>
              </button>
              <button type="button" class="iconbutton" data-tree="${d}" title="Open the whole ${esc(
                facet.label,
              )} taxonomy as a tree" aria-label="Open the whole ${esc(facet.label)} taxonomy as a tree">☰</button>
            </div>
            <div class="railfacet__values"${open ? "" : " hidden"}>${values}${rest}</div>
          </section>`;
      }).join("");
    }

    /**
     * The line of one family in the list.
     *
     * @param {Object} f
     *   The family.
     * @return {string}
     *   HTML: a button that opens the pop-up and a button that selects the
     *   family.
     */
    function row(f) {
      const badges =
        (f.kind === "combined" ? '<span class="badge">combined</span>' : "") +
        (f.er
          ? `<span class="badge badge--ess">${
              f.er === "corroborated" ? "ESS-corroborated" : "ESS-contributed"
            }</span>`
          : "");
      const size =
        f.c === 0 && f.ew
          ? `<span class="row__count row__count--gap">${fmt(f.ew)} patents, no KB content</span>`
          : `<span class="row__count">${fmt(f.c)}</span> <span class="muted">${
              f.c === 1 ? "innovation" : "innovations"
            }</span>`;
      const tone = BAND[f.s] ? BAND[f.s].tone : "other";
      const classes = ["row"];
      if (f.c === 0) classes.push(f.ew ? "row--patents" : "row--empty");
      else if (tone === "thin") classes.push("row--thin");
      return `<div class="${classes.join(" ")}">
          <button type="button" class="row__info" data-info="${esc(f.k)}" title="Open this family in a pop-up" aria-label="Open ${esc(
            f.n,
          )} in a pop-up">i</button>
          <button type="button" class="row__main" data-row="${esc(f.k)}" aria-current="${state.sel === f}">
            <span class="row__text"><span class="row__name">${esc(f.n)}</span>
              <code>${esc(f.k)}</code>${badges}</span>
            <span class="row__side">${size}<br>${parts.detail.bandPill(f)}</span>
          </button>
        </div>`;
    }

    /**
     * Draw the rows of the result that are shown so far.
     */
    function renderList() {
      const list = $("list");
      if (!result.length) {
        list.innerHTML =
          '<p class="muted list__empty">No family matches these filters. Widen the granularity or remove a facet.</p>';
        return;
      }
      const left = result.length - s.shown;
      list.innerHTML =
        result.slice(0, s.shown).map(row).join("") +
        (left > 0
          ? `<button type="button" class="list__more" data-more>Show ${fmt(
              Math.min(PAGE_MORE, left),
            )} more of ${fmt(left)} remaining</button>`
          : "");
    }

    /**
     * Redraw the whole view from the filter state.
     */
    function render() {
      result = model.registry(s);
      $("count").textContent =
        result.length === 1 ? "1 family" : `${fmt(result.length)} families`;
      $("count-of").textContent =
        s.picks.length || s.q
          ? `of ${fmt(model.families.length)} in the registry`
          : "the whole registry at this granularity";
      renderChips();
      renderOrphans();
      renderRail();
      renderList();
    }

    /**
     * Show the selected family in the side panel and mark its row.
     */
    function onSelect() {
      const panel = $("detail");
      const f = state.sel;
      panel.innerHTML = f
        ? parts.detail.family(model, f)
        : '<p class="muted">Select a family</p>';
      panel.scrollTop = 0;
      ctx.root.querySelectorAll("#list [data-row]").forEach(function (b) {
        b.setAttribute("aria-current", String(!!f && b.dataset.row === f.k));
      });
    }

    /**
     * Apply a click in the view.
     *
     * @param {MouseEvent} event
     *   The click.
     */
    function onClick(event) {
      C.dispatch(event, {
        unpick(el) {
          s.picks.splice(Number(el.dataset.unpick), 1);
          ctx.refresh();
        },
        unquery() {
          ctx.setQuery("");
        },
        rail(el) {
          state.railOpen[el.dataset.rail] =
            el.getAttribute("aria-expanded") !== "true";
          renderRail();
        },
        tree(el) {
          ctx.openTree(el.dataset.tree, "");
        },
        orphan(el) {
          ctx.openTree(el.dataset.facet, el.dataset.orphan);
        },
        value(el) {
          const d = el.dataset.facet;
          const k = el.dataset.value;
          const same = s.picks.some((p) => p.d === d && p.k === k);
          s.picks = s.picks.filter((p) => p.d !== d);
          if (!same) {
            const term = model.tax[d] && model.tax[d][k];
            s.picks.push({ d, k, n: term ? term.n : k });
          }
          ctx.refresh();
        },
        info(el) {
          ctx.openFamily(el.dataset.info);
        },
        row(el) {
          ctx.select(el.dataset.row);
          if (root.innerWidth <= NARROW_WINDOW)
            $("detail").scrollIntoView({ behavior: "smooth" });
        },
        more() {
          s.shown += PAGE_MORE;
          renderList();
        },
        family(el) {
          ctx.select(el.dataset.family);
          const current = ctx.root.querySelector('#list [aria-current="true"]');
          if (current) current.scrollIntoView({ block: "nearest" });
        },
      });
    }

    /**
     * Connect the view to its elements. Called once the markup is in the
     * page.
     */
    function bind() {
      $("view-list").addEventListener("click", onClick);
    }

    return { markup, bind, render, onSelect, PAGE_FIRST };
  };
})(window);

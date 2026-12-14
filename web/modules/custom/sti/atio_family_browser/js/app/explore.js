/**
 * @param root
 * @file
 * "Explore a topic": everything the registry holds about one word, as a tree
 * of the facet terms the word names with their families.
 */

(function (root) {
  const C = root.AtioFamilyBrowserCore;
  const { esc, fmt, FACET, EXPLORE_ORDER } = C;
  root.AtioFamilyBrowserParts = root.AtioFamilyBrowserParts || {};
  const parts = root.AtioFamilyBrowserParts;

  const ROWS_FIRST = 12;
  const ROWS_MORE = 60;
  const OPEN_DEPTH = 2;

  /**
   * Create the Explore view.
   *
   * @param {Object} ctx
   *   The application.
   * @return {{markup: string, bind: Function, render: Function, onSelect: Function}}
   *   The view.
   */
  parts.explore = function (ctx) {
    const { model, state, $ } = ctx;
    const x = state.explore;

    const markup = `<div class="view view--explore" id="view-explore" hidden>
        <aside class="panel side">
          <h3>Where this word is used</h3>
          <p class="hint">Your word can appear in more than one part of the description. Pick which one to organise the tree by.</p>
          <div class="stack" id="explore-anchors"></div>
          <h3>Show everything together</h3>
          <p class="hint">One tree per part of the description, rather than just the one above.</p>
          <button type="button" class="toggle" id="explore-all" data-explore-all aria-pressed="false">Everything about this word</button>
          <h3>Group the families by</h3>
          <p class="hint">Adds a second level inside the tree, so you can see the same families cut another way.</p>
          <div class="stack" id="explore-groups"></div>
          <h3>How detailed?</h3>
          <p class="hint">A family can describe an innovation in as few as one aspect or as many as five. Drag left for the broad shape of the landscape, right for the specific cases.</p>
          ${ctx.detailDial("How many aspects a family may combine")}
        </aside>
        <section class="panel stage">
          <p class="stage__title"><span id="explore-title"></span><span id="explore-count" class="muted"></span></p>
          <div class="topic" id="explore-tree"></div>
        </section>
        <aside class="panel detail" id="explore-detail"><p class="muted">Click a family to see it</p></aside>
      </div>`;

    /**
     * Families of several terms of one facet, each once.
     *
     * @param {string} d
     *   Facet letter.
     * @param {Object[]} heads
     *   Terms.
     * @param {Object} pq
     *   The parsed query.
     * @return {Object[]}
     *   The families in registry order of first appearance.
     */
    function union(d, heads, pq) {
      const seen = new Set();
      heads.forEach(function (h) {
        model
          .topicFamilies(d, h.k, state.detail, pq)
          .forEach((f) => seen.add(f));
      });
      return Array.from(seen);
    }

    /**
     * A list of families, optionally grouped by a second facet.
     *
     * @param {Object[]} families
     *   The families.
     * @param {string} id
     *   Identifier of the list, to remember how many rows are shown.
     * @return {string}
     *   HTML.
     */
    function familyList(families, id) {
      const rows = function (items, listId) {
        const cap = x.more[listId] || ROWS_FIRST;
        const left = items.length - cap;
        return `<ul class="topic__families">${items
          .slice(0, cap)
          .map(
            (f) =>
              `<li><button type="button" class="link" data-family="${esc(f.k)}">${esc(f.n)}</button> <span class="num muted">${
                f.c ? fmt(f.c) : "no KB content"
              }</span></li>`,
          )
          .join("")}</ul>${
          left > 0
            ? `<button type="button" class="link topic__more" data-more="${esc(listId)}">Show the remaining ${fmt(left)}</button>`
            : ""
        }`;
      };
      const by = x.group;
      if (!by) return rows(families, id);
      const groups = new Map();
      families.forEach(function (f) {
        const v = f.fx[by];
        const label = v ? v[1] || v[0] : "— not specified";
        if (!groups.has(label)) groups.set(label, []);
        groups.get(label).push(f);
      });
      return Array.from(groups)
        .sort((p, q) => q[1].length - p[1].length || p[0].localeCompare(q[0]))
        .map(
          ([label, items], i) =>
            `<p class="topic__group">${esc(FACET[by].plain)}: ${esc(label)} (${fmt(
              items.length,
            )})</p>${rows(items, `${id}~${i}`)}`,
        )
        .join("");
    }

    /**
     * One term of the tree with the terms and families beneath it.
     *
     * @param {Object} term
     *   The term ({d, k, n}).
     * @param {Object[]} pool
     *   The matching terms below the head of this tree.
     * @param {number} depth
     *   0 for the head.
     * @param {Object} pq
     *   The parsed query.
     * @return {string}
     *   HTML.
     */
    function node(term, pool, depth, pq) {
      const { d } = term;
      const below = pool.filter(
        (t) => t.k !== term.k && model.under(d, t.k, term.k),
      );
      const children = below.filter(
        (t) => !below.some((o) => o !== t && model.under(d, t.k, o.k)),
      );
      const families = model.topicFamilies(d, term.k, state.detail, pq);
      const id = `${d}|${term.k}`;
      const open = x.open[id] !== undefined ? x.open[id] : depth < OPEN_DEPTH;
      let mark = "·";
      if (families.length) mark = open ? "▾" : "▸";
      let inner = "";
      if (open) {
        const own = families.filter(
          (f) => !children.some((c) => model.carries(f, d, c.k)),
        );
        inner =
          children.map((c) => node(c, below, depth + 1, pq)).join("") +
          familyList(own, id);
      }
      return `<div class="topic__node">
          <div class="topic__line">
            <button type="button" class="topic__toggle" data-node="${esc(id)}" aria-expanded="${open}" aria-label="${
              open ? "Collapse" : "Expand"
            } ${esc(term.n)}">${mark}</button>
            <button type="button" class="link topic__term" data-lineage="${esc(id)}">${esc(term.n || term.k)}</button>
            <span class="num muted">${fmt(families.length)}</span>
          </div>
          ${open ? `<div class="topic__inner">${inner}</div>` : ""}
        </div>`;
    }

    /**
     * Redraw the view for the current query.
     */
    function render() {
      const { q } = state.filter;
      const title = $("explore-title");
      const count = $("explore-count");
      const tree = $("explore-tree");
      const blank = function (heading, text) {
        title.innerHTML = heading;
        count.textContent = "";
        tree.innerHTML = `<p class="muted">${text}</p>`;
        $("explore-anchors").innerHTML = "";
        $("explore-groups").innerHTML = "";
      };
      if (!q) {
        blank(
          "Type a word in the search box above — try <code>livestock</code>",
          "This view organises the registry around one word. Search for a crop, an animal, a need or a technique.",
        );
        return;
      }
      const found = model.search(q);
      const byFacet = {};
      found.heads.forEach(function (h) {
        (byFacet[h.d] = byFacet[h.d] || []).push(h);
      });
      const present = EXPLORE_ORDER.filter((d) => byFacet[d]);
      if (!present.length) {
        blank(
          `Nothing in the registry matches “${esc(q)}”`,
          "No facet value matches that word. Try a broader one, or use the Registry tab, which also searches family names and notations.",
        );
        return;
      }
      const { lin } = state.filter;
      const shown = {};
      present.forEach(function (d) {
        const chosen = byFacet[d].filter((h) => lin.has(h.key));
        shown[d] = chosen.length ? chosen : byFacet[d];
      });
      if (x.anchorQ !== q) {
        x.anchor = null;
        x.anchorQ = q;
      }
      if (!present.includes(x.anchor))
        x.anchor =
          present.find((d) => byFacet[d].some((h) => lin.has(h.key))) ||
          present[0];
      const drawn = x.all ? present : [x.anchor];
      const totals = {};
      present.forEach(function (d) {
        totals[d] = union(d, shown[d], found.pq);
      });

      $("explore-anchors").innerHTML = present
        .map(
          (d) =>
            `<button type="button" class="toggle toggle--facet" data-anchor="${d}" aria-pressed="${
              !x.all && d === x.anchor
            }"><span class="swatch" style="background:${FACET[d].color}"></span>${esc(
              FACET[d].plain,
            )}<span class="num">${fmt(totals[d].length)}</span></button>`,
        )
        .join("");
      if (drawn.includes(x.group)) x.group = null;
      $("explore-groups").innerHTML = EXPLORE_ORDER.filter(
        (d) => !drawn.includes(d),
      )
        .map(
          (d) =>
            `<button type="button" class="toggle toggle--facet" data-group="${d}" aria-pressed="${
              x.group === d
            }"><span class="swatch" style="background:${FACET[d].color}"></span>${esc(FACET[d].plain)}</button>`,
        )
        .join("");
      $("explore-all").setAttribute("aria-pressed", String(x.all));

      const everything = new Set();
      present.forEach((d) => totals[d].forEach((f) => everything.add(f)));
      const used = present.filter((d) => totals[d].length).length;
      title.innerHTML = `Everything about <strong>${esc(q)}</strong>`;
      count.textContent = `${fmt(everything.size)} ${
        everything.size === 1 ? "family" : "families"
      } in all, across ${used} ${used === 1 ? "part" : "parts"} of the description`;

      tree.innerHTML = drawn
        .map(function (d) {
          const total = totals[d].length;
          const hidden = byFacet[d].length - shown[d].length;
          let lead = `Organised by ${esc(FACET[d].ask)}. Broader headings first; the number beside a heading counts everything beneath it.`;
          if (hidden > 0)
            lead += ` Showing <strong>${
              shown[d].length === 1 ? "one sense" : `${shown[d].length} senses`
            }</strong> of the word out of ${byFacet[d].length} in this part. <button type="button" class="link" data-all-lineages>Show all ${byFacet[d].length}</button>`;
          let body;
          if (total) {
            const pool = found.terms.filter((t) => t.d === d && t.fam > 0);
            body = shown[d].map((h) => node(h, pool, 0, found.pq)).join("");
          } else {
            body = `<p class="muted">Nothing at this level of detail. ${
              state.detail < model.maxFacets
                ? "Move <em>How detailed?</em> to the right to include families that combine more aspects."
                : "The word appears in this part of the description, but no published family uses it that way."
            }</p>`;
          }
          return `<section class="topic__facet">
              <h3><span class="swatch" style="background:${FACET[d].color}"></span>${esc(
                FACET[d].plain,
              )} <span class="muted">${fmt(total)} ${total === 1 ? "family" : "families"}</span></h3>
              <p class="hint">${lead}</p>${body}
            </section>`;
        })
        .join("");
    }

    /**
     * Show the selected family in the side panel.
     */
    function onSelect() {
      const panel = $("explore-detail");
      panel.innerHTML = state.sel
        ? parts.detail.family(model, state.sel)
        : '<p class="muted">Click a family to see it</p>';
      panel.scrollTop = 0;
    }

    /**
     * Apply a click in the view.
     *
     * @param {MouseEvent} event
     *   The click.
     */
    function onClick(event) {
      C.dispatch(event, {
        "all-lineages": function () {
          state.filter.lin = new Set();
          ctx.refresh();
        },
        anchor(el) {
          x.anchor = el.dataset.anchor;
          x.all = false;
          render();
        },
        group(el) {
          x.group = x.group === el.dataset.group ? null : el.dataset.group;
          render();
        },
        "explore-all": function () {
          x.all = !x.all;
          render();
        },
        node(el) {
          x.open[el.dataset.node] = el.getAttribute("aria-expanded") !== "true";
          render();
        },
        more(el) {
          const id = el.dataset.more;
          x.more[id] = (x.more[id] || ROWS_FIRST) + ROWS_MORE;
          render();
        },
        lineage(el) {
          state.filter.lin = new Set([el.dataset.lineage]);
          ctx.show("list");
          ctx.refresh();
        },
        family(el) {
          ctx.select(el.dataset.family);
        },
      });
    }

    /**
     * Connect the view to its elements.
     */
    function bind() {
      $("view-explore").addEventListener("click", onClick);
    }

    return { markup, bind, render, onSelect };
  };
})(window);

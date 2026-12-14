/**
 * @param root
 * @file
 * The map: one family in the centre with its broader families above, its
 * narrower families below and its siblings beside it.
 */

(function (root) {
  const C = root.AtioFamilyBrowserCore;
  const { esc, fmt, clip, FACETS, FACET, BAND } = C;
  root.AtioFamilyBrowserParts = root.AtioFamilyBrowserParts || {};
  const parts = root.AtioFamilyBrowserParts;

  // Drawing area and the three rows of the map.
  const WIDTH = 1000;
  const HEIGHT = 700;
  const MID = WIDTH / 2;
  const ROW = { broader: 92, focus: 340, narrower: 566 };
  const SIBLING_X = [200, 800, 68, 932];
  const NODE_GAP = 126;
  const LABEL_MIN_X = 88;
  const LABEL_MAX_X = WIDTH - 88;
  // Above this many narrower families the labels are shortened.
  const CROWDED = 6;
  const TRAIL_NAME = 38;

  /**
   * How the circle of a family is drawn, by its attestation.
   */
  const NODE_STYLES = {
    empty: { fill: "none", stroke: "#6a5a7a", width: 1.5, dash: "2 2" },
    warrant: { fill: "#f1edf5", stroke: "#6a5a7a", width: 1.5, dash: "1 3" },
    thin: { fill: "#f1edf5", stroke: "#6a5a7a", width: 1.5, dash: "2 2" },
    mid: { fill: "#fdf0e2", stroke: "#e07614", width: 2, dash: "3 2" },
    strong: { fill: "#eaf1f8", stroke: "#116bac", width: 2, dash: "" },
  };

  /**
   * The drawing style of a family's circle.
   *
   * @param {Object} f
   *   The family.
   * @return {{fill: string, stroke: string, width: number, dash: string}}
   *   The style.
   */
  function nodeStyle(f) {
    if (f.c === 0) return NODE_STYLES.empty;
    const tone = BAND[f.s] ? BAND[f.s].tone : "strong";
    return NODE_STYLES[tone] || NODE_STYLES.strong;
  }

  /**
   * SVG attributes of a circle style.
   *
   * @param {Object} style
   *   Entry of NODE_STYLES.
   * @return {string}
   *   The attributes.
   */
  function strokeAttributes(style) {
    return `fill="${style.fill}" stroke="${style.stroke}" stroke-width="${style.width}"${
      style.dash ? ` stroke-dasharray="${style.dash}"` : ""
    }`;
  }

  /**
   * Radius of a family's circle; the area grows with its members.
   *
   * @param {Object} f
   *   The family.
   * @return {number}
   *   Between 9 and 34.
   */
  function radius(f) {
    return Math.min(34, Math.max(9, 9 + 1.8 * Math.sqrt(f.c)));
  }

  /**
   * Horizontal positions of the nodes of a row, centred.
   *
   * @param {number} n
   *   Number of nodes.
   * @param {number} widest
   *   Widest the row may be.
   * @return {number[]}
   *   One x per node.
   */
  function spread(n, widest) {
    if (n === 1) return [MID];
    const w = Math.min(widest, NODE_GAP * n);
    return Array.from({ length: n }, (_, i) => MID - w / 2 + (w * i) / (n - 1));
  }

  /**
   * Break a name into at most two short lines.
   *
   * @param {string} name
   *   The name.
   * @return {string[]}
   *   One or two lines; the second is cut when too long.
   */
  function twoLines(name) {
    const words = String(name).split(/\s+/);
    let first = "";
    let i = 0;
    while (i < words.length && `${first} ${words[i]}`.trim().length <= 18) {
      first = `${first} ${words[i]}`.trim();
      i += 1;
    }
    if (!first) {
      [first] = words;
      i = 1;
    }
    const rest = words.slice(i).join(" ");
    return rest ? [first, clip(rest, 20)] : [first];
  }

  /**
   * Create the map view.
   *
   * @param {Object} ctx
   *   The application.
   * @return {{markup: string, bind: Function, render: Function, onSelect: Function, search: Function, renderTrail: Function}}
   *   The view.
   */
  parts.map = function (ctx) {
    const { model, state, $ } = ctx;
    const m = state.map;

    const sample = (style) =>
      `<svg width="26" height="14" aria-hidden="true"><circle cx="13" cy="7" r="5.5" ${strokeAttributes(style)}></circle></svg>`;
    const line = (extra) =>
      `<svg width="26" height="14" aria-hidden="true"><line x1="1" y1="7" x2="25" y2="7" stroke="#116bac" ${extra}></line></svg>`;
    const legend = [
      [sample(NODE_STYLES.strong), "Strongly attested; the area shows members"],
      [sample(NODE_STYLES.mid), "Attested"],
      [sample(NODE_STYLES.thin), "Thinly attested"],
      [sample(NODE_STYLES.warrant), "Attested by an outside source"],
      [sample(NODE_STYLES.empty), "No innovation in the knowledge base"],
      [line('stroke-width="1.8"'), "Adds a facet"],
      [
        line(
          'stroke-width="1.8" stroke-dasharray="1 4" stroke-linecap="round"',
        ),
        "Narrower term, same facet",
      ],
      [line('stroke-width="4.4"'), "Second value, same facet (combined)"],
    ]
      .map(([icon, text]) => `<li>${icon}${esc(text)}</li>`)
      .join("");

    const markup = `<div class="view view--map" id="view-map" hidden>
        <aside class="panel side">
          <h3>How detailed?</h3>
          <p class="hint">Hides neighbours that combine more aspects than this, to thin a crowded map. The centred family and neighbours at its own level are always shown. Shared with the Explore tab.</p>
          ${ctx.detailDial("How many aspects a neighbouring family may combine")}
          <h3>Exploration trail</h3>
          <ol class="trail" id="trail"></ol>
          <h3>Facets</h3>
          <p class="hint">Click a facet to show or hide the relations drawn along it. ☰ opens its whole taxonomy as a tree.</p>
          <div class="stack" id="map-facets"></div>
          <h3>Reading the map</h3>
          <ul class="legend">${legend}</ul>
        </aside>
        <section class="panel stage">
          <p class="stage__title"><span id="map-title">Pick a family to centre the map</span><span id="map-count" class="muted"></span></p>
          <svg id="map" class="map" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-label="Neighbourhood of the family in focus"></svg>
        </section>
        <aside class="panel detail" id="map-detail"><p class="muted">Click a node to see the family</p></aside>
      </div>`;

    /**
     * Draw the facet toggles.
     */
    function renderFacets() {
      $("map-facets").innerHTML = FACETS.map(
        (facet) =>
          `<div class="facettoggle">
            <button type="button" class="toggle toggle--facet" data-map-facet="${facet.d}" aria-pressed="${
              m.on[facet.d] !== false
            }"><span class="swatch" style="background:${facet.color}"></span>${esc(facet.label)}</button>
            <button type="button" class="iconbutton" data-tree="${facet.d}" title="Open the whole ${esc(
              facet.label,
            )} taxonomy as a tree" aria-label="Open the whole ${esc(facet.label)} taxonomy as a tree">☰</button>
          </div>`,
      ).join("");
    }

    /**
     * Draw the list of the families visited.
     */
    function renderTrail() {
      $("trail").innerHTML = state.trail.length
        ? state.trail
            .map((f) =>
              f === state.sel
                ? `<li class="trail__here">${esc(clip(f.n, TRAIL_NAME))}</li>`
                : `<li><button type="button" class="link" data-trail="${esc(f.k)}">${esc(
                    clip(f.n, TRAIL_NAME),
                  )}</button></li>`,
            )
            .join("")
        : '<li class="muted">Nothing visited yet.</li>';
    }

    /**
     * The line between a broader and a narrower family.
     *
     * @param {number[]} from
     *   x and y of the upper end.
     * @param {number[]} to
     *   x and y of the lower end.
     * @param {Object} e
     *   The edge ({d, kind, label}).
     * @param {number|null} labelDy
     *   Vertical offset of the label from the middle; null for no label.
     * @return {string}
     *   SVG.
     */
    function link(from, to, e, labelDy) {
      const [x1, y1] = from;
      const [x2, y2] = to;
      const mid = (y1 + y2) / 2;
      const path = `M${x1} ${y1} C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`;
      const { color } = FACET[e.d];
      let svg;
      if (e.kind === "and")
        svg = `<path d="${path}" fill="none" stroke="${color}" stroke-opacity="0.8" stroke-width="4.4"></path><path d="${path}" fill="none" stroke="#fff" stroke-width="1.2"></path>`;
      else
        svg = `<path d="${path}" fill="none" stroke="${color}" stroke-opacity="0.8" stroke-width="1.8"${
          e.kind === "term"
            ? ' stroke-dasharray="1 4" stroke-linecap="round"'
            : ""
        }></path>`;
      if (labelDy !== null && e.label) {
        const sign = { term: "▸ ", and: "& " }[e.kind] || "+ ";
        const right = x2 > x1;
        svg += `<text class="map__edge" x="${(x1 + x2) / 2 + (right ? 10 : -10)}" y="${mid + labelDy}" text-anchor="${
          right ? "start" : "end"
        }" fill="${color}">${esc(clip(sign + e.label, 20))}</text>`;
      }
      return svg;
    }

    /**
     * The circle of a family with its name.
     *
     * @param {Object} f
     *   The family.
     * @param {number} x
     *   Centre x.
     * @param {number} y
     *   Centre y.
     * @param {{above: boolean, tight: boolean, drop: number, focus: boolean}} o
     *   above: name over the circle; tight: one short line; drop: extra
     *   distance of the name; focus: the family in the centre, named to the
     *   right of its circle, clear of the lines to the narrower families.
     * @return {string}
     *   SVG.
     */
    function node(f, x, y, o) {
      const r = radius(f);
      const size =
        f.c === 0
          ? `no KB members${f.ew ? `, ${fmt(f.ew)} patents` : ""}`
          : `${fmt(f.c)} ${f.c === 1 ? "innovation" : "innovations"}`;
      const names = o.tight ? [clip(f.n, 15)] : twoLines(f.n);
      const lx = o.focus
        ? x + r + 10
        : Math.min(LABEL_MAX_X, Math.max(LABEL_MIN_X, x));
      let top = o.above ? y - r - 30 : y + r + 14 + (o.drop || 0);
      if (o.focus) top = y - 6 * names.length + 4;
      const anchor = o.focus ? "start" : "middle";
      const step = o.focus ? 16 : 12;
      const text = `${names
        .map(
          (t, i) =>
            `<text class="map__name${o.focus && i === 0 ? " map__name--focus" : ""}" x="${lx}" y="${
              top + step * i
            }" text-anchor="${anchor}">${esc(t)}</text>`,
        )
        .join(
          "",
        )}<text class="map__size" x="${lx}" y="${top + step * names.length + 1}" text-anchor="${anchor}">${esc(size)}</text>`;
      return `<g class="map__node" data-family="${esc(f.k)}" tabindex="0" role="button" aria-label="${esc(
        f.n,
      )}, ${esc(size)}">
          <title>${esc(f.n)}\n${esc(f.k)} · ${esc(f.s)} · ${esc(size)}${
            f.kind === "combined" ? " · combined family" : ""
          }</title>
          <circle cx="${x}" cy="${y}" r="${r}" ${strokeAttributes(nodeStyle(f))}></circle>
          ${
            f.kind === "combined"
              ? `<circle cx="${x}" cy="${y}" r="${Math.max(3, r - 4)}" fill="none" stroke="#fff" stroke-width="1.4"></circle>`
              : ""
          }${text}
        </g>`;
    }

    /**
     * Draw the map around the selected family.
     */
    function render() {
      const svg = $("map");
      const focus = state.sel;
      renderFacets();
      renderTrail();
      if (!focus) {
        svg.innerHTML = "";
        $("map-title").textContent = "Pick a family to centre the map";
        $("map-count").textContent = "";
        return;
      }
      const near = model.neighbourhood(focus, m.on, state.detail);
      const crowded = near.children.length > CROWDED;
      const px = spread(near.parents.length, 840);
      const cx = spread(near.children.length, 940);
      const fr = radius(focus);
      const caption = (y, text) =>
        `<text class="map__row" x="16" y="${y}">${esc(text)}</text>`;
      let out =
        caption(30, "Broader") +
        caption(244, "In focus, with siblings") +
        caption(470, "Narrower");
      if (crowded)
        out += `<text class="map__size" x="16" y="488">${near.children.length} narrower families, one facet more each</text>`;
      near.parents.forEach(function (p, i) {
        out += link(
          [px[i], ROW.broader + radius(p.f)],
          [MID, ROW.focus - fr],
          p.e,
          i % 2 ? 14 : -6,
        );
      });
      near.children.forEach(function (c, i) {
        out += link(
          [MID, ROW.focus + fr],
          [cx[i], ROW.narrower - radius(c.f)],
          c.e,
          crowded ? null : [-4, 16][i % 2],
        );
      });
      near.parents.forEach(function (p, i) {
        out += node(p.f, px[i], ROW.broader, { above: true });
      });
      near.siblings.forEach(function (s, i) {
        // The outer two are named above, so that names do not overlap.
        out += node(s.f, SIBLING_X[i], ROW.focus, { above: i > 1 });
      });
      near.children.forEach(function (c, i) {
        out += node(c.f, cx[i], ROW.narrower, {
          tight: crowded,
          drop: near.children.length > 5 && i % 2 ? 36 : 0,
        });
      });
      out += node(focus, MID, ROW.focus, { focus: true });
      svg.innerHTML = out;
      $("map-title").innerHTML =
        `Neighbourhood of <strong>${esc(focus.n)}</strong>`;
      $("map-count").textContent =
        `${near.parents.length} broader, ${near.children.length} narrower, ${
          near.siblings.length
        } ${near.siblings.length === 1 ? "sibling" : "siblings"}`;
    }

    /**
     * Redraw the map and the side panel for the selected family.
     */
    function onSelect() {
      render();
      const panel = $("map-detail");
      panel.innerHTML = state.sel
        ? parts.detail.family(model, state.sel)
        : '<p class="muted">Click a node to see the family</p>';
      panel.scrollTop = 0;
    }

    /**
     * Centre the map on the best answer to the query and say what was found.
     *
     * The filters of the registry list do not apply here, only the query and
     * the selected lineages.
     */
    function search() {
      const { q } = state.filter;
      const note = ctx.$("search-note");
      if (!q) {
        note.textContent = "";
        return;
      }
      const found = model.search(q);
      const hits = model
        .registry({
          q,
          maxf: model.maxFacets,
          depth: model.maxDepth,
          fac: {},
          st: {},
          picks: [],
          lin: state.filter.lin,
          sort: "n",
        })
        .slice()
        .sort((x, y) => x.nf - y.nf);
      if (!hits.length) {
        const n = found.orphans.length;
        if (!n) note.textContent = `no family matches “${q}”`;
        else
          note.textContent = `${n === 1 ? "1 facet value matches" : `${n} facet values match`}, none heading a family — see the registry list`;
        return;
      }
      const what =
        hits.length === 1 ? "1 family" : `${fmt(hits.length)} families`;
      const { heads } = found;
      const chosen = heads.filter((h) => state.filter.lin.has(h.key));
      if (chosen.length === 1 && heads.length > 1)
        note.textContent = `${heads.length} lineages — showing 1, ${FACET[chosen[0].d].label} › ${chosen[0].n}, with ${what}. The strip above adds the others.`;
      else if (chosen.length > 1)
        note.textContent = `${what} in ${chosen.length} lineages — centred on the broadest`;
      else
        note.textContent = `${heads.length > 1 ? `all ${heads.length} lineages, ` : ""}${what} — centred on the broadest`;
      const [best] = hits;
      m.auto = best;
      if (state.sel !== best) ctx.select(best.k);
    }

    /**
     * Apply a click or a key press in the view.
     *
     * @param {Event} event
     *   The click, or Enter or Space on a node.
     */
    function onAct(event) {
      if (event.type === "keydown") {
        if (event.key !== "Enter" && event.key !== " ") return;
        if (!event.target.closest(".map__node")) return;
        event.preventDefault();
      }
      C.dispatch(event, {
        "map-facet": function (el) {
          const d = el.dataset.mapFacet;
          m.on[d] = m.on[d] === false;
          render();
        },
        tree(el) {
          ctx.openTree(el.dataset.tree, "");
        },
        trail(el) {
          ctx.select(el.dataset.trail, { keepTrail: true });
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
      $("view-map").addEventListener("click", onAct);
      $("view-map").addEventListener("keydown", onAct);
    }

    return { markup, bind, render, onSelect, search, renderTrail };
  };
})(window);

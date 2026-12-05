/**
 * @file
 * ATIO family browser: the application.
 *
 * The registry browser of the ATIO team's prototype (release 1.0 preview of
 * 27 November 2026): Registry, Explore a topic, Map, the taxonomy tree and the
 * term and family pop-ups. The code below the marker is the prototype's
 * script; read README.md in this module for the data files and the views.
 *
 * Changes against the prototype, so it can run inside a portal page:
 *  - it is a function, start(ROOT, DATA, options): ROOT is the shadow root
 *    that holds the browser's markup and styles, DATA the five data sets;
 *  - every DOM lookup goes through ROOT instead of document, and the
 *    delegated click handler listens on ROOT (events are retargeted at the
 *    shadow boundary, so document would only ever see the host element);
 *  - the data is passed in, not read from globals set by script tags;
 *  - show() is local, not a property of window;
 *  - the view and the selected family are kept in the page URL
 *    (#view=map&family=F1-U1.1.2), so a family can be linked and bookmarked.
 */

// This file follows the script of ATIO's prototype, so that a later version
// of the prototype can be merged in. Its structure is kept: functions are
// used before they are defined, loops use var, continue and for..in. The
// rules below are switched off for that reason, in this file only.
/* eslint-disable no-use-before-define, vars-on-top, no-var, block-scoped-var,
   no-redeclare, no-continue, no-restricted-syntax, guard-for-in, no-shadow,
   no-nested-ternary, no-loop-func, prefer-destructuring, no-func-assign,
   no-return-assign, no-cond-assign, no-empty, no-useless-concat */
(function (root) {
  /**
   * Start the browser.
   *
   * @param {ShadowRoot} ROOT
   *   Shadow root containing the browser markup (templates/…html.twig).
   * @param {{families: Array, taxonomies: Object, members: Object, records: Object, meta: Object}} DATA
   *   The data sets of one release (see README.md).
   * @param {{syncUrl: boolean, termUrl: string}} [options] termUrl: address of a term page with NOTATION as placeholder
   *   syncUrl false leaves the page URL alone (default true).
   * @return {{show: function(string), open: function(string): boolean, route: function(): Object}}
   *   Handle: switch view, open a family by notation, read the current route.
   */
  function start(ROOT, DATA, options) {
    options = options || {};
    let show;

    /* ---- prototype script (see the header for the changes) ------------------ */

    const $ = function (s) {
      return ROOT.querySelector(s);
    };
    const DIM = {
      f: { l: "Form", c: "#1c4767", q: "What kind of thing is it?" },
      m: {
        l: "Method",
        c: "#116bac",
        q: "By what technical mechanism does it work?",
      },
      p: {
        l: "Ideological approach",
        c: "#3f8f4a",
        q: "What is it committed to, beyond working?",
      },
      r: {
        l: "Output property",
        c: "#8a4fa8",
        q: "What is the delivered thing like?",
      },
      u: { l: "Use case", c: "#e07614", q: "What need does it serve?" },
      a: { l: "Application area", c: "#b0145f", q: "On what commodity?" },
    };
    const ORDER = ["f", "m", "p", "r", "u", "a"];
    const DIMNOT = {
      method: "m",
      use_case: "u",
      ideological_approach: "p",
      output_property: "r",
    };
    const SRC = {
      f: ["Forms taxonomy, extended with narrower nouns", "ATIO KB team"],
      m: [
        "Types taxonomy in adjective form, extended from the corpus and from the patent vocabulary",
        "Taxonomy Task Force",
      ],
      p: ["New vocabulary created for this scheme", "Taxonomy Task Force"],
      r: ["New vocabulary created for this scheme", "Taxonomy Task Force"],
      u: [
        "Use cases taxonomy, extended with 15 terms the corpus required",
        "Use case owners",
      ],
      a: ["CPC 2.1, groups and classes only", "UN Statistics Division"],
    };

    let FAM = [];
    let REC = [];
    let MEM = {};
    let TAX = {};
    const BYK = {};
    const KIDS = {};
    let sel = null;
    let shown = 60;
    // H.8: size now sets CONFIDENCE, not existence, so the three-status lifecycle is gone. A class
    // exists because the evidence attests it; the band says how heavily. `externally attested` and
    // `internally attested` sit below the attestation minimum and are vouched for by the ESS/PATSTAT
    // patent data and by our own superseded in-house taxonomies respectively.
    let META = {};
    const state = {
      q: "",
      maxf: 9,
      st: {
        "strongly attested": 1,
        attested: 1,
        "thinly attested": 1,
        "externally attested": 1,
        "internally attested": 1,
        "expert attested": 1,
        empty: 1,
      },
      sort: "n",
      picks: [],
      lin: {},
      // The two dials of ATIO's note on the size of the registry that the prototype did not have.
      // `fac`: the facets a family may be defined by (all by default). `depth`: how many levels of
      // its hierarchy a facet value may go down, counted as the segments of its notation (F1.7 = 2).
      fac: {},
      depth: 9,
      // `linQ` is the query the lineage selection was made for. Null and not '' so that the first
      // render with an empty box still runs syncLineageDefault() once.
      linQ: null,
    };

    // ONE LIST OF BANDS, in the order the release notes report them, with `empty` last because it is
    // a content state and not a warrant. The status toggle row, its order, `state.st`'s defaults and
    // the shapes drawn on the map all come from here.
    //
    // A hard-coded toggle row is how H.9's own new band came to be filtered out of the registry list
    // by DEFAULT. `expert attested` had no button, so `state.st['expert attested']` was undefined and
    // `matches()` dropped every one of the 44 expert-attested classes that hold records - while the
    // lineage chip beside the list went on counting them, so a chip reading 696 produced a list of
    // 681. The band was in the release, in the spec and in the verifier, and invisible in the one
    // place a reader would look for it. The toggles are now derived from the bands present in the
    // build, and a band this list does not know is appended rather than dropped.
    const BANDS = [
      "strongly attested",
      "attested",
      "thinly attested",
      "externally attested",
      "internally attested",
      "expert attested",
    ];
    // The bands that stand on a warrant rather than on a record count - `BANDS_BY_WARRANT` in
    // floors5.py. They are drawn alike, because what they share is what the reader needs to know:
    // the class is not here because text evidence reached a floor.
    const WARRANT = {
      "externally attested": 1,
      "internally attested": 1,
      "expert attested": 1,
    };
    const BANDLAB = {
      "strongly attested": "Strongly attested",
      attested: "Attested",
      "thinly attested": "Thinly attested",
      "externally attested": "Externally attested",
      "internally attested": "Internally attested",
      "expert attested": "Expert attested",
      empty: "No KB content",
    };

    // H.9: search results grouped by LINEAGE.
    //
    // "animal" matches 38 terms across five facets and "livestock" 12, and the old search flattened
    // all of it into one ranked list of families - so there was no way to see that the hits answer
    // different questions: innovations FOR animals (A021 Live animals), innovations ABOUT animal
    // products (A0221 raw milk), and the activity of raising them (U1.2 livestock production). Worse,
    // ranking ignored LEVEL entirely, so `U1.2.2 livestock monitoring` (7 families) could outrank its
    // own parent `U1.2` (315).
    //
    // A lineage head is a matched term with no matched ancestor in the same facet. Its lineage is
    // itself plus every matched term beneath it, broader first. Heads are offered as tabs; selecting
    // one or more narrows both the list and the map, which is the point - choose the sense once and
    // switch views without losing it.
    function lineages(q) {
      const ts = synResolve(q).terms.filter(function (t) {
        return t.fam > 0;
      });
      const heads = ts.filter(function (t) {
        return !ts.some(function (o) {
          return o !== t && o.d === t.d && under(t.k, o.k);
        });
      });
      heads.forEach(function (h) {
        h.kids = ts
          .filter(function (o) {
            return o !== h && o.d === h.d && under(o.k, h.k);
          })
          .sort(function (a, b) {
            return a.k.length - b.k.length || a.k.localeCompare(b.k);
          });
        // The number on a chip must be the number you GET when you click it, so the query counts
        // too: A021 Live animals reaches 963 families but only 760 of them also match "animal", and a
        // chip promising 963 that yields 760 is the kind of number this registry does not publish.
        h.reach = FAM.filter(function (f) {
          const v = f.fx[h.d];
          if (!v) return false;
          const vals = f.cv && f.cd && DIMNOT[f.cd] === h.d ? f.cv : [v[0]];
          if (
            !vals.some(function (x) {
              return under(x, h.k);
            })
          )
            return false;
          return qhit(f, q);
        }).length;
      });
      heads.sort(function (a, b) {
        return b.reach - a.reach || ORDER.indexOf(a.d) - ORDER.indexOf(b.d);
      });
      return heads;
    }
    // '|' and not U+0000: this key is written into a data- attribute, and an HTML attribute cannot
    // carry a NUL - the parser drops it, so the key read back on click never split and every lineage
    // selection matched nothing. No notation contains a pipe.
    function linKey(t) {
      return `${t.d}|${t.k}`;
    }
    // `lineages()` runs a full 11,755-row scan per head to compute `reach`, and four callers want the
    // same answer for the same query in one render. Memoised on the query string, which is the whole
    // of its input.
    let _linCache = { q: null, v: null };
    function lineagesCached(q) {
      if (_linCache.q === q) return _linCache.v;
      _linCache = { q, v: lineages(q) };
      return _linCache.v;
    }
    // ONE LINEAGE BY DEFAULT. A word like "livestock" heads lineages in four different facets, and
    // showing all of them at once is what made every view crowded: the list, the map's neighbourhood
    // and the Explore tree each carried four unrelated senses of the same word side by side. A new
    // query now preselects the single largest - `lineages()` already sorts by reach, so that is
    // heads[0] - and every view says so and offers the rest in one click. Preselected, not hidden:
    // the strip names the number it is not showing, because a view that quietly drops results is the
    // failure this browser has already shipped once.
    //
    // This runs BEFORE anything reads state.lin. The preselect belongs here and not in
    // renderLineages(), which render() calls AFTER it has already filtered the list - so a preselect
    // made there would take effect one keystroke late and the count beside it would be stale.
    function syncLineageDefault() {
      if (state.linQ === state.q) return;
      state.linQ = state.q;
      state.lin = {};
      if (!state.q) return;
      const heads = lineagesCached(state.q);
      if (heads.length < 2) return;
      // WHICH one. Use case first when the word heads a lineage there, because that is the facet a
      // reader is usually asking from - "everything about livestock" means the needs livestock
      // innovation serves before it means the commodity - and it is the preference already written
      // into EXP_ORDER for the Explore tab's anchor. Otherwise the largest, which is heads[0] since
      // `lineages()` sorts by reach. For "livestock" the two disagree: Application area › Live
      // animals reaches 696 families and Use case › livestock production 634, and it is the second
      // that answers the question the word was typed to ask.
      const pref =
        heads.filter(function (h) {
          return h.d === "u";
        })[0] || heads[0];
      state.lin[linKey(pref)] = true;
    }
    function linActive() {
      const o = [];
      for (const k in state.lin) if (state.lin[k]) o.push(k);
      return o;
    }
    function inSelectedLineage(f) {
      const act = linActive();
      if (!act.length) return true;
      for (let i = 0; i < act.length; i++) {
        const pr = act[i].split("|");
        const d = pr[0];
        var k = pr[1];
        const v = f.fx[d];
        if (!v) continue;
        const vals = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [v[0]];
        if (
          vals.some(function (x) {
            return under(x, k);
          })
        )
          return true;
      }
      return false;
    }

    // H.9: the data arrives through <script src="*.js"> tags in the HEAD, each assigning a global.
    // It used to be fetched. Chrome blocks fetch() of a local file when the page itself was opened from
    // file://, so double-clicking index.html reported "the registry data could not be loaded" on every
    // release - it only ever worked when served over HTTP, which is how it was always tested. A script
    // tag is not subject to that restriction, so this now works both ways with no server.
    // Deferred to DOMContentLoaded, and that is not decoration. The loader this replaced was a
    // Promise.then, so it ran AFTER every top-level statement in this script had executed. Running the
    // same body synchronously at this point in the file instead meant `state`, `DIM` and the rest were
    // still undefined - the page rendered its 11,656 rows and then threw on the first search, reading
    // 'dims' and 'q' of undefined. Converting async to sync silently changed the execution order.
    // Data arrives as an argument (fetched by js/browser.js) instead of through
    // globals set by <script> tags; the caller runs init() once everything below
    // is defined, which is the ordering the prototype got from DOMContentLoaded.
    function init() {
      FAM = DATA.families;
      REC = (DATA.records && DATA.records.t) || [];
      MEM = DATA.members || {};
      TAX = DATA.taxonomies;
      META = DATA.meta || {};
      buildHaystacks();
      FAM.forEach(function (f) {
        BYK[f.k] = f;
      });
      FAM.forEach(function (f) {
        (f.b || []).forEach(function (b) {
          (KIDS[b] = KIDS[b] || []).push(f.k);
        });
      });
      boot();
    }

    function esc(s) {
      return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
      });
    }
    function num(n) {
      return n.toLocaleString("en-US");
    }
    // LIVE TERMS ONLY. A retired term (R31: retired in place, notation reserved for ever) heads no
    // family and cannot be selected — the tree already refuses it — so counting it as vocabulary
    // tells the reader the registry can say something it cannot. Owner's ruling, 18 Nov 2026:
    // retired terms are excluded everywhere. 41 of them, all Form-Type, from the purity round;
    // the header read 672 where the live vocabulary is 631, and Form-Type 110 where it is 69.
    function nlive(d) {
      return Object.keys(TAX[d]).filter(function (k) {
        return !TAX[d][k].ret;
      }).length;
    }

    function boot() {
      let conf = 0;
      let prov = 0;
      let cand = 0;
      let extn = 0;
      let intn = 0;
      let gaps = 0;
      let terms = 0;
      let comb = 0;
      let att = 0;
      let direct = 0;
      FAM.forEach(function (f) {
        if (f.s === "strongly attested") conf++;
        else if (f.s === "attested") prov++;
        else if (f.s === "thinly attested") cand++;
        else if (f.s === "internally attested") intn++;
        else extn++;
        if (f.c === 0) gaps++;
        if (f.c === 0 && f.ew) att++;
        if (f.kind === "combined") comb++;
        if (f.dr > 0) direct++;
      });
      ORDER.forEach(function (d) {
        terms += nlive(d);
      });
      // The granularity ceiling comes from the DATA, not from a constant. It was hard-coded to 4,
      // and version H.7's R43 produced the registry's first five-facet families - five of them,
      // which were then unreachable at any slider setting. Deriving it means a future release that
      // goes deeper cannot hide families behind a stale maximum.
      let maxnf = 1;
      FAM.forEach(function (f) {
        if (f.nf > maxnf) maxnf = f.nf;
      });
      const sl = $("#maxf");
      sl.max = String(maxnf);
      sl.value = String(maxnf);
      state.maxf = maxnf;
      $("#maxfl").textContent =
        maxnf === 1 ? "1 facet only" : `up to ${maxnf} facets`;
      // The Explore/Map dial's ceiling is derived from the same figure, and its opening position is
      // GRAN_DEFAULT clamped to it. Both sliders carry max="5" in the markup as a fallback for a
      // page opened without data; this is the authoritative value.
      // "Defined by": one toggle per facet. The registry holds a family for every combination of
      // facets, so switching a facet off is a filter: families that use it are left out.
      ORDER.forEach(function (d) {
        state.fac[d] = 1;
      });
      $("#factog").innerHTML = ORDER.map(function (d) {
        return `<button data-fac="${d}" aria-pressed="true">${esc(
          DIM[d].l,
        )}</button>`;
      }).join("");
      // "Depth of values": its ceiling comes from the data, like the facet slider's.
      let maxdp = 1;
      FAM.forEach(function (f) {
        const l = familyDepth(f);
        if (l > maxdp) maxdp = l;
      });
      const ds = $("#depth");
      ds.max = String(maxdp);
      ds.value = String(maxdp);
      state.depth = maxdp;
      $("#depthl").textContent = "all levels";
      // The status toggles, derived from the bands this build actually contains. See BANDS.
      const seenB = {};
      FAM.forEach(function (f) {
        if (f.s) seenB[f.s] = 1;
      });
      const bands = BANDS.filter(function (b) {
        return seenB[b];
      });
      Object.keys(seenB).forEach(function (b) {
        if (bands.indexOf(b) < 0) bands.push(b);
      });
      state.st = {};
      bands.forEach(function (b) {
        state.st[b] = 1;
      });
      state.st.empty = 1;
      $("#sttog").innerHTML = bands
        .concat(["empty"])
        .map(function (b) {
          return `<button data-st="${esc(b)}" aria-pressed="true">${esc(
            BANDLAB[b] || b,
          )}</button>`;
        })
        .join("");

      GRAN_MAX = maxnf;
      exp.gran = Math.min(GRAN_DEFAULT, maxnf);
      ["exp", "map"].forEach(function (p) {
        const gs = $(`#${p}-gran`);
        if (gs) {
          gs.max = String(maxnf);
          gs.value = String(exp.gran);
        }
      });
      // And label them now. syncGran() was only ever reached from a render of the Explore tab or from
      // moving a slider, so the Map's dial sat under a blank label until the reader visited Explore -
      // a control showing a position with no statement of what that position does. Same defect as
      // the Explore label had, in the other tab.
      syncGran();
      // H.9: heading and lede are DERIVED. Every number below is computed from the data this page
      // just loaded; only the version and date come from meta.json, written by browser_data.py from
      // releases.csv. The previous hand-written copy said "version H.7 ... 11,450 classes" on a build
      // of 11,656 - the stat row beside it was right the whole time, because it was computed.
      const _v = META.v ? ` , version ${META.v}` : "";
      let _dt = "";
      if (META.d) {
        const _p = META.d.split("-");
        const _mn = [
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
        ][parseInt(_p[1], 10) - 1];
        _dt = ` as built on ${parseInt(_p[2], 10)} ${_mn} ${_p[0]}`;
      }
      $("#h1").textContent =
        `Innovation families${META.v ? `, version ${META.v}` : ""}`;
      // Written for a visitor of the portal. The prototype's text explained how the registry was
      // built; that account is in ATIO's release notes.
      $("#lede").innerHTML =
        `An innovation family groups agrifood innovations that share what they are, how they work and ` +
        `what they are for. Each family is a combination of values from up to six facets: form, method, ` +
        `ideological approach, output property, use case and application area. This is ATIO\u2019s ` +
        `registry${_dt}: <strong>${num(FAM.length)} families</strong>${
          REC.length
            ? ` over ${num(REC.length)} innovations of the ATIO knowledge base`
            : ""
        }. ` +
        `Narrow the list with the filters, start from a word in <em>Explore a topic</em>, or open ` +
        `<em>Map</em> to see the families around one family. A broad family counts every innovation of ` +
        `the narrower families beneath it, so the numbers do not add up. <strong>${num(
          gaps,
        )} families have no innovation in the knowledge base yet</strong>; they rest on patent data, ` +
        `earlier taxonomies or an expert source, and their status says which.`;
      $("#stats").innerHTML =
        `${
          tile(FAM.length, "Families") +
          (REC.length ? tile(REC.length, "ATIO KB innovations") : "") +
          tile(terms, "Facet terms") +
          tile(conf, "Strongly attested") +
          tile(prov, "Attested") +
          tile(cand, "Thinly attested") +
          tile(extn, "Externally attested") +
          tile(intn, "Internally attested")
        }<div class="o"><b>${num(gaps)}</b>Without members</div>` +
        `<div class="o"><b>${num(
          FAM.length - direct,
        )}</b>Never the narrowest class</div>${tile(
          comb,
          "Combined families",
        )}`;
      buildRef();
      bind();
      render();
      initMap();
    }
    function tile(n, l) {
      return `<div><b>${num(n)}</b>${l}</div>`;
    }

    function buildRef() {
      let h =
        "<tr><th>Facet</th><th>The question it answers</th><th>Terms</th><th>Used by families</th><th>Source vocabulary</th><th>Owner</th></tr>";
      ORDER.forEach(function (d) {
        const used = {};
        FAM.forEach(function (f) {
          if (f.fx[d]) used[f.fx[d][0]] = 1;
        });
        h +=
          `<tr><td><span style="display:inline-block;width:9px;height:9px;border-radius:50%;background:${
            DIM[d].c
          };margin-right:7px"></span><b>${DIM[d].l}</b>` +
          `<button class="treebtn" data-tree="${d}" title="Open the ${
            DIM[d].l
          } taxonomy as a tree" aria-label="Open the ${
            DIM[d].l
          } taxonomy as a tree" style="width:auto;padding:2px 9px;font:600 11px var(--sans)">\u2630 tree</button></td>` +
          `<td>${DIM[d].q}</td><td class="n">${num(
            nlive(d),
          )}</td><td class="n">${num(Object.keys(used).length)}</td>` +
          `<td>${SRC[d][0]}</td><td>${SRC[d][1]}</td></tr>`;
      });
      $("#reftbl").innerHTML = h;
      $("#reftbl").onclick = function (e) {
        const b = e.target.closest("[data-tree]");
        if (b) openTree(b.dataset.tree);
      };
    }

    /* ---------------- taxonomy tree ---------------- */
    const treeState = { d: null, open: {}, q: "", showRetired: false };
    function famCounts(d) {
      const c = {};
      FAM.forEach(function (f) {
        const v = f.fx[d];
        if (!v) return;
        const ks = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [v[0]];
        ks.forEach(function (k) {
          c[k] = (c[k] || 0) + 1;
        });
      });
      return c;
    }
    function kidsOf(d) {
      const kids = {};
      const roots = [];
      Object.keys(TAX[d]).forEach(function (n) {
        const b = (TAX[d][n].b || []).filter(function (x) {
          return TAX[d][x];
        });
        if (!b.length) roots.push(n);
        else (kids[b[0]] = kids[b[0]] || []).push(n);
      });
      function srt(a, b) {
        return a.localeCompare(b, undefined, { numeric: true });
      }
      roots.sort(srt);
      Object.keys(kids).forEach(function (k) {
        kids[k].sort(srt);
      });
      return { kids, roots };
    }
    function openTree(d, focus) {
      // `focus` opens the tree already narrowed to one notation - how a search result for a term
      // that heads no family hands the reader straight to its place in the hierarchy.
      treeState.d = d;
      treeState.q = focus ? String(focus).toLowerCase() : "";
      treeState.showRetired = false;
      const nret = Object.keys(TAX[d]).filter(function (k) {
        return TAX[d][k].ret;
      }).length;
      const t = kidsOf(d);
      treeState.tree = t;
      treeState.counts = famCounts(d);
      // Opens collapsed to the first level. A facet with a single top term (Form: "Innovation") opens
      // that one, since a lone closed node would show nothing; facets with several roots show just them.
      treeState.open = {};
      if (t.roots.length === 1) treeState.open[t.roots[0]] = 1;
      const ovl = document.createElement("div");
      ovl.className = "ovl";
      ovl.id = "treeovl";
      ovl.innerHTML =
        `<div class="modal" role="dialog" aria-modal="true" aria-label="${
          DIM[d].l
        } taxonomy">` +
        `<header><h3>${
          DIM[d].l
        }</h3><button class="x" id="treex">Close</button>` +
        `<div class="sub">${DIM[d].q} — ${num(
          nlive(d),
        )} terms. Click a term to filter the registry by it. ` +
        `<span style="color:var(--orange)">\u2197</span> marks a term with more than one broader term. ` +
        `Terms retired into another facet are hidden: they head no family and are kept only so that no notation moves (R17, R31). The published taxonomy marks them with a <code>retired</code> column. Tick the box to see them.</div>` +
        `<div class="tools"><input id="treeq" type="search" placeholder="Find a term…" aria-label="Find a term">` +
        `<button id="treeall">Expand all</button><button id="treenone">Collapse all</button>${
          nret
            ? `<label style="font-size:12px;color:var(--muted);display:flex;gap:5px;align-items:center;white-space:nowrap">` +
              `<input type="checkbox" id="treeret"> show ${
                nret
              } retired</label>`
            : ""
        }</div></header>` +
        `<div class="tree" id="treebody"></div></div>`;
      ROOT.appendChild(ovl);
      drawTree();
      $("#treex").onclick = closeTree;
      ovl.addEventListener("click", function (e) {
        if (e.target === ovl) closeTree();
      });
      document.addEventListener("keydown", escTree);
      if (treeState.q) $("#treeq").value = treeState.q;
      $("#treeq").addEventListener("input", function (e) {
        treeState.q = e.target.value.trim().toLowerCase();
        drawTree();
      });
      $("#treeall").onclick = function () {
        Object.keys(TAX[treeState.d]).forEach(function (n) {
          treeState.open[n] = 1;
        });
        drawTree();
      };
      $("#treenone").onclick = function () {
        treeState.open = {};
        drawTree();
      };
      const rc = ROOT.getElementById("treeret");
      if (rc)
        rc.onchange = function (e) {
          treeState.showRetired = e.target.checked;
          drawTree();
        };
      $("#treeq").focus();
    }
    function escTree(e) {
      if (e.key === "Escape") closeTree();
    }
    function closeTree() {
      const o = ROOT.getElementById("treeovl");
      if (o) o.remove();
      document.removeEventListener("keydown", escTree);
    }
    function drawTree() {
      const { d } = treeState;
      const T = TAX[d];
      const t = treeState.tree;
      const { counts } = treeState;
      const { q } = treeState;
      let show = null;
      if (q) {
        show = {};
        Object.keys(T).forEach(function (n) {
          if (
            T[n].n.toLowerCase().indexOf(q) < 0 &&
            n.toLowerCase().indexOf(q) < 0
          )
            return;
          show[n] = 1;
          let stack = (T[n].b || []).slice();
          while (stack.length) {
            const p = stack.pop();
            if (!T[p] || show[p] === 2) continue;
            show[p] = show[p] || 2;
            treeState.open[p] = 1;
            stack = stack.concat(T[p].b || []);
          }
        });
      }
      function branch(n) {
        if (show && !show[n]) return "";
        if (T[n].ret && !treeState.showRetired) return "";
        const kids = (t.kids[n] || []).filter(function (k) {
          return !show || show[k];
        });
        const op = treeState.open[n];
        const multi =
          (T[n].b || []).filter(function (x) {
            return T[x];
          }).length > 1;
        const rt = T[n].ret;
        let h =
          `<li><div class="tnode${multi ? " multi" : ""}${
            rt ? " retired" : ""
          }">${
            kids.length
              ? `<button class="tw" data-t="${esc(n)}" aria-expanded="${
                  op ? "true" : "false"
                }">${op ? "\u25be" : "\u25b8"}</button>`
              : '<span class="tw leaf">\u00b7</span>'
          }<button class="tl" data-pick="${esc(n)}"${
            rt
              ? ' title="retired in place: heads no family, keeps its notation"'
              : ""
          }>${esc(T[n].n)}</button>` +
          `<span class="tn">${esc(n)}</span>` +
          `<button class="info" data-term="${esc(n)}" data-td="${
            d
          }" title="Definition, ` +
          `metadata and example innovations">i</button>${
            rt ? `<span class="rtag">retired \u2192 ${esc(rt)}</span>` : ""
          }<span class="tc">${
            rt
              ? ""
              : counts[n]
                ? `${num(counts[n])} fam.`
                : '<span style="opacity:.5">no family</span>'
          }</span></div>`;
        if (op && T[n].d)
          h += `<p class="tdef">${esc(T[n].d)}${defsrc(T[n])}</p>`;
        if (kids.length && op) h += `<ul>${kids.map(branch).join("")}</ul>`;
        return `${h}</li>`;
      }

      // A definition with no stated source reads as authoritative whether it is or not. `ds` is the
      // source tier's name from the vocabulary register, `dc` the citation text where there is one.
      // 387 of the 672 terms come from a named authority (CPC 2.1, FAO, other UN agencies, OECD/EU
      // and the CG centres, research centres, journals); 285 are self-authored and now say so.
      function defsrc(e) {
        if (!e || !e.ds)
          return '<span class="dsrc dsrc-none">source not recorded</span>';
        let s = `<span class="dsrc">Definition source: ${esc(e.ds)}</span>`;
        if (e.dc) s += `<span class="dcit">${esc(e.dc)}</span>`;
        return s;
      }
      const body = $("#treebody");
      body.innerHTML = `<ul>${t.roots.map(branch).join("")}</ul>`;
      body.onclick = function (e) {
        const inf = e.target.closest("button.info[data-term]");
        if (inf) {
          openTermModal(inf.dataset.td, inf.dataset.term, inf);
          return;
        }
        const tw = e.target.closest(".tw[data-t]");
        if (tw) {
          var n = tw.dataset.t;
          treeState.open[n] = !treeState.open[n];
          drawTree();
          return;
        }
        const pk = e.target.closest("[data-pick]");
        if (pk) {
          var n = pk.dataset.pick;
          if (TAX[d][n].ret) return; // a retired term heads no family; selecting it would return nothing
          state.picks = state.picks.filter(function (p) {
            return p.d !== d;
          });
          state.picks.push({ d, k: n, n: TAX[d][n].n });
          state.q = "";
          $("#q").value = "";
          shown = 60;
          closeTree();
          // One call, not three hand-set properties: this block hid the map and set two tabs by hand,
          // so adding a third view left the Explore pane on screen underneath a Registry tab that
          // claimed to be selected. Every view change goes through show().
          show("list");
          render();
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      };
    }

    function bind() {
      $("#q").addEventListener("input", function (e) {
        state.q = e.target.value.trim().toLowerCase();
        shown = 60;
        render();
        // On the map the list is hidden, so filtering it alone looked like the search was broken.
        // Here the search CENTRES the map on the best match instead.
        if (onMapNow()) searchOnMap();
        // Explore is driven entirely by the query, so it has to be redrawn on every keystroke; the
        // anchor facet is re-chosen each time because the word may have moved to another facet.
        if (!$("#expwrap").hidden) renderExplore();
      });
      // `change` as well as `input`: a click on the slider's track fires only `change` in some
      // browsers, which is one of the two ways this control appeared not to respond.
      ["input", "change"].forEach(function (ev) {
        $("#maxf").addEventListener(ev, function (e) {
          state.maxf = +e.target.value;
          shown = 60;
          $("#maxfl").textContent =
            state.maxf === 1 ? "1 facet only" : `up to ${state.maxf} facets`;
          render();
        });
      });
      $("#sort").addEventListener("change", function (e) {
        state.sort = e.target.value;
        shown = 60;
        render();
      });
      $("#factog").addEventListener("click", function (e) {
        const b = e.target.closest("button");
        if (!b) return;
        const k = b.dataset.fac;
        // Form is part of every family, so a view without it would be empty.
        if (k === "f") return;
        state.fac[k] = !state.fac[k];
        b.setAttribute("aria-pressed", state.fac[k] ? "true" : "false");
        shown = 60;
        render();
      });
      ["input", "change"].forEach(function (ev) {
        $("#depth").addEventListener(ev, function (e) {
          state.depth = +e.target.value;
          shown = 60;
          $("#depthl").textContent =
            state.depth >= +e.target.max
              ? "all levels"
              : state.depth === 1
                ? "top level only"
                : `up to level ${state.depth}`;
          render();
        });
      });
      $("#sttog").addEventListener("click", function (e) {
        const b = e.target.closest("button");
        if (!b) return;
        const k = b.dataset.st;
        state.st[k] = !state.st[k];
        b.setAttribute("aria-pressed", state.st[k] ? "true" : "false");
        shown = 60;
        render();
      });
    }

    // ---- synonym-aware search, per A28 section 3 -------------------------------------------------
    // H.7 published a weighted label pool on every facet value - the preferred noun, the preferred
    // adjectival form, the authored synonyms, the former names - and the browser searched none of it.
    // So `index insurance` returned nothing although it is a published label of F6.2.2 Insurance
    // services, which heads three families. Two things are wired here:
    //
    //   1. the pool is searched, and a hit is RANKED BY ITS BEST-MATCHING LABEL, never by the sum of
    //      its labels: five weak synonym hits must not outrank one family name;
    //   2. a term that matches and heads no family is reported as that, with the number of records
    //      sitting under it. `index-based` is the case in point - Method M2.3.1 carries 5 records and
    //      no family reaches the floor - and silence was indistinguishable from a typo.
    //
    // The haystack is built once per load, not per keystroke; the query is resolved against the
    // taxonomies once per query and cached.
    function buildHaystacks() {
      let n = 0;
      FAM.forEach(function (f) {
        let h = `${f.n.toLowerCase()} ${f.k.toLowerCase()}`;
        for (var d in f.fx) {
          h += ` ${f.fx[d][1].toLowerCase()}`;
          const ks = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [f.fx[d][0]];
          ks.forEach(function (k) {
            const e = (TAX[d] || {})[k];
            if (e && e.sy)
              e.sy.forEach(function (p) {
                h += ` ${p[0].toLowerCase()}`;
                n++;
              });
          });
        }
        f._h = h;
      });
      return n;
    }
    let QC = { q: null };
    function synResolve(q) {
      if (QC.q === q) return QC;
      const val = {};
      const terms = [];
      const byk = {};
      ORDER.forEach(function (d) {
        const T = TAX[d] || {};
        for (const k in T) {
          const e = T[k];
          var best = 0;
          var lab = "";
          var typ = "";
          // H.9: a label matches if it contains ANY positive term of the query and no excluded one.
          // Before the operators existed this was one substring test against the whole query string.
          var P = parseQ(q);
          var anyPos = function (t) {
            t = t.toLowerCase();
            for (let z = 0; z < P.not.length; z++)
              if (t.indexOf(P.not[z]) >= 0) return false;
            for (let z2 = 0; z2 < P.pos.length; z2++)
              if (t.indexOf(P.pos[z2]) >= 0) return true;
            return false;
          };
          if (e.n && anyPos(e.n)) {
            best = 1;
            lab = e.n;
            typ = "preferred label";
          }
          (e.sy || []).forEach(function (p) {
            if (anyPos(p[0]) && p[1] > best) {
              best = p[1];
              lab = p[0];
              typ =
                p[1] >= 0.9
                  ? "other preferred form"
                  : p[1] >= 0.6
                    ? "synonym"
                    : "former name";
            }
          });
          if (best <= 0) continue;
          if (!val[d]) val[d] = {};
          val[d][k] = { w: best, l: lab };
          const t = {
            d,
            k,
            n: e.n,
            w: best,
            l: lab,
            typ,
            rc: e.rc || 0,
            fam: 0,
          };
          terms.push(t);
          byk[`${d}\u0000${k}`] = t;
        }
      });
      FAM.forEach(function (f) {
        for (var d in f.fx) {
          const ks = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [f.fx[d][0]];
          ks.forEach(function (k) {
            const t = byk[`${d}\u0000${k}`];
            if (t) t.fam++;
          });
        }
      });
      QC = { q, val, terms };
      return QC;
    }
    // H.9: `under` is the ONE descent test, and it exists because there were two hierarchies and one
    // rule. Five facets notate hierarchy with dots (U1.2 -> U1.2.7); Application area is CPC and
    // notates it by PREFIX with no dots at all (A021 -> A0211 -> A02111). The old pick filter tested
    // only `x.indexOf(k+'.')===0`, so filtering on an Application area ANCESTOR silently matched
    // nothing but the exact value - picking `A021 Live animals` showed its own 551 families and hid
    // every one of its descendants'. Nothing reported it because an empty descendant set looks like a
    // narrow filter working.
    function under(val, anc) {
      if (val === anc) return true;
      if (val.indexOf(`${anc}.`) === 0) return true; // dotted facets
      return (
        anc.indexOf(".") < 0 &&
        val.indexOf(".") < 0 &&
        val.indexOf(anc) === 0 &&
        val.length > anc.length
      );
    }

    // H.9: query operators. Bare whitespace still means AND, so no query that worked before changes
    // its meaning. Added: "quoted phrases", an explicit OR, and -exclusion. Asked for because "animal"
    // matches 38 terms across five facets and there was no way to say which sense you meant.
    let PQ = { q: null };
    function parseQ(q) {
      if (PQ.q === q) return PQ;
      const toks = [];
      const re = /"([^"]*)"|(\S+)/g;
      let m;
      while ((m = re.exec(q)))
        toks.push(
          m[1] !== undefined
            ? { t: m[1].toLowerCase(), p: true }
            : { t: m[2].toLowerCase(), p: false },
        );
      const and = [];
      const ors = [];
      const not = [];
      for (let i = 0; i < toks.length; i++) {
        const x = toks[i];
        if (!x.p && x.t === "or") {
          // join what came before with the alternatives that follow: a OR b OR c is one group
          const grp = [];
          const prev = and.pop();
          if (prev !== undefined) grp.push(prev);
          let j = i + 1;
          while (j < toks.length) {
            grp.push(toks[j].t.replace(/^-/, ""));
            if (
              j + 1 < toks.length &&
              !toks[j + 1].p &&
              toks[j + 1].t === "or"
            ) {
              j += 2;
              continue;
            }
            break;
          }
          if (grp.length) ors.push(grp);
          i = j;
          continue;
        }
        if (!x.p && x.t.charAt(0) === "-" && x.t.length > 1) {
          not.push(x.t.slice(1));
          continue;
        }
        if (x.t) and.push(x.t);
      }
      let pos = and.slice();
      ors.forEach(function (g) {
        pos = pos.concat(g);
      });
      PQ = {
        q,
        and,
        ors,
        not,
        pos: pos.length ? pos : [q.toLowerCase()],
      };
      return PQ;
    }
    function qhit(f, q) {
      const P = parseQ(q);
      const h = f._h;
      let i;
      let j;
      for (i = 0; i < P.not.length; i++)
        if (h.indexOf(P.not[i]) >= 0) return false;
      for (i = 0; i < P.and.length; i++)
        if (h.indexOf(P.and[i]) < 0) return false;
      for (i = 0; i < P.ors.length; i++) {
        const g = P.ors[i];
        let ok = false;
        for (j = 0; j < g.length; j++)
          if (g[j] && h.indexOf(g[j]) >= 0) {
            ok = true;
            break;
          }
        if (!ok) return false;
      }
      return true;
    }
    function qscore(f, q) {
      // the strongest label by which this family answers the query. A whole-query match on the name
      // or the notation is 1; otherwise the best facet-value label weight; a match only because the
      // tokens are scattered across several fields scores lowest.
      let best = 0;
      if (
        f.n.toLowerCase().indexOf(q) >= 0 ||
        f.k.toLowerCase().indexOf(q) >= 0
      )
        best = 1;
      const R = synResolve(q);
      for (const d in f.fx) {
        if (!R.val[d]) continue;
        const ks = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [f.fx[d][0]];
        for (let i = 0; i < ks.length; i++) {
          const m = R.val[d][ks[i]];
          if (m && m.w > best) best = m.w;
        }
      }
      return best || 0.15;
    }

    /**
     * Levels of a facet value: the segments of its notation, so F1 = 1 and F1.7.2 = 3. A combined
     * value (two notations joined by "&") is as deep as its deeper part.
     * @param {string} x
     *   A facet value, for example "F1.7.2" or "M1&M2.3".
     * @return {number}
     *   The number of levels.
     */
    function levels(x) {
      return Math.max.apply(
        null,
        String(x)
          .split("&")
          .map(function (p) {
            return p.split(".").length;
          }),
      );
    }
    /**
     * Deepest level among the facet values that define a family, combined values included.
     * @param {Object} f
     *   A family of the registry.
     * @return {number}
     *   The deepest level.
     */
    function familyDepth(f) {
      if (f._dp) return f._dp;
      let m = 1;
      for (const d in f.fx) {
        if (f.fx[d]) {
          const l = levels(f.fx[d][0]);
          if (l > m) m = l;
        }
      }
      (f.cv || []).forEach(function (x) {
        const l = levels(x);
        if (l > m) m = l;
      });
      return (f._dp = m);
    }
    function matches(f) {
      if (f.nf > state.maxf) return false;
      for (const fd in f.fx) {
        if (f.fx[fd] && !state.fac[fd]) return false;
      }
      if (familyDepth(f) > state.depth) return false;
      if (f.c === 0) {
        if (!state.st.empty) return false;
      } else if (!state.st[f.s]) return false;
      for (let i = 0; i < state.picks.length; i++) {
        var p = state.picks[i];
        const v = f.fx[p.d];
        if (!v) return false;
        const vals = f.cv && f.cd && DIMNOT[f.cd] === p.d ? f.cv : [v[0]];
        const hit = vals.some(function (x) {
          return under(x, p.k);
        });
        if (!hit) return false;
      }
      if (state.q && !qhit(f, state.q)) return false;
      if (state.q && !inSelectedLineage(f)) return false;
      return true;
    }

    function render() {
      syncLineageDefault(); // before matches() reads state.lin, not after
      const out = FAM.filter(matches);
      const sc = {};
      if (state.q)
        out.forEach(function (f) {
          sc[f.k] = qscore(f, state.q);
        });
      out.sort(function (a, b) {
        // with a query live, label strength leads: a name match before a synonym match before a
        // match that is only the tokens scattered about. The chosen sort then breaks the tie.
        if (state.q && sc[a.k] !== sc[b.k]) return sc[b.k] - sc[a.k];
        if (state.sort === "n") return b.c - a.c || a.n.localeCompare(b.n);
        if (state.sort === "nf") return a.nf - b.nf || b.c - a.c;
        if (state.sort === "az") return a.n.localeCompare(b.n);
        return a.k.localeCompare(b.k);
      });
      let mem = 0;
      out.forEach(function (f) {
        if (f.nf === 1) mem += f.c;
      });
      $("#count").textContent =
        num(out.length) + (out.length === 1 ? " family" : " families");
      $("#countsub").textContent =
        state.picks.length || state.q
          ? `of ${num(FAM.length)} in the registry`
          : "the whole registry at this granularity";
      renderChips();
      renderLineages();
      renderOrphanTerms();
      renderRail(out);
      renderList(out);
    }

    function renderLineages() {
      // Broader first, and descendants named UNDER their head rather than competing with it.
      const box = $("#linstrip");
      if (!box) return;
      // state.lin is owned by syncLineageDefault(), not cleared here: this function draws the
      // selection, it does not decide it.
      if (!state.q) {
        box.hidden = true;
        box.innerHTML = "";
        return;
      }
      const heads = lineagesCached(state.q);
      if (heads.length < 2) {
        box.hidden = true;
        box.innerHTML = "";
        return;
      }
      const act = linActive();
      let h = `<span class="lab">${heads.length} lineages match \u201c${esc(
        state.q,
      )}\u201d${
        act.length
          ? ` \u2014 showing ${act.length} of ${heads.length}`
          : ` \u2014 all ${heads.length} shown`
      }:</span>`;
      heads.forEach(function (t) {
        const sel = !!state.lin[linKey(t)];
        h +=
          `<button type="button" data-lin="${esc(linKey(t))}" aria-pressed="${
            sel
          }" ` +
          `title="${esc(`${t.typ}: \u201c${t.l}\u201d`)}">` +
          `<span class="d">${esc(DIM[t.d].l)} \u203a </span>${esc(
            t.n,
          )} <span class="k">${esc(t.k)}</span> \u00b7 ${num(
            t.reach,
          )}</button>`;
      });
      // The way back out of the default. Without it the one-lineage default would be a view silently
      // narrower than the search, which is the whole objection to it.
      if (act.length && act.length < heads.length)
        h += `<button type="button" class="linall" data-lin-all="1">Show all ${
          heads.length
        }</button>`;
      const withKids = heads.filter(function (t) {
        return t.kids && t.kids.length;
      });
      if (withKids.length) {
        h += `<p class="kids">${withKids
          .map(function (t) {
            return `${esc(t.n)} also matches ${t.kids.length} narrower: ${t.kids
              .slice(0, 4)
              .map(function (k) {
                return esc(k.n);
              })
              .join(", ")}${t.kids.length > 4 ? ", \u2026" : ""}`;
          })
          .join(" \u00b7 ")}</p>`;
      }
      box.innerHTML = h;
      box.hidden = false;
      box.querySelectorAll("button[data-lin]").forEach(function (b) {
        b.onclick = function () {
          const k = b.getAttribute("data-lin");
          state.lin[k] = !state.lin[k];
          render();
          if (!$("#mapwrap").hidden) searchOnMap();
          if (!$("#expwrap").hidden) renderExplore();
        };
      });
      const showAll = box.querySelector("button[data-lin-all]");
      if (showAll)
        showAll.onclick = function () {
          state.lin = {};
          render();
          if (!$("#mapwrap").hidden) searchOnMap();
          if (!$("#expwrap").hidden) renderExplore();
        };
    }

    function renderOrphanTerms() {
      // The result that used to read as silence: a term the query matched which heads no family.
      // That is a content gap or a value below its floor, not a failed search, so it is said out
      // loud with the number of records under it and a route into the taxonomy tree.
      const box = $("#noterm");
      if (!box) return;
      if (!state.q) {
        box.hidden = true;
        box.innerHTML = "";
        return;
      }
      const t = synResolve(state.q).terms.filter(function (x) {
        return x.fam === 0;
      });
      t.sort(function (a, b) {
        return b.rc - a.rc || b.w - a.w;
      });
      if (!t.length) {
        box.hidden = true;
        box.innerHTML = "";
        return;
      }
      let h = `<p>${
        t.length === 1
          ? `1 facet value matches “${esc(state.q)}” but heads no family `
          : `${t.length} facet values match “${esc(
              state.q,
            )}” but head no family `
      }<span class="why">(too few records to reach a size floor, or no content yet)</span></p><ul>`;
      t.slice(0, 12).forEach(function (x) {
        h +=
          `<li><span class="d" style="background:${DIM[x.d].c}"></span>` +
          `<button data-d="${x.d}" data-k="${esc(x.k)}">${esc(x.n)}</button> ` +
          `<span class="mn">${esc(x.k)}</span> · ${DIM[x.d].l} · ${
            x.rc === 0
              ? "no records yet"
              : x.rc === 1
                ? "1 record"
                : `${num(x.rc)} records`
          }${
            x.l.toLowerCase() === x.n.toLowerCase()
              ? ""
              : ` · matched its ${x.typ} “${esc(x.l)}”`
          }</li>`;
      });
      if (t.length > 12) h += `<li class="more">and ${t.length - 12} more</li>`;
      box.innerHTML = `${h}</ul>`;
      box.hidden = false;
      box.onclick = function (e) {
        const b = e.target.closest("button");
        if (!b) return;
        openTree(b.dataset.d, b.dataset.k);
      };
    }

    function renderChips() {
      let h = "";
      state.picks.forEach(function (p, i) {
        h += `<span class="chip"><span class="d" style="background:${
          DIM[p.d].c
        }"></span>${esc(p.n)} <button data-i="${
          i
        }" aria-label="Remove filter">x</button></span>`;
      });
      if (state.q)
        h += `<span class="chip">"${esc(
          state.q,
        )}" <button data-q="1" aria-label="Clear search">x</button></span>`;
      const c = $("#chips");
      c.innerHTML = h;
      c.onclick = function (e) {
        const b = e.target.closest("button");
        if (!b) return;
        if (b.dataset.q) {
          state.q = "";
          $("#q").value = "";
        } else state.picks.splice(+b.dataset.i, 1);
        shown = 60;
        render();
      };
    }

    function renderRail(out) {
      const counts = {};
      ORDER.forEach(function (d) {
        counts[d] = {};
      });
      out.forEach(function (f) {
        for (var d in f.fx) {
          const ks = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [f.fx[d][0]];
          ks.forEach(function (k) {
            counts[d][k] = (counts[d][k] || 0) + 1;
          });
        }
      });
      let h = "";
      ORDER.forEach(function (d) {
        const ks = Object.keys(counts[d]).sort(function (a, b) {
          return counts[d][b] - counts[d][a];
        });
        const open =
          state.picks.some(function (p) {
            return p.d === d;
          }) ||
          (ks.length && ks.length <= 14);
        h +=
          `<div class="dimblk"><div style="display:flex;align-items:center">` +
          `<button class="dimh" data-d="${d}" aria-expanded="${
            open ? "true" : "false"
          }">` +
          `<span class="sw" style="background:${DIM[d].c}"></span>${
            DIM[d].l
          }<span class="n">${ks.length}</span></button>` +
          `<button class="treebtn" data-tree="${
            d
          }" style="margin:0 10px 0 4px" title="Open the whole ${
            DIM[d].l
          } taxonomy as a tree" aria-label="Open the whole ${
            DIM[d].l
          } taxonomy as a tree">\u2630</button></div>` +
          `<div class="vals${open ? " on" : ""}" id="v-${d}">`;
        ks.slice(0, 40).forEach(function (k) {
          const on = state.picks.some(function (p) {
            return p.d === d && p.k === k;
          });
          const nm = (TAX[d][k] && TAX[d][k].n) || k;
          h += `<button class="fv" data-d="${d}" data-k="${esc(
            k,
          )}" aria-pressed="${on ? "true" : "false"}">${esc(
            nm,
          )}<span class="c">${counts[d][k]}</span></button>`;
        });
        if (ks.length > 40)
          h += `<div style="font-size:11.5px;color:var(--muted);padding:4px 6px">+ ${
            ks.length - 40
          } more — narrow the search to see them</div>`;
        h += "</div></div>";
      });
      const r = $("#dims");
      r.innerHTML = h;
      r.onclick = function (e) {
        const tb = e.target.closest("[data-tree]");
        if (tb) {
          openTree(tb.dataset.tree);
          return;
        }
        const hbtn = e.target.closest(".dimh");
        if (hbtn) {
          const v = ROOT.getElementById(`v-${hbtn.dataset.d}`);
          v.classList.toggle("on");
          hbtn.setAttribute(
            "aria-expanded",
            v.classList.contains("on") ? "true" : "false",
          );
          return;
        }
        const b = e.target.closest(".fv");
        if (!b) return;
        const { d } = b.dataset;
        const { k } = b.dataset;
        const i = state.picks.findIndex(function (p) {
          return p.d === d && p.k === k;
        });
        if (i >= 0) state.picks.splice(i, 1);
        else {
          state.picks = state.picks.filter(function (p) {
            return p.d !== d;
          });
          state.picks.push({ d, k, n: (TAX[d][k] && TAX[d][k].n) || k });
        }
        shown = 60;
        render();
      };
    }

    function stClass(f) {
      return f.s === "strongly attested"
        ? "c"
        : f.s === "attested"
          ? "p"
          : WARRANT[f.s]
            ? "x"
            : "k";
    }
    function renderList(out) {
      if (!out.length) {
        $("#list").innerHTML =
          '<div class="loading">No family matches these filters. Widen the granularity or remove a facet.</div>';
        return;
      }
      let h = "";
      out.slice(0, shown).forEach(function (f) {
        const att = f.c === 0 && f.ew;
        const cls = `frow${
          f.c === 0
            ? ` empty${att ? " att" : ""}`
            : f.s === "thinly attested"
              ? " dim"
              : ""
        }`;
        h +=
          `<button class="info" data-infok="${esc(
            f.k,
          )}" title="Open this family in a popup">i</button>` +
          `<button class="${cls}" data-k="${esc(f.k)}" aria-current="${
            sel === f.k ? "true" : "false"
          }">` +
          `<span><h3>${esc(f.n)}</h3><span class="mn">${esc(f.k)}</span>${
            f.kind === "combined"
              ? '<span class="badge comb">combined</span>'
              : ""
          }${
            f.er
              ? `<span class="badge ess">${esc(
                  f.er === "corroborated"
                    ? "ESS-corroborated"
                    : "ESS-contributed",
                )}</span>`
              : ""
          }</span>` +
          `<span class="right">${
            att
              ? `<span class="pw">${num(
                  +f.ew,
                )}</span><span class="pwl">patents, no KB content</span><br>`
              : `<span class="cnt">${num(
                  f.c,
                )}</span><span class="cl">innovation${
                  f.c === 1 ? "" : "s"
                }</span><br>`
          }<span class="st ${stClass(f)}">${f.s}</span></span></button>`;
      });
      if (out.length > shown)
        h += `<button class="more" id="more">Show ${Math.min(
          120,
          out.length - shown,
        )} more of ${num(out.length - shown)} remaining</button>`;
      const l = $("#list");
      l.innerHTML = h;
      l.onclick = function (e) {
        if (e.target.id === "more") {
          shown += 120;
          renderList(out);
          return;
        }
        const inf = e.target.closest("button.info[data-infok]");
        if (inf) {
          openFamModal(inf.dataset.infok, inf);
          return;
        }
        const b = e.target.closest(".frow");
        if (!b) return;
        sel = b.dataset.k;
        renderList(out);
        detail(sel);
        mp.focus = sel;
        mp.trail = mp.trail.filter(function (x) {
          return x !== sel;
        });
        mp.trail.push(sel);
        renderTrail();
        if (window.innerWidth <= 760)
          $("#detail").scrollIntoView({ behavior: "smooth", block: "start" });
      };
    }

    function facetRows(f) {
      let h = "";
      ORDER.forEach(function (d) {
        const v = f.fx[d];
        if (!v) return;
        const t = TAX[d][v[0]] || {};
        h +=
          `<div class="r"><span class="sw" style="background:${
            DIM[d].c
          }"></span>` +
          `<span class="k">${DIM[d].l}</span><span class="v"><b>${esc(
            v[1],
          )}</b>` +
          `<span class="tn">${esc(v[0])}</span>${
            t.d ? `<p>${esc(t.d)}</p>` : ""
          }</span></div>`;
      });
      if (f.kind === "combined" && f.cd) {
        h +=
          `<div class="r"><span class="sw" style="background:var(--blue)"></span><span class="k">Combined on</span>` +
          `<span class="v"><b>${esc(f.cd.replace("_", " "))}</b>${
            f.lift ? `<span class="tn">lift ${esc(f.lift)}</span>` : ""
          }</span></div>`;
      }
      return h;
    }

    // ---------------------------------------------------------------------------- the detail popup
    // `detail()` already renders a family into any target, so the family popup is that function
    // pointed at the modal rather than a second renderer. Terms had no detail view at all, which is
    // the gap this fills: a term is the thing a reviewer actually approves, and until now the only
    // way to see its definition was to expand it in the tree.
    let _mret = null;
    function closeModal() {
      const m = $("#modal");
      if (!m || m.hidden) return;
      m.hidden = true;
      $("#modalbody").innerHTML = "";
      if (_mret && _mret.focus)
        try {
          _mret.focus();
        } catch (e) {}
      _mret = null;
    }
    function openModal(html, ret) {
      _mret = ret || ROOT.activeElement;
      $("#modalbody").innerHTML = html;
      const m = $("#modal");
      m.hidden = false;
      m.scrollTop = 0;
      const b = $("#mclose");
      if (b) b.focus();
    }
    function openFamModal(k, ret) {
      if (!BYK[k]) return;
      _mret = ret || ROOT.activeElement;
      const m = $("#modal");
      m.hidden = false;
      detail(k, "#modalbody"); // the same renderer the side panel uses
      m.scrollTop = 0;
      const b = $("#mclose");
      if (b) b.focus();
    }
    // How many families a term heads, counted the same way the Explore tab counts, so the popup and
    // the tab cannot disagree.
    function termFamCount(d, n) {
      let c = 0;
      for (let i = 0; i < FAM.length; i++) {
        const v = FAM[i].fx && FAM[i].fx[d];
        if (!v) continue;
        const vals =
          FAM[i].cv && FAM[i].cd && DIMNOT[FAM[i].cd] === d
            ? FAM[i].cv
            : [v[0]];
        for (let j = 0; j < vals.length; j++)
          if (under(vals[j], n)) {
            c++;
            break;
          }
      }
      return c;
    }
    function openTermModal(d, n, ret) {
      const T = (TAX && TAX[d]) || {};
      const t = T[n];
      if (!t) return;
      const dl = DIM[d] ? DIM[d].l : d;
      const nf = termFamCount(d, n);
      let h =
        `<div class="dhead">` +
        `<span class="st k" style="background:${
          DIM[d] ? DIM[d].c : "var(--navy)"
        };color:#fff">${esc(dl)}</span>${
          t.ret
            ? ' <span class="st k" style="background:transparent;border:1px solid var(--gapline);' +
              'color:var(--gapline)">retired \u2014 heads no family, keeps its notation</span>'
            : ""
        }<h2>${esc(t.n)}</h2><div class="mn">${esc(n)}</div></div>`;
      h += `<div class="dsec"><h4>Definition</h4><div class="def">${esc(
        t.d || "\u2014 none recorded",
      )}</div></div>`;

      let kv = "";
      function row(k, v) {
        if (v) kv += `<dt>${esc(k)}</dt><dd>${v}</dd>`;
      }
      row("Facet", `${esc(dl)} \u2014 ${esc(PLAINQ[d] || "")}`);
      row("Records carrying it", num(t.rc || 0));
      row("Families it heads", t.ret ? "none (retired)" : num(nf));
      const bs = (t.b || []).filter(function (x) {
        return T[x];
      });
      row(
        bs.length > 1 ? `Broader terms (${bs.length})` : "Broader term",
        bs
          .map(function (x) {
            return `<button class="lk" data-term="${esc(x)}" data-td="${
              d
            }">${esc(T[x].n)}</button> <span class="k">${esc(x)}</span>`;
          })
          .join("<br>"),
      );
      const nw = (t.nw || []).filter(function (x) {
        return T[x];
      });
      if (nw.length)
        row(
          `Narrower terms (${nw.length})`,
          nw
            .map(function (x) {
              return `<button class="lk" data-term="${esc(x)}" data-td="${
                d
              }">${esc(T[x].n)}</button>`;
            })
            .join(" \u00b7 "),
        );
      // The label pool stores each synonym as `label,weight` for the matcher. The weight is machinery,
      // not a label, and `Livestock breed and genetic material,0.7` is not a synonym anyone wrote.
      function synLabel(x) {
        return String(x).replace(/,\s*[\d.]+$/, "");
      }
      if (t.sy && t.sy.length)
        row(
          `Synonyms (${t.sy.length})`,
          t.sy
            .map(function (x) {
              return esc(synLabel(x));
            })
            .join(" \u00b7 "),
        );
      if (t.fm && t.fm.length)
        row(
          "Former labels",
          `${t.fm
            .map(function (x) {
              return esc(x);
            })
            .join(
              " \u00b7 ",
            )} <span style="color:var(--muted)">\u2014 kept as synonyms under R45</span>`,
        );
      if (t.src) row("From the old taxonomies", esc(t.src));
      if (t.ag) row("AGROVOC", esc(t.ag));
      // The term's own page in the portal, when the portal holds the facet vocabularies.
      if (options.termUrl)
        row(
          "In the portal",
          `<a href="${esc(
            options.termUrl.replace("NOTATION", encodeURIComponent(n)),
          )}" target="_blank" rel="noopener">Term page</a>`,
        );
      h += `<div class="dsec"><h4>Metadata</h4><dl class="mkv">${
        kv
      }</dl></div>`;

      // What the word actually caught. A term that heads no family still has records, and those are
      // the only honest answer to "is this term real?".
      const ex = t.ex || [];
      h += `<div class="dsec"><h4>Innovations carrying this term${
        t.rc > ex.length ? ` \u2014 first ${ex.length} of ${num(t.rc)}` : ""
      }</h4>`;
      if (!ex.length)
        h +=
          '<div style="color:var(--muted);font-size:12.5px">No ATIO KB record carries ' +
          "this term.</div>";
      else {
        h += '<div class="recs">';
        ex.forEach(function (i) {
          h += `<div class="rec"><span>${i + 1}</span>${esc(REC[i])}</div>`;
        });
        h += "</div>";
      }
      h += "</div>";
      openModal(h, ret);
    }

    // One listener for the popup's own chrome, bound once rather than per render.
    ROOT.addEventListener("click", function (e) {
      if (e.target && e.target.id === "mclose") {
        closeModal();
        return;
      }
      if (e.target && e.target.id === "modal") {
        closeModal();
        return;
      } // backdrop only, not the box
      const lk =
        e.target.closest && e.target.closest("#modalbody [data-term][data-td]");
      if (lk) {
        openTermModal(lk.dataset.td, lk.dataset.term);
        return;
      }
      const gk = e.target.closest && e.target.closest("#modalbody [data-go]");
      if (gk) {
        openFamModal(gk.dataset.go);
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeModal();
    });

    function detail(k, tgt) {
      const f = BYK[k];
      if (!f) return;
      const mem = MEM[k] || [];
      let h = `<div class="dhead"><span class="st ${stClass(f)}">${f.s}</span>${
        f.c === 0
          ? ' <span class="st k" style="background:transparent;border:1px solid var(--gapline);color:var(--gapline)">no members in the KB</span>'
          : ""
      }<h2>${esc(f.n)}</h2><div class="mn">${esc(f.k)}${
        f.mn ? `<br>${esc(f.mn)}` : ""
      }</div></div>`;

      h += `<div class="dsec"><h4>Definition</h4><div class="def">${esc(
        f.d,
      )}</div></div>`;
      h += `<div class="dsec"><h4>Facets</h4><div class="fx">${facetRows(
        f,
      )}</div></div>`;

      h += `<div class="dsec"><h4>Registry metadata</h4><div class="meta">${m(
        "Members (roll-up)",
        num(f.c),
      )}${m(
        "Members for which this is the narrowest class",
        f.dr === 0 ? "none" : num(f.dr),
      )}${f.en ? m("ESS/PATSTAT nodes", num(f.en)) : ""}${
        f.hc === "yes"
          ? m(
              "Exists for hierarchy completion",
              "yes — required by a narrower class",
            )
          : ""
      }${
        f.rw
          ? m(
              "Extension nearly duplicates",
              esc(f.rw) + (f.ov ? ` (${Math.round(f.ov * 100)}%)` : ""),
            )
          : ""
      }${m("Size floor", f.fl ? num(f.fl) : "—")}${m(
        "Specialization factor",
        f.sf || "—",
      )}${m("Facets", f.nf)}${m("Provenance", f.pr)}${m(
        "Floor waived",
        f.fw,
      )}${m("KB gap", f.gap)}${m("Kind", f.kind)}${
        f.er ? m("ESS/PATSTAT role", f.er) : ""
      }${f.rt ? m("Admission route", f.rt) : ""}${
        f.r6 ? m("R6 decision", f.r6) : ""
      }</div>`;
      if (f.nr)
        h += `<div class="note"><b>Nomination reason.</b> ${esc(f.nr)}</div>`;
      if (f.rd)
        h += `<div class="note"><b>Curator\u2019s reason (${esc(
          f.r6 || "",
        )}).</b> ${esc(f.rd)}</div>`;
      if (f.r6 === "pending")
        h +=
          '<div class="note"><b>Awaiting a curator decision.</b> This pair was created after the clearance sheet went out, so nobody has ruled on it yet.</div>';
      if (f.ess)
        h += `<div class="note"><b>Attested outside the KB.</b> ESS/PATSTAT classes: ${esc(
          f.ess,
        )}${f.ew ? ` · external weight ${esc(f.ew)}` : ""}</div>`;
      if (f.gap === "yes")
        h +=
          '<div class="note"><b>Content gap.</b> The combination is attested in the patent data and no ATIO KB record carries it.</div>';
      h += "</div>";

      const par = (f.b || []).filter(function (b) {
        return BYK[b];
      });
      const kid = KIDS[f.k] || [];
      h +=
        '<div class="dsec"><h4>Position in the hierarchy</h4><div class="updn">';
      if (par.length)
        par.forEach(function (b) {
          h += `<div class="u">↑ <button class="lnk" data-go="${esc(b)}">${esc(
            BYK[b].n,
          )}</button> <span class="mn">${num(BYK[b].c)}</span></div>`;
        });
      else
        h +=
          '<div class="u" style="color:var(--muted)">Top of its lineage.</div>';
      if (kid.length) {
        kid.sort(function (a, b) {
          return BYK[b].c - BYK[a].c;
        });
        kid.slice(0, 8).forEach(function (b) {
          h += `<div class="u">↓ <button class="lnk" data-go="${esc(b)}">${esc(
            BYK[b].n,
          )}</button> <span class="mn">${num(BYK[b].c)}</span></div>`;
        });
        if (kid.length > 8)
          h += `<div class="u" style="color:var(--muted)">+ ${
            kid.length - 8
          } more narrower families</div>`;
      }
      h += "</div></div>";

      h += `<div class="dsec"><h4>Innovations in this family${
        f.c > mem.length ? ` — first ${mem.length} of ${num(f.c)}` : ""
      }</h4>`;
      if (!mem.length)
        h +=
          '<div style="color:var(--muted);font-size:12.5px">No ATIO KB record carries this combination of facets.</div>';
      else {
        h += '<div class="recs">';
        mem.forEach(function (i) {
          h += `<div class="rec"><span>${i + 1}</span>${esc(REC[i])}</div>`;
        });
        h += "</div>";
      }
      h += "</div>";

      const d = $(tgt || "#detail");
      d.innerHTML = h;
      d.scrollTop = 0;
      if (tgt) return;
      d.onclick = function (e) {
        const b = e.target.closest("[data-go]");
        if (!b) return;
        sel = b.dataset.go;
        detail(sel);
        const cur = ROOT.querySelector(`.frow[data-k="${sel}"]`);
        if (cur) {
          ROOT.querySelectorAll('.frow[aria-current="true"]').forEach(
            function (x) {
              x.setAttribute("aria-current", "false");
            },
          );
          cur.setAttribute("aria-current", "true");
          cur.scrollIntoView({ block: "nearest" });
        }
      };
    }
    function m(k, v) {
      return `<div><div class="k">${k}</div><div class="v">${esc(
        v,
      )}</div></div>`;
    }

    /* ======================= map ======================= */
    var mp = {
      focus: null,
      trail: [],
      dims: { f: 1, m: 1, p: 1, r: 1, u: 1, a: 1 },
    };

    function edgeOf(par, chi) {
      for (let i = 0; i < ORDER.length; i++) {
        const d = ORDER[i];
        const pv = par.fx[d];
        const cv = chi.fx[d];
        if (!pv && cv) return { d, kind: "add", v: cv[1] };
        if (pv && cv && pv[0] !== cv[0]) {
          if (chi.kind === "combined") return { d, kind: "and", v: cv[1] };
          if (cv[0].indexOf(`${pv[0]}.`) === 0)
            return { d, kind: "term", v: cv[1] };
          return { d, kind: "other", v: cv[1] };
        }
      }
      return { d: "f", kind: "other", v: "" };
    }
    function trunc(s, n) {
      return s.length > n ? `${s.slice(0, n - 1)}…` : s;
    }
    function wrap2(s) {
      // Two lines, and tighter than before: version H.7 raised the map label from 10.5px to 13px at
      // the owner's request, so the same character count now occupies ~24% more width. The full name
      // is always available on hover (an SVG <title> on the node), so truncating the drawn label
      // costs nothing.
      const w = s.split(" ");
      let a = "";
      let b = "";
      for (let i = 0; i < w.length; i++) {
        if (`${a} ${w[i]}`.trim().length <= 18 && !b) a = `${a} ${w[i]}`.trim();
        else b = `${b} ${w[i]}`.trim();
      }
      return [a, trunc(b, 20)];
    }
    function nodeStyle(f) {
      if (f.c === 0)
        return { fill: "none", stroke: "var(--cand)", w: 1.5, dash: "2 2" };
      // A warrant-based band is drawn as a warrant-based band. `expert attested` used to fall past
      // every branch here to the final return - the style reserved for `strongly attested` - so a
      // class admitted on an expert's authority with no record count behind it was drawn as the most
      // strongly evidenced thing on the map.
      if (WARRANT[f.s])
        return {
          fill: "var(--candbg)",
          stroke: "var(--cand)",
          w: 1.5,
          dash: "1 3",
        };
      if (f.s === "thinly attested")
        return {
          fill: "var(--candbg)",
          stroke: "var(--cand)",
          w: 1.5,
          dash: "2 2",
        };
      if (f.s === "attested")
        return {
          fill: "var(--warnbg)",
          stroke: "var(--orange)",
          w: 2,
          dash: "3 2",
        };
      return { fill: "var(--soft)", stroke: "var(--blue)", w: 2, dash: "" };
    }
    function rad(c) {
      return Math.max(9, Math.min(34, 9 + Math.sqrt(c) * 1.8));
    }

    function neighbourhood(f) {
      let par = (f.b || [])
        .filter(function (b) {
          return BYK[b];
        })
        .map(function (b) {
          return BYK[b];
        });
      let kid = (KIDS[f.k] || []).map(function (k) {
        return BYK[k];
      });
      let sibs = [];
      const seen = {};
      seen[f.k] = 1;
      par.forEach(function (p) {
        (KIDS[p.k] || []).forEach(function (k) {
          if (seen[k]) return;
          seen[k] = 1;
          sibs.push(BYK[k]);
        });
      });
      function keep(other, asParent) {
        const e = asParent ? edgeOf(other, f) : edgeOf(f, other);
        return mp.dims[e.d] ? e : null;
      }
      par = par
        .filter(function (p) {
          return keep(p, true);
        })
        .sort(function (a, b) {
          return b.c - a.c;
        })
        .slice(0, 6);
      kid = kid
        .filter(function (k) {
          return keep(k, false);
        })
        .sort(function (a, b) {
          return b.c - a.c;
        })
        .slice(0, 10);
      sibs = sibs
        .filter(function (s2) {
          const e = edgeOf(par[0] || f, s2);
          return mp.dims[e.d] && s2.nf === f.nf;
        })
        .sort(function (a, b) {
          return b.c - a.c;
        })
        .slice(0, 4);
      return { par, kid, sib: sibs };
    }

    // ===========================================================================================
    // EXPLORE — the plain-language view.  Owner request, 11 November 2026.
    //
    // THE QUESTION IT ANSWERS, AND WHY IT IS A SECOND VIEW RATHER THAN A CHANGE TO THE FIRST
    // The Map answers "what sits next to this family" and is a neighbourhood graph of a chosen class.
    // That is the right tool for building the registry and the wrong one for using it. The question
    // almost every reader actually arrives with is "show me everything about X" - the stated case being
    // a livestock officer who wants every family where livestock is the need served OR the commodity.
    // Answering it needs no graph: it needs ONE facet's tree, chosen for them, with the rest put away
    // until asked for. The Map is left exactly as it was.
    //
    // WHY ONE FACET BY DEFAULT
    // A word lands in several facets at once: `animal` matches 38 terms across five of them. Showing
    // all five is what the Registry search already does, and it is why the search needed lineage chips
    // in the first place. So this view picks one - the first of EXP_ORDER in which the word appears -
    // and says plainly, in the sidebar, where else the word turned up and how to go there. The order
    // is the owner's: the need served first, because that is the axis a subject specialist thinks in;
    // the commodity late, because a commodity word on its own retrieves a whole division's output and
    // says nothing about it.
    //
    // WHY `all` EXISTS, AND WHAT IT HAS TO DO WITH SUB-VOCABULARIES
    // The stated case is cross-facet by nature: livestock-as-need OR livestock-as-commodity. No single
    // anchor can express it, so `exp.all` renders one tree per facet and the union is the answer. That
    // union IS the "livestock sub-vocabulary" of the alternative design, computed from the query rather
    // than curated: a named area of interest is this view with its query saved. Nothing needs to be
    // authored to get it, and nothing drifts out of date when the registry is rebuilt.
    // ===========================================================================================
    const PLAIN = {
      u: "What it's for",
      f: "What kind of thing it is",
      m: "How it works",
      p: "What it stands for",
      a: "Which commodity",
      r: "What it's like",
    };
    var PLAINQ = {
      u: "the need the innovation serves",
      f: "the kind of thing the innovation is",
      m: "the technical means it works by",
      p: "what it is committed to beyond working",
      a: "the crop, animal or product it is about",
      r: "what the delivered thing is like",
    };
    const EXP_ORDER = ["u", "f", "m", "p", "a", "r"];
    var exp = {
      as: null,
      asQ: null,
      also: {},
      all: false,
      open: {},
      more: {},
      gran: 3,
    };
    // `gran` is the facet dial from registry_thinning_dials.csv, exposed as a control: show only
    // families described by at most this many aspects. 1 is the broadest reading of the landscape
    // (65 classes in all), 5 the most detailed (11,755). It is applied inside expFams(), which is the
    // single place families are selected, so every count in this view moves with it - the alternative
    // is a heading that says 963 above a list of 760, which this browser has already shipped once.
    //
    // GRAN_DEFAULT is 3, raised from 2 on 16 November 2026 by the owner, and the reasoning for the
    // old value is kept because it is what the new value is answering.
    //
    // Form-Type is in every family, so a setting of N means "Form plus N-1 substantive facets".
    //   2  2,224 of 12,107 classes - the shape a single mono-dimensional taxonomy could already
    //      express, and the view a reader arriving from the old taxonomies recognises
    //   3  8,926 classes, taking in the 6,702 that combine TWO substantive facets: the modal group,
    //      and the thing this registry exists to hold
    //
    // Opening at 2 was chosen as the familiar view. In use it reads as an empty registry instead: at
    // 2 a search for "livestock" reaches 58 of the 602 families whose name says livestock, and the
    // map's neighbourhood of a two-facet family is mostly hidden, so the first impression of the
    // Map tab is a sparse canvas that looks like missing data rather than a deliberate simplification.
    // At 3 the same search reaches 397 and the combinations - the point of the whole registry - are
    // visible on arrival. The reader can still move the dial left to get the old view.
    //
    // It is a real narrowing at every setting and the label says so. The dial is the one control on
    // these tabs that silently changes what a count means, so it never states a number without
    // stating the setting it was counted at.
    //
    // ONE DIAL, TWO TABS: `exp.gran` is shared by Map and Explore (see syncGran below), so this
    // raises the opening position of BOTH. That is deliberate - two defaults that could disagree
    // would be worse than one - but it is the reason this constant is not called MAP_GRAN_DEFAULT.
    var GRAN_DEFAULT = 3;
    // Derived from the data in the loader, like `#maxf`'s ceiling, and for the same reason: a
    // hard-coded 5 would hide any six-facet family a future release produced.
    var GRAN_MAX = 5;
    // One dial, two sliders. Both tabs ask the same question - how detailed a reading of the registry
    // am I taking - so they share `exp.gran` and each render pushes the value into both inputs. Two
    // independent controls that could disagree would be worse than one in the wrong place.
    function syncGran() {
      // The dial says what it is really doing. Form-Type is present in EVERY family at every level -
      // 65 classes are Form alone, and every two-facet family is Form plus exactly one other - so the
      // facet count is always one plus the number of SUBSTANTIVE facets, and that is the number a
      // reader is choosing. Saying "up to two aspects" hid the one fact that makes the setting
      // meaningful: at two you are looking at the shape a single taxonomy could already express, and
      // at three you are looking at the first level only a faceted registry can produce.
      const words = [
        "",
        "the kind of thing only",
        "one aspect besides the kind of thing",
        "two aspects combined",
        "three aspects combined",
        "four aspects combined",
      ];
      const gloss = [
        "",
        " — the 65 broadest classes in the registry.",
        " — the shape a single taxonomy could already give.",
        " — the first level only a faceted registry can produce.",
        ".",
        ".",
      ];
      let n = 0;
      for (let i = 0; i < FAM.length; i++)
        if ((FAM[i].nf || 0) <= exp.gran) n++;
      const txt = `<b>${esc(words[exp.gran])}</b>${esc(
        gloss[exp.gran],
      )} <b>${num(n)}</b> of ${num(FAM.length)} families${
        exp.gran < GRAN_MAX ? ". Finer ones are hidden, not removed." : ""
      }`;
      ["exp", "map"].forEach(function (p) {
        const s = $(`#${p}-gran`);
        const l = $(`#${p}-granlab`);
        if (s) s.value = exp.gran;
        if (l) l.innerHTML = txt;
      });
    }

    function expHeads(q) {
      const by = {};
      lineagesCached(q).forEach(function (h) {
        (by[h.d] = by[h.d] || []).push(h);
      });
      return by;
    }
    // The one-lineage default, applied to this view. WITHIN the facet being shown: if the selection
    // names a head here, show only those heads; if it names none - which is exactly what happens the
    // moment the reader switches facet in the sidebar, since the selection lives in one facet - show
    // all of this facet's heads rather than an empty tree. Every number in this view goes through
    // here, so the sidebar count, the section heading and the tree always describe the same set.
    function expShown(d, by) {
      const all = by[d] || [];
      const sel = all.filter(function (h) {
        return state.lin[linKey(h)];
      });
      return sel.length ? sel : all;
    }
    // Families whose value in facet d sits at or under notation k, and which match the query.
    function expFams(d, k, q) {
      return FAM.filter(function (f) {
        if ((f.nf || 0) > exp.gran) return false; // the granularity dial, applied once, here
        const v = f.fx[d];
        if (!v) return false;
        const vals = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [v[0]];
        return (
          vals.some(function (x) {
            return under(x, k);
          }) && qhit(f, q)
        );
      });
    }
    // Nest the matched terms of one facet by notation, broadest first. A term is a child of the
    // nearest matched term above it, not of every one above it, or the tree would repeat itself.
    function expNest(heads) {
      function build(h) {
        const kids = (h.kids || []).filter(function (c) {
          return !(h.kids || []).some(function (o) {
            return o !== c && under(c.k, o.k) && o.k !== h.k;
          });
        });
        return {
          t: h,
          kids: kids.map(function (c) {
            c.kids = (h.kids || []).filter(function (o) {
              return o !== c && under(o.k, c.k);
            });
            return build(c);
          }),
        };
      }
      return heads.map(build);
    }
    function expNodeHTML(n, d, q, depth) {
      const { k } = n.t;
      const id = `${d}|${k}`;
      const open =
        (exp.open[id] !== false && depth < 2) || exp.open[id] === true;
      const all = expFams(d, k, q);
      // Families that belong to this node rather than to one of its shown children.
      const own = all.filter(function (f) {
        const v = f.fx[d];
        const vals = f.cv && f.cd && DIMNOT[f.cd] === d ? f.cv : [v[0]];
        return !n.kids.some(function (c) {
          return vals.some(function (x) {
            return under(x, c.t.k);
          });
        });
      });
      let h =
        `<li><div class="exnode">` +
        `<button class="extog" data-ex-tog="${esc(id)}" aria-expanded="${
          open ? "true" : "false"
        }">${all.length ? (open ? "▾" : "▸") : "·"}</button>` +
        `<button class="exname" data-ex-term="${esc(id)}">${esc(
          n.t.n || k,
        )}</button>` +
        `<span class="excount">${num(all.length)}</span></div>`;
      if (open) {
        h += "<ul>";
        n.kids.forEach(function (c) {
          h += expNodeHTML(c, d, q, depth + 1);
        });
        h += expFamListHTML(own, id);
        h += "</ul>";
      }
      return `${h}</li>`;
    }
    // The families at one node, optionally cut a second way by whichever facets are switched on.
    function expFamListHTML(fams, id) {
      if (!fams.length) return "";
      const also = EXP_ORDER.filter(function (d) {
        return exp.also[d];
      });
      if (!also.length) return expRowsHTML(fams, id);
      const d2 = also[0];
      const g = {};
      fams.forEach(function (f) {
        const v = f.fx[d2];
        const lab = v ? v[1] || v[0] : "— not specified";
        (g[lab] = g[lab] || []).push(f);
      });
      const keys = Object.keys(g).sort(function (a, b) {
        return g[b].length - g[a].length || a.localeCompare(b);
      });
      let h = "";
      keys.forEach(function (lab, i) {
        h +=
          `<li><div class="exgrp">${esc(PLAIN[d2])}: ${esc(lab)} (${num(
            g[lab].length,
          )})</div>` + `<ul>${expRowsHTML(g[lab], `${id}~${i}`)}</ul></li>`;
      });
      return h;
    }
    function expRowsHTML(fams, id) {
      const cap = exp.more[id] || 12;
      let h = "";
      fams.slice(0, cap).forEach(function (f) {
        h +=
          `<li><div class="exnode"><span class="extog">·</span>` +
          `<button class="exname isfam" data-ex-fam="${esc(f.k)}">${esc(
            f.n,
          )}</button>` +
          `<span class="excount">${
            f.c === 0 ? "no KB content" : num(f.c)
          }</span></div></li>`;
      });
      if (fams.length > cap)
        h += `<li><button class="exmore" data-ex-more="${esc(
          id,
        )}">Show the remaining ${num(fams.length - cap)}</button></li>`;
      return h;
    }
    function expSectionHTML(d, heads, allHeads, q) {
      const nested = expNest(heads);
      const total = expUnion(d, heads, q).length;
      let h =
        `<div class="extsec"><h4><span class="sw" style="background:${DIM[d].c}"></span>${esc(
          PLAIN[d],
        )} <span class="excount">${num(total)} families</span></h4>` +
        `<div class="exlead">Organised by ${esc(PLAINQ[d])}. Broader headings first; ` +
        `the number beside a heading counts everything beneath it.`;
      // Say when the tree is narrower than the search, and say how many it is leaving out. The
      // button clears the whole selection, which is also what the strip in the bar does - one piece
      // of state, so the two can never show different things.
      if (allHeads.length > heads.length)
        h +=
          ` Showing <b>${
            heads.length === 1 ? "one sense" : `${heads.length} senses`
          }</b> of the word ` +
          `out of ${allHeads.length} in this part. ` +
          `<button type="button" class="exmore" data-lin-all="1">Show all ${
            allHeads.length
          }</button>`;
      h += "</div>";
      if (!total) {
        // The word belongs to this facet but no family at the current setting uses it that way.
        // Saying so is better than drawing a tree of zeros and leaving the reader to wonder.
        return `${h}<div class="exlead">Nothing at this level of detail. ${
          exp.gran < GRAN_MAX
            ? "Move <em>How detailed?</em> to the right to include families that " +
              "combine more aspects."
            : "The word appears in this part of the description, but no " +
              "published family uses it that way."
        }</div></div>`;
      }
      h += "<ul>";
      nested.forEach(function (n) {
        h += expNodeHTML(n, d, q, 0);
      });
      return `${h}</ul></div>`;
    }
    function expUnion(d, heads, q) {
      const seen = {};
      const out = [];
      heads.forEach(function (h) {
        expFams(d, h.k, q).forEach(function (f) {
          if (!seen[f.k]) {
            seen[f.k] = 1;
            out.push(f);
          }
        });
      });
      return out;
    }
    function renderExplore() {
      syncLineageDefault();
      const q = (state.q || "").trim();
      if (!q) {
        $("#exptitle").innerHTML =
          "Type a word in the search box above — try <code>livestock</code>";
        $("#expcounts").textContent = "";
        $("#exptree").innerHTML =
          '<div class="loading">This view organises the registry around one ' +
          "word. Search for a crop, an animal, a need or a technique.</div>";
        $("#exp-as").innerHTML = "";
        $("#exp-also").innerHTML = "";
        syncGran();
        return;
      }
      const by = expHeads(q);
      const present = EXP_ORDER.filter(function (d) {
        return by[d] && by[d].length;
      });
      if (!present.length) {
        $("#exptitle").textContent = `Nothing in the registry matches “${q}”`;
        $("#expcounts").textContent = "";
        $("#exptree").innerHTML =
          '<div class="loading">No facet value matches that word. Try a broader ' +
          "one, or use the Registry tab, which also searches family names and notations.</div>";
        $("#exp-as").innerHTML = "";
        $("#exp-also").innerHTML = "";
        syncGran();
        return;
      }
      // The anchor facet follows the chosen lineage, so all three tabs tell one story: if the default
      // chose a Use-case lineage, this view opens on Use case. It is re-derived on every new query -
      // a sticky anchor from the previous word is how this view came to show all senses while the
      // strip in the bar said it was showing one. Within a query the reader's own click sticks.
      if (exp.asQ !== q) {
        exp.asQ = q;
        exp.as = null;
      }
      if (present.indexOf(exp.as) < 0) {
        let selD = null;
        present.forEach(function (d) {
          if (
            !selD &&
            (by[d] || []).some(function (hh) {
              return state.lin[linKey(hh)];
            })
          )
            selD = d;
        });
        exp.as = selD || present[0]; // else the owner's order decides
      }
      const shownD = exp.all ? present : [exp.as];

      // sidebar: where the word is used, and what to group by
      $("#exp-as").innerHTML = present
        .map(function (d) {
          return (
            `<button data-ex-as="${d}" aria-pressed="${
              d === exp.as && !exp.all ? "true" : "false"
            }">` +
            `<span class="sw" style="background:${DIM[d].c}"></span>${esc(
              PLAIN[d],
            )} <span class="excount">${num(
              expUnion(d, expShown(d, by), q).length,
            )}</span></button>`
          );
        })
        .join("");
      $("#exp-also").innerHTML = EXP_ORDER.filter(function (d) {
        return shownD.indexOf(d) < 0;
      })
        .map(function (d) {
          return (
            `<button data-ex-also="${d}" aria-pressed="${
              exp.also[d] ? "true" : "false"
            }">` +
            `<span class="sw" style="background:${DIM[d].c}"></span>${esc(
              PLAIN[d],
            )}</button>`
          );
        })
        .join("");
      $("#exp-all").setAttribute("aria-pressed", exp.all ? "true" : "false");
      renderGran();

      const uni = {};
      present.forEach(function (d) {
        expUnion(d, expShown(d, by), q).forEach(function (f) {
          uni[f.k] = 1;
        });
      });
      $("#exptitle").innerHTML = `Everything about <strong>${esc(q)}</strong>`;
      // Count only the parts that actually hold something AT THIS GRANULARITY. `present` comes from
      // the lineage scan, which does not know about the dial, so at a broad setting a facet can be
      // "present" and yet contribute nothing - and "across 3 parts" above two populated sections is
      // the same defect as a heading that overstates the list beneath it.
      const live = present.filter(function (d) {
        return expUnion(d, expShown(d, by), q).length > 0;
      });
      $("#expcounts").textContent = `${num(
        Object.keys(uni).length,
      )} families in all, across ${live.length}${
        live.length === 1 ? " part" : " parts"
      } of the description`;
      $("#exptree").innerHTML = shownD
        .map(function (d) {
          return expSectionHTML(d, expShown(d, by), by[d] || [], q);
        })
        .join("");
    }
    // The dial's own label states what it does to the WHOLE registry, not to the current query: the
    // per-query figure is already in the heading, and showing both makes it clear that the dial is a
    // property of the reading rather than of the search.
    function renderGran() {
      syncGran();
    }
    // Both sliders drive the same handler. It redraws whichever view is on screen, and leaves the
    // other to pick the value up from `exp.gran` when it next renders.
    function onGranInput(v) {
      exp.gran = parseInt(v, 10) || GRAN_MAX;
      exp.more = {}; // the "show the remaining N" caps mean nothing at a new setting
      syncGran();
      if (!$("#expwrap").hidden) renderExplore();
      if (!$("#mapwrap").hidden) drawMap();
    }
    function initExplore() {
      $("#exp-gran").oninput = function () {
        onGranInput(this.value);
      };
      $("#map-gran").oninput = function () {
        onGranInput(this.value);
      };
      $("#expwrap").addEventListener("click", function (e) {
        const b = e.target.closest(
          "[data-ex-as],[data-ex-also],[data-ex-tog],[data-ex-fam],[data-ex-more],[data-ex-term],[data-lin-all]",
        );
        if (!b) return;
        if (b.dataset.linAll !== undefined) {
          // Same single piece of state the strip in the bar drives, so both surfaces agree.
          state.lin = {};
          render();
          renderExplore();
          return;
        }
        if (b.dataset.exAs !== undefined) {
          exp.as = b.dataset.exAs;
          exp.all = false;
          exp.also[exp.as] = false;
        } else if (b.dataset.exAlso !== undefined) {
          const d = b.dataset.exAlso;
          exp.also[d] = !exp.also[d];
        } else if (b.dataset.exTog !== undefined) {
          const id = b.dataset.exTog;
          exp.open[id] = b.getAttribute("aria-expanded") !== "true";
        } else if (b.dataset.exMore !== undefined) {
          exp.more[b.dataset.exMore] = (exp.more[b.dataset.exMore] || 12) + 60;
        } else if (b.dataset.exTerm !== undefined) {
          // Clicking a heading hands the reader straight to the Registry, filtered to that lineage -
          // the one place where the full facet machinery is appropriate.
          const pr = b.dataset.exTerm.split("|");
          state.lin = {};
          state.lin[`${pr[0]}|${pr[1]}`] = true;
          show("list");
          render();
          return;
        } else if (b.dataset.exFam !== undefined) {
          sel = b.dataset.exFam;
          detail(sel, "#expdet");
          return;
        }
        renderExplore();
      });
      $("#exp-all").onclick = function () {
        exp.all = !exp.all;
        renderExplore();
      };
    }

    function drawMap() {
      const g = $("#graph");
      if (!mp.focus) {
        g.innerHTML = "";
        $("#maptitle").textContent = "Pick a family to centre the map";
        $("#mapcounts").textContent = "";
        return;
      }
      const f = BYK[mp.focus];
      const nb = neighbourhood(f);
      let s = "";
      // The granularity dial, shared with the Explore tab. It thins the NEIGHBOURS only: the centred
      // family is what the reader asked to see, so hiding it because it is more specific than the
      // current setting would be a map that refuses to show you where you are.
      // The ceiling is RELATIVE TO THE FOCUS, not absolute. A four-facet family's parents are
      // three-facet and its siblings four, so an absolute dial at 2 or 3 hid every one of them and
      // left the centred family alone on an empty canvas - the dial read as "the map is broken"
      // rather than "the map is simplified". Lifting the ceiling to the focus's own arity keeps you
      // connected to where you are while still hiding everything finer than where you are.
      const ceil = Math.max(exp.gran, f.nf || 0);
      if (ceil < GRAN_MAX) {
        const ok = function (x) {
          return (x.nf || 0) <= ceil;
        };
        nb.par = nb.par.filter(ok);
        nb.kid = nb.kid.filter(ok);
        nb.sib = nb.sib.filter(ok); // in place, so any key added to neighbourhood() later survives
      }
      const CX = 500;
      const yP = 92;
      const yF = 340;
      const yK = 566;
      $("#maptitle").innerHTML = `Neighbourhood of <b>${esc(f.n)}</b>`;
      $("#mapcounts").textContent = `${nb.par.length} broader, ${
        nb.kid.length
      } narrower, ${nb.sib.length} sibling${nb.sib.length === 1 ? "" : "s"}`;

      function spread(n, maxw) {
        const xs = [];
        if (!n) return xs;
        const w = Math.min(maxw, n * 126);
        const x0 = CX - w / 2;
        const step = n > 1 ? w / (n - 1) : 0;
        for (let i = 0; i < n; i++) xs.push(n === 1 ? CX : x0 + i * step);
        return xs;
      }
      function label(f2, x, y, below, focus, stag, tight) {
        const ls = tight ? [trunc(f2.n, 15), ""] : wrap2(f2.n);
        const r = rad(f2.c);
        let o = "";
        const tx = Math.max(88, Math.min(912, x));
        const y0 = (below ? y + r + 14 : y - r - 30) + (stag || 0);
        o += `<text class="${focus ? "focuslbl" : "lbl"}" x="${tx}" y="${
          y0
        }" text-anchor="middle">${esc(ls[0])}</text>`;
        if (ls[1])
          o += `<text class="lbl" x="${tx}" y="${
            y0 + 12
          }" text-anchor="middle">${esc(ls[1])}</text>`;
        o += `<text class="lbl sm" x="${tx}" y="${
          y0 + (ls[1] ? 25 : 13)
        }" text-anchor="middle">${num(f2.c)}${
          f2.c === 1 ? " innovation" : " innovations"
        }</text>`;
        return o;
      }
      function node(f2, x, y, below, focus, stag, tight) {
        const st = nodeStyle(f2);
        const r = rad(f2.c);
        let o = `<g class="nd" data-k="${esc(f2.k)}" tabindex="0" role="button" aria-label="${esc(f2.n)}, ${f2.c} innovations">`;
        // The full name on hover (and on focus, for a keyboard user), because the drawn label is
        // truncated to two short lines. A native SVG <title> needs no script and no positioning, and
        // it reads out to a screen reader as the accessible name of the group.
        o += `<title>${esc(f2.n)}\n${esc(f2.k)} \u00b7 ${f2.s}${
          f2.c === 0
            ? ` \u00b7 no KB members${f2.ew ? `, ${num(+f2.ew)} patents` : ""}`
            : ` \u00b7 ${num(
                f2.c,
              )}${f2.c === 1 ? " innovation" : " innovations"}`
        }${f2.kind === "combined" ? " \u00b7 combined family" : ""}</title>`;
        o += `<circle cx="${x}" cy="${y}" r="${r.toFixed(1)}" fill="${
          st.fill
        }" stroke="${st.stroke}" stroke-width="${st.w}"${
          st.dash ? ` stroke-dasharray="${st.dash}"` : ""
        }></circle>`;
        if (f2.kind === "combined")
          o += `<circle cx="${x}" cy="${y}" r="${Math.max(3, r - 4).toFixed(
            1,
          )}" fill="none" stroke="var(--surface)" stroke-width="1.4"></circle>`;
        o += label(f2, x, y, below, focus, stag, tight);
        return `${o}</g>`;
      }
      function edge(x1, y1, x2, y2, e, showLabel, off) {
        const { c } = DIM[e.d];
        const mid = (y1 + y2) / 2;
        const d = `M${x1} ${y1} C${x1} ${mid} ${x2} ${mid} ${x2} ${y2}`;
        let o = `<path d="${d}" fill="none" stroke="${c}" stroke-width="${
          e.kind === "and" ? 4.4 : 1.8
        }"${
          e.kind === "term"
            ? ' stroke-dasharray="1 4" stroke-linecap="round"'
            : ""
        } opacity=".8"></path>`;
        if (e.kind === "and")
          o += `<path d="${
            d
          }" fill="none" stroke="var(--surface)" stroke-width="1.2"></path>`;
        if (showLabel) {
          const lx = (x1 + x2) / 2 + (x2 > x1 ? 10 : -10);
          const ly = mid + (off || 0);
          o += `<text class="elbl" x="${lx}" y="${
            ly
          }" text-anchor="middle" fill="${c}">${esc(
            trunc(
              (e.kind === "term" ? "\u25b8 " : e.kind === "and" ? "& " : "+ ") +
                e.v,
              20,
            ),
          )}</text>`;
        }
        return o;
      }

      const xsP = spread(nb.par.length, 840);
      const xsK = spread(nb.kid.length, 940);
      const sideSlots = [CX - 300, CX + 300, CX - 432, CX + 432];
      const xsS = nb.sib.slice(0, 4).map(function (_, i) {
        return sideSlots[i];
      });

      s += '<text class="rowcap" x="16" y="30">Broader</text>';
      s += `<text class="rowcap" x="16" y="${
        yF - 96
      }">In focus, with siblings</text>`;
      s += `<text class="rowcap" x="16" y="${yK - 96}">Narrower</text>`;

      const labelKids = nb.kid.length <= 6;
      nb.par.forEach(function (p, i) {
        s += edge(
          xsP[i],
          yP + rad(p.c),
          CX,
          yF - rad(f.c),
          edgeOf(p, f),
          true,
          i % 2 ? 14 : -6,
        );
      });
      nb.kid.forEach(function (k, i) {
        s += edge(
          CX,
          yF + rad(f.c),
          xsK[i],
          yK - rad(k.c),
          edgeOf(f, k),
          labelKids,
          i % 2 ? 16 : -4,
        );
      });
      nb.par.forEach(function (p, i) {
        s += node(p, xsP[i], yP, false);
      });
      nb.sib.slice(0, 4).forEach(function (sb, i) {
        s += node(sb, xsS[i], yF, true);
      });
      nb.kid.forEach(function (k, i) {
        s += node(
          k,
          xsK[i],
          yK,
          true,
          false,
          nb.kid.length > 5 && i % 2 ? 36 : 0,
          nb.kid.length > 6,
        );
      });
      s += node(f, CX, yF, true, true);
      if (!labelKids)
        s += `<text class="lbl sm" x="16" y="${yK - 78}">${
          nb.kid.length
        } narrower families, one facet more each</text>`;
      g.innerHTML = s;
    }

    function setFocus(k, push) {
      mp.focus = k;
      sel = k;
      if (push !== false) {
        mp.trail = mp.trail.filter(function (x) {
          return x !== k;
        });
        mp.trail.push(k);
        if (mp.trail.length > 8) mp.trail.shift();
      }
      drawMap();
      renderTrail();
      detail(k, "#mapdet");
    }
    function renderTrail() {
      let h = "";
      mp.trail.forEach(function (k) {
        const f = BYK[k];
        if (!f) return;
        h += `<li class="${k === mp.focus ? "cur" : ""}">${
          k === mp.focus
            ? `<span>${esc(trunc(f.n, 38))}</span>`
            : `<button data-k="${esc(k)}">${esc(trunc(f.n, 38))}</button>`
        }</li>`;
      });
      $("#trail").innerHTML =
        h || '<li style="color:var(--muted)">Nothing visited yet.</li>';
    }
    function renderDimTog() {
      let h = "";
      ORDER.forEach(function (d) {
        h +=
          `<div class="dimrow">` +
          `<button data-d="${d}" aria-pressed="${
            mp.dims[d] ? "true" : "false"
          }">` +
          `<span class="sw" style="background:${DIM[d].c}"></span>${
            DIM[d].l
          }</button>` +
          `<button class="treebtn" data-tree="${d}" title="Open the whole ${
            DIM[d].l
          } taxonomy as a tree"` +
          ` aria-label="Open the whole ${
            DIM[d].l
          } taxonomy as a tree">\u2630</button></div>`;
      });
      $("#dimtog").innerHTML = h;
    }

    function initMap() {
      renderDimTog();
      renderTrail();
      $("#dimtog").onclick = function (e) {
        const tb = e.target.closest("[data-tree]");
        if (tb) {
          openTree(tb.dataset.tree);
          return;
        } // tested first: the tree button sits inside the row
        const b = e.target.closest("button[data-d]");
        if (!b) return;
        const { d } = b.dataset;
        mp.dims[d] = !mp.dims[d];
        b.setAttribute("aria-pressed", mp.dims[d] ? "true" : "false");
        drawMap();
      };
      $("#trail").onclick = function (e) {
        const b = e.target.closest("button");
        if (b) setFocus(b.dataset.k, false);
      };
      $("#graph").addEventListener("click", function (e) {
        const n = e.target.closest(".nd");
        if (n) setFocus(n.dataset.k, true);
      });
      $("#graph").addEventListener("keydown", function (e) {
        if (e.key !== "Enter" && e.key !== " ") return;
        const n = e.target.closest(".nd");
        if (n) {
          e.preventDefault();
          setFocus(n.dataset.k, true);
        }
      });
      $("#mapdet").addEventListener("click", function (e) {
        const b = e.target.closest("[data-go]");
        if (b) setFocus(b.dataset.go, true);
      });
      // Three views now, so this is a switch rather than a boolean. The list-only controls are stood
      // down on BOTH of the other views: Explore has no granularity or sort of its own, and leaving
      // them live on a hidden list is the exact bug the comment in listOnlyControls describes.
      show = function (which) {
        const onMap = which === "map";
        const onExp = which === "explore";
        $("#tab-map").setAttribute("aria-selected", onMap ? "true" : "false");
        $("#tab-explore").setAttribute(
          "aria-selected",
          onExp ? "true" : "false",
        );
        $("#tab-list").setAttribute(
          "aria-selected",
          !onMap && !onExp ? "true" : "false",
        );
        ROOT.querySelector("main").hidden = onMap || onExp;
        $("#mapwrap").hidden = !onMap;
        $("#expwrap").hidden = !onExp;
        listOnlyControls(onMap || onExp);
        if (onMap) {
          if (!mp.focus) setFocus(sel || mostConnected(), true);
          else drawMap();
          // ONLY re-centre on the search when the map is still sitting where the search put it.
          // Selecting a row in the registry list sets `mp.focus` to that family - and this line then
          // threw it away, because `searchOnMap` re-centres on the BROADEST match for the query. So
          // picking `F1-U1.6-A021` under the query "beekeeping" and switching to the map landed you
          // back on `Beekeeping innovations` every time, which reads as the map ignoring the click.
          // `mp.auto` is the key the search last chose; anything else is the reader's own choice and
          // wins. Typing a new keyword still re-centres - that path goes through the `#q` handler,
          // not through here.
          if (state.q && (!mp.focus || mp.focus === mp.auto)) searchOnMap();
        }
        if (onExp) renderExplore();
      };
      $("#tab-map").onclick = function () {
        show("map");
      };
      $("#tab-explore").onclick = function () {
        show("explore");
      };
      $("#tab-list").onclick = function () {
        show("list");
      };
      initExplore();
    }
    function onMapNow() {
      return !$("#mapwrap").hidden;
    }

    function searchOnMap() {
      // Centre the map on the best match for the current query, and say how many matched. Ranking:
      // a name that starts with the query, then a name that contains it, then anything matching a
      // facet value or the notation - and among equals, the family with most members, because that
      // is the one a reader most likely meant.
      syncLineageDefault();
      const { q } = state;
      const note = $("#mapsearch");
      if (!q) {
        if (note) note.textContent = "";
        return;
      }
      const hits = FAM.filter(matches);
      if (!hits.length) {
        // say which it is: a term below its floor, or nothing in the vocabulary at all
        const orph = synResolve(q).terms.filter(function (x) {
          return x.fam === 0;
        });
        if (note)
          note.textContent = orph.length
            ? `${
                orph.length +
                (orph.length === 1
                  ? " facet value matches"
                  : " facet values match")
              }, none heading a family \u2014 see the registry list`
            : `no family matches \u201c${q}\u201d`;
        return;
      }
      // H.9: BROADER FIRST. The anchor is the broadest matched family, not the highest-weighted one,
      // because on a lattice you want to land at the top of what you asked about and walk down. The
      // old ranking ignored level, so "livestock" could centre you on `livestock monitoring`
      // (7 families) instead of `livestock production` (315).
      hits.sort(function (a, b) {
        if (a.nf !== b.nf) return a.nf - b.nf; // fewer facets = broader
        const aw = qscore(a, q);
        const bw = qscore(b, q);
        if (aw !== bw) return bw - aw;
        return b.c - a.c;
      });
      const heads = lineagesCached(q);
      const act = linActive();
      if (note) {
        const what =
          hits.length === 1 ? "1 family" : `${num(hits.length)} families`;
        if (act.length === 1 && heads.length > 1) {
          // Name the lineage the default chose. `hits` is already filtered to it through matches(),
          // so the number and the name describe the same set.
          const hd = heads.filter(function (t) {
            return linKey(t) === act[0];
          })[0];
          const pr = act[0].split("|");
          note.textContent = `${heads.length} lineages \u2014 showing 1, ${
            DIM[pr[0]].l
          } \u203a ${hd ? hd.n : pr[1]}, with ${
            what
          }. The strip above adds the others.`;
        } else if (act.length)
          note.textContent =
            `${what} in ${
              act.length
            } lineages \u2014 centred on the broadest. ` +
            `The map ignores sort and status filters.`;
        else
          note.textContent =
            heads.length > 1
              ? `all ${heads.length} lineages, ${
                  what
                } \u2014 centred on the broadest`
              : `${what} \u2014 centred on the broadest`;
      }
      // Remember what the SEARCH chose. `show()` uses this to tell a focus the search put
      // there from one the reader picked, and only re-centres over the former.
      mp.auto = hits[0].k;
      if (hits[0].k !== mp.focus) setFocus(hits[0].k, true);
    }

    function listOnlyControls(onMap) {
      // Three of the top-bar controls only shape the registry LIST. Leaving them live on the map is
      // what made the search and the granularity slider look broken: they were working, on a hidden
      // list. Search now works on both, so only these three are stood down - visibly, and with the
      // reason, rather than silently doing nothing.
      [
        ["#maxf", "The number of facets"],
        ["#depth", "The depth of values"],
        ["#sort", "Sort"],
      ].forEach(function (p) {
        const el = $(p[0]);
        if (!el) return;
        el.disabled = onMap;
        el.title = onMap
          ? `${p[1]} applies to the registry list, not the map`
          : "";
      });
      const ctls = ROOT.querySelectorAll("#sttog button, #factog button");
      for (let i = 0; i < ctls.length; i++) {
        ctls[i].disabled = onMap;
        ctls[i].title = onMap
          ? "These filters apply to the registry list, not the map"
          : ctls[i].dataset.fac === "f"
            ? "Form is part of every family"
            : "";
      }
      ROOT.querySelectorAll(".ctl").forEach(function (c) {
        const hasQ = c.querySelector("#q");
        if (!hasQ) c.classList.toggle("inert", onMap);
      });
      const n = $("#mapsearch");
      if (n) n.hidden = !onMap;
    }

    function mostConnected() {
      let best = null;
      let bn = -1;
      FAM.forEach(function (f) {
        const n = (KIDS[f.k] || []).length;
        if (f.nf >= 2 && n > bn) {
          bn = n;
          best = f.k;
        }
      });
      return best || FAM[0].k;
    }

    /* ---- end of the prototype script ---------------------------------------- */

    // ---- URL routing ------------------------------------------------------
    // The prototype had no URL per view or family. The route is kept in the
    // fragment of the page URL: #view=list|explore|map&family=<notation>.
    // #term=<notation> opens the registry filtered by one facet term; term
    // pages of the portal link here with it.
    let curView = "list";
    let routing = false;

    /** Current route: the view shown and the selected family, if any. */
    function route() {
      return { view: curView, family: sel || null };
    }

    /**
     * Parse "#view=map&family=F1-U1" into {view, family}.
     * @param {string} hash
     *   The fragment of the page address.
     * @return {Object}
     *   The parts of the fragment by name.
     */
    function parseHash(hash) {
      const out = {};
      String(hash || "")
        .replace(/^#/, "")
        .split("&")
        .forEach(function (part) {
          const i = part.indexOf("=");
          if (i > 0)
            out[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1));
        });
      return out;
    }

    /** Write the current route into the page URL without adding a history entry. */
    function writeHash() {
      if (routing || options.syncUrl === false) return;
      const parts = [`view=${curView}`];
      if (sel) parts.push(`family=${encodeURIComponent(sel)}`);
      if (curView === "list" && state.picks.length === 1)
        parts.push(`term=${encodeURIComponent(state.picks[0].k)}`);
      const next = `#${parts.join("&")}`;
      if (
        root.location.hash !== next &&
        root.history &&
        root.history.replaceState
      ) {
        root.history.replaceState(null, "", next);
      }
    }

    /**
     * Open a family by notation in the current view.
     * @param {string} k
     *   Notation of the family.
     * @return {boolean} false when the notation is not in this release.
     */
    function open(k) {
      if (!BYK[k]) return false;
      if (curView === "map") setFocus(k, true);
      else {
        sel = k;
        detail(k);
        mp.focus = k;
      }
      writeHash();
      return true;
    }

    /**
     * Filter the registry by one facet term.
     * @param {string} n notation of the term
     * @return {boolean} false when no facet has the term or the term is retired
     */
    function pickTerm(n) {
      const d = Object.keys(TAX || {}).filter(function (x) {
        return TAX[x] && TAX[x][n];
      })[0];
      if (!d || TAX[d][n].ret) return false;
      if (
        state.picks.length === 1 &&
        state.picks[0].d === d &&
        state.picks[0].k === n
      )
        return true;
      state.picks = [{ d, k: n, n: TAX[d][n].n }];
      state.q = "";
      $("#q").value = "";
      shown = 60;
      return true;
    }

    /** Apply a route read from the URL. */
    function applyHash() {
      const r = parseHash(root.location.hash);
      routing = true;
      try {
        const picked = !!r.term && pickTerm(r.term);
        if (picked && !r.view) r.view = "list";
        if (r.family && BYK[r.family]) sel = r.family;
        if (r.view === "map" || r.view === "explore" || r.view === "list")
          show(r.view);
        // show() does not draw the list again when the registry is already shown.
        if (picked && curView === "list") render();
        if (r.family && BYK[r.family]) {
          if (curView === "map") setFocus(r.family, true);
          else if (curView === "list") detail(r.family);
        }
      } finally {
        routing = false;
      }
    }

    init();

    // Wrap the three places where the route changes. They are assigned here,
    // after init(), because show() only exists once boot() has run.
    const _show = show;
    const _detail = detail;
    const _setFocus = setFocus;
    show = function (which) {
      curView = which === "map" || which === "explore" ? which : "list";
      const r = _show(which);
      writeHash();
      return r;
    };
    detail = function (k, tgt) {
      const r = _detail(k, tgt);
      if (!tgt) writeHash();
      return r;
    };
    setFocus = function (k, push) {
      const r = _setFocus(k, push);
      writeHash();
      return r;
    };

    if (options.syncUrl !== false) {
      applyHash();
      root.addEventListener("hashchange", applyHash);
    }

    return {
      show(which) {
        show(which);
      },
      open,
      route,
    };
  }

  root.AtioFamilyBrowserApp = { start };
})(window);

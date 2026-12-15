/**
 * @param root
 * @param factory
 * @file
 * Logic of the family browser without any page: indexes, search, filters,
 * lineages and the neighbourhood of a family. Runs in the page and in Node.
 */

(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AtioFamilyBrowserCore = api;
  // eslint-disable-next-line no-undef
})(typeof window !== "undefined" ? window : globalThis, function () {
  /**
   * The six facets in the order of the registry.
   *
   * d: letter in the data; column: name in ATIO's registry file; plain and
   * ask: wording for readers who do not know the scheme.
   */
  const FACETS = [
    {
      d: "f",
      column: "form_type",
      label: "Form",
      color: "#1c4767",
      question: "What kind of thing is it?",
      plain: "What kind of thing it is",
      ask: "the kind of thing the innovation is",
      source: "Forms taxonomy, extended with narrower nouns",
      owner: "ATIO KB team",
    },
    {
      d: "m",
      column: "method",
      label: "Method",
      color: "#116bac",
      question: "By what technical mechanism does it work?",
      plain: "How it works",
      ask: "the technical means it works by",
      source:
        "Types taxonomy in adjective form, extended from the corpus and from the patent vocabulary",
      owner: "Taxonomy Task Force",
    },
    {
      d: "p",
      column: "ideological_approach",
      label: "Ideological approach",
      color: "#3f8f4a",
      question: "What is it committed to, beyond working?",
      plain: "What it stands for",
      ask: "what it is committed to beyond working",
      source: "New vocabulary created for this scheme",
      owner: "Taxonomy Task Force",
    },
    {
      d: "r",
      column: "output_property",
      label: "Output property",
      color: "#8a4fa8",
      question: "What is the delivered thing like?",
      plain: "What it's like",
      ask: "what the delivered thing is like",
      source: "New vocabulary created for this scheme",
      owner: "Taxonomy Task Force",
    },
    {
      d: "u",
      column: "use_case",
      label: "Use case",
      color: "#e07614",
      question: "What need does it serve?",
      plain: "What it's for",
      ask: "the need the innovation serves",
      source: "Use cases taxonomy, extended with 15 terms the corpus required",
      owner: "Use case owners",
    },
    {
      d: "a",
      column: "application_area",
      label: "Application area",
      color: "#b0145f",
      question: "On what commodity?",
      plain: "Which commodity",
      ask: "the crop, animal or product it is about",
      source: "CPC 2.1, groups and classes only",
      owner: "UN Statistics Division",
    },
  ];
  const ORDER = FACETS.map((f) => f.d);
  const FACET = Object.fromEntries(FACETS.map((f) => [f.d, f]));
  const LETTER_OF_COLUMN = Object.fromEntries(
    FACETS.map((f) => [f.column, f.d]),
  );
  // Explore starts from the need, then the kind of thing.
  const EXPLORE_ORDER = ["u", "f", "m", "p", "a", "r"];

  /**
   * Attestation bands in the order of ATIO's release notes. "warrant" bands
   * rest on an outside source, not on a number of records.
   */
  const BANDS = [
    { id: "strongly attested", label: "Strongly attested", tone: "strong" },
    { id: "attested", label: "Attested", tone: "mid" },
    { id: "thinly attested", label: "Thinly attested", tone: "thin" },
    {
      id: "externally attested",
      label: "Externally attested",
      tone: "warrant",
    },
    {
      id: "internally attested",
      label: "Internally attested",
      tone: "warrant",
    },
    { id: "expert attested", label: "Expert attested", tone: "warrant" },
  ];
  const BAND = Object.fromEntries(BANDS.map((b) => [b.id, b]));
  // Pseudo band of the status filter: families without a record.
  const NO_CONTENT = "empty";

  const SCORE_SCATTERED = 0.15;

  /**
   * Escape a value for HTML text and attributes.
   *
   * @param {*} value
   *   Anything; null and undefined give "".
   * @return {string}
   *   The escaped text.
   */
  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  /**
   * Format a count with thousands separators.
   *
   * @param {number|string} n
   *   The number.
   * @return {string}
   *   For example "12,079".
   */
  function fmt(n) {
    return Number(n || 0).toLocaleString("en-US");
  }

  /**
   * Shorten a text to a number of characters.
   *
   * @param {string} text
   *   The text.
   * @param {number} max
   *   Longest result, the ellipsis included.
   * @return {string}
   *   The text, cut with "…" when longer.
   */
  function clip(text, max) {
    const s = String(text || "");
    return s.length > max ? `${s.slice(0, max - 1)}…` : s;
  }

  /**
   * Level of a notation in its hierarchy, counted in dotted segments.
   *
   * @param {string} notation
   *   For example "F1.7.2".
   * @return {number}
   *   3 for the example; CPC codes have no dots and give 1.
   */
  function level(notation) {
    return String(notation).split(".").length;
  }

  /**
   * Whether a text has a word that starts with the searched text.
   *
   * "rice" finds "rice production" and "ricefield", not "price".
   *
   * @param {string} text
   *   Text in lower case.
   * @param {string} word
   *   Searched text in lower case; may contain spaces.
   * @return {boolean}
   *   True when the searched text occurs at the start of a word.
   */
  function has(text, word) {
    let at = text.indexOf(word);
    while (at !== -1) {
      if (at === 0 || !/[a-z0-9]/.test(text[at - 1])) return true;
      at = text.indexOf(word, at + 1);
    }
    return false;
  }

  /**
   * Run the action of the element an event happened on.
   *
   * @param {Event} event
   *   The event.
   * @param {Object<string, Function>} actions
   *   Name of a data attribute, without "data-", to the function to call
   *   with the nearest element that carries it. The first that fits runs.
   * @return {boolean}
   *   True when an action ran.
   */
  function dispatch(event, actions) {
    return Object.keys(actions).some(function (name) {
      const el = event.target.closest(`[data-${name}]`);
      if (el) actions[name](el);
      return !!el;
    });
  }

  /**
   * Split a search query into required, alternative and excluded words.
   *
   * Words are required; "a or b" needs one of them; -word excludes; a quoted
   * phrase is one word.
   *
   * @param {string} query
   *   The query, trimmed and in lower case.
   * @return {{all: string[], any: string[][], none: string[], positive: string[]}}
   *   positive lists every word that may match, or the whole query when
   *   there is none.
   */
  function parseQuery(query) {
    const tokens = [];
    const pattern = /"([^"]*)"|(\S+)/g;
    let m = pattern.exec(query);
    while (m) {
      tokens.push(
        m[1] !== undefined
          ? { text: m[1], quoted: true }
          : { text: m[2], quoted: false },
      );
      m = pattern.exec(query);
    }
    const isOr = (t) => t && !t.quoted && t.text === "or";
    const bare = (t) => (t.quoted ? t.text : t.text.replace(/^-/, ""));
    const all = [];
    const any = [];
    const none = [];
    let i = 0;
    while (i < tokens.length) {
      const t = tokens[i];
      if (isOr(t)) {
        const group = all.length ? [all.pop()] : [];
        let j = i + 1;
        if (j < tokens.length) group.push(bare(tokens[j]));
        j += 1;
        while (isOr(tokens[j])) {
          if (j + 1 < tokens.length) group.push(bare(tokens[j + 1]));
          j += 2;
        }
        const members = group.filter(Boolean);
        if (members.length) any.push(members);
        i = j;
      } else {
        if (!t.quoted && t.text.length > 1 && t.text[0] === "-")
          none.push(t.text.slice(1));
        else if (t.text) all.push(t.text);
        i += 1;
      }
    }
    const positive = all.concat(...any);
    return { all, any, none, positive: positive.length ? positive : [query] };
  }

  /**
   * Build the indexes of a release.
   *
   * @param {{families: Object[], taxonomies: Object, members: Object, records: Object, meta: Object}} data
   *   The data of registry-data.js.
   * @return {Object}
   *   The model: the data plus the functions below, bound to it.
   */
  function createModel(data) {
    const families = data.families || [];
    const tax = data.taxonomies || {};
    const byKey = new Map(families.map((f) => [f.k, f]));
    const position = new Map(families.map((f, i) => [f.k, i]));

    // Every broader term of a term, through all its broader terms.
    const ancestors = {};
    ORDER.forEach(function (d) {
      const terms = tax[d] || {};
      const memo = {};
      const climb = function (k, seen) {
        if (memo[k]) return memo[k];
        const out = new Set();
        (terms[k] ? terms[k].b || [] : []).forEach(function (b) {
          if (!terms[b] || seen.has(b)) return;
          out.add(b);
          seen.add(b);
          climb(b, seen).forEach((x) => out.add(x));
        });
        memo[k] = out;
        return out;
      };
      Object.keys(terms).forEach((k) => climb(k, new Set([k])));
      ancestors[d] = memo;
    });

    /**
     * Whether a term is another term or narrower than it.
     *
     * @param {string} d
     *   Facet letter.
     * @param {string} value
     *   Notation to test.
     * @param {string} head
     *   Notation of the possibly broader term.
     * @return {boolean}
     *   True when value is head or has head among its broader terms.
     */
    function under(d, value, head) {
      if (value === head) return true;
      const up = ancestors[d] && ancestors[d][value];
      return !!up && up.has(head);
    }

    // Per family: its values per facet, search text and depth.
    const info = new Map();
    const narrower = new Map();
    const exact = Object.fromEntries(ORDER.map((d) => [d, {}]));
    families.forEach(function (f) {
      const own = {};
      const text = [f.n, f.k];
      let depth = 1;
      const combined = f.cv && LETTER_OF_COLUMN[f.cd];
      Object.keys(f.fx || {}).forEach(function (d) {
        own[d] = combined === d ? f.cv.slice() : [f.fx[d][0]];
        text.push(f.fx[d][1]);
        own[d].forEach(function (k) {
          depth = Math.max(depth, level(k));
          exact[d][k] = (exact[d][k] || 0) + 1;
          const term = tax[d] && tax[d][k];
          if (term && term.sy) term.sy.forEach((s) => text.push(s[0]));
        });
      });
      info.set(f, {
        values: own,
        depth,
        hay: text.filter(Boolean).join(" ").toLowerCase(),
      });
      (f.b || []).forEach(function (b) {
        if (!narrower.has(b)) narrower.set(b, []);
        narrower.get(b).push(f);
      });
    });

    /**
     * The terms of one facet that define a family.
     *
     * @param {Object} f
     *   A family.
     * @param {string} d
     *   Facet letter.
     * @return {string[]}
     *   One notation, two for the facet of a combined family, none when the
     *   family does not use the facet.
     */
    function values(f, d) {
      return info.get(f).values[d] || [];
    }

    /**
     * Whether a family has a value at or below a term.
     *
     * @param {Object} f
     *   A family.
     * @param {string} d
     *   Facet letter.
     * @param {string} head
     *   Notation of the term.
     * @return {boolean}
     *   True when one of the family's values of the facet is under head.
     */
    function carries(f, d, head) {
      return values(f, d).some((v) => under(d, v, head));
    }

    /**
     * Whether a family matches a parsed query.
     *
     * @param {Object} f
     *   A family.
     * @param {Object} pq
     *   Result of parseQuery().
     * @return {boolean}
     *   True when its search text has every required word, one word of each
     *   alternative and no excluded word, each at the start of a word.
     */
    function matches(f, pq) {
      const { hay } = info.get(f);
      return (
        !pq.none.some((w) => has(hay, w)) &&
        pq.all.every((w) => has(hay, w)) &&
        pq.any.every((group) => group.some((w) => has(hay, w)))
      );
    }

    const resolved = new Map();

    /**
     * Everything the search knows about a query: the facet terms it names
     * and the lineages they form.
     *
     * @param {string} query
     *   The query, trimmed and in lower case.
     * @return {{pq: Object, terms: Object[], weight: Object, heads: Object[], orphans: Object[]}}
     *   terms: every term with a label that matches, with its weight (1 for
     *   the preferred label, lower for a synonym or former label) and the
     *   number of families it heads. heads: the broadest matching terms that
     *   head a family, each with the narrower matching terms (kids) and the
     *   number of matching families under it (reach), largest first.
     *   orphans: matching terms that head no family.
     */
    function search(query) {
      if (resolved.has(query)) return resolved.get(query);
      const pq = parseQuery(query);
      const hit = (label) => {
        const s = String(label).toLowerCase();
        return (
          !pq.none.some((w) => has(s, w)) && pq.positive.some((w) => has(s, w))
        );
      };
      const terms = [];
      const weight = Object.fromEntries(ORDER.map((d) => [d, {}]));
      if (query)
        ORDER.forEach(function (d) {
          Object.keys(tax[d] || {}).forEach(function (k) {
            const t = tax[d][k];
            let w = 0;
            let label = "";
            let type = "";
            if (hit(t.n)) {
              w = 1;
              label = t.n;
              type = "preferred label";
            }
            (t.sy || []).forEach(function ([other, otherWeight]) {
              if (otherWeight > w && hit(other)) {
                w = otherWeight;
                label = other;
                type = otherWeight >= 0.6 ? "synonym" : "former name";
              }
            });
            if (!w) return;
            weight[d][k] = w;
            terms.push({
              d,
              k,
              n: t.n,
              w,
              label,
              type,
              rc: t.rc || 0,
              fam: exact[d][k] || 0,
            });
          });
        });
      const heading = terms.filter((t) => t.fam > 0);
      const heads = heading
        .filter(
          (t) =>
            !heading.some(
              (o) => o !== t && o.d === t.d && under(t.d, t.k, o.k),
            ),
        )
        .map(function (t) {
          const kids = heading
            .filter((o) => o !== t && o.d === t.d && under(t.d, o.k, t.k))
            .sort((x, y) => x.k.length - y.k.length || x.k.localeCompare(y.k));
          const reach = families.filter(
            (f) => carries(f, t.d, t.k) && matches(f, pq),
          ).length;
          return { ...t, key: `${t.d}|${t.k}`, kids, reach };
        })
        .sort(
          (x, y) =>
            y.reach - x.reach || ORDER.indexOf(x.d) - ORDER.indexOf(y.d),
        );
      const orphans = terms
        .filter((t) => t.fam === 0)
        .sort((x, y) => y.rc - x.rc || y.w - x.w);
      const out = { pq, terms, weight, heads, orphans };
      resolved.set(query, out);
      return out;
    }

    /**
     * The lineages selected by default for a query.
     *
     * A word that names terms in several places is narrowed to one meaning,
     * the largest in the Use case facet when there is one.
     *
     * @param {string} query
     *   The query.
     * @return {Set<string>}
     *   Keys "<letter>|<notation>"; empty for no narrowing.
     */
    function defaultLineages(query) {
      const heads = query ? search(query).heads : [];
      if (heads.length < 2) return new Set();
      const first = heads.find((h) => h.d === "u") || heads[0];
      return new Set([first.key]);
    }

    /**
     * Whether a family is in one of the selected lineages.
     *
     * @param {Object} f
     *   A family.
     * @param {Set<string>} lineages
     *   Selected keys; an empty set lets every family pass.
     * @return {boolean}
     *   True when the family passes.
     */
    function inLineages(f, lineages) {
      if (!lineages.size) return true;
      return Array.from(lineages).some(function (key) {
        const cut = key.indexOf("|");
        return carries(f, key.slice(0, cut), key.slice(cut + 1));
      });
    }

    /**
     * How well a family answers a query.
     *
     * @param {Object} f
     *   A family that matches the query.
     * @param {string} query
     *   The query.
     * @return {number}
     *   1 when its name or notation contains the query, else the best weight
     *   of its facet values among the terms the query names, else a floor.
     */
    function score(f, query) {
      if (has(f.n.toLowerCase(), query) || has(f.k.toLowerCase(), query))
        return 1;
      const { weight } = search(query);
      let best = 0;
      Object.keys(info.get(f).values).forEach(function (d) {
        info.get(f).values[d].forEach(function (k) {
          best = Math.max(best, weight[d][k] || 0);
        });
      });
      return best || SCORE_SCATTERED;
    }

    /**
     * Whether the status filter lets a family through.
     *
     * @param {Object} f
     *   A family.
     * @param {Object} s
     *   Filter state; st maps a band to on/off, with "empty" for families
     *   without a record, whatever their band.
     * @return {boolean}
     *   True when the family's band is not switched off.
     */
    function inBand(f, s) {
      return s.st[f.c > 0 ? f.s : NO_CONTENT] !== false;
    }

    /**
     * Whether the filters of the bar let a family through.
     *
     * @param {Object} f
     *   A family.
     * @param {Object} s
     *   Filter state: maxf (most facets), depth (deepest level of a value),
     *   fac (facet letter to on/off) and st (bands).
     * @return {boolean}
     *   True when the family passes all four.
     */
    function allows(f, s) {
      if (f.nf > s.maxf || info.get(f).depth > s.depth) return false;
      if (Object.keys(f.fx).some((d) => s.fac[d] === false)) return false;
      return inBand(f, s);
    }

    const SORTS = {
      n: (x, y) => y.c - x.c || x.n.localeCompare(y.n),
      nf: (x, y) => x.nf - y.nf || y.c - x.c,
      az: (x, y) => x.n.localeCompare(y.n),
      k: (x, y) => x.k.localeCompare(y.k),
    };

    /**
     * The families the registry list shows, in order.
     *
     * @param {Object} s
     *   Filter state: q (query), maxf (most facets), fac (facet letter to
     *   on/off), depth (deepest level of a value), st (band to on/off, with
     *   "empty" for families without a record), picks ({d, k} per facet),
     *   lin (selected lineages), sort (n, nf, az or k).
     * @return {Object[]}
     *   The families; with a query the best answers first, then by sort.
     */
    function registry(s) {
      const pq = s.q ? search(s.q).pq : null;
      const out = families.filter(function (f) {
        if (!allows(f, s)) return false;
        if (!s.picks.every((p) => carries(f, p.d, p.k))) return false;
        return !pq || (matches(f, pq) && inLineages(f, s.lin));
      });
      const by = SORTS[s.sort] || SORTS.n;
      if (!pq) return out.sort(by);
      const points = new Map(out.map((f) => [f, score(f, s.q)]));
      return out.sort((x, y) => points.get(y) - points.get(x) || by(x, y));
    }

    /**
     * How a narrower family differs from a broader one.
     *
     * @param {Object} parent
     *   The broader family.
     * @param {Object} child
     *   The narrower family.
     * @return {{d: string, kind: string, label: string}}
     *   The first facet in which they differ. kind: "add" (the child adds
     *   the facet), "and" (the child combines two values), "term" (a narrower
     *   term of the same facet) or "other".
     */
    function edge(parent, child) {
      for (let i = 0; i < ORDER.length; i += 1) {
        const d = ORDER[i];
        const p = parent.fx[d];
        const c = child.fx[d];
        if (!p && c) return { d, kind: "add", label: c[1] };
        if (p && c && p[0] !== c[0]) {
          let kind = "other";
          if (child.kind === "combined") kind = "and";
          else if (under(d, c[0], p[0])) kind = "term";
          return { d, kind, label: c[1] };
        }
      }
      return { d: "f", kind: "other", label: "" };
    }

    const maxFacets = families.reduce((m, f) => Math.max(m, f.nf), 1);
    const maxDepth = families.reduce(
      (m, f) => Math.max(m, info.get(f).depth),
      1,
    );
    const byMembers = (x, y) => y.c - x.c;

    /**
     * The families drawn around a family on the map.
     *
     * @param {Object} focus
     *   The family in the centre.
     * @param {Object} on
     *   Facet letter to on/off: relations along a facet that is off are left
     *   out.
     * @param {Object} s
     *   Filter state. Of it apply: maxf, the most facets a neighbour may
     *   combine (the focus's own number is always allowed), and st, the
     *   attestation bands.
     * @return {{parents: Object[], children: Object[], siblings: Object[]}}
     *   Each entry is {f, e} with the family and its edge; at most 6 broader,
     *   10 narrower and 4 sibling families, largest first.
     */
    function neighbourhood(focus, on, s) {
      const ceiling = Math.max(s.maxf, focus.nf);
      const fits = (x) =>
        x.f.nf <= ceiling && on[x.e.d] !== false && inBand(x.f, s);
      const broader = (focus.b || []).map((k) => byKey.get(k)).filter(Boolean);
      const parents = broader
        .map((p) => ({ f: p, e: edge(p, focus) }))
        .filter(fits)
        .sort((x, y) => byMembers(x.f, y.f))
        .slice(0, 6);
      const children = (narrower.get(focus.k) || [])
        .map((c) => ({ f: c, e: edge(focus, c) }))
        .filter(fits)
        .sort((x, y) => byMembers(x.f, y.f))
        .slice(0, 10);
      const from = parents.length ? parents[0].f : focus;
      const seen = new Set([focus.k]);
      const siblings = [];
      broader.forEach(function (p) {
        (narrower.get(p.k) || []).forEach(function (other) {
          if (seen.has(other.k) || other.nf !== focus.nf) return;
          seen.add(other.k);
          siblings.push({ f: other, e: edge(from, other) });
        });
      });
      return {
        parents,
        children,
        siblings: siblings
          .filter(fits)
          .sort((x, y) => byMembers(x.f, y.f))
          .slice(0, 4),
      };
    }

    /**
     * The family the map starts from when none is chosen.
     *
     * @return {Object|undefined}
     *   The family of two or more facets with the most narrower families.
     */
    function mostConnected() {
      let best;
      let most = -1;
      families.forEach(function (f) {
        const n = f.nf >= 2 ? (narrower.get(f.k) || []).length : -1;
        if (n > most) {
          most = n;
          best = f;
        }
      });
      return best || families[0];
    }

    /**
     * The families of a term for "Explore a topic".
     *
     * @param {string} d
     *   Facet letter.
     * @param {string} head
     *   Notation of the term.
     * @param {Object} s
     *   Filter state; its filters of the bar apply (see allows()).
     * @param {Object} pq
     *   The parsed query.
     * @return {Object[]}
     *   Families at or below the term that pass the filters and match the
     *   query, in registry order.
     */
    function topicFamilies(d, head, s, pq) {
      return families.filter(
        (f) => allows(f, s) && carries(f, d, head) && matches(f, pq),
      );
    }

    return {
      data,
      families,
      tax,
      byKey,
      position,
      narrower,
      exact,
      maxFacets,
      maxDepth,
      under,
      values,
      carries,
      matches,
      search,
      defaultLineages,
      registry,
      edge,
      neighbourhood,
      mostConnected,
      topicFamilies,
      depthOf: (f) => info.get(f).depth,
      narrowerOf: (f) => (narrower.get(f.k) || []).slice().sort(byMembers),
    };
  }

  return {
    FACETS,
    FACET,
    ORDER,
    EXPLORE_ORDER,
    LETTER_OF_COLUMN,
    BANDS,
    BAND,
    NO_CONTENT,
    esc,
    fmt,
    clip,
    level,
    has,
    dispatch,
    parseQuery,
    createModel,
  };
});

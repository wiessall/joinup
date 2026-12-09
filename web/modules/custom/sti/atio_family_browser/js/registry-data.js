/**
 * @file
 * ATIO family browser: registry data.
 *
 * Turns what the portal returns (terms, families, records) into the data the
 * browser draws: families with their facet values, and for every family and
 * term the records that belong to it. Membership follows from the facet values
 * of the records. Pure: no DOM, no network; runs in Node for tests/js.
 */

(function (root) {
  /** Facet letter, family column, column of the records. */
  const FACETS = [
    { d: "f", col: "form_type", asg: "form_type" },
    { d: "m", col: "method", asg: "defining_methods" },
    {
      d: "p",
      col: "ideological_approach",
      asg: "defining_ideological_approaches",
    },
    { d: "r", col: "output_property", asg: "defining_output_properties" },
    { d: "u", col: "use_case", asg: "defining_use_cases" },
    { d: "a", col: "application_area", asg: "application_areas" },
  ];
  const FACET_OF_COLUMN = {};
  FACETS.forEach(function (f) {
    FACET_OF_COLUMN[f.col] = f.d;
  });

  /**
   * Facet whose roots are siblings of their narrower values, not ancestors:
   * a family headed by a Method root holds the records assigned the root
   * itself ("unspecified"), not every record of the branch (ATIO
   * specification 1.0, rule R42).
   */
  const ROOT_IS_SIBLING = "m";

  /** Members kept per family for the detail panel, examples kept per term. */
  const MEMBER_SAMPLE = 40;
  const EXAMPLE_CAP = 10;

  /**
   * Split a multi-value cell on "|" or ";;", trimmed, empty values dropped.
   * @param {string} cell
   *   The cell.
   * @return {string[]}
   *   Its values.
   */
  function splitValues(cell) {
    return String(cell || "")
      .split(/\||;;/)
      .map(function (x) {
        return x.trim();
      })
      .filter(Boolean);
  }

  /**
   * Integer of a cell, 0 when it is empty or not a number.
   * @param {string} cell
   *   The cell.
   * @return {number}
   *   The integer.
   */
  function toInt(cell) {
    const v = parseInt(String(cell == null ? "" : cell).trim(), 10);
    return Number.isFinite(v) ? v : 0;
  }

  /**
   * One family row in the browser's short keys, plus its facet expressions.
   *
   * @param {Object} r row of innovation_families.csv
   * @return {{family: Object, expr: Object<string, string>}}
   *   expr maps a facet letter to a notation, "a&b" (both) or "a|b" (either).
   */
  function buildFamily(r) {
    const fx = {};
    const expr = {};
    FACETS.forEach(function (f) {
      if (r[f.col]) {
        fx[f.d] = [r[f.col], r[`${f.col}_name`] || ""];
        expr[f.d] = r[f.col];
      }
    });
    const combinedFacet = String(r.combined_facet || "").trim();
    if (combinedFacet && FACET_OF_COLUMN[combinedFacet]) {
      const d = FACET_OF_COLUMN[combinedFacet];
      fx[d] = [
        `${r.combined_value_1} & ${r.combined_value_2}`,
        `${r.combined_value_1_name} & ${r.combined_value_2_name}`,
      ];
      expr[d] = `${r.combined_value_1}&${r.combined_value_2}`;
    }
    const f = {
      id: r.notation,
      k: r.notation,
      n: r.name,
      d: r.definition,
      mn: r.facet_path || "",
      s: r.status,
      kind: r.kind || "standard",
      nf: toInt(r.n_facets),
      c: toInt(r.innovations_in_kb),
      fl: toInt(r.size_floor),
      fw: r.floor_waived || "",
      gap: r.kb_gap || "",
      pr: r.provenance || "",
      sf: r.specialization_factor || "",
      dr: toInt(r.innovations_direct),
      en: toInt(r.ess_nodes),
      hc: r.hierarchy_completion || "",
      rw: r.redundant_with || "",
      ov: r.extension_overlap || "",
      b: String(r.broader_notation || "")
        .split("|")
        .filter(Boolean),
      fx,
    };
    if (combinedFacet) {
      f.cv = [r.combined_value_1, r.combined_value_2];
      f.rt = r.admission_route || "";
      f.lift = r.gate_lift || "";
      f.cd = combinedFacet;
      f.r6 = r.r6_curator_decision || "";
      if (r.nomination_reason) f.nr = r.nomination_reason;
      if (r.r6_decision_reason) f.rd = r.r6_decision_reason;
    }
    if (r.ess_role) f.er = r.ess_role;
    if (r.ess_original_labels) {
      f.ess = r.ess_original_labels;
      if (r.ess_external_weight) f.ew = r.ess_external_weight;
    }
    return { family: f, expr };
  }

  /**
   * Record indices per term of each facet, each record counted under the
   * values it was assigned and under every broader value of those.
   *
   * @param {Object[]} rows rows of innovation_facet_assignments.csv
   * @param {Object<string, Object>} tax the six vocabularies
   * @return {Object<string, Object<string, number[]>>}
   *   facet letter -> notation -> ascending record indices.
   */
  function recordsByTerm(rows, tax) {
    const out = {};
    FACETS.forEach(function (f) {
      const byTerm = {};
      const terms = tax[f.d] || {};
      rows.forEach(function (r, i) {
        const seen = {};
        let walk = splitValues(
          r[f.asg] !== undefined ? r[f.asg] : r[f.col],
        ).filter(function (v) {
          return terms[v];
        });
        while (walk.length) {
          const n = walk.pop();
          if (!seen[n] && terms[n]) {
            seen[n] = 1;
            (byTerm[n] = byTerm[n] || []).push(i);
            walk = walk.concat(terms[n].b || []);
          }
        }
      });
      out[f.d] = byTerm;
      if (f.d === ROOT_IS_SIBLING) {
        // Records that carry a root of this facet itself (specification rule R42).
        const exact = {};
        rows.forEach(function (r, i) {
          splitValues(r[f.asg] !== undefined ? r[f.asg] : r[f.col]).forEach(
            function (v) {
              if (terms[v] && !(terms[v].b || []).length)
                (exact[v] = exact[v] || []).push(i);
            },
          );
        });
        out[`${f.d}!`] = exact;
      }
    });
    return out;
  }

  /**
   * Ascending intersection of two ascending index lists.
   * @param {number[]} a
   *   First list.
   * @param {number[]} b
   *   Second list.
   * @return {number[]}
   *   The merged list.
   */
  function intersect(a, b) {
    const out = [];
    let i = 0;
    let j = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) {
        out.push(a[i]);
        i++;
        j++;
      } else if (a[i] < b[j]) i++;
      else j++;
    }
    return out;
  }

  /**
   * Ascending union of two ascending index lists.
   * @param {number[]} a
   *   First list.
   * @param {number[]} b
   *   Second list.
   * @return {number[]}
   *   The merged list.
   */
  function union(a, b) {
    const out = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
      if (j >= b.length || (i < a.length && a[i] < b[j])) out.push(a[i++]);
      else if (i >= a.length || b[j] < a[i]) out.push(b[j++]);
      else {
        out.push(a[i]);
        i++;
        j++;
      }
    }
    return out;
  }

  /**
   * Records that hold every facet expression of a family.
   *
   * @param {Object<string, string>} expr facet letter -> expression
   * @param {Object} byTerm result of recordsByTerm()
   * @return {number[]|null} ascending record indices; null without expressions.
   */
  function membersOf(expr, byTerm) {
    let result = null;
    function of(d, v) {
      const exact = byTerm[`${d}!`];
      return (exact && exact[v]) || (byTerm[d] || {})[v] || [];
    }
    Object.keys(expr).forEach(function (d) {
      const e = expr[d];
      let lists;
      let set;
      if (e.indexOf("&") >= 0) {
        lists = e.split("&").map(function (v) {
          return of(d, v.trim());
        });
        set =
          lists.reduce(function (acc, l) {
            return acc === null ? l : intersect(acc, l);
          }, null) || [];
      } else {
        lists = e.split("|").map(function (v) {
          return of(d, v.trim());
        });
        set = lists.reduce(function (acc, l) {
          return union(acc, l);
        }, []);
      }
      result = result === null ? set : intersect(result, set);
    });
    return result;
  }

  /**
   * Rows of a table the portal returns, as objects.
   *
   * @param {{columns: string[], rows: Array[]}} table
   *   Column names and the rows as lists of cells.
   * @return {Object[]}
   *   One object per row, keyed by column; an empty cell is "".
   */
  function rowsOf(table) {
    return table.rows.map(function (cells) {
      const o = {};
      table.columns.forEach(function (c, i) {
        o[c] = cells[i] == null ? "" : cells[i];
      });
      return o;
    });
  }

  /**
   * Build the data of the browser.
   *
   * @param {{release: Object, taxonomies: Object}} terms
   *   Terms by facet letter and notation, and the release.
   * @param {{columns: string[], rows: Array[]}} families
   *   The registry, columns as in innovation_families.csv.
   * @param {{columns: string[], rows: Array[]}} records
   *   Records with their facet values, as in innovation_facet_assignments.csv.
   * @return {{families: Object[], taxonomies: Object, members: Object, records: Object, meta: Object}}
   *   Members are up to 40 record indices per family; every term gets up to
   *   10 example records (ex).
   */
  function assemble(terms, families, records) {
    const tax = terms.taxonomies;
    const recs = rowsOf(records);
    const byTerm = recordsByTerm(recs, tax);
    FACETS.forEach(function (f) {
      Object.keys(byTerm[f.d]).forEach(function (n) {
        tax[f.d][n].ex = byTerm[f.d][n].slice(0, EXAMPLE_CAP);
      });
    });
    const members = {};
    const list = rowsOf(families).map(function (r) {
      const built = buildFamily(r);
      members[built.family.k] = (membersOf(built.expr, byTerm) || []).slice(
        0,
        MEMBER_SAMPLE,
      );
      return built.family;
    });
    return {
      families: list,
      taxonomies: tax,
      members,
      records: {
        t: recs.map(function (r) {
          return r.title;
        }),
      },
      meta: terms.release || {},
    };
  }

  const api = { assemble, buildFamily, recordsByTerm, membersOf };
  root.AtioRegistryData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  // eslint-disable-next-line no-undef
})(typeof window !== "undefined" ? window : globalThis);

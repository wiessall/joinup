/**
 * @param root
 * @file
 * ATIO family browser: release converter.
 *
 * Turns the CSV files of one ATIO registry release into the five data sets
 * the browser reads (families, taxonomies, members, records, meta) and reports
 * what is wrong or missing. It follows the ATIO team's browser_data.py; the
 * data shapes are described in README.md.
 *
 * Runs in the curator's browser on the release upload page (release-admin.js)
 * and in Node for tests and for building data on the command line
 * (tests/js). Pure: no DOM, no network.
 *
 * A release is a unit: all files given to convert() must come from the same
 * release. The converter cannot derive families from the vocabularies; it
 * checks that the two agree and refuses a set that does not.
 */

(function (root) {
  /** Facet letter, pattern of the vocabulary file name, family column, assignment column. */
  const FACETS = [
    {
      d: "f",
      label: "Form",
      file: /taxonomy_1_form/i,
      col: "form_type",
      asg: "form_type",
    },
    {
      d: "m",
      label: "Method",
      file: /taxonomy_2a_method/i,
      col: "method",
      asg: "defining_methods",
    },
    {
      d: "p",
      label: "Ideological approach",
      file: /taxonomy_2b_ideological/i,
      col: "ideological_approach",
      asg: "defining_ideological_approaches",
    },
    {
      d: "r",
      label: "Output property",
      file: /taxonomy_5_output/i,
      col: "output_property",
      asg: "defining_output_properties",
    },
    {
      d: "u",
      label: "Use case",
      file: /taxonomy_3_use_case/i,
      col: "use_case",
      asg: "defining_use_cases",
    },
    {
      d: "a",
      label: "Application area",
      file: /taxonomy_4_application/i,
      col: "application_area",
      asg: "application_areas",
    },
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

  /** Other files of a release, by role. */
  const OTHER_FILES = {
    families: /innovation_families(?!_compact|_combined)/i,
    assignments: /innovation_facet_assignments(?!_with_names)/i,
    register: /vocabulary_register/i,
    releases: /^releases/i,
  };

  const FAMILY_REQUIRED = [
    "notation",
    "name",
    "definition",
    "broader_notation",
    "n_facets",
    "status",
    "innovations_in_kb",
  ];
  const TERM_REQUIRED = ["notation"];

  /** Members kept per family for the detail panel, examples kept per term. */
  const MEMBER_SAMPLE = 40;
  const EXAMPLE_CAP = 10;

  /** Label weights of the search pool (ATIO specification A28, section 3). */
  const W_OTHER = 0.9;
  const W_OTHER_DERIVED = 0.75;
  const W_SYN = 0.7;
  const W_SYN_UNSPLIT = 0.6;
  const W_FORMER = 0.2;
  const W_IMPORTED = 0.4;

  /**
   * Parse CSV text (RFC 4180: quoted fields, doubled quotes, line breaks
   * inside quotes; a byte-order mark is ignored).
   *
   * @param {string} text
   * @return {{header: string[], rows: Object[]}}
   *   rows are objects keyed by the header; missing cells are "".
   */
  function parseCsv(text) {
    let s = String(text || "");
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    let records = [];
    let row = [];
    let field = "";
    let inQuotes = false;
    let i = 0;
    const n = s.length;
    let c;
    while (i < n) {
      c = s[i];
      if (inQuotes) {
        if (c !== '"') {
          field += c;
        } else if (s[i + 1] === '"') {
          // A doubled quote is one quote of the field.
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else if (c === '"') {
        inQuotes = true;
      } else if (c === ",") {
        row.push(field);
        field = "";
      } else if (c === "\n") {
        row.push(field);
        records.push(row);
        row = [];
        field = "";
      } else if (c !== "\r") {
        field += c;
      }
      i += 1;
    }
    if (field !== "" || row.length) {
      row.push(field);
      records.push(row);
    }
    records = records.filter(function (r) {
      return !(r.length === 1 && r[0] === "");
    });
    if (!records.length) return { header: [], rows: [] };
    const header = records[0].map(function (h) {
      return h.trim();
    });
    const rows = records.slice(1).map(function (r) {
      const o = {};
      for (let k = 0; k < header.length; k++)
        o[header[k]] = r[k] == null ? "" : r[k];
      return o;
    });
    return { header, rows };
  }

  /**
   * Assign the files of a release to their roles by file name.
   *
   * @param {Object<string, string>} files
   *   File name -> text. Names may carry download suffixes ("(in)", " (1)").
   * @return {{roles: Object<string, string>, unknown: string[], duplicates: string[]}}
   *   roles maps a role (facet letter, "families", ...) to a file name.
   */
  function identifyFiles(files) {
    const roles = {};
    const unknown = [];
    const duplicates = [];
    Object.keys(files).forEach(function (name) {
      const base = name.split(/[\\/]/).pop();
      let role = null;
      FACETS.forEach(function (f) {
        if (!role && f.file.test(base)) role = f.d;
      });
      Object.keys(OTHER_FILES).forEach(function (r) {
        if (!role && OTHER_FILES[r].test(base)) role = r;
      });
      if (!role) {
        unknown.push(name);
        return;
      }
      if (roles[role]) {
        duplicates.push(name);
        return;
      }
      roles[role] = name;
    });
    return { roles, unknown, duplicates };
  }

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
   * Search labels of a term besides the one displayed, as [label, weight].
   *
   * @param {Object} r vocabulary row
   * @param {string} shown the displayed label
   * @return {Array<[string, number]>}
   */
  function labelPool(r, shown) {
    const pool = [];
    const seen = {};
    seen[
      String(shown || "")
        .trim()
        .toLowerCase()
    ] = 1;
    function add(cell, weight) {
      String(cell || "")
        .split(";;")
        .forEach(function (x) {
          x = x.trim();
          if (!x || seen[x.toLowerCase()]) return;
          seen[x.toLowerCase()] = 1;
          pool.push([x, weight]);
        });
    }
    const other =
      shown !== (r.name_noun || "")
        ? r.name_noun || ""
        : r.name_adjectival_form || "";
    add(
      other,
      /^derived/.test(r.name_noun_source || "") ? W_OTHER_DERIVED : W_OTHER,
    );
    add(r.synonyms_noun, W_SYN);
    add(r.synonyms_adjectival, W_SYN);
    add(r.synonyms, W_SYN_UNSPLIT);
    add(r.former_names, W_FORMER);
    const status = String(r.agrovoc_mapping_status || "").trim();
    if (status === "mapped" || status === "imported")
      add(r.agrovoc_alt_labels, W_IMPORTED);
    return pool;
  }

  /**
   * One facet vocabulary as {notation: term} in the browser's short keys.
   *
   * @param {Object[]} rows rows of the vocabulary file
   * @param {Object<string, [string, string]>} sources notation -> [tier, citation]
   * @return {Object<string, Object>}
   */
  function buildTaxonomy(rows, sources) {
    const out = {};
    rows.forEach(function (r) {
      const notation = String(r.notation || "").trim();
      if (!notation) return;
      const label = (r.name || r.name_adjective || "").trim() || notation;
      const broader = [r.broader_notation || ""]
        .concat(String(r.other_broader_notations || "").split("|"))
        .map(function (x) {
          return x.trim();
        })
        .filter(Boolean);
      const e = { n: label, b: broader, d: r.definition || "" };
      if (
        String(r.retired || "no")
          .trim()
          .toLowerCase() === "yes"
      )
        e.ret = true;
      const pool = labelPool(r, label);
      if (pool.length) e.sy = pool;
      e.rc = toInt(r.innovations_in_kb);
      if (String(r.former_names || "").trim())
        e.fm = splitValues(r.former_names);
      if (String(r.source_taxonomy || "").trim()) {
        e.src =
          r.source_taxonomy +
          (String(r.source_term_name || "").trim()
            ? ` · ${r.source_term_name}`
            : "");
      }
      if (String(r.agrovoc_uri || "").trim()) e.ag = r.agrovoc_uri;
      const src = sources[notation];
      if (src) {
        const [status, comment] = src;
        e.ds = status;
        if (comment) e.dc = comment;
      }
      if (String(r.narrower_notations || "").trim()) {
        e.nw = r.narrower_notations.split("|").filter(Boolean).slice(0, 24);
      }
      out[notation] = e;
    });
    return out;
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
   * Version and date of the last row of releases.csv, or empty strings.
   * @param {string} text
   *   Content of releases.csv.
   * @return {{version: string, date: string}}
   *   Version and date.
   */
  function releaseMeta(text) {
    const rows = parseCsv(text).rows.filter(function (r) {
      return String(r.version || "").trim();
    });
    if (!rows.length) return { v: "", d: "" };
    const last = rows[rows.length - 1];
    return {
      v: String(last.version).trim(),
      d: String(last.date || "").trim(),
    };
  }

  /**
   * Convert the files of one release.
   *
   * @param {Object<string, string>} files
   *   File name -> CSV text: the six taxonomy_*.csv and innovation_families.csv
   *   (required); innovation_facet_assignments.csv, vocabulary_register*.csv
   *   and releases.csv (optional).
   * @param {{version: string, date: string}} [options]
   *   Release label and date (YYYY-MM-DD); they override releases.csv.
   * @return {{data: Object|null, report: {errors: string[], warnings: string[], stats: Object}}}
   *   data is null when the report has errors.
   */
  function convert(files, options) {
    options = options || {};
    const report = { errors: [], warnings: [], stats: {} };
    const found = identifyFiles(files || {});
    found.duplicates.forEach(function (n) {
      report.errors.push(`Two files for the same role; remove one: ${n}`);
    });
    if (found.unknown.length)
      report.warnings.push(`Files not used: ${found.unknown.join(", ")}`);

    FACETS.forEach(function (f) {
      if (!found.roles[f.d])
        report.errors.push(
          `Vocabulary file missing: ${f.label} (${f.file.source.replace(
            /\\/g,
            "",
          )}*.csv)`,
        );
    });
    if (!found.roles.families)
      report.errors.push("innovation_families.csv is missing");
    if (report.errors.length) return { data: null, report };

    // Definition sources, from the vocabulary register when the release has one.
    const sources = {};
    if (found.roles.register) {
      parseCsv(files[found.roles.register]).rows.forEach(function (r) {
        const s = String(r.definition_source || "").trim();
        if (s)
          sources[String(r.notation || "").trim()] = [
            s,
            String(r.definition_citation || "").trim(),
          ];
      });
    } else {
      report.warnings.push(
        "No vocabulary register: definitions are shown without their source",
      );
    }

    // Vocabularies.
    const tax = {};
    const termStats = {};
    FACETS.forEach(function (f) {
      const parsed = parseCsv(files[found.roles[f.d]]);
      TERM_REQUIRED.forEach(function (c) {
        if (parsed.header.indexOf(c) < 0)
          report.errors.push(`${f.label}: column "${c}" is missing`);
      });
      if (
        parsed.header.indexOf("name") < 0 &&
        parsed.header.indexOf("name_adjective") < 0
      ) {
        report.errors.push(
          `${f.label}: neither "name" nor "name_adjective" column found`,
        );
      }
      const seen = {};
      const dup = [];
      parsed.rows.forEach(function (r) {
        const n = String(r.notation || "").trim();
        if (n && seen[n]) dup.push(n);
        seen[n] = 1;
      });
      if (dup.length)
        report.errors.push(
          `${f.label}: notation used twice: ${dup.slice(0, 5).join(", ")}`,
        );
      tax[f.d] = buildTaxonomy(parsed.rows, sources);
      const terms = tax[f.d];
      const keys = Object.keys(terms);
      if (!keys.length) report.errors.push(`${f.label}: no terms`);
      const unknownBroader = [];
      keys.forEach(function (k) {
        terms[k].b.forEach(function (b) {
          if (!terms[b]) unknownBroader.push(`${k} → ${b}`);
        });
      });
      if (unknownBroader.length) {
        report.errors.push(
          `${f.label}: broader term not in the vocabulary: ${unknownBroader
            .slice(0, 5)
            .join(", ")}${
            unknownBroader.length > 5
              ? ` and ${unknownBroader.length - 5} more`
              : ""
          }`,
        );
      }
      termStats[f.d] = {
        label: f.label,
        terms: keys.length,
        retired: keys.filter(function (k) {
          return terms[k].ret;
        }).length,
      };
    });

    // Records and membership, when the release ships the assignments.
    let titles = [];
    let byTerm = null;
    if (found.roles.assignments) {
      const asg = parseCsv(files[found.roles.assignments]);
      if (asg.header.indexOf("title") < 0)
        report.errors.push(
          'innovation_facet_assignments.csv: column "title" is missing',
        );
      titles = asg.rows.map(function (r) {
        return r.title || "";
      });
      byTerm = recordsByTerm(asg.rows, tax);
      FACETS.forEach(function (f) {
        Object.keys(byTerm[f.d]).forEach(function (n) {
          if (tax[f.d][n])
            tax[f.d][n].ex = byTerm[f.d][n].slice(0, EXAMPLE_CAP);
        });
      });
    } else {
      report.warnings.push(
        "No innovation_facet_assignments.csv: families are shown without member lists and terms without examples",
      );
    }

    // Families.
    const parsedFamilies = parseCsv(files[found.roles.families]);
    FAMILY_REQUIRED.forEach(function (c) {
      if (parsedFamilies.header.indexOf(c) < 0)
        report.errors.push(`innovation_families.csv: column "${c}" is missing`);
    });
    if (report.errors.length) return { data: null, report };

    const families = [];
    const members = {};
    const known = {};
    const duplicates = [];
    const unknownValues = [];
    const mismatches = [];
    const bands = {};
    parsedFamilies.rows.forEach(function (r) {
      if (!String(r.notation || "").trim()) return;
      const built = buildFamily(r);
      const f = built.family;
      if (known[f.k]) duplicates.push(f.k);
      known[f.k] = 1;
      Object.keys(built.expr).forEach(function (d) {
        built.expr[d].split(/[&|]/).forEach(function (v) {
          v = v.trim();
          if (!tax[d][v]) unknownValues.push(`${f.k}: ${v}`);
        });
      });
      bands[f.s] = (bands[f.s] || 0) + 1;
      if (byTerm) {
        const mem = membersOf(built.expr, byTerm) || [];
        if (mem.length !== f.c)
          mismatches.push(`${f.k} (registry ${f.c}, recomputed ${mem.length})`);
        members[f.k] = mem.slice(0, MEMBER_SAMPLE);
      }
      families.push(f);
    });
    if (!families.length)
      report.errors.push("innovation_families.csv has no families");
    if (duplicates.length)
      report.errors.push(
        `Family notation used twice: ${duplicates.slice(0, 5).join(", ")}`,
      );
    if (unknownValues.length) {
      report.errors.push(
        `${
          unknownValues.length
        } facet values of families are not in the vocabularies (files from different releases?): ${unknownValues
          .slice(0, 5)
          .join("; ")}`,
      );
    }
    const missingParents = [];
    families.forEach(function (f) {
      f.b.forEach(function (b) {
        if (!known[b]) missingParents.push(`${f.k} → ${b}`);
      });
    });
    if (missingParents.length) {
      report.errors.push(
        `${
          missingParents.length
        } broader families are not in the registry: ${missingParents
          .slice(0, 5)
          .join(", ")}`,
      );
    }
    if (mismatches.length) {
      report.warnings.push(
        `${mismatches.length} of ${
          families.length
        } families have a member count that differs from the count recomputed from the assignments, e.g. ${mismatches
          .slice(0, 3)
          .join("; ")}. The registry’s counts are shown.`,
      );
    }

    const meta = found.roles.releases
      ? releaseMeta(files[found.roles.releases])
      : { v: "", d: "" };
    if (options.version) meta.v = String(options.version).trim();
    if (options.date) meta.d = String(options.date).trim();
    if (!meta.v)
      report.warnings.push(
        "No release number: give one in the form or include releases.csv",
      );
    if (meta.d && !/^\d{4}-\d{2}-\d{2}$/.test(meta.d))
      report.errors.push(`Release date must be YYYY-MM-DD, got "${meta.d}"`);

    report.stats = {
      version: meta.v,
      date: meta.d,
      families: families.length,
      records: titles.length,
      combined: families.filter(function (f) {
        return f.kind === "combined";
      }).length,
      bands,
      facets: termStats,
      membershipChecked: !!byTerm,
      membershipMismatches: mismatches.length,
    };
    if (report.errors.length) return { data: null, report };
    return {
      data: {
        families,
        taxonomies: tax,
        members,
        records: { t: titles },
        meta,
      },
      report,
    };
  }

  /**
   * What a new release changes against the published one.
   *
   * @param {{families: Object[], taxonomies: Object}|null} previous
   * @param {{families: Object[], taxonomies: Object}} next
   * @return {{families: {added: string[], removed: string[], renamed: string[]}, terms: {added: string[], removed: string[], relabelled: string[]}}}
   */
  function diff(previous, next) {
    const out = {
      families: { added: [], removed: [], renamed: [] },
      terms: { added: [], removed: [], relabelled: [] },
    };
    if (!previous) return out;
    const prevFam = {};
    const nextFam = {};
    (previous.families || []).forEach(function (f) {
      prevFam[f.k] = f.n;
    });
    (next.families || []).forEach(function (f) {
      nextFam[f.k] = f.n;
    });
    Object.keys(nextFam).forEach(function (k) {
      if (!(k in prevFam)) out.families.added.push(k);
      else if (prevFam[k] !== nextFam[k]) out.families.renamed.push(k);
    });
    Object.keys(prevFam).forEach(function (k) {
      if (!(k in nextFam)) out.families.removed.push(k);
    });
    const facets = {};
    Object.keys(previous.taxonomies || {})
      .concat(Object.keys(next.taxonomies || {}))
      .forEach(function (d) {
        facets[d] = 1;
      });
    Object.keys(facets).forEach(function (d) {
      const a = (previous.taxonomies || {})[d] || {};
      const b = (next.taxonomies || {})[d] || {};
      Object.keys(b).forEach(function (k) {
        if (!(k in a)) out.terms.added.push(k);
        else if (a[k].n !== b[k].n) out.terms.relabelled.push(k);
      });
      Object.keys(a).forEach(function (k) {
        if (!(k in b)) out.terms.removed.push(k);
      });
    });
    return out;
  }

  const api = {
    FACETS,
    parseCsv,
    identifyFiles,
    convert,
    diff,
  };

  root.AtioReleaseConverter = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  // eslint-disable-next-line no-undef
})(typeof window !== "undefined" ? window : globalThis);

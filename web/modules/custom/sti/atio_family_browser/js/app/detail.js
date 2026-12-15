/**
 * @param root
 * @file
 * The description of one family and of one facet term, as HTML. Used by the
 * side panels of the three views and by the pop-up.
 */

(function (root) {
  const C = root.AtioFamilyBrowserCore;
  const { esc, fmt, FACET, ORDER, BAND } = C;
  root.AtioFamilyBrowserParts = root.AtioFamilyBrowserParts || {};
  const parts = root.AtioFamilyBrowserParts;

  const NARROWER_SHOWN = 8;

  /**
   * The pill that names the attestation band of a family.
   *
   * @param {Object} f
   *   A family.
   * @return {string}
   *   HTML of the pill; a band the browser does not know is shown as it is.
   */
  function bandPill(f) {
    const tone = BAND[f.s] ? BAND[f.s].tone : "other";
    return `<span class="band band--${tone}">${esc(f.s)}</span>`;
  }

  /**
   * One tile of the metadata grid.
   *
   * @param {string} caption
   *   What the value is.
   * @param {string} value
   *   The value, already escaped.
   * @return {string}
   *   HTML of the tile.
   */
  function tile(caption, value) {
    return `<div class="fact"><dt>${esc(caption)}</dt><dd>${value}</dd></div>`;
  }

  /**
   * A list of records as numbered titles.
   *
   * @param {Object} model
   *   The model.
   * @param {number[]} indices
   *   Positions of the records.
   * @return {string}
   *   HTML of the list.
   */
  function recordList(model, indices) {
    const titles = (model.data.records && model.data.records.t) || [];
    return `<ol class="records">${indices
      .map(
        (i) =>
          `<li><span class="records__no">${i + 1}</span>${esc(titles[i])}</li>`,
      )
      .join("")}</ol>`;
  }

  /**
   * The description of a family.
   *
   * @param {Object} model
   *   The model.
   * @param {Object} f
   *   The family.
   * @return {string}
   *   HTML: band, name, notation, definition, facet values, registry
   *   metadata, broader and narrower families (buttons with data-family)
   *   and the records of the family.
   */
  function family(model, f) {
    const { tax } = model;
    const facets = ORDER.filter((d) => f.fx[d])
      .map(function (d) {
        const [value, name] = f.fx[d];
        const defined = tax[d] && tax[d][value];
        return `<li><span class="dot" style="background:${FACET[d].color}"></span>
          <span class="facetrow__facet">${esc(FACET[d].label)}</span>
          <strong>${esc(name)}</strong> <code>${esc(value)}</code>
          ${defined && defined.d ? `<p class="facetrow__def">${esc(defined.d)}</p>` : ""}</li>`;
      })
      .join("");
    const combined = f.cd
      ? `<li><span class="dot dot--combined"></span>
          <span class="facetrow__facet">Combined on</span>
          <strong>${esc(f.cd.replace(/_/g, " "))}</strong>
          ${f.lift ? `lift ${esc(f.lift)}` : ""}</li>`
      : "";

    const facts = [
      tile("Members (roll-up)", fmt(f.c)),
      tile(
        "Members for which this is the narrowest class",
        f.dr ? fmt(f.dr) : "none",
      ),
      f.en > 0 ? tile("ESS/PATSTAT nodes", fmt(f.en)) : "",
      f.hc === "yes"
        ? tile(
            "Exists for hierarchy completion",
            "yes — required by a narrower class",
          )
        : "",
      f.rw
        ? tile(
            "Extension nearly duplicates",
            esc(f.rw) + (f.ov ? ` (${Math.round(f.ov * 100)}%)` : ""),
          )
        : "",
      tile("Size floor", f.fl ? fmt(f.fl) : "—"),
      tile("Specialization factor", esc(f.sf || "—")),
      tile("Facets", esc(f.nf)),
      tile("Provenance", esc(f.pr)),
      tile("Floor waived", esc(f.fw)),
      tile("KB gap", esc(f.gap)),
      tile("Kind", esc(f.kind)),
      f.er ? tile("ESS/PATSTAT role", esc(f.er)) : "",
      f.rt ? tile("Admission route", esc(f.rt)) : "",
      f.r6 ? tile("R6 decision", esc(f.r6)) : "",
    ].join("");

    const notes = [
      f.nr ? `<strong>Nomination reason.</strong> ${esc(f.nr)}` : "",
      f.rd
        ? `<strong>Curator’s reason (${esc(f.r6)}).</strong> ${esc(f.rd)}`
        : "",
      f.r6 === "pending"
        ? "<strong>Awaiting a curator decision.</strong> This pair was created after the clearance sheet went out, so nobody has ruled on it yet."
        : "",
      f.ess
        ? `<strong>Attested outside the KB.</strong> ESS/PATSTAT classes: ${esc(f.ess)}${
            f.ew ? ` · external weight ${esc(f.ew)}` : ""
          }`
        : "",
      f.gap === "yes"
        ? "<strong>Content gap.</strong> The combination is attested in the patent data and no ATIO KB record carries it."
        : "",
    ]
      .filter(Boolean)
      .map((n) => `<p class="note">${n}</p>`)
      .join("");

    const link = (o, arrow) =>
      `<li>${arrow} <button type="button" class="link" data-family="${esc(o.k)}">${esc(
        o.n,
      )}</button> <span class="num">${fmt(o.c)}</span></li>`;
    const broader = (f.b || []).map((k) => model.byKey.get(k)).filter(Boolean);
    const narrower = model.narrowerOf(f);
    const more = narrower.length - NARROWER_SHOWN;
    const hierarchy =
      (broader.length
        ? broader.map((o) => link(o, "↑")).join("")
        : '<li class="muted">Top of its lineage.</li>') +
      narrower
        .slice(0, NARROWER_SHOWN)
        .map((o) => link(o, "↓"))
        .join("") +
      (more > 0
        ? `<li class="muted">+ ${fmt(more)} more narrower families</li>`
        : "");

    const members = model.data.members[f.k] || [];
    const partial =
      f.c > members.length && members.length
        ? ` — first ${members.length} of ${fmt(f.c)}`
        : "";

    return `<header class="detail__head">
        ${bandPill(f)}${
          f.c === 0
            ? ' <span class="band band--gap">no members in the KB</span>'
            : ""
        }
        <h2>${esc(f.n)}</h2>
        <code>${esc(f.k)}</code>${f.mn ? `<br><code class="muted">${esc(f.mn)}</code>` : ""}
      </header>
      <p class="definition">${esc(f.d)}</p>
      <h3>Facets</h3>
      <ul class="facetrows">${facets}${combined}</ul>
      <h3>Registry metadata</h3>
      <dl class="facts">${facts}</dl>${notes}
      <h3>Position in the hierarchy</h3>
      <ul class="hierarchy">${hierarchy}</ul>
      <h3>Innovations in this family${partial}</h3>
      ${
        members.length
          ? recordList(model, members)
          : '<p class="muted">No ATIO KB record carries this combination of facets.</p>'
      }`;
  }

  /**
   * The description of a facet term.
   *
   * @param {Object} model
   *   The model.
   * @param {string} d
   *   Facet letter.
   * @param {string} k
   *   Notation of the term.
   * @param {string} termUrl
   *   Address of the term's page in the portal with the placeholder
   *   NOTATION, or "".
   * @return {string}
   *   HTML: facet, label, definition, counts, broader and narrower terms
   *   (buttons with data-term and data-facet), other labels and example
   *   records.
   */
  function term(model, d, k, termUrl) {
    const terms = model.tax[d] || {};
    const t = terms[k];
    if (!t) return "";
    const facet = FACET[d];
    const termLink = (n) =>
      `<button type="button" class="link" data-term="${esc(n)}" data-facet="${d}">${esc(
        terms[n].n,
      )}</button>`;
    const row = (caption, value) =>
      value ? `<div><dt>${esc(caption)}</dt><dd>${value}</dd></div>` : "";

    const broader = (t.b || []).filter((b) => terms[b]);
    const narrower = (t.nw || []).filter((n) => terms[n]);
    const former = t.fm || [];
    const synonyms = (t.sy || [])
      .map((s) => s[0])
      .filter((s) => !former.includes(s));
    const heads = t.ret
      ? "none (retired)"
      : fmt(model.families.filter((f) => model.carries(f, d, k)).length);
    const examples = t.ex || [];
    const partial =
      (t.rc || 0) > examples.length && examples.length
        ? ` — first ${examples.length} of ${fmt(t.rc)}`
        : "";

    return `<header class="detail__head">
        <span class="band band--facet" style="background:${facet.color}">${esc(facet.label)}</span>${
          t.ret
            ? ' <span class="band band--gap">retired — heads no family, keeps its notation</span>'
            : ""
        }
        <h2>${esc(t.n)}</h2>
        <code>${esc(k)}</code>
      </header>
      <p class="definition">${t.d ? esc(t.d) : "— none recorded"}</p>
      <dl class="termfacts">
        ${row("Facet", `${esc(facet.label)} — ${esc(facet.ask)}`)}
        ${row("Records carrying it", fmt(t.rc))}
        ${row("Families it heads", heads)}
        ${row(
          broader.length > 1
            ? `Broader terms (${broader.length})`
            : "Broader term",
          broader
            .map((b) => `${termLink(b)} <code>${esc(b)}</code>`)
            .join("<br>"),
        )}
        ${row(`Narrower terms (${narrower.length})`, narrower.map(termLink).join(" · "))}
        ${row(`Synonyms (${synonyms.length})`, synonyms.map(esc).join(" · "))}
        ${row("Former labels", former.map(esc).join(" · "))}
        ${row("AGROVOC", t.ag ? `<a href="${esc(t.ag)}" target="_blank" rel="noopener">${esc(t.ag)}</a>` : "")}
        ${row(
          "In the portal",
          termUrl
            ? `<a href="${esc(termUrl.replace("NOTATION", encodeURIComponent(k)))}" target="_blank" rel="noopener">Term page</a>`
            : "",
        )}
      </dl>
      <h3>Innovations carrying this term${partial}</h3>
      ${
        examples.length
          ? recordList(model, examples)
          : '<p class="muted">No ATIO KB record carries this term.</p>'
      }`;
  }

  parts.detail = { family, term, bandPill };
})(window);

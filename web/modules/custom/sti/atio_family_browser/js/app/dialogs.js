/**
 * @param root
 * @file
 * The two dialogs of the browser: the pop-up with one family or one term,
 * and the taxonomy of a facet as a tree.
 */

(function (root) {
  const C = root.AtioFamilyBrowserCore;
  const { esc, fmt, FACET } = C;
  root.AtioFamilyBrowserParts = root.AtioFamilyBrowserParts || {};
  const parts = root.AtioFamilyBrowserParts;

  /**
   * Create the dialogs.
   *
   * @param {Object} ctx
   *   The application.
   * @return {{markup: string, bind: Function, openFamily: Function, openTerm: Function, openTree: Function}}
   *   openFamily(notation), openTerm(facet letter, notation) and
   *   openTree(facet letter, text to find).
   */
  parts.dialogs = function (ctx) {
    const { model, state, $ } = ctx;
    // The tree on screen: facet, text to find, open terms, retired shown.
    const tree = { d: null, find: "", open: new Set(), retired: false };
    let parentOf = {};
    let childrenOf = {};

    const markup = `<dialog class="dialog dialog--tree" id="tree" aria-labelledby="tree-title">
        <div class="dialog__box">
        <header class="dialog__head">
          <h2 id="tree-title"></h2>
          <button type="button" class="dialog__close" data-close aria-label="Close">×</button>
        </header>
        <p class="hint" id="tree-lead"></p>
        <div class="tree__tools">
          <input type="search" id="tree-find" placeholder="Find a term…" aria-label="Find a term" autocomplete="off">
          <button type="button" class="toggle" data-tree-all>Expand all</button>
          <button type="button" class="toggle" data-tree-none>Collapse all</button>
          <label id="tree-retired-label"><input type="checkbox" id="tree-retired"> <span></span></label>
        </div>
        <div class="tree" id="tree-body"></div>
        </div>
      </dialog>
      <dialog class="dialog" id="popup" aria-label="Details">
        <div class="dialog__box">
        <button type="button" class="dialog__close dialog__close--float" data-close aria-label="Close">×</button>
        <div class="detail" id="popup-body"></div>
        </div>
      </dialog>`;

    /**
     * Show a dialog on top of the page.
     *
     * @param {HTMLDialogElement} dialog
     *   The dialog.
     */
    function show(dialog) {
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
    }

    /**
     * Open the pop-up with a family.
     *
     * @param {string} notation
     *   Notation of the family.
     */
    function openFamily(notation) {
      const f = model.byKey.get(notation);
      if (!f) return;
      $("popup-body").innerHTML = parts.detail.family(model, f);
      show($("popup"));
    }

    /**
     * Open the pop-up with a facet term.
     *
     * @param {string} d
     *   Facet letter.
     * @param {string} notation
     *   Notation of the term.
     */
    function openTerm(d, notation) {
      const html = parts.detail.term(model, d, notation, ctx.options.termUrl);
      if (!html) return;
      $("popup-body").innerHTML = html;
      show($("popup"));
    }

    /**
     * Work out where each term of a facet hangs in the tree.
     *
     * A term with several broader terms is shown once, under the first.
     *
     * @param {string} d
     *   Facet letter.
     */
    function buildTree(d) {
      const terms = model.tax[d] || {};
      parentOf = {};
      childrenOf = { "": [] };
      Object.keys(terms).forEach(function (k) {
        const parent = (terms[k].b || []).find((b) => terms[b]) || "";
        parentOf[k] = parent;
        (childrenOf[parent] = childrenOf[parent] || []).push(k);
      });
      Object.values(childrenOf).forEach((list) =>
        list.sort((x, y) => x.localeCompare(y, undefined, { numeric: true })),
      );
    }

    /**
     * Draw the tree for its current state.
     */
    function renderTree() {
      const { d } = tree;
      const terms = model.tax[d] || {};
      const find = tree.find.trim().toLowerCase();
      let visible = null;
      if (find) {
        visible = new Set();
        Object.keys(terms).forEach(function (k) {
          if (
            !terms[k].n.toLowerCase().includes(find) &&
            !k.toLowerCase().includes(find)
          )
            return;
          for (let up = k; up; up = parentOf[up]) {
            visible.add(up);
            if (up !== k) tree.open.add(up);
          }
        });
      }
      const shown = (k) =>
        (tree.retired || !terms[k].ret) && (!visible || visible.has(k));
      const branch = function (k) {
        const t = terms[k];
        const kids = (childrenOf[k] || []).filter(shown);
        const open = tree.open.has(k);
        const heads = model.exact[d][k] || 0;
        const several = (t.b || []).filter((b) => terms[b]).length > 1;
        let count = "";
        if (!t.ret)
          count = heads
            ? `<span class="num">${fmt(heads)} fam.</span>`
            : '<span class="num muted">no family</span>';
        return `<li>
            <div class="tree__line">
              ${
                kids.length || t.d
                  ? `<button type="button" class="tree__toggle" data-tree-node="${esc(k)}" aria-expanded="${open}" aria-label="${
                      open ? "Collapse" : "Expand"
                    } ${esc(t.n)}">${open ? "▾" : "▸"}</button>`
                  : '<span class="tree__toggle muted">·</span>'
              }
              <button type="button" class="link${t.ret ? " tree__retired" : ""}" data-pick="${esc(k)}"${
                t.ret
                  ? ' disabled title="Retired: heads no family, keeps its notation"'
                  : ""
              }>${esc(t.n)}</button>${several ? '<span class="tree__multi" title="More than one broader term"> ↗</span>' : ""}
              <code>${esc(k)}</code>
              <button type="button" class="row__info" data-term="${esc(k)}" data-facet="${d}" title="Definition, metadata and example innovations" aria-label="About ${esc(
                t.n,
              )}">i</button>
              ${t.ret ? '<span class="badge badge--ess">retired</span>' : ""}${count}
            </div>
            ${open && t.d ? `<p class="tree__def">${esc(t.d)}</p>` : ""}
            ${open && kids.length ? `<ul>${kids.map(branch).join("")}</ul>` : ""}
          </li>`;
      };
      const roots = childrenOf[""].filter(shown);
      $("tree-body").innerHTML = roots.length
        ? `<ul>${roots.map(branch).join("")}</ul>`
        : '<p class="muted">No term matches.</p>';
    }

    /**
     * Open the taxonomy of a facet as a tree.
     *
     * @param {string} d
     *   Facet letter.
     * @param {string} [find]
     *   Text to put in the find box, for example a notation.
     */
    function openTree(d, find) {
      const terms = model.tax[d] || {};
      const keys = Object.keys(terms);
      const retired = keys.filter((k) => terms[k].ret).length;
      buildTree(d);
      tree.d = d;
      tree.find = find || "";
      // A retired term that was asked for must not be hidden.
      tree.retired = !!(find && terms[find] && terms[find].ret);
      tree.open = new Set(
        childrenOf[""].length === 1 ? [childrenOf[""][0]] : [],
      );
      $("tree-title").textContent = `${FACET[d].label} taxonomy`;
      $("tree-lead").innerHTML = `${esc(FACET[d].question)} — ${fmt(
        keys.length - retired,
      )} terms. Click a term to filter the registry by it. <span class="tree__multi">↗</span> marks a term with more than one broader term. Retired terms head no family and are kept so that no notation moves.`;
      $("tree-find").value = tree.find;
      $("tree-retired").checked = tree.retired;
      $("tree-retired-label").hidden = !retired;
      $("tree-retired-label").querySelector("span").textContent =
        `show ${retired} retired`;
      renderTree();
      show($("tree"));
      $("tree-find").focus();
    }

    /**
     * Apply a click in one of the dialogs.
     *
     * @param {MouseEvent} event
     *   The click.
     */
    function onClick(event) {
      const dialog = event.currentTarget;
      // A click on the dialog itself is a click on the backdrop.
      if (event.target === dialog) {
        dialog.close();
        return;
      }
      C.dispatch(event, {
        close() {
          dialog.close();
        },
        family(el) {
          openFamily(el.dataset.family);
        },
        term(el) {
          openTerm(el.dataset.facet, el.dataset.term);
        },
        "tree-node": function (el) {
          const k = el.dataset.treeNode;
          if (tree.open.has(k)) tree.open.delete(k);
          else tree.open.add(k);
          renderTree();
        },
        "tree-all": function () {
          tree.open = new Set(Object.keys(model.tax[tree.d] || {}));
          renderTree();
        },
        "tree-none": function () {
          tree.open = new Set();
          renderTree();
        },
        pick(el) {
          const k = el.dataset.pick;
          const s = state.filter;
          s.picks = s.picks.filter((p) => p.d !== tree.d);
          s.picks.push({ d: tree.d, k, n: model.tax[tree.d][k].n });
          dialog.close();
          ctx.show("list");
          ctx.setQuery("");
          ctx.host.scrollIntoView({ behavior: "smooth", block: "start" });
        },
      });
    }

    /**
     * Connect the dialogs to their elements.
     */
    function bind() {
      $("tree").addEventListener("click", onClick);
      $("popup").addEventListener("click", onClick);
      $("tree-find").addEventListener("input", function (event) {
        tree.find = event.target.value;
        renderTree();
      });
      $("tree-retired").addEventListener("change", function (event) {
        tree.retired = event.target.checked;
        renderTree();
      });
    }

    return { markup, bind, openFamily, openTerm, openTree };
  };
})(window);

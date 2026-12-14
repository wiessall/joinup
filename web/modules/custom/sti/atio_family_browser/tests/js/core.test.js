/**
 * @file
 * Tests of js/app/core.js. Run with: node tests/js/core.test.js
 */

const assert = require("assert");
const core = require("../../js/app/core");

/**
 * A family of the test registry.
 *
 * @param {string} k
 *   Notation.
 * @param {string} n
 *   Name.
 * @param {number} c
 *   Members.
 * @param {string} s
 *   Attestation band.
 * @param {Object} fx
 *   Facet letter to [notation, name].
 * @param {string[]} b
 *   Notations of the broader families.
 * @return {Object}
 *   The family in the keys of registry-data.js.
 */
function family(k, n, c, s, fx, b) {
  return {
    k,
    n,
    c,
    s,
    fx,
    b: b || [],
    nf: Object.keys(fx).length,
    dr: 0,
    kind: "standard",
  };
}

const data = {
  taxonomies: {
    f: {
      F1: { n: "Innovation", b: [] },
      "F1.1": { n: "Product/Tool", b: ["F1"] },
    },
    m: { M1: { n: "Digital", b: [] } },
    p: {},
    r: {},
    u: {
      U1: { n: "Food", b: [] },
      "U1.1": { n: "Rice production", b: ["U1"], sy: [["paddy", 0.7]] },
      U10: { n: "Water", b: [] },
      U2: { n: "Rice storage", b: [] },
    },
    a: {},
  },
  families: [
    family("F1", "Innovations", 100, "strongly attested", {
      f: ["F1", "Innovation"],
    }),
    family(
      "F1-U1",
      "Food innovations",
      50,
      "attested",
      { f: ["F1", "Innovation"], u: ["U1", "Food"] },
      ["F1"],
    ),
    family(
      "F1-U1.1",
      "Rice innovations",
      20,
      "thinly attested",
      { f: ["F1", "Innovation"], u: ["U1.1", "Rice production"] },
      ["F1-U1"],
    ),
    family(
      "F1-U10",
      "Water innovations",
      0,
      "externally attested",
      { f: ["F1", "Innovation"], u: ["U10", "Water"] },
      ["F1"],
    ),
    family(
      "F1.1-M1",
      "Digital tools",
      30,
      "strongly attested",
      { f: ["F1.1", "Product/Tool"], m: ["M1", "Digital"] },
      ["F1"],
    ),
  ],
  members: {},
  records: { t: [] },
  meta: { v: "test", d: "" },
};
const model = core.createModel(data);

/**
 * Filter state with everything allowed, changed by the given values.
 *
 * @param {Object} change
 *   Values that differ from the default.
 * @return {Object}
 *   The state for model.registry().
 */
function state(change) {
  return {
    q: "",
    maxf: model.maxFacets,
    fac: {},
    depth: model.maxDepth,
    st: {},
    picks: [],
    lin: new Set(),
    sort: "n",
    ...change,
  };
}
const names = (s) => model.registry(state(s)).map((f) => f.n);

// Query parsing.
assert.deepStrictEqual(core.parseQuery('"rice production" -water').all, [
  "rice production",
]);
assert.deepStrictEqual(core.parseQuery('"rice production" -water').none, [
  "water",
]);
assert.deepStrictEqual(core.parseQuery("a or b or c d").any, [["a", "b", "c"]]);
assert.deepStrictEqual(core.parseQuery("a or b or c d").all, ["d"]);
assert.deepStrictEqual(core.parseQuery("-").all, ["-"]);
assert.deepStrictEqual(core.parseQuery("or rice").any, [["rice"]]);

// Words match at the start of a word only.
assert.ok(core.has("rice production", "rice"));
assert.ok(core.has("f1-u1.1", "u1"));
assert.ok(!core.has("price information", "rice"));

// Order and sizes.
assert.strictEqual(model.maxFacets, 2);
assert.strictEqual(model.maxDepth, 2);
assert.deepStrictEqual(names({}), [
  "Innovations",
  "Food innovations",
  "Digital tools",
  "Rice innovations",
  "Water innovations",
]);
assert.deepStrictEqual(names({ maxf: 1 }), ["Innovations"]);
assert.strictEqual(names({ depth: 1 }).length, 3);
assert.strictEqual(names({ fac: { m: false } }).length, 4);

// A family without records follows "empty", not its band.
assert.ok(!names({ st: { empty: false } }).includes("Water innovations"));
assert.ok(
  names({ st: { "externally attested": false } }).includes("Water innovations"),
);

// A pick takes the term and its narrower terms; U10 is not under U1.
assert.deepStrictEqual(names({ picks: [{ d: "u", k: "U1" }] }), [
  "Food innovations",
  "Rice innovations",
]);

// Search: names, synonyms, exclusion.
assert.deepStrictEqual(names({ q: "rice" }), ["Rice innovations"]);
assert.deepStrictEqual(names({ q: "paddy" }), ["Rice innovations"]);
assert.deepStrictEqual(names({ q: "food -rice" }), ["Food innovations"]);
assert.deepStrictEqual(names({ q: "xyz" }), []);

// Lineages: two heads, the first one of Use case is chosen by default.
const found = model.search("rice or water");
assert.deepStrictEqual(
  found.heads.map((h) => h.key),
  ["u|U1.1", "u|U10"],
);
assert.deepStrictEqual(Array.from(model.defaultLineages("rice or water")), [
  "u|U1.1",
]);
assert.strictEqual(model.defaultLineages("food").size, 0);
assert.deepStrictEqual(
  names({ q: "rice or water", lin: new Set(["u|U1.1"]) }),
  ["Rice innovations"],
);

// A term that matches but heads no family.
assert.deepStrictEqual(
  model.search("rice").orphans.map((t) => t.k),
  ["U2"],
);

// Map: edges and neighbourhood.
const get = (k) => model.byKey.get(k);
assert.deepStrictEqual(model.edge(get("F1"), get("F1-U1")), {
  d: "u",
  kind: "add",
  label: "Food",
});
assert.strictEqual(model.edge(get("F1-U1"), get("F1-U1.1")).kind, "term");
const near = model.neighbourhood(get("F1-U1"), {}, state({}));
assert.deepStrictEqual(
  [near.parents.length, near.children.length, near.siblings.length],
  [1, 1, 2],
);
const noUse = model.neighbourhood(get("F1-U1"), { u: false }, state({}));
assert.deepStrictEqual(
  [noUse.parents.length, noUse.children.length, noUse.siblings.length],
  [0, 0, 1],
);
assert.strictEqual(model.mostConnected().k, "F1-U1");

// Explore: families of a term at a level of detail.
const pq = core.parseQuery("rice");
assert.strictEqual(model.topicFamilies("u", "U1.1", state({}), pq).length, 1);
assert.strictEqual(
  model.topicFamilies("u", "U1.1", state({ maxf: 1 }), pq).length,
  0,
);
assert.strictEqual(
  model.topicFamilies(
    "u",
    "U1.1",
    state({ st: { "thinly attested": false } }),
    pq,
  ).length,
  0,
);

// Map: a band that is switched off leaves the neighbourhood.
const noThin = model.neighbourhood(
  get("F1-U1"),
  {},
  state({ st: { "thinly attested": false } }),
);
assert.strictEqual(noThin.children.length, 0);

console.log("ok");

/**
 * @file
 * Tests of the registry data (js/registry-data.js).
 *
 * Run: node tests/js/registry-data.test.js
 */
const assert = require("assert");
const data = require("../../js/registry-data");

const terms = () => ({
  release: { v: "9.9", d: "2026-01-01" },
  taxonomies: {
    f: { F1: { n: "Innovation", b: [] }, "F1.1": { n: "Product", b: ["F1"] } },
    m: {
      M1: { n: "technological", b: [] },
      "M1.4": { n: "digital", b: ["M1"] },
      "M1.4.10": { n: "drone-based", b: ["M1.4"] },
    },
    p: {},
    r: {},
    u: { U1: { n: "Production", b: [] }, "U1.1": { n: "Crops", b: ["U1"] } },
    a: { A0: { n: "Agriculture", b: [] }, A01: { n: "Crops", b: ["A0"] } },
  },
});
const families = [
  {
    notation: "F1-U1",
    name: "Production innovations",
    n_facets: "2",
    form_type: "F1",
    form_type_name: "Innovation",
    use_case: "U1",
    innovations_in_kb: "3",
  },
  {
    notation: "F1-U1.1-M1.4.10",
    name: "Crop drones",
    n_facets: "3",
    form_type: "F1",
    use_case: "U1.1",
    method: "M1.4.10",
    innovations_in_kb: "1",
  },
  {
    notation: "F1-M1",
    name: "Technological innovations",
    n_facets: "2",
    form_type: "F1",
    method: "M1",
    innovations_in_kb: "1",
  },
  {
    notation: "F1-M1.4&M1.4.10",
    name: "Both",
    n_facets: "2",
    form_type: "F1",
    innovations_in_kb: "1",
    combined_facet: "method",
    combined_value_1: "M1.4",
    combined_value_2: "M1.4.10",
  },
];
const records = {
  columns: [
    "record_no",
    "title",
    "form_type",
    "defining_use_cases",
    "defining_methods",
  ],
  rows: [
    [1, "Crop drone", "F1.1", "U1.1", "M1.4.10"],
    [2, "Seed fair", "F1.1", "U1", null],
    [3, "Soil app", "F1.1", "U1.1", "M1.4"],
    [4, "A tool", "F1.1", "", "M1"],
  ],
};

const built = data.assemble(terms(), families, records);
const byKey = Object.fromEntries(built.families.map((f) => [f.k, f]));

assert.deepStrictEqual(built.meta, { v: "9.9", d: "2026-01-01" });
assert.deepStrictEqual(built.records.t, [
  "Crop drone",
  "Seed fair",
  "Soil app",
  "A tool",
]);
// A record belongs to a family through the broader terms of its values.
assert.deepStrictEqual(built.members["F1-U1"], [0, 1, 2]);
assert.deepStrictEqual(built.members["F1-U1.1-M1.4.10"], [0]);
// A Method root holds only the records assigned the root itself.
assert.deepStrictEqual(built.members["F1-M1"], [3]);
// A combined family needs both values; a narrower value counts.
assert.deepStrictEqual(built.members["F1-M1.4&M1.4.10"], [0]);
assert.deepStrictEqual(byKey["F1-M1.4&M1.4.10"].cv, ["M1.4", "M1.4.10"]);
assert.deepStrictEqual(byKey["F1-U1"].fx, {
  f: ["F1", "Innovation"],
  u: ["U1", ""],
});
assert.strictEqual(byKey["F1-U1"].c, 3);
// Every term gets its example records.
assert.deepStrictEqual(built.taxonomies.m["M1.4"].ex, [0, 2]);
console.log("ok");

/**
 * @file
 * Tests of the release converter (js/release-converter.js).
 *
 * Run: node tests/js/release-converter.test.js
 */
const assert = require("assert");
const c = require("../../js/release-converter");

let failed = 0;
function test(name, fn) {
  try {
    fn();
    console.log("  ok  ", name);
  } catch (e) {
    failed++;
    console.error("  FAIL", name, "\n      ", e.message);
  }
}

const TAX = {
  "taxonomy_1_form_type.csv":
    'notation,name,definition,broader_notation,retired,synonyms_noun\nF1,Innovation,"Top, of all forms",,no,\nF1.1,Product/Tool,A thing,F1,no,product;;tool\nF1.9,Old form,Gone,F1,yes,\n',
  "taxonomy_2a_method.csv":
    "notation,name_adjective,definition,broader_notation,other_broader_notations\nM1,technological,,,\nM1.4,digital,,M1,\nM1.4.10,drone-based,Uses drones,M1.4,\n",
  "taxonomy_2b_ideological_approach.csv":
    "notation,name_adjective,definition,broader_notation\nP1,ecological,,\n",
  "taxonomy_3_use_case.csv":
    "notation,name,definition,broader_notation\nU1,Production,,\nU1.1,Crop production,,U1\n",
  "taxonomy_4_application_area.csv":
    "notation,name,definition,broader_notation\nA0,Agriculture,,\nA01,Crops,,A0\n",
  "taxonomy_5_output_property(in) (1).csv":
    "notation,name_adjective,definition,broader_notation\nR1,tolerant,,\n",
};
const FAM_HEAD =
  "notation,name,definition,broader_notation,n_facets,form_type,form_type_name,use_case,use_case_name,method,method_name,status,kind,innovations_in_kb,innovations_direct,combined_facet,combined_value_1,combined_value_1_name,combined_value_2,combined_value_2_name\n";
const FAMILIES =
  `${
    FAM_HEAD
  }F1-U1,Production innovations,All of production,,2,F1,Innovation,U1,Production,,,strongly attested,standard,3,1,,,,,\n` +
  `F1-U1.1-M1.4.10,Drone-based crop-production innovations,Drones for crops,F1-U1,3,F1,Innovation,U1.1,Crop production,M1.4.10,drone-based,attested,standard,1,1,,,,,\n` +
  `F1-M1.4&M1.4.10,Digital and drone-based innovations,Both,,2,F1,Innovation,,,,,thinly attested,combined,1,0,method,M1.4,digital,M1.4.10,drone-based\n`;
const ASSIGNMENTS =
  "title,form_type,defining_use_cases,defining_methods,defining_ideological_approaches,defining_output_properties,application_areas\n" +
  "Crop drone,F1.1,U1.1,M1.4.10,,,A01\nSeed fair,F1.1,U1,,,,\nSoil app,F1.1,U1.1,M1.4,,,\n";
const full = () => ({ "innovation_families.csv": FAMILIES, ...TAX });

console.log("== parseCsv ==");
test("quoted commas, doubled quotes, line breaks, BOM", () => {
  const p = c.parseCsv('﻿a,b\r\n"x, y","say ""hi""\nagain"\r\n1,\r\n');
  assert.deepStrictEqual(p.header, ["a", "b"]);
  assert.deepStrictEqual(p.rows, [
    { a: "x, y", b: 'say "hi"\nagain' },
    { a: "1", b: "" },
  ]);
});

console.log("== identifyFiles ==");
test("roles by name, download suffixes tolerated, compact file ignored", () => {
  const found = c.identifyFiles({
    "taxonomy_5_output_property(in) (1).csv": "",
    "innovation_families_compact.csv": "",
    "innovation_families(in).csv": "",
    "notes.csv": "",
  });
  assert.strictEqual(found.roles.r, "taxonomy_5_output_property(in) (1).csv");
  assert.strictEqual(found.roles.families, "innovation_families(in).csv");
  assert.deepStrictEqual(found.unknown.sort(), [
    "innovation_families_compact.csv",
    "notes.csv",
  ]);
});

console.log("== convert ==");
test("a complete release converts; shapes follow the browser's contract", () => {
  const { data, report } = c.convert(
    Object.assign(full(), { "innovation_facet_assignments.csv": ASSIGNMENTS }),
    { version: "9.9", date: "2026-12-01" },
  );
  assert.deepStrictEqual(report.errors, []);
  assert.deepStrictEqual(data.meta, { v: "9.9", d: "2026-12-01" });
  assert.strictEqual(data.families.length, 3);
  const f = data.families[1];
  assert.deepStrictEqual(f.fx, {
    f: ["F1", "Innovation"],
    u: ["U1.1", "Crop production"],
    m: ["M1.4.10", "drone-based"],
  });
  assert.deepStrictEqual(f.b, ["F1-U1"]);
  assert.strictEqual(f.nf, 3);
  const t = data.taxonomies;
  assert.deepStrictEqual(t.m["M1.4.10"].b, ["M1.4"]);
  assert.strictEqual(t.f["F1.9"].ret, true);
  assert.deepStrictEqual(t.f["F1.1"].sy, [
    ["product", 0.7],
    ["tool", 0.7],
  ]);
  assert.deepStrictEqual(data.records.t, [
    "Crop drone",
    "Seed fair",
    "Soil app",
  ]);
});
test("membership follows the hierarchy and matches the registry's counts", () => {
  const { data, report } = c.convert(
    Object.assign(full(), { "innovation_facet_assignments.csv": ASSIGNMENTS }),
    { version: "1" },
  );
  assert.deepStrictEqual(data.members["F1-U1"], [0, 1, 2]); // U1.1 rolls up to U1, F1.1 to F1
  assert.deepStrictEqual(data.members["F1-U1.1-M1.4.10"], [0]);
  assert.deepStrictEqual(data.members["F1-M1.4&M1.4.10"], [0]); // both values needed
  assert.strictEqual(report.stats.membershipMismatches, 0);
  assert.deepStrictEqual(data.taxonomies.u.U1.ex, [0, 1, 2]);
});
test("without assignments the release still converts, with a warning", () => {
  const { data, report } = c.convert(full(), { version: "1" });
  assert.ok(data);
  assert.deepStrictEqual(data.members, {});
  assert.ok(report.warnings.some((w) => /member lists/.test(w)));
});
test("a missing vocabulary or families file is an error", () => {
  const files = full();
  delete files["taxonomy_2a_method.csv"];
  delete files["innovation_families.csv"];
  const { data, report } = c.convert(files);
  assert.strictEqual(data, null);
  assert.ok(
    report.errors.some((e) => /Method/.test(e)) &&
      report.errors.some((e) => /innovation_families/.test(e)),
  );
});
test("families that use a value the vocabularies lack are refused", () => {
  const files = full();
  files["innovation_families.csv"] = FAMILIES.replace(
    "U1.1,Crop production",
    "U7.7,Unknown",
  );
  const { data, report } = c.convert(files, { version: "1" });
  assert.strictEqual(data, null);
  assert.ok(report.errors.some((e) => /not in the vocabularies/.test(e)));
});
test("a broader family that is not in the registry is refused", () => {
  const files = full();
  files["innovation_families.csv"] = FAMILIES.replace(
    "Drones for crops,F1-U1,",
    "Drones for crops,F1-U9,",
  );
  assert.ok(
    c
      .convert(files, { version: "1" })
      .report.errors.some((e) => /broader families/.test(e)),
  );
});
test("a wrong member count is reported, not hidden", () => {
  const files = Object.assign(full(), {
    "innovation_facet_assignments.csv": ASSIGNMENTS,
  });
  files["innovation_families.csv"] = FAMILIES.replace(
    "strongly attested,standard,3,1",
    "strongly attested,standard,7,1",
  );
  const { data, report } = c.convert(files, { version: "1" });
  assert.ok(data);
  assert.strictEqual(report.stats.membershipMismatches, 1);
  assert.strictEqual(data.families[0].c, 7);
});
test("version and date come from releases.csv unless given", () => {
  const files = Object.assign(full(), {
    "releases.csv": "version,date\n1.0,2026-11-15\n1.1,2026-12-10\n",
  });
  assert.deepStrictEqual(c.convert(files).data.meta, {
    v: "1.1",
    d: "2026-12-10",
  });
  assert.strictEqual(c.convert(files, { version: "2.0" }).data.meta.v, "2.0");
});

console.log("== diff ==");
test("added, removed and renamed families and terms", () => {
  const a = c.convert(full(), { version: "1" }).data;
  const files = full();
  files["innovation_families.csv"] = FAMILIES.replace(
    "Production innovations",
    "Production",
  ).replace(/^F1-M1\.4&.*\n/m, "");
  files["taxonomy_3_use_case.csv"] += "U2,Farm management,,\n";
  const d = c.diff(a, c.convert(files, { version: "2" }).data);
  assert.deepStrictEqual(d.families.removed, ["F1-M1.4&M1.4.10"]);
  assert.deepStrictEqual(d.families.renamed, ["F1-U1"]);
  assert.deepStrictEqual(d.terms.added, ["U2"]);
});

if (failed) {
  console.error(`\n${failed} test(s) failed`);
  process.exit(1);
}
console.log("\nall converter tests passed");

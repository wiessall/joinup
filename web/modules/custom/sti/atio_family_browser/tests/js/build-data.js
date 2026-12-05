#!/usr/bin/env node
/**
 * @file
 * Build the browser's data files from a release folder on the command line:
 *
 *   node tests/js/build-data.js <release folder> <output folder> [version] [date]
 *
 * Same converter as the release upload page (js/release-converter.js). Prints
 * the validation report; writes nothing when the report has errors.
 */
const fs = require("fs");
const path = require("path");
const converter = require("../../js/release-converter");

const [src, dst, version, date] = process.argv.slice(2);
if (!src || !dst) {
  console.error(
    "usage: node build-data.js <release folder> <output folder> [version] [date]",
  );
  process.exit(2);
}
const files = {};
fs.readdirSync(src).forEach((name) => {
  if (name.toLowerCase().endsWith(".csv"))
    files[name] = fs.readFileSync(path.join(src, name), "utf8");
});
const { data, report } = converter.convert(files, { version, date });
report.warnings.forEach((w) => console.log("warning:", w));
report.errors.forEach((e) => console.log("ERROR:", e));
console.log(JSON.stringify(report.stats));
if (!data) process.exit(1);
fs.mkdirSync(dst, { recursive: true });
Object.keys(data).forEach((name) =>
  fs.writeFileSync(path.join(dst, `${name}.json`), JSON.stringify(data[name])),
);
console.log(
  "written:",
  Object.keys(data)
    .map((n) => `${n}.json`)
    .join(", "),
);

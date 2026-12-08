"""Checks a standard intake JSON before it goes to the migration. Exit code 1 if any check fails.

ird_normalize.py runs the content checks on every file it writes. Run this directly to check a file again,
with the extra checks:

Usage: python3 validate_intake.py <intake.json> [--schema <schema.json>] [--reproduce] [--check-git]

  --reproduce  Rebuild the file with ird_normalize.py from the raw file and config named in its meta, and
               require the same result. Proves no value was invented, translated, renamed or edited by hand.
  --check-git  Fail if protected files (normaliser, migration and Drupal config, schema) have uncommitted
               changes. Commit or stash your own work on them first.
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import jsonschema

EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", re.I)
PHONE = re.compile(r"\+?\d[\d\s().-]{8,}\d")   # also needs 9+ digits, so dates (8) don't count


def is_phone(v: str) -> bool:
    v = v.strip()   # a decimal number ("600000000.0", an amount or area) is not a phone number
    return bool(PHONE.fullmatch(v)) and sum(c.isdigit() for c in v) >= 9 and not re.fullmatch(r"\d+\.\d+", v)
NORMALIZER = Path(__file__).with_name("ird_normalize.py")
REPO_ROOT = next((p for p in Path(__file__).resolve().parents if (p / "web").is_dir()), Path.cwd())   # the Drupal repo root
SCHEMA = REPO_ROOT / "web/modules/custom/sti/import_ird_jsons/resources/sti_import_standard.v0.2.schema.json"
PROTECTED = (
    str(NORMALIZER.resolve().relative_to(REPO_ROOT)),
    str(Path(__file__).resolve().relative_to(REPO_ROOT)),
    "config/sync/",
    "web/modules/custom/sti/import_ird_jsons/config/",
    "web/modules/custom/sti/import_ird_jsons/src/",
    "web/modules/custom/sti/import_ird_jsons/resources/",
)
NOT_REPRODUCED = ("export_timestamp", "source_file", "config_file")




def load_schema(path: Path = SCHEMA) -> dict | None:
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else None


def check_content(data: dict, schema: dict | None) -> list[str]:
    records, field_config = data["records"], data["meta"]["field_config"]
    errors = ["schema: not found, so not checked"] if schema is None else [
        f"schema: {'/'.join(map(str, e.absolute_path))}: {e.message[:200]}"
        for e in jsonschema.Draft202012Validator(schema).iter_errors(data)]

    ids = [r["core_fields"].get("id") for r in records]
    if len(ids) != len(set(ids)):
        errors.append(f"ids: {len(ids) - len(set(ids))} duplicate ids")
    if data["meta"].get("record_count") != len(records):
        errors.append("meta.record_count differs from the number of records")

    used = {k for r in records for k in r["claims"]}
    errors += [f"field_config: claim key '{k}' has no entry" for k in sorted(used - set(field_config))]
    errors += [f"field_config: entry '{k}' is used by no record" for k in sorted(set(field_config) - used)]

    long_values: dict[str, list[str]] = {}
    personal: dict[str, list[str]] = {}
    for r in records:
        for key, claim in r["claims"].items():
            values = claim["value"] if isinstance(claim["value"], list) else [claim["value"]]
            if field_config.get(key, {}).get("categorical") and any(len(v) > 255 for v in values):
                long_values.setdefault(key, []).append(r["core_fields"]["id"])
            if any(EMAIL.search(v) or is_phone(v) for v in values):
                personal.setdefault(key, []).append(r["core_fields"]["id"])
    errors += [f"categorical: '{k}' has values over 255 chars in {len(ids)} records, e.g. {', '.join(ids[:3])}"
               for k, ids in long_values.items()]
    errors += [f"personal data: email/phone in claim '{k}' in {len(ids)} records, e.g. {', '.join(ids[:3])}"
               for k, ids in personal.items()]
    return errors


def check_reproduces(data: dict, root: Path) -> list[str]:
    meta = data["meta"]
    if not meta.get("source_file") or not meta.get("config_file"):
        return ["reproduce: meta has no source_file/config_file; run ird_normalize.py with --config"]
    source, config = (root / meta["source_file"], root / meta["config_file"])
    missing = [str(p) for p in (source, config) if not p.exists()]
    if missing:
        return [f"reproduce: not found: {', '.join(missing)}"]
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "out.json"
        run = subprocess.run([sys.executable, str(NORMALIZER), str(source), str(out), "--config", str(config),
                              "--collection-nid", str(meta.get("collection_nid", 0))],
                             capture_output=True, text=True)
        if run.returncode:
            return [f"reproduce: normaliser failed: {run.stderr.strip()[-300:]}"]
        rebuilt = json.loads(out.read_text(encoding="utf-8"))
    for d in (data, rebuilt):
        d["meta"] = {k: v for k, v in d["meta"].items() if k not in NOT_REPRODUCED}
    if data["meta"] != rebuilt["meta"]:
        diff = sorted(k for k in set(data["meta"]) | set(rebuilt["meta"]) if data["meta"].get(k) != rebuilt["meta"].get(k))
        return [f"reproduce: meta differs from a fresh run ({', '.join(diff)})"]
    if len(data["records"]) != len(rebuilt["records"]):
        return [f"reproduce: {len(data['records'])} records, a fresh run gives {len(rebuilt['records'])}"]
    return [f"reproduce: record {a['core_fields'].get('id')} differs from a fresh run"
            for a, b in zip(data["records"], rebuilt["records"]) if a != b][:5]


def check_git(root: Path) -> list[str]:
    status = subprocess.run(["git", "status", "--porcelain", "--untracked-files=all"], cwd=root,
                            capture_output=True, text=True, check=True).stdout.splitlines()
    paths = [line[3:].split(" -> ")[-1].strip('"') for line in status]
    return [f"protected file changed: {p}" for p in paths if p.startswith(PROTECTED)]


def summary(data: dict) -> None:
    records, field_config = data["records"], data["meta"]["field_config"]
    print(f"{len(records)} records, {len(field_config)} claim keys "
          f"({sum(c['categorical'] for c in field_config.values())} categorical)")
    contacts = [r for r in records if r["core_fields"].get("contacts")]
    print(f"{len(contacts)} records with contacts; first three:")
    for r in contacts[:3]:
        print(f"  {r['core_fields']['id']}: {json.dumps(r['core_fields']['contacts'], ensure_ascii=False)}")


def report(errors: list[str]) -> int:
    for e in dict.fromkeys(errors):
        print("FAIL", e)
    print("OK" if not errors else f"{len(set(errors))} problems")
    return 1 if errors else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("intake")
    parser.add_argument("--schema", type=Path, default=SCHEMA)
    parser.add_argument("--reproduce", action="store_true")
    parser.add_argument("--check-git", action="store_true")
    args = parser.parse_args()

    data = json.loads(Path(args.intake).read_text(encoding="utf-8"))
    summary(data)
    errors = check_content(data, load_schema(args.schema))
    if args.reproduce:
        errors += check_reproduces(data, REPO_ROOT)
    if args.check_git:
        errors += check_git(REPO_ROOT)
    return report(errors)


if __name__ == "__main__":
    sys.exit(main())

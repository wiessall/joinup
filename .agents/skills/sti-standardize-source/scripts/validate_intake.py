"""Checks a standard intake JSON before it goes to the migration. Exit code 1 if any check fails.

Usage: python3 validate_intake.py <intake.json> <schema.json>
"""
from __future__ import annotations

import json
import re
import sys

import jsonschema

EMAIL = re.compile(r"[^@\s]+@[^@\s]+\.[a-z]{2,}", re.I)
PHONE = re.compile(r"\+?\d[\d\s().-]{8,}\d")


def main(intake: str, schema: str) -> int:
    data = json.load(open(intake, encoding="utf-8"))
    records, field_config = data["records"], data["meta"]["field_config"]
    errors: list[str] = []

    for e in jsonschema.Draft202012Validator(json.load(open(schema, encoding="utf-8"))).iter_errors(data):
        errors.append(f"schema: {'/'.join(map(str, e.absolute_path))}: {e.message[:200]}")

    ids = [r["core_fields"].get("id") for r in records]
    if len(ids) != len(set(ids)):
        errors.append(f"ids: {len(ids) - len(set(ids))} duplicate ids")
    if data["meta"].get("record_count") != len(records):
        errors.append("meta.record_count differs from the number of records")

    used = {k for r in records for k in r["claims"]}
    errors += [f"field_config: claim key '{k}' has no entry" for k in sorted(used - set(field_config))]
    errors += [f"field_config: entry '{k}' is used by no record" for k in sorted(set(field_config) - used)]

    for r in records:
        for key, claim in r["claims"].items():
            values = claim["value"] if isinstance(claim["value"], list) else [claim["value"]]
            if field_config.get(key, {}).get("categorical") and any(len(v) > 255 for v in values):
                errors.append(f"categorical: '{key}' has a value over 255 chars (record {r['core_fields']['id']})")
            if any(EMAIL.search(v) or PHONE.fullmatch(v.strip()) for v in values):
                errors.append(f"personal data: email/phone in claim '{key}' (record {r['core_fields']['id']})")

    print(f"{len(records)} records, {len(field_config)} claim keys "
          f"({sum(c['categorical'] for c in field_config.values())} categorical)")
    contacts = [r for r in records if r["core_fields"].get("contacts")]
    print(f"{len(contacts)} records with contacts; first three:")
    for r in contacts[:3]:
        print(f"  {r['core_fields']['id']}: {json.dumps(r['core_fields']['contacts'], ensure_ascii=False)}")

    for e in dict.fromkeys(errors):
        print("FAIL", e)
    print("OK" if not errors else f"{len(set(errors))} problems")
    return 1 if errors else 0


if __name__ == "__main__":
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1], sys.argv[2]))

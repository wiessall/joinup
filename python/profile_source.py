"""Profiles a raw partner export, column by column, to draft an ird_normalize.py config from.

Usage: python3 python/profile_source.py <source file>
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

import ird_normalize as ird   # next to this file

EMAIL = re.compile(r"[^@\s|;,]+@[^@\s|;,]+\.[a-z]{2,}", re.I)
NUMBER = re.compile(r"[-+]?\d+([.,]\d+)?")


def main(source: str) -> None:
    df = ird.load_source(Path(source))
    print(f"{len(df)} rows x {len(df.columns)} columns\n")
    print("\t".join(["column", "filled", "distinct", "max_len", "numeric", "separator", "personal", "samples"]))
    for col in df.columns:
        values = [str(v).strip() for v in df[col].dropna() if str(v).strip()]
        sep = ird._detect_separator(values[:50])
        parts = [p.strip() for v in values for p in (v.split(sep) if sep else [v]) if p.strip()]
        personal = "email" if any(EMAIL.search(v) for v in values) else ("profile" if any("linkedin.com" in v.lower() for v in values) else "")
        print("\t".join([
            col,
            f"{len(values)}/{len(df)}",
            str(len(set(parts))),
            str(max((len(p) for p in parts), default=0)),
            "yes" if parts and all(NUMBER.fullmatch(p) for p in parts) else "",
            sep or "",
            personal,
            "; ".join(v[:40].replace("\n", " ") for v in list(dict.fromkeys(parts))[:3]),
        ]))


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    main(sys.argv[1])

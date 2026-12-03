#! /home/tristan/micromamba/envs/atio/bin/python3.13
"""
ird_normalize.py — IRD collection normalizer

Reads CSV/TSV/XLSX/JSON, maps source columns to the IRD core schema,
classifies remaining columns as claim keys (categorical or literal), and writes
the normalized JSON the migration + ird:annotate pipeline expects.

Output shape (sti_import_standard schema):
    {
      "meta": { "collection_id": "stf", "field_config": { "Country": {"categorical": true}, … }, … },
      "records": [
        {
          "core_fields": { "id": "6288", "title": "…", "description": "…", "country": "Liberia",
                           "contacts": [ {"name": "…", "url": "…"}, {"email": "…"} ], … },
          "claims": { "Organization Type": { "value": "Non-profit" }, … }
        }
      ]
    }

Columns mapped to a core field leave the claims (keep_claim: true keeps a copy), so personal data mapped to
'contacts' never reaches the graph.

Classification rules (applied in order):
  1. Explicit categorical flag in claim config YAML → authoritative.
  2. Heuristic: literal if any value > 240 chars, all values numeric, or nearly every value distinct;
     otherwise categorical if the average length ≤ 80 chars.

Modes:
  Batch (existing config):   ird_normalize.py source.csv out.json --config stf.yml
  Interactive (new source):  ird_normalize.py source.csv out.json --save-config stf.yml
  Headless (all → claims):  ird_normalize.py source.csv out.json --no-interactive
"""
from __future__ import annotations

import hashlib
import json
import re
import sys
from dataclasses import dataclass, field, asdict
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd

import validate_intake   # next to this file

try:
    import yaml
    HAS_YAML = True
except ImportError:
    HAS_YAML = False


# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

AVG_FREE_TEXT_THRESHOLD = 80   # average value length above which a key is literal
MAX_TERM_NAME_LEN       = 240  # single value above which a key is always literal

CORE_FIELDS: dict[str, str] = {
    "id":                  "Record ID (unique, required)",
    "title":               "Title (required)",
    "description":         "Full description",
    "abstract":            "Short summary",
    "date":                "Date (YYYY-MM-DD preferred)",
    "url":                 "Landing page URL",
    # "classification_name": "Classification / innovation type",
    # "domain_names":        "Domain(s) [multi-value]",
    # "topic_names":         "Topic(s) [multi-value]",
    "language_names":      "Language(s) [multi-value]",
    "owner_name":          "Owner organisation name",
    "country":             "Country of origin (name or ISO code)",
    "contacts":            "Contact details: names, emails, URLs; one or more columns [multi-value]",
}

MULTI_VALUE_CORE = {"domain_names", "topic_names", "language_names", "contacts"}
CORE_DEFAULTS: dict[str, Any] = {"language_names": [], "contacts": []}

EMAIL = re.compile(r"^(mailto:)?[^@\s]+@[^@\s]+\.[^@\s]+$", re.I)
URL = re.compile(r"^(https?://|www\.|[a-z0-9-]+\.[a-z]{2,}/)", re.I)


def _contact_tokens(value: str) -> list[str]:
    """'jo@x.org & https://linkedin.com/in/jo' -> two tokens; a name like 'Jo Bloggs, CEO' stays whole."""
    tokens = [t for t in re.split(r"\s*[&;,]\s*|\s+(?=https?://|www\.)", value) if t]
    return tokens if any(EMAIL.match(t) or URL.match(t) for t in tokens) else [value]


def group_contacts(values: list[str]) -> list[dict]:
    """Groups a flat list into contacts: a value fills the next free slot; a taken slot starts a new contact."""
    contacts: list[dict] = []
    cur: dict = {}
    for v in (t for value in values for t in _contact_tokens(value)):
        slot = "email" if EMAIL.match(v) else "url" if URL.match(v) else "name"
        if slot in cur:
            contacts.append(cur)
            cur = {}
        cur[slot] = v.removeprefix("mailto:") if slot == "email" else v
    return contacts + [cur] if cur else contacts


# ---------------------------------------------------------------------------
# Config dataclasses
# ---------------------------------------------------------------------------

#! Dataclass update: No more separate owners; everything goes into claims
#! One metadata config class containing syntaxt and categorical 
@dataclass
class FieldConfig:
    column:       str | list[str]      # a list only for 'contacts': values of all columns, in order
    type:         str | None  = None   # "url"
    categorical:  bool | None = None   # None = auto-detect via heuristic
    separator:    str | None  = None
    strip_prefix: str | None  = None
    group_as:     str | None  = None   # merge into this claim key
    keep_claim:   bool        = False  # core field whose column also stays a claim (e.g. country)
    pair:         bool        = False  # contacts: the columns' n-th values belong to the same person
    join_keys:    list[str] | None = None  # JSON: an object becomes one value, these keys joined by a space
    pairs:        str | None  = None   # JSON: {aspect: rating} becomes "aspect: rating" values; names the key
                                       # holding the rating when an entry is itself an object ({value: 2})
    template:     str | None  = None   # core: '{}' is replaced by the value, e.g. a landing-page URL from an id
    redact_emails: bool       = False  # claims: replace email addresses inside the text (references, notes)
    extract:      str | None  = None   # contacts: 'email' takes only the addresses found in running text


# @dataclass
# class ClaimConfig:
#     separator:    str | None  = None
#     strip_prefix: str | None  = None


# @dataclass
# class OwnerFieldConfig:
#     column:   str
#     type:     str | None  = None   # "url"
#     as_list:  bool        = False


@dataclass
class CollectionConfig:
    collection_id:    str
    collection_label: str
    owner_id_prefix:  str                         = ""
    required:         list[str]                   = field(default_factory=lambda: ["id", "title", "description"])
    core:             dict[str, FieldConfig]      = field(default_factory=dict)
    claims:           dict[str, FieldConfig]      = field(default_factory=dict) #!
    source:           dict[str, Any]              = field(default_factory=dict)  # JSON: records, unwrap, languages
    exclude:          list[str]                   = field(default_factory=list)  # columns that become nothing
    default_categorical: bool | None              = None   # for claims without a flag; None = heuristic
    owner_names:      dict[str, Any]              = field(default_factory=dict)  # compound names: claim, map
    owners:           dict[str, str]              = field(default_factory=dict)  # owners file key -> column

    def columns(self) -> list[str]:
        """Every column the config names."""
        return [c for fc in (*self.core.values(), *self.claims.values())
                for c in (fc.column if isinstance(fc.column, list) else [fc.column])] + self.exclude \
            + list(self.owners.values())

    def core_source_columns(self) -> set[str]:
        """Columns that leave the claims: core columns, and owners-file columns no claim names."""
        cols: set[str] = set()
        for cfg in self.core.values():
            if not cfg.keep_claim:
                cols.update(cfg.column if isinstance(cfg.column, list) else [cfg.column])
        return cols | (set(self.owners.values()) - {fc.column for fc in self.claims.values()})


# ---------------------------------------------------------------------------
# Config I/O
# ---------------------------------------------------------------------------

def load_config(path: Path) -> CollectionConfig:
    if not HAS_YAML:
        sys.exit("pyyaml required for --config.  pip install pyyaml")
    with open(path, encoding="utf-8") as f:
        raw = yaml.safe_load(f)

    def _load_field_configs(section: str) -> dict[str, FieldConfig]:
        return {
            k: FieldConfig(**{fk: fv for fk, fv in v.items() if fk in FieldConfig.__dataclass_fields__})
            for k, v in raw.get(section, {}).items()
            if v and isinstance(v, dict) and "column" in v
        }

    cfg = CollectionConfig(
        collection_id    = raw.get("collection_id", ""),
        collection_label = raw.get("collection_label", ""),
        owner_id_prefix  = raw.get("owner_id_prefix", raw.get("collection_id", "")),
        required         = raw.get("required", ["id", "title", "description"]),
        core             = _load_field_configs("core"),
        claims           = _load_field_configs("claims"),
        source           = raw.get("source") or {},
        exclude          = raw.get("exclude") or [],
        default_categorical = raw.get("default_categorical"),
        owner_names      = raw.get("owner_names") or {},
        owners           = raw.get("owners") or {},
    )
    if cfg.owner_names:   # the claims the mapping writes: the other organisations, and the source's own name
        cfg.claims.setdefault(cfg.owner_names["claim"], FieldConfig(column=cfg.owner_names["claim"], categorical=True))
        cfg.claims.setdefault("owner_name_source", FieldConfig(column="owner_name_source", categorical=False))
    return cfg

def save_config(cfg: CollectionConfig, path: Path) -> None:
    # Convert dataclasses to plain dicts, dropping None values.
    def _clean(d: dict) -> dict:
        return {k: v for k, v in d.items() if v is not None and v != [] and v != {}}

    raw = {
        "collection_id":    cfg.collection_id,
        "collection_label": cfg.collection_label,
        "owner_id_prefix":  cfg.owner_id_prefix,
        "required":         cfg.required,
        "core":             {k: _clean(asdict(v)) for k, v in cfg.core.items()},
        "claims":           {k: _clean(asdict(v)) for k, v in cfg.claims.items()},
    }
    if HAS_YAML:
        with open(path, "w", encoding="utf-8") as f:
            yaml.dump(raw, f, allow_unicode=True, sort_keys=False)
    else:
        path.with_suffix(".json").write_text(json.dumps(raw, indent=2, ensure_ascii=False))
    print(f"  Config saved → {path}")


# ---------------------------------------------------------------------------
# Source loading
# ---------------------------------------------------------------------------

LANG_KEY = re.compile(r"^[a-z]{2,3}(-[A-Za-z]{2,4})?$")


def _is_lang_object(v: Any) -> bool:
    """{'en': 'Terraces', 'fr': 'Terrasses'}: every key a language code, every value text or empty."""
    return (isinstance(v, dict) and bool(v) and all(LANG_KEY.match(k) for k in v)
            and all(x is None or isinstance(x, str) for x in v.values()))


def _dig(v: Any, path: str) -> Any:
    """'landuse.value' -> v['landuse']['value']; a list on the way is followed into each of its items."""
    for key in path.split("."):
        v = [_dig(item, key) for item in v] if isinstance(v, list) else v.get(key) if isinstance(v, dict) else None
    return v


def _cell(v: Any, languages: list[str], join_keys: list[str] | None = None) -> str | list[str] | None:
    """A JSON value as a cell: text, a list of texts (JSON arrays stay arrays), or None when empty.

    Language objects give the first listed language present, else any filled one. Other objects are dropped
    (a dotted path in the config takes the part worth keeping), unless join_keys makes them one value from
    those keys. Numbers are written as in the source.
    """
    if isinstance(v, list):
        items = [x for item in v for x in [_cell(item, languages, join_keys)] if x is not None]
        flat = [x for item in items for x in (item if isinstance(item, list) else [item])]
        if join_keys:   # names: the same person listed twice (e.g. two review rounds) is one person
            flat = list(dict.fromkeys(flat))
        return flat or None
    if _is_lang_object(v):
        return next((v[lang] for lang in [*languages, *v] if lang and (v.get(lang) or "").strip()), None)
    if isinstance(v, dict):
        if join_keys:
            parts = [_cell(v.get(k), languages) for k in join_keys]
            return " ".join(p for p in parts if isinstance(p, str)) or None
        return None
    if isinstance(v, bool):
        return "true" if v else "false"
    if v is None or (isinstance(v, str) and not v.strip()):
        return None
    return v.strip() if isinstance(v, str) else str(v)   # as the table loaders do: 'E-learning ' is 'E-learning'


def _pairs(v: Any, rating_key: str, languages: list[str]) -> list[str] | None:
    """{'drought': 'WELL', 'flood': {'value': 2}} -> ['drought: WELL', 'flood: 2']; no rating, no value."""
    if not isinstance(v, dict):
        return None
    out = []
    for aspect, entry in v.items():
        for item in entry if isinstance(entry, list) else [entry]:
            rating = _cell(item.get(rating_key) if isinstance(item, dict) else item, languages)
            if isinstance(rating, str):
                out.append(f"{aspect}: {rating}")
    return out or None


def _load_json(path: Path, cfg: CollectionConfig) -> pd.DataFrame:
    """One row per record; top-level keys and every dotted column the config names become columns."""
    data = json.loads(path.read_text(encoding="utf-8"))
    records_key, unwrap = cfg.source.get("records"), cfg.source.get("unwrap")
    rows = data[records_key] if records_key else data
    if not isinstance(rows, list):
        sys.exit(f"JSON source: expected a list of records{f' under {records_key!r}' if records_key else ''}.")
    join = {c: fc.join_keys for fc in (*cfg.core.values(), *cfg.claims.values()) if fc.join_keys
            for c in (fc.column if isinstance(fc.column, list) else [fc.column])}
    pairs = {fc.column: fc.pairs for fc in cfg.claims.values() if fc.pairs and isinstance(fc.column, str)}
    paths = [c for c in cfg.columns() if "." in c]
    out, dropped = [], set()
    for r in rows:
        if unwrap:   # the record's own keys win (its id is stable, the version's is not); paths still reach both
            r = {**(r.get(unwrap) or {}), **r}
        langs = [r.get(lang[1:]) if lang.startswith("@") else lang for lang in cfg.source.get("languages", [])]
        row = {k: _pairs(v, pairs[k], langs) if k in pairs else _cell(v, langs, join.get(k))
               for k, v in r.items() if k != unwrap}
        dropped |= {k for k, v in r.items() if k != unwrap and v and row[k] is None}
        row.update({p: _cell(_dig(r, p), langs, join.get(p)) for p in paths})
        out.append(row)
    named = {c.split(".")[0] for c in cfg.columns()}
    if dropped - named:
        print(f"  Objects dropped (name a dotted path to keep a part): {', '.join(sorted(dropped - named))}")
    return pd.DataFrame(out, dtype=object)


def load_source(path: Path, cfg: CollectionConfig | None = None) -> pd.DataFrame:
    loaders = {
        ".csv":  lambda p: pd.read_csv(p, dtype=str, encoding="utf-8-sig"),
        ".tsv":  lambda p: pd.read_table(p, dtype=str),
        ".txt":  lambda p: pd.read_table(p, dtype=str),
        ".xlsx": lambda p: pd.read_excel(p, dtype=str),
        ".xls":  lambda p: pd.read_excel(p, dtype=str),
        ".json": lambda p: _load_json(p, cfg or CollectionConfig("", "")),
    }
    loader = loaders.get(path.suffix.lower())
    if not loader:
        sys.exit(f"Unsupported format: {path.suffix}")
    df = loader(path).dropna(how="all")
    df.columns = [_normalize_header(str(c)) for c in df.columns]
    return df


# ---------------------------------------------------------------------------
# Value utilities
# ---------------------------------------------------------------------------

def _normalize_header(h: str) -> str:
    """Strip BOM, whitespace, quotes; keep only the first line of multi-line headers."""
    return h.strip().strip("\"'").lstrip("\ufeff").splitlines()[0].strip()


def slugify(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")


def _clean(value: Any) -> str | None:
    if value is None:
        return None
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    v = str(value).strip()
    return v or None


def _clean_url(value: Any) -> str | None:
    v = _clean(value)
    if not v:
        return None
    v = v.split()[0]
    if "@" in v.split("://", 1)[-1].split("/")[0]:
        return None   # an email address, not a website
    if not v.startswith(("http://", "https://")):
        v = "https://" + v
    return v if "." in v.split("://", 1)[-1] else None


def _parse_list(raw: Any, sep: str, strip_prefix: str | None = None) -> list[str]:
    """Split a delimited field into a flat list of strings."""
    if _clean(raw) is None:
        return []
    parts = [p.strip() for p in str(raw).split(sep) if p.strip()]
    if strip_prefix:
        parts = [re.sub(strip_prefix, "", p).strip() for p in parts]
    return [p for p in parts if p]


def _values(raw: Any, cfg: FieldConfig) -> list[str]:
    """A cell as a list of values: a JSON array as it is, text split on the separator if one is set."""
    if isinstance(raw, list):
        parts = [re.sub(cfg.strip_prefix, "", v).strip() if cfg.strip_prefix else v for v in raw]
        return [p for p in parts if p]
    if cfg.separator:
        return _parse_list(raw, cfg.separator, cfg.strip_prefix)
    v = _clean(raw)
    return [v] if v else []


EMAIL_IN_TEXT = re.compile(r"[\w.+-]+@[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}", re.I)


ACRONYM_IN_BRACKETS = re.compile(r"(.+?)\s*\(([A-Z0-9&.\- ]{2,12})\)")


def _resembles(owner: str, name: str) -> bool:
    """'SNV' and 'SNV Netherlands Development Organisation', 'G4AW' and 'Geodata for Agriculture and Water
    (G4AW)': same acronym, or one name's words begin the other's. Same words = same owner id, so no warning."""
    def words(text: str) -> list[str]:
        return re.sub(r"[^a-z0-9]+", " ", text.lower()).split()
    a, b = words(owner), words(name)
    if a == b:
        return False
    acronym = [words(m.group(2)) for m in map(ACRONYM_IN_BRACKETS.fullmatch, (owner, name)) if m]
    return a in acronym or b in acronym or b[:len(a)] == a or a[:len(b)] == b


def _text_or_empty(value: Any) -> str:
    """The value as text, or "" when it has no text once markup is removed ("<p></p>")."""
    v = _clean(value)
    return v if v and re.sub(r"<[^>]+>|&nbsp;|\s", "", v) else ""


def _redact(text: str) -> str:
    return validate_intake.EMAIL.sub("[email removed]", text)


def _detect_separator(samples: list[str]) -> str | None:
    non_empty = [s for s in samples if s and str(s).strip()]
    if len(non_empty) < 3:
        return None
    for sep in ("|", ";"):
        if sum(1 for s in non_empty if sep in str(s)) / len(non_empty) >= 0.5:
            return sep
    return None


# ---------------------------------------------------------------------------
# Claim classification
# ---------------------------------------------------------------------------

class ClaimClassifier:
    """
    Determines whether each claim key is categorical or literal.

    Classification order:
      1. Explicit flag in ClaimConfig.categorical → authoritative.
      2. Heuristic: average value length and maximum value length.
    """

    def __init__(self, records: list[dict], field_configs: dict[str, FieldConfig],
                 default: bool | None = None) -> None:
        self._configs = field_configs
        self._default = default   # for keys without a flag; None = heuristic
        self._results: dict[str, bool] = {}
        self._analyse(records)

    def _analyse(self, records: list[dict]) -> None:
        values_by_key: dict[str, list[str]] = {}
        for record in records:
            for key, claim in record.get("_raw_claims", {}).items():
                resolved_key = self._configs.get(key, FieldConfig(column=key)).group_as or key
                values_by_key.setdefault(resolved_key, [])
                if isinstance(claim, list):
                    values_by_key[resolved_key].extend(str(i) for i in claim)
                else:
                    values_by_key[resolved_key].append(str(claim))

        for key, values in values_by_key.items():
            explicit = self._configs.get(key, FieldConfig(column=key)).categorical
            explicit = self._default if explicit is None else explicit
            if explicit is not None:
                self._results[key] = explicit
            else:
                self._results[key] = self._heuristic(values)

    @staticmethod
    def _heuristic(values: list[str]) -> bool:
        if not values:
            return False
        if any(len(v) > MAX_TERM_NAME_LEN for v in values):
            return False
        if all(re.fullmatch(r"[-+]?\d+([.,]\d+)?", v.strip()) for v in values):
            return False   # coordinates, amounts, counts
        if len(values) >= 20 and len(set(values)) > 0.9 * len(values):
            return False   # ids, names, awards: a facet with one record per value is no facet
        return sum(len(v) for v in values) / len(values) <= AVG_FREE_TEXT_THRESHOLD

    def is_categorical(self, key: str) -> bool:
        return self._results.get(key, False)


# ---------------------------------------------------------------------------
# Record mapping
# ---------------------------------------------------------------------------

class RecordMapper:
    """Maps source DataFrame rows to IRD records using a CollectionConfig."""

    def __init__(self, cfg: CollectionConfig) -> None:
        self.cfg = cfg
        self.unpaired = 0   # rows where pair: true could not pair (different counts per column)

    def map_all(self, df: pd.DataFrame) -> list[dict]:
        """First pass: build raw records (without categorical flags)."""
        records = []
        skipped: dict[str, int] = {}
        claim_cols = [c for c in df.columns if c not in self.cfg.core_source_columns() | set(self.cfg.exclude)]

        for _, row in df.iterrows():
            record = self._map_core(row)
            missing = next((f for f in self.cfg.required if not record.get(f)), None)
            if missing:
                skipped[missing] = skipped.get(missing, 0) + 1
                continue
            if record.get("owner_name"):
                record["owner_id"] = f"{self.cfg.owner_id_prefix}_{slugify(record['owner_name'])}"
            record["_raw_claims"] = self._map_raw_claims(row, claim_cols)
            records.append(record)

        for f, n in skipped.items():
            print(f"  Skipped {n} rows: no {f}.")
        if self.unpaired:
            print(f"  Contacts: {self.unpaired} rows could not be paired by position; grouped by order instead.")
        return records

    def apply_classification(self, records: list[dict], classifier: ClaimClassifier) -> list[dict]:
        """Second pass: convert raw claims to {value, categorical} shape."""
        for record in records:
            claims = {}
            for key, value in record.pop("_raw_claims", {}).items():
                resolved_key = self.cfg.claims.get(key, FieldConfig(column=key)).group_as or key
                is_cat = classifier.is_categorical(resolved_key)
                if resolved_key in claims and isinstance(claims[resolved_key]["value"], list):
                    # Merge grouped columns.
                    extra = value if isinstance(value, list) else [value]
                    claims[resolved_key]["value"].extend(extra)
                else:
                    claims[resolved_key] = {"value": value}
            record["claims"] = claims
        return records

    def _map_core(self, row: pd.Series) -> dict:
        record: dict = dict(CORE_DEFAULTS)
        for std_field, cfg in self.cfg.core.items():
            if std_field == "contacts":
                lists = [_values(row.get(col, ""), cfg)
                         for col in (cfg.column if isinstance(cfg.column, list) else [cfg.column])]
                if cfg.extract == "email":
                    lists = [[m for v in l for m in EMAIL_IN_TEXT.findall(v)] for l in lists]
                filled = [l for l in lists if l]
                if cfg.pair and len(filled) > 1 and len({len(l) for l in filled}) == 1:
                    # Same count in every column: the n-th values are one person.
                    record[std_field] = [c for person in zip(*filled) for c in group_contacts(list(person))]
                else:
                    self.unpaired += cfg.pair and len(filled) > 1
                    record[std_field] = group_contacts([v for l in lists for v in l])
                # The same person often appears in several columns (compiler and resource person).
                record[std_field] = list({json.dumps(c, sort_keys=True): c for c in record[std_field]}.values())
                continue
            raw = row.get(cfg.column, "")
            if cfg.template and not isinstance(raw, list) and _clean(raw):
                raw = cfg.template.format(_clean(raw))
            if cfg.type == "url":
                record[std_field] = _clean_url(raw)
            elif cfg.separator or isinstance(raw, list):
                record[std_field] = _values(raw, cfg)
            else:
                record[std_field] = _clean(raw)
        return record

    def _map_raw_claims(self, row: pd.Series, claim_cols: list[str]) -> dict:
        raw_claims: dict = {}
        for col in claim_cols:
            raw = row.get(col)
            cfg = self.cfg.claims.get(col, FieldConfig(column=col))
            value: str | list[str] | None = (_values(raw, cfg) if cfg.separator or isinstance(raw, list)
                                             else _clean(raw))
            if isinstance(value, list) and cfg.categorical:   # a facet value counts once per record
                value = list(dict.fromkeys(value))
            if value and cfg.redact_emails:
                value = ([_redact(v) for v in value] if isinstance(value, list) else _redact(value))
            if value:
                raw_claims[col] = value
        return raw_claims


# ---------------------------------------------------------------------------
# Interactive configurator
# ---------------------------------------------------------------------------

class InteractiveConfigurator:
    """Walks the user through mapping source columns to the IRD schema."""

    def __init__(self, df: pd.DataFrame, collection_id: str = "", collection_label: str = "") -> None:
        self.df = df
        self.cols = list(df.columns)
        self._collection_id    = collection_id
        self._collection_label = collection_label

    def run(self) -> CollectionConfig:
        self._print_columns()
        collection_id    = self._collection_id    or input("\nCollection ID (machine name, e.g. 'stf'): ").strip()
        collection_label = self._collection_label or input("Collection label: ").strip()

        print("\n── Core field mapping (Enter to skip) " + "─" * 30)
        core, mapped_cols = self._map_core_fields()

        print("\n── Claim columns " + "─" * 50)
        claim_cols = [c for c in self.cols if c not in mapped_cols]
        claims = self._map_claim_columns(claim_cols)

        return CollectionConfig(
            collection_id    = collection_id,
            collection_label = collection_label,
            owner_id_prefix  = collection_id,
            core             = core,
            claims           = claims,
        )

    def _print_columns(self) -> None:
        print("\n── Source columns " + "─" * 50)
        for i, col in enumerate(self.cols, start=1):
            sample = self.df[col].dropna().iloc[0] if not self.df[col].dropna().empty else ""
            print(f"  [{i:>3}] {col:<40}  e.g. {str(sample)[:60].replace(chr(10), ' ')}")

    def _pick_column(self, prompt: str, allow_empty: bool = True) -> str | None:
        while True:
            raw = input(f"\n  {prompt}: ").strip()
            if not raw:
                return None if allow_empty else self._pick_column(prompt, allow_empty)
            if raw.isdigit():
                idx = int(raw) - 1  # 1-based
                if 0 <= idx < len(self.cols):
                    return self.cols[idx]
            if raw in self.cols:
                return raw
            print(f"    ✗ '{raw}' not recognised — enter an index (1-based) or exact column name.")

    def _ask_separator(self, col: str) -> tuple[str | None, str | None]:
        samples = self.df[col].dropna().tolist()[:20]
        suggested = _detect_separator([str(s) for s in samples])
        prompt = f"    Separator for '{col}'"
        prompt += f" (detected '{suggested}', Enter to accept)" if suggested else " (Enter to skip)"
        raw = input(prompt + ": ").strip()
        sep = raw if raw else suggested
        strip = None
        if sep:
            strip = input("    Strip-prefix regex (Enter to skip): ").strip() or None
        return sep, strip

    def _map_core_fields(self) -> tuple[dict[str, FieldConfig], set[str]]:
        core: dict[str, FieldConfig] = {}
        mapped: set[str] = set()
        for field_name, description in CORE_FIELDS.items():
            col = self._pick_column(f"{field_name}  ({description})")
            if not col:
                continue
            mapped.add(col)
            cfg = FieldConfig(column=col)
            if field_name == "url":
                cfg.type = "url"
            elif field_name in MULTI_VALUE_CORE:
                cfg.separator, cfg.strip_prefix = self._ask_separator(col)
            core[field_name] = cfg
        return core, mapped

    def _map_claim_columns(self, claim_cols: list[str]) -> dict[str, FieldConfig]:
        claims: dict[str, FieldConfig] = {}
        print(f"{len(claim_cols)} columns remain → claims. Configure per-column (Enter to accept defaults).\n")
        for col in claim_cols:
            raw_cat = input(f"  '{col}' — categorical? [y/N]: ").strip().lower()
            categorical: bool | None = (
                True if raw_cat in ("y", "yes") else 
                False if raw_cat in ("n", "no") else
                None
            )
            sep, strip = self._ask_separator(col)
            group = input(f"    Group-as key (merge with another column, Enter to skip): ").strip() or None
            claims[col] = FieldConfig(column=col, separator=sep, strip_prefix=strip, categorical=categorical, group_as=group)
        return claims


# ---------------------------------------------------------------------------
# Normalizer — top-level pipeline
# ---------------------------------------------------------------------------

REPO_ROOT = next((p for p in Path(__file__).resolve().parents if (p / "web").is_dir()), Path.cwd())   # the Drupal repo root


def _provenance_path(path: Path) -> str:
    """Repository-relative when inside the repository, so the record stays valid on another checkout."""
    try:
        return str(path.resolve().relative_to(REPO_ROOT))
    except ValueError:
        return str(path.resolve())


class Normalizer:
    def __init__(self, cfg: CollectionConfig, collection_nid: int = 0, source: Path | None = None,
                 config: Path | None = None) -> None:
        self.cfg            = cfg
        self.collection_nid = collection_nid
        self.source         = source
        self.config         = config

    def run(self, df: pd.DataFrame, out_path: Path) -> None:
        df = self._apply_owner_names(df)
        self._check_columns(df)
        mapper       = RecordMapper(self.cfg)
        records      = mapper.map_all(df)
        classifier   = ClaimClassifier(records, self.cfg.claims, self.cfg.default_categorical)
        records      = mapper.apply_classification(records, classifier)
        field_config = self._build_field_config(records, classifier)
        # Written beside the output and moved into place only once it passes: the migration reads out_path.
        tmp_path = out_path.with_name(out_path.name + ".tmp")
        self._write_innovations(records, field_config, tmp_path)
        self._print_summary(records, field_config)
        self._validate(tmp_path)
        tmp_path.replace(out_path)
        print(f"\n✓ {len(records)} records → {out_path}")
        if self.cfg.owners:
            self._write_owners(df, out_path.with_name(out_path.stem + "_owners.json"))

    def _apply_owner_names(self, df: pd.DataFrame) -> pd.DataFrame:
        """Compound owner names ("Airtel / Viamo UGA"): the chosen owner replaces the name; the others and the
        source's own name become claims. A map entry no record has stops the run: after a re-export it would
        silently stop applying."""
        spec, owner = self.cfg.owner_names, self.cfg.core.get("owner_name")
        if not spec or owner is None:
            return df
        mapping, col = spec.get("map") or {}, owner.column
        bad = [k for k, v in mapping.items() if not isinstance(v, dict) or not v.get("owner")]
        stale = [k for k in mapping if k not in {_clean(v) for v in df[col]}]
        if bad or stale:
            sys.exit(f"FAIL owner_names.map: entries without an owner {bad}; names no record has {stale}")
        names = [_clean(v) for v in df[col]]
        source_names = {n for n in names if n and n not in mapping}
        for key, entry in mapping.items():   # a chosen owner the source already has under another spelling
            if entry["owner"] not in source_names:
                for name in sorted(n for n in source_names if _resembles(entry["owner"], n)):
                    print(f"  ⚠ owner '{entry['owner']}' (for '{key}') looks like the source's '{name}': "
                          f"use that spelling to merge with its record")
        df = df.copy()
        df["owner_name_source"] = [n if n in mapping else None for n in names]
        df[spec["claim"]] = [(mapping[n].get("others") or None) if n in mapping else None for n in names]
        df[col] = [mapping[n]["owner"] if n in mapping else v for n, v in zip(names, df[col])]
        return df

    def _write_owners(self, df: pd.DataFrame, path: Path) -> None:
        """One record per owner for the owner migration, its id equal to the solutions' owner_id. A name ending
        in an acronym in brackets is split into title and acronym. An owner chosen for a compound name gets no
        data from the source: that data described the compound. Rows of the same owner fill each other's gaps."""
        col = self.cfg.core["owner_name"].column
        owners: dict[str, dict] = {}
        conflicts = 0
        for _, row in df.iterrows():
            name = _clean(row[col])
            if not name:
                continue
            oid = f"{self.cfg.owner_id_prefix}_{slugify(name)}"
            m = ACRONYM_IN_BRACKETS.fullmatch(name)
            found = {"id": oid, "title": m.group(1) if m else name, "field_acronym": m.group(2) if m else ""}
            compound = _clean(row.get("owner_name_source")) is not None
            for key, column in self.cfg.owners.items():
                found[key] = "" if compound else _text_or_empty(row.get(column))
            known = owners.setdefault(oid, found)
            for key, value in found.items():
                if value and not known[key]:
                    known[key] = value
                elif value and known[key] != value:
                    conflicts += 1
        path.write_text(json.dumps({"meta": {"collection_id": self.cfg.collection_id, "record_count": len(owners)},
                                    "records": list(owners.values())}, indent=2, ensure_ascii=False), encoding="utf-8")
        note = f"; {conflicts} values differed between records of the same owner (first kept)" if conflicts else ""
        print(f"✓ {len(owners)} owners → {path}{note}")

    def _build_field_config(self, records: list[dict], classifier: ClaimClassifier) -> dict:
        all_keys: set[str] = set()
        for r in records:
            all_keys.update(r.get("claims", {}).keys())
        result: dict[str, dict] = {}
        for key in sorted(all_keys):
            fm    = self.cfg.claims.get(key, FieldConfig(column=key))
            entry = {"categorical": classifier.is_categorical(key)}
            if fm.separator:    entry["separator"]    = fm.separator   # the schema allows only these two
            result[key] = entry
        return result

    def _write_innovations(self, records: list[dict], field_config: dict, path: Path) -> None:
        # --- field_config: one entry per claim key, lives inside meta ---
        all_keys: set[str] = set()
        for r in records:
            all_keys.update(r.get("claims", {}).keys())

        # --- records: core_fields nested, claims as {value: ...} without categorical ---
        clean_records = []
        for r in records:
            clean_records.append({
                "core_fields": {k: v for k, v in r.items() if k != "claims"},
                "claims":      {k: {"value": v["value"]} for k, v in r.get("claims", {}).items()},
            })

        out = {
            "meta": {
                "collection_id":    self.cfg.collection_id,
                "collection_label": self.cfg.collection_label,
                "collection_nid":   self.collection_nid,
                "record_count":     len(clean_records),
                "export_timestamp": datetime.now().isoformat(),
                # Provenance, so validate_intake.py --reproduce can rebuild this file from its inputs.
                "source_file":      _provenance_path(self.source) if self.source else None,
                "source_sha256":    hashlib.sha256(self.source.read_bytes()).hexdigest() if self.source else None,
                "config_file":      _provenance_path(self.config) if self.config else None,
                "field_config":     field_config,
            },
            "records": clean_records,
        }
        path.write_text(json.dumps(out, indent=2, ensure_ascii=False, default=str), encoding="utf-8")

    def _check_columns(self, df: pd.DataFrame) -> None:
        """A configured column the source lacks would silently come out empty: stop instead."""
        # A dotted path always gets a column (the JSON loader adds it), so a mistyped one shows only as empty.
        missing = [c for c in self.cfg.columns()
                   if c not in df.columns or ("." in c and df[c].isna().all())]
        if missing:
            print("FAIL config names columns the source does not have (or dotted paths with no value in any record):\n  " + "\n  ".join(missing))
            sys.exit(1)

    def _validate(self, out_path: Path) -> None:
        """Content checks on the written file (validate_intake.py); a failure exits with 1."""
        data = json.loads(out_path.read_text(encoding="utf-8"))
        print()
        validate_intake.summary(data)
        if validate_intake.report(validate_intake.check_content(data, validate_intake.load_schema())):
            sys.exit(f"Not written to the output; the failed file is {out_path}")

    def _print_summary(self, records: list[dict], field_config: dict) -> None:
        if not records:
            return
        first = records[0]
        print("\nFirst record — core fields:")
        for f in CORE_FIELDS:
            v = first.get(f)
            print(f"  {'✓' if v else '✗'} {f}")
        keys = list(first.get("claims", {}).keys())
        cats = sum(1 for k in keys if field_config.get(k, {}).get("categorical", False))
        print(f"\n  {len(keys)} claim keys  ({cats} categorical, {len(keys) - cats} literal)")
        print(f"  Keys: {', '.join(keys[:10])}{'…' if len(keys) > 10 else ''}")

# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def main() -> None:
    import argparse
    parser = argparse.ArgumentParser(
        description="Normalize a source file to IRD JSON.",
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("source",              nargs="?")
    parser.add_argument("output",              nargs="?")
    parser.add_argument("--config",            metavar="YAML")
    parser.add_argument("--save-config",       metavar="YAML")
    parser.add_argument("--no-interactive",    action="store_true")
    parser.add_argument("--collection-id",     default="")
    parser.add_argument("--collection-label",  default="")
    parser.add_argument("--collection-nid",    type=int, default=0)
    args = parser.parse_args()

    if not args.source or not args.output:
        parser.error("source and output are required")

    source_path = Path(args.source)
    if not source_path.exists():
        sys.exit(f"Source not found: {source_path}")

    print(f"\nLoading {source_path}…")
    cfg = load_config(Path(args.config)) if args.config else None   # a JSON source needs it to load
    df = load_source(source_path, cfg)
    print(f"  {len(df)} rows × {len(df.columns)} columns")

    save_path: Path | None = None
    if cfg:
        print(f"  Config: {args.config}")
    elif args.no_interactive:
        cfg = CollectionConfig(
            collection_id    = args.collection_id,
            collection_label = args.collection_label,
            owner_id_prefix  = args.collection_id,
        )
    else:
        configurator = InteractiveConfigurator(df, args.collection_id, args.collection_label)
        cfg = configurator.run()
        save_path = Path(args.save_config) if args.save_config else None
        if not save_path:
            raw = input("\nSave config? Enter path (e.g. stf.yml) or Enter to skip: ").strip()
            save_path = Path(raw) if raw else None
        if save_path:
            save_config(cfg, save_path)

    config_path = Path(args.config) if args.config else save_path   # no config file: not reproducible
    Normalizer(cfg, collection_nid=args.collection_nid, source=source_path, config=config_path).run(df, Path(args.output))


if __name__ == "__main__":
    main()
---
name: sti-standardize-source
description: Turn a raw partner export (CSV, TSV, XLSX, JSON) into an STI Portal standard intake JSON by writing an ird_normalize.py config for it, running it and validating the result. Use when a new or updated source must be prepared for the import_ird_jsons migration.
---

# Standardize a source for the STI Portal import

The goal is a **config file** for `ird_normalize.py`, not a converted file. The config holds every judgement
(which column is what, what is categorical, what is personal data); the script applies it the same way every
time, so the next export of the same source needs no agent. Never write a one-off converter, and never edit the
output JSON by hand: if the output is wrong, fix the config and run again.

## Paths (repository root)

| What | Path |
|---|---|
| Normaliser | `python/ird_normalize.py` |
| Validator | `python/validate_intake.py` (the normaliser runs its content checks itself) |
| Configs | `python/configs/<collection_id>.yml` |
| Schema | `web/modules/custom/sti/import_ird_jsons/resources/sti_import_standard.v0.2.schema.json` |
| Output | `web/modules/custom/sti/import_ird_jsons/sources/<collection_id>.json` |
| Profiler | `scripts/profile_source.py` in this skill's folder |

Python needs `pandas`, `pyyaml`, `openpyxl` (for xlsx) and `jsonschema`. Run commands from the repository root. If an existing config for the
collection is in the configs folder, start from it instead of drafting a new one.

## Steps

1. **Ask** for what the request does not give: the collection's `short_id` (becomes `collection_id`), its
   label, and the raw file. Work on a copy; never change the raw file.
2. **Profile**: `python3 <skill>/scripts/profile_source.py <raw file> python/ird_normalize.py`.
   It prints, per column: filled rows, distinct values, longest value, whether all values are numbers, the
   detected separator, whether it holds emails or profile links, and samples.
3. **Draft the config** (format below) from the profile. **Stop and show the draft** to the user, with one line
   per decision, if any of these is unclear: which column is id, title or description; a column that could be
   personal data; a claim that could go either way on categorical. Otherwise go on.
4. **Run**: `python3 python/ird_normalize.py <raw file> <output> --config <config>`.
   Read its printout: skipped rows per missing field, claim-key counts, a sample of grouped contacts. It then
   checks its own output (schema, duplicate ids, `record_count`, `field_config` against the claim keys,
   categorical values ≤ 255 characters, no email or phone number in any claim) and exits with 1 on a FAIL.
   On a FAIL, change the config and run again.
5. **Verify**: `python3 python/validate_intake.py <output> --reproduce --check-git`.
   `--reproduce` rebuilds the output from the raw file and config named in its `meta` and requires the same
   result, so it fails if any value was changed outside the config. `--check-git` fails if the normaliser,
   validator, schema, migration or Drupal config have uncommitted changes. On a `--reproduce` FAIL, go back
   to step 4. On a `--check-git` FAIL, stop and tell the user which file changed; it may be their own work.
6. **Check three records by hand** against their raw rows, including one with contacts: are the contacts
   grouped right (each person's name, email and profile together)?
7. **Report** in a few lines: records in and out with the reasons rows were skipped, the categorical
   decisions you were unsure about, which columns were treated as personal data, any risk (no stable id,
   required field often empty), and the config and output paths. Next step for the user is the migration's
   trial run: `ddev drush migrate:import <migration id> --limit=20`, then
   `ddev drush migrate:messages <migration id> --format=json`.

## Config format

```yaml
collection_id: stf
collection_label: Seeding The Future
required: [id, title, description]      # rows missing any of these are skipped and counted
core:                                    # columns mapped here leave the claims
  id: {column: Submission ID}
  title: {column: Innovation Title}
  description: {column: Short Description}
  url: {column: Website, type: url}
  owner_name: {column: Organization Name}
  country: {column: Country, keep_claim: true}            # keep_claim: also stays a claim (facet)
  language_names: {column: Languages, separator: ';'}
  contacts: {column: [Contact Emails, Contact Person], separator: '|'}
claims:                                  # only columns that need settings; all others become claims as-is
  SDGs Addressed: {column: SDGs Addressed, separator: '|'}
  Latitude: {column: Latitude, categorical: false}
  Prize: {column: Prize, categorical: true}
  Areas: {column: Areas, separator: ';', strip_prefix: '^\d+\.\s*'}
```

Field settings: `column` (a list only for `contacts`), `type: url`, `categorical`, `separator`,
`strip_prefix` (regex removed from each value), `group_as` (merge this column into another claim key),
`keep_claim` (core fields only), `template` (core: `'{}'` replaced by the value, e.g. a URL from the id),
`join_keys` (an object becomes one value, e.g. `[first_name, last_name]` for contacts), `redact_emails` (claims).

Top-level settings: `exclude` (columns that become neither core nor claim, e.g. workflow staff, media,
internal ids) and `default_categorical` (for claims without a flag; `false` makes every facet a listed choice).

**Nested JSON** (see `python/configs/wocat.yml`): `source: {records, unwrap, languages}` picks the record list,
merges a sub-object into each record (the record's own keys win, so its stable id is kept) and sets the order
for language objects (`{en: …, fr: …}`; `'@primary_language'` means that field of the record). A `column` may
be a dotted path (`landuse.value`), which also goes through lists. An object no path reaches is dropped, and
the run lists those keys: decide for each whether a part is worth a path. Arrays stay arrays: no separator.

## Decisions

**Core fields.**
- `id`: the provider's own id. It must be unique and **stay the same in the next export**; re-import matches
  on it. If there is none, say so: that is a risk to raise, not something to invent.
- `description` is the short text. If the source also has a long one, leave it as a claim with
  `categorical: false`. The migration does not read `abstract`, so mapping it there would lose it.
- `url` is the organisation's or innovation's own site, not a profile link.
- `owner_name`: the organisation, verbatim.
- `country`: country of origin, as given.
- `language_names` only if the source states languages. Never guess them from the text.

**Categorical** values become terms: facetable, mappable to ATIO. Decide each one from the profile; never copy flags from an existing migration's `field_config` or an older intake file. A claim is categorical only when its values
come from a closed list: few distinct values compared with the rows, each short. Set `categorical: false` for
free text, numbers and coordinates, dates, URLs, ids, names of awards or projects, and any column where nearly
every value is different. The script's guess (average length, numbers, distinctness) is a fallback. Set the
flag explicitly whenever the profile leaves doubt.

**Personal data**: emails, phone numbers, people's names, LinkedIn or other profiles. Map every such column
to `contacts`. That removes it from the claims, which are published in the knowledge graph. Mixed columns
are fine; the script groups the values into contacts. If a column might hold personal data and you are not
sure, ask.

**Separators**: use the one the profile detects if most values contain it; otherwise ask or look at samples.

## Don't

Step 5 checks these: work that breaks them fails `--reproduce` or `--check-git`.

- Don't translate, summarise, correct or fill in values. Enrichment happens later in Drupal, on purpose.
- Don't rename values to match portal vocabularies. Mapping to ATIO is a separate curation step.
- Don't change the migration YAML or Drupal config. Note what would need changing in the report.
- Don't change `ird_normalize.py` unless the config cannot express the source. Then propose the smallest
  change and ask first.


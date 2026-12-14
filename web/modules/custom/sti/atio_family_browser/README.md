# ATIO Family Browser

Browser of ATIO's innovation families registry and its six facet vocabularies
(Form, Method, Ideological approach, Output property, Use case, Application
area). Read-only: the registry is imported into the portal by migrations, and
the browser shows what the portal holds.

The views and what they show follow the ATIO team's prototype of the registry
browser (27 November 2026). The code is the portal's own, written from a
description of the prototype's behaviour; none of the prototype's code is in
the module.

## Pages

| Path | What | Access |
|---|---|---|
| `/collection/atio/families` | The browser: Registry, Explore a topic, Map, taxonomy tree and term / family pop-ups | `access content` |
| `/collection/atio/families/api/terms`, `/families`, `/records` | The data the browser reads, as JSON | `access content` |

The view and the selected family are kept in the URL fragment
(`/collection/atio/families#view=map&family=F1-U1.1.2-M1.4.10`), so a family
can be linked. The notation of a family follows the notations of its terms and
changes when one of them is renumbered.

`#term=<notation>` opens the registry filtered by one facet term
(`/collection/atio/families#view=list&term=M1.4`). A term pop-up links to the
term's page in the portal, and that page links back here with the filter set.

## The three dials of the registry view

ATIO's note on the size of the registry (29 November 2026) names three ways to
thin the view. All three are filters on the registry list and combine:

| Control | What it does | Release 1.1 |
|---|---|---|
| Defined by | Leaves out families that use a facet that is switched off. Form cannot be switched off: it is part of every family | Form alone 65; Form, Method and Use case 4,898 |
| Depth of values | Leaves out families with a facet value deeper than the chosen level, counted in segments of the notation (F1.7 is level 2) | Level 1: 465, level 2: 6,514, level 3: 11,098 |
| Status | Attestation bands; a band the browser does not know is listed under its own name | |

"Facets combined" sets how many facets a family may combine. The counts
include the 185 combined families, which the table in
ATIO's note leaves out; without them "Defined by" gives the note's numbers.
"Depth of values" shows families of the registry only. The note's table counts
the groups that arise when values are cut at a level, some of which are not
families of the registry, so its numbers are higher (1,331 at level 1).

## Where the data comes from

| Data | Source in the portal | Filled by |
|---|---|---|
| Terms | The six facet vocabularies of `atio_facets` | migration `atio_facet_terms` (vocabulary register) |
| Families | Vocabulary `atio_family`, one term per family | migration `atio_families` (`data/innovation_families.csv`) |
| Records and their facet values | Table `atio_family_record` | migration `atio_family_records` (`data/innovation_facet_assignments.csv`) |

A family is a taxonomy term, so it has a page, can be referenced from an
innovation and can be indexed like any other term. Its fields:

| Field | Content |
|---|---|
| Name, `atio_notation`, `atio_definition`, `atio_release` | As in the registry file |
| Parent | The broader families (a family can have several) |
| `atio_facet_form_type`, `atio_facet_method`, `atio_facet_approach`, `atio_facet_output_property`, `atio_facet_use_case`, `atio_facet_application_area` | The terms of the facet vocabularies that define the family; a combined family has two terms in one facet |
| `atio_registry_data` | The other columns the browser shows (status, counts, provenance and so on) as one JSON object. Not shown on the term page |

The notation of a family follows the notations of its terms. When ATIO
renumbers a term, the family comes in the next release under a new notation
and is a new term; the old one is removed by `--delete` (see below).

The records are ATIO's knowledge base, not content of the portal, and stay in
a plain table with the column names of ATIO's file.

Which records belong to a family, and the example records of a term, are
worked out in the page from the facet values of the records
(`js/registry-data.js`). When the innovations of the portal carry facet
values, the records can come from them instead of the table.

## A new release

ATIO curates and checks the release; the portal only loads it.

1. Replace the two files in `data/` and the vocabulary register in
   `atio_facets/data/`.
2. Set the release number and date, and the name of the register file, in
   `migrate_plus.migration_group.atio_facets` and
   `migrate_plus.migration.atio_facet_terms`.
3. After deployment:

       drush migrate:import atio_facet_terms --update
       drush migrate:import atio_families,atio_family_records --update --delete
       drush cache:tags atio_family_browser

`--delete` removes the families and records that are no longer in the files.
The families take about ten minutes for 12,000 rows. The migrations can also
be run from the administration pages when `migrate_tools` is installed; it is
not part of the portal at present.

## How it works

- **Page** (`js/browser.js`, `css/browser.css`). The page is one empty host
  element. The loader creates a shadow root on it, so the browser's styles
  and the theme's Bootstrap do not affect each other, fetches the three parts
  of the data and starts the application. No framework, no build step.
  `css/host.css` lets the host use the full window width.
- **Data** (`src/Controller/BrowserController.php`). Fixed endpoints without
  parameters, as in `sti_graph_explorer`. Terms and families are read from
  the vocabularies; the records are returned as columns and rows.
- **Application** (`js/app/`), one file per part:

  | File | Part |
  |---|---|
  | `core.js` | Logic without a page: indexes, search, filters, lineages, the neighbourhood of a family. Runs in Node for the tests |
  | `detail.js` | Description of a family and of a term |
  | `registry.js` | Registry view: list, facet values, selected family |
  | `explore.js` | Explore a topic |
  | `map.js` | Map |
  | `dialogs.js` | Pop-up and taxonomy tree (native `<dialog>`) |
  | `app.js` | Header, filter bar, tabs, address of the page |

Rules worth knowing:

- A term is "under" another when the other is among its broader terms in the
  vocabulary, through every broader term a term has. Notations are not
  compared as text.
- A search word matches at the start of a word: "rice" finds "rice
  production", not "price". Words are all required; `a or b` needs one of
  them; `-word` excludes; a quoted phrase is one word.
- A word that names terms in several places ("lineages") is narrowed to one
  meaning by default, the largest in the Use case facet.
- The filters of the bar apply where they make sense. Registry: all.
  Explore: all but Sort. Map: "Facets combined" and "Status" only, because
  removing neighbours by depth or facet would show a hierarchy with holes; the
  family in the centre is always drawn. A filter that does not apply to the
  view is greyed out. The facet values picked in the left column of the
  Registry apply to the Registry only.

Facet letters in the data: `f` Form, `m` Method, `p` Ideological approach,
`r` Output property, `u` Use case, `a` Application area.

## Tests

    node tests/js/core.test.js
    node tests/js/registry-data.test.js

## Open points

- Move the menu link from the main menu to the ATIO collection once that
  exists.
- The families answer is about 9 MB; the web server should compress
  `application/json`.
- The search labels of a term are its synonyms and former labels from the
  vocabulary register. ATIO's per-facet files also carry noun and adjective
  forms, which the register does not.
- The views are tested by hand; only the logic in `core.js` and
  `registry-data.js` has automated tests.
- The innovations of the portal are not listed under a family yet, and
  there is no field on the innovation that refers to a family.
- The page of a family term shows its fields only; it does not list broader
  and narrower families or link to the browser.
- No `rdf_sync` mapping and no search index for the vocabulary.

# ATIO Family Browser

Browser of ATIO's innovation families registry and its six facet vocabularies
(Form, Method, Ideological approach, Output property, Use case, Application
area). Read-only: the registry is imported into the portal by migrations, and
the browser shows what the portal holds.

The browser is the ATIO team's prototype (release 1.0 preview, 27 November
2026) made to run inside a portal page.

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

| Control | What it does | Release 1.0 |
|---|---|---|
| Defined by | Leaves out families that use a facet that is switched off. Form cannot be switched off: it is part of every family | Form alone 65; Form, Method and Use case 4,862 |
| Depth of values | Leaves out families with a facet value deeper than the chosen level, counted in segments of the notation (F1.7 is level 2) | Level 1: 466, level 2: 6,567, level 3: 11,130 |
| Status | Attestation bands, as in the prototype | |

"Facets combined" is the prototype's slider: how many facets a family may
combine. The counts include the 194 combined families, which the table in
ATIO's note leaves out; without them "Defined by" gives the note's numbers.
"Depth of values" shows families of the registry only. The note's table counts
the groups that arise when values are cut at a level, some of which are not
families of the registry, so its numbers are higher (1,331 at level 1).

## Where the data comes from

| Data | Source in the portal | Filled by |
|---|---|---|
| Terms | The six facet vocabularies of `atio_facets` | migration `atio_facet_terms` (vocabulary register) |
| Families | Table `atio_family` | migration `atio_families` (`data/innovation_families.csv`) |
| Records and their facet values | Table `atio_family_record` | migration `atio_family_records` (`data/innovation_facet_assignments.csv`) |

Families and records are ATIO's data and live in two plain tables, not in
entities: nothing in the portal refers to a family, and a family has no
identifier that survives a renumbering. The tables keep the column names of
ATIO's files and only the columns the browser shows.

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

## How it works

- **Page** (`js/browser.js`, `css/browser.css`,
  `templates/atio-family-browser.html.twig`). The page is a host element and a
  `<template>`. The loader creates a shadow root on the host, so the browser's
  styles and the theme's Bootstrap do not affect each other, fetches the three
  parts of the data and starts the application. No framework, no build step.
  `css/host.css` lets the host use the full window width.
- **Data** (`src/Controller/BrowserController.php`). Fixed endpoints without
  parameters, as in `sti_graph_explorer`. The terms are read from the
  vocabularies; families and records are returned as columns and rows.
- **Application** (`js/browser-app.js`). ATIO's prototype.

Facet letters in the data: `f` Form, `m` Method, `p` Ideological approach,
`r` Output property, `u` Use case, `a` Application area.

## Tests

    node tests/js/registry-data.test.js

## Open points

- Move the menu link from the main menu to the ATIO collection once that
  exists.
- The families answer is about 9 MB; the web server should compress
  `application/json`.
- The search labels of a term are its synonyms and former labels from the
  vocabulary register. The prototype also used the noun and adjective forms
  of ATIO's per-facet files, which the register does not carry.
- The innovations of the portal are not listed under a family yet.

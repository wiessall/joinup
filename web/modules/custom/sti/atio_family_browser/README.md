# ATIO Family Browser

Browser of ATIO's innovation families registry and its six facet vocabularies
(Form, Method, Ideological approach, Output property, Use case, Application
area), with a page on which a curator publishes a new release of the registry
from its CSV files.

The browser is the ATIO team's prototype (release 1.0 preview, 27 November
2026) made to run inside a portal page. Status: run on a local copy of the
portal on 4 December 2026 with release 1.0 (12,107 families): the browser
page with its three views, the upload API and publishing a release.

## Pages

| Path | What | Access |
|---|---|---|
| `/collection/atio/families` | The browser: Registry, Explore a topic, Map, taxonomy tree and term / family pop-ups | `access content` |
| `/admin/atio/families` | Releases: list, upload, publish, delete | `publish atio family browser releases` |

The route of the view and the selected family are kept in the URL fragment
(`/collection/atio/families#view=map&family=F1-U1.1.2-M1.4.10`), so a family can be
linked. The notation is the identifier; names are derived and can change
between releases.

`#term=<notation>` opens the registry filtered by one facet term
(`/collection/atio/families#view=list&term=M1.4`). With `atio_facets` enabled, a term
pop-up links to the term's page in the portal, and that page links back here
with the filter set.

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

## Publishing a release (for curators)

1. Open *Content > ATIO family browser releases*.
2. Choose all CSV files of the release folder (or drop the folder).
   Needed: the six `taxonomy_*.csv` and `innovation_families.csv`.
   Used when present: `innovation_facet_assignments.csv` (member lists and
   examples per term), `vocabulary_register*.csv` (sources of definitions),
   `releases.csv` (release number and date).
3. *Check the files.* The page reports errors (the release cannot be uploaded),
   notes, what the release contains and what it changes against the published
   one.
4. *Upload the release.* It is stored, not shown to visitors.
5. *Publish* it from the list. The previous release stays in the list;
   publishing it again takes the new one back.

When the module `atio_facets` is enabled and the release was uploaded with its
vocabulary register, publishing first imports the register into the six facet
vocabularies of the portal. If the register is refused, the release is not
published, so the browser and the vocabularies never show different releases.

A release is a unit: the families are derived from the vocabularies by ATIO's
build, so a changed vocabulary file cannot be uploaded on its own. The check
refuses a set whose families use values the vocabularies do not have.

## How it works

- **Browser** (`js/browser-app.js`, `js/browser.js`, `css/browser.css`,
  `templates/atio-family-browser.html.twig`). The page is a host element and a
  `<template>`. The loader creates a shadow root on the host, so the browser's
  styles and the theme's Bootstrap do not affect each other, fetches the five
  data files of the published release and starts the application. No
  framework, no build step. `css/host.css` lets the host use the full window
  width.
- **Converter** (`js/release-converter.js`). Turns the release CSVs into the
  data files and validates them. It runs in the curator's browser on the
  upload page, so the server needs no CSV or Python tooling; the same file
  runs in Node (`tests/js/build-data.js`).
- **Storage** (`src/ReleaseManager.php`). One folder per release under
  `public://atio_family_browser/<id>/`; the release list and the published id
  are in State (content per environment, not deployed configuration). The
  upload API stores syntactically valid JSON only and accepts gzip bodies
  (the families file is about 10 MB plain, under 1 MB compressed).

### Data files of a release

| File | Content |
|---|---|
| `families.json` | List of families: `k` notation, `n` name, `d` definition, `fx` facet values `{letter: [notation, label]}`, `nf` number of facets, `b` broader families, `s` attestation band, `c` members with all narrower levels, `dr` members for which it is the narrowest class, `kind` standard / combined, plus build diagnostics |
| `taxonomies.json` | `{facet letter: {notation: term}}`; term: `n` label, `b` broader terms, `d` definition, `sy` search labels with weights, `rc` records, `ret` retired, `ds`/`dc` definition source, `ex` example records |
| `members.json` | `{family notation: [record index, ...]}`, a sample of up to 40 |
| `records.json` | `{"t": [title, ...]}` |
| `meta.json` | `{"v": release, "d": date}` |

Facet letters: `f` Form, `m` Method, `p` Ideological approach, `r` Output
property, `u` Use case, `a` Application area.

## Tests

No Drupal needed:

```
node tests/js/release-converter.test.js
node tests/js/build-data.js <release folder> <output folder> [version] [date]
```

`tests/standalone/index.html?data=<folder with the five JSON files>` is the
browser and `tests/standalone/release-upload.html` the upload form, both
without Drupal (serve the module folder over HTTP). They were driven in a
headless browser against the prototype's release 1.0 data and against data
converted from the 11 November 2026 CSV files.

## Open points

- Grant the upload permission to a role (supereditor or curator) and move the
  menu link from the main menu to the ATIO space once that exists.
- The upload page itself (choosing files, the check report) was tested outside
  Drupal only; on the site the upload was driven through its API.
- The web server should compress `application/json` (about 11 MB of data
  files, 1.4 MB compressed).
- Membership is recomputed from the assignments by plain hierarchy roll-up and
  compared with the registry's counts; ATIO's build has one more rule for
  Method roots. Differences are reported as a note and the registry's counts
  are shown. To be settled with the release 1.0 files.

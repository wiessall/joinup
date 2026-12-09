# ATIO facet vocabularies

The six facet vocabularies of ATIO's innovation families registry as Drupal
vocabularies, filled from the file ATIO publishes with each release.

| Facet | Vocabulary | Notations |
|---|---|---|
| Form-Type | `atio_facet_form_type` | F… |
| Method | `atio_facet_method` | M… |
| Ideological approach | `atio_facet_approach` | V… |
| Use case | `atio_facet_use_case` | U… |
| Application area | `atio_facet_application_area` | A… |
| Output property | `atio_facet_output_property` | Q… |

## Updating to a new release

ATIO publishes one file per release with all six facets, the vocabulary
register (`vocabulary_register_v<release>.csv`, one row per term). That file is
what is uploaded; nothing has to be converted by hand.

1. Open **Content › ATIO facet vocabularies** (`/admin/atio/facets`,
   permission "Upload and import ATIO facet vocabularies").
2. Choose the register file and press **Check file**. The page shows the number
   of terms per facet and what differs from the release now in the portal: new
   terms, changed labels, newly retired terms.
3. If the file has no errors, press **Import release …**. Every term is saved
   again, so changes reach existing terms.

The same import runs when a release is published in the family browser
(module `atio_family_browser`), provided the release was uploaded with its
vocabulary register. That is the usual way: one upload for the whole release.
This page is for updating the vocabularies alone.

From the command line (paths are relative to `web/`):

    drush atio-facets:check  modules/custom/sti/atio_facets/data/vocabulary_register_v1.0.csv
    drush atio-facets:import modules/custom/sti/atio_facets/data/vocabulary_register_v1.0.csv
    drush atio-facets:status

Release 1.0 (15 November 2026, 672 terms) is shipped in `data/` for the first
import after the module is enabled.

## What the check refuses

- a file that is not the register (required columns missing), an unknown facet,
  a notation that does not start with the letter of its facet;
- a notation that appears twice, a term without a label;
- a broader term that is not in the file, belongs to another facet or forms a
  loop;
- a facet without any term;
- a notation that is in the portal and not in the file. ATIO does not remove or
  reassign a notation after release 1.0; a term that is no longer used is
  marked retired in the register.

## How it works

- `RegisterConverter` reads and checks the CSV and builds one list of terms per
  vocabulary, parents first. It does not use Drupal and is covered by
  `tests/src/Unit/RegisterConverterTest.php`.
- `ReleaseStore` writes the lists as JSON to
  `public://atio_facets/releases/<release>/` (with the uploaded CSV) and to
  `public://atio_facets/current/`, and keeps the current release and the list of
  imports in State.
- Six `migrate_plus` migrations (`atio_facet_*_terms`, group `atio_facets`)
  read `current/<vocabulary>.json`, the same mechanism as the other
  vocabularies of the portal. The notation is the source id, so a term keeps its
  term id across releases. `FacetImporter` runs them with update.
- A retired term stays published with `atio_retired` set and is shown with a
  "Retired" badge; it is not deleted, so links and references to it stay
  valid. Listings that offer terms for selection must filter on the flag.
- A label longer than 255 characters is shortened in the term name; the full
  label is in `atio_label_full`.

Fields on the terms: `atio_notation`, `atio_label_full`, `atio_definition`,
`atio_synonyms`, `atio_former_labels`, `atio_other_broader` (notations),
`atio_part_of_speech`, `atio_source_status`, `atio_family_plural`,
`atio_release`, `atio_agrovoc_uri`, `atio_retired`, `atio_records_in_kb`,
`atio_families_headed`.

## The term page

The default display of a term shows the notation, a "Retired" badge, its place
in the facet (facet, broader terms, narrower terms), the definition, synonyms,
former labels, other broader terms as links, the AGROVOC concept and the
release. The place in the facet and the other broader terms are pseudo-fields
of `TermDisplayHooks`; all of it can be rearranged in Manage display.

`/collection/atio/taxonomy/term/<notation>` leads to the page of the term with that
notation. With `atio_family_browser` enabled, the page of a term that is not
retired links to the registry browser filtered by the term.

## Facet values on innovations

The content type `atio_innovation` has one term reference field per facet:
`atio_facet_form_type`, `atio_facet_method`, `atio_facet_approach`,
`atio_facet_use_case`, `atio_facet_application_area` and
`atio_facet_output_property`. Each takes any number of terms of its
vocabulary. They are plain fields, not claims, as agreed for ATIO's
innovations.

The fields are configuration only (`config/optional`, installed when the
content type exists, and `config/sync`). They are not placed in a form or view
display yet, so they are stored and can be used in Views, and are not shown on
the innovation page until someone places them in Manage display. A retired
term can still be referenced; listings that offer terms for selection must
filter on `atio_retired`.

## Assumptions to revisit

- `/collection/atio/taxonomy` shows a plain overview (release, terms per facet,
  top-level terms). The path and the page are placeholders for the taxonomy
  dashboard.
- The upload lives under Content. It could move into the ATIO collection's
  management pages.
- The upload permission is not granted to a role yet.

## Not done yet

- No form display for the term fields; terms are meant to be imported, not
  edited.
- The two counts of the register (records in the knowledge base, families
  headed) are stored but not shown, until the portal counts its own records.
- No `rdf_sync` mapping on the vocabularies, so the terms are not published to
  the graph.
- Filling the facet fields of the innovations and listing the portal's own
  innovations under a family in the browser.
- A way to import a file that removes a notation on purpose.

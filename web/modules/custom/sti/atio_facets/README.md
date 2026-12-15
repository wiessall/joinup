# ATIO facet vocabularies

The six facet vocabularies of ATIO's innovation families registry as Drupal
vocabularies, filled from the file ATIO publishes with each release.

| Facet | Vocabulary | Notations |
|---|---|---|
| Form (Form-Type up to release 1.0) | `atio_facet_form_type` | F… |
| Method | `atio_facet_method` | M… |
| Ideological approach | `atio_facet_approach` | V… |
| Use case | `atio_facet_use_case` | U… |
| Application area | `atio_facet_application_area` | A… |
| Output property | `atio_facet_output_property` | Q… |

## Updating to a new release

ATIO publishes one file per release with all six facets, the vocabulary
register (`vocabulary_register_v<release>.csv`, one row per term, broader
terms before narrower ones). ATIO curates and checks it; the portal loads it
as it is.

1. Put the file in `data/`.
2. Set its name in `migrate_plus.migration.atio_facet_terms` and the release
   number and date in `migrate_plus.migration_group.atio_facets`.
3. After deployment (the path in the migration is relative to `web/`):

       drush migrate:import atio_facet_terms --update

Every term is saved again, so changes reach existing terms. Release 1.1
(13 December 2026, 676 terms, 45 of them retired) is shipped in `data/`.

## How it works

- One `migrate_plus` migration, `atio_facet_terms`, reads the CSV and puts
  each row in the vocabulary of its facet. The notation is the source id, so
  a term keeps its term id across releases.
- ATIO does not remove or reassign a notation after release 1.0; a term that
  is no longer used is marked retired in the register. A retired term stays
  published with `atio_retired` set and is shown with a "Retired" badge; it
  is not deleted, so links and references to it stay valid. Listings that
  offer terms for selection must filter on the flag. `atio_replaced_by` has
  the notation of the term that replaces it, where there is exactly one, and
  `atio_retired_note` says what to use instead.
- A label longer than 255 characters is shortened in the term name; the full
  label is in `atio_label_full`.

Fields on the terms: `atio_notation`, `atio_label_full`, `atio_definition`,
`atio_synonyms`, `atio_former_labels`, `atio_other_broader` (notations),
`atio_part_of_speech`, `atio_source_status`, `atio_family_plural`,
`atio_release`, `atio_agrovoc_uri`, `atio_retired`, `atio_replaced_by`,
`atio_retired_note`, `atio_records_in_kb`,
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
`atio_facet_output_property`. Form takes one term, as in the register; the
others take any number of terms of their vocabulary. They are plain fields,
not claims, as agreed for ATIO's innovations.

Do not uninstall this module once innovations carry facet values. Uninstalling
deletes the six vocabularies with their terms, so every facet value on an
innovation would point to a term that no longer exists, wherever the fields
themselves are kept.

The fields are configuration only (`config/optional`, installed when the
content type exists, and `config/sync`). They are not placed in a form or view
display yet, so they are stored and can be used in Views, and are not shown on
the innovation page until someone places them in Manage display. A retired
term can still be referenced; listings that offer terms for selection must
filter on `atio_retired`.

## Not done yet

- No form display for the term fields; terms are meant to be imported, not
  edited.
- The two counts of the register (records in the knowledge base, families
  headed) are stored but not shown, until the portal counts its own records.
- No `rdf_sync` mapping on the vocabularies, so the terms are not published to
  the graph.
- Filling the facet fields of the innovations and listing the portal's own
  innovations under a family in the browser.
- A term whose notation is no longer in the register stays as it is.

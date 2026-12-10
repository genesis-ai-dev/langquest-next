# Languages and regions

Kind: reference

The languages the app knows, and where they are spoken, are global
reference data in the database. They are not events and not in any stream:
nothing syncs them, and they cost an organization nothing to open
(decision 73). The tables are LangQuest v2's, with the same names, columns
and constraints (`supabase/migrations/20261009000000_languoids.sql`), filled
from Glottolog itself.

| Table | Holds | Why it matters |
| --- | --- | --- |
| `languoid` | every family, language and dialect, in a tree (`parent_id`), with `active` | the thing a language in the app points at |
| `languoid_alias` | each name a languoid goes by, written in a **label languoid**; `endonym` when the label is the languoid itself, else `exonym`; `source_names` says who gives it | show a language's name in the reader's own app language; find a language by any name |
| `languoid_source` | where it is catalogued: `glottolog` (the glottocode, with the release), `iso639-3`, `wikidata`, `wikipedia`, `wals`, `phoible`, `elcat`, … with URLs | look a language up and learn more about it; match it to other datasets |
| `languoid_property` | open facts: `category`, `macroareas`, `latitude`, `longitude`, `hid`, … | add facts without a schema change |
| `region` | continents (Glottolog's macroareas) and nations (and, later, debated or subnational areas), in a tree | browse and search languages by place |
| `region_alias`, `region_source`, `region_property` | a region's names in label languoids, its ISO 3166-1 code, facts | the same, for places |
| `languoid_region` | where a languoid is spoken, with `majority`, `official`, `native` | map languages to regions, from Glottolog and in time from what people tell us |

Differences from v2: `download_profiles` is gone (it was PowerSync's
per-user sync list), `ui_ready` is gone (it marked v2's interface
languages; see "Interface languages" below), and `creator_id` names a
profile here. Everyone may read every column but `creator_id`, which is
the service role's only (decision 75), and only the service role writes,
staff too: they add a missing language through the request functions
below. A column added to
these tables later needs its own grant to `anon` and `authenticated`.

## Ids

Every languoid has a UUID. A language in the app links to its languoid by
that UUID with `v1.LanguageCodeSet { languageId, code, languoidId }` in the
organization stream (decision 78); with none it is unlinked. Its `code`
stays something people read: the languoid's ISO 639-3 code, else its
glottocode, and `LanguageAdded`'s until a `LanguageCodeSet` replaces it.
Languages imported from v2 carry the readable code decided on the
import's board, and a `LanguageCodeSet` with the languoid (decision 94).
A languoid LangQuest v2 also
had keeps v2's id, so imported v2 projects point at the same language; v2's
ids are read for that match only, never its rows. A languoid's glottocode
is a `languoid_source` row (`name = 'glottolog'`), which is how the next
release finds the row it made.

### Material's languoid

Imported library material names its languoid too (decision
2026-12-07-imported-material-links-to-its-languoid): an item's top
document carries `languoid: { id, code }` beside the `language` its source
wrote. Every importer finds it with `server/languoidLink.ts`
(`languoidsFor`, `languoidOf`, `withLanguoid`): one read of
`languoid_source` (name `iso639-3`) for the codes asked, a language before a
dialect and never a family, after `LANGUOID_CODES` files a macrolanguage
under the language most people mean by it ("nep" is Nepali, `npi`, not
Glottolog's Eastern Pahari family) and Aquifer's Mandarin by script ("zht",
"zhs") under `cmn`, and a code ISO 639-3 retired under the one it went into
(Chungmboko, "cug", is Chung, `cnq`). The app takes either code where it asks whether
material is in a language a team reads (`docCodes`, `docInLanguages` in
`apps/mobile/src/reference/languages.ts`).

### A step's language

A step that makes something (a back translation) links the language it is
made in the same way (decision
2026-12-08-a-steps-language-links-to-the-language-list):
`produces.languoid: { id, code }` beside the name in `produces.into`, or no
link when the name was typed or picked offline. Its Language sheet offers
the organization's languages, then the team's reference languages (linked by
one read of `languoid_source` for their codes, `useLanguoidLinks`), then the
search, and links an unlinked one later.

## Loading a Glottolog release

On a developer's stack `npm run db:start` and `npm run db:reset` load the
list themselves when its tables are empty (`scripts/local-db.mjs`, release
v5.3; the first time fetches the release, later times read the cache), and
a load that fails only warns. CI and `npm run db:test` leave it out. A hosted
project, or another release, is loaded by hand:

```
npm run languoids -- explore --release v5.3 --out languoid-explorer.html
npm run languoids -- preview --release v5.3 --report ./tmp
npm run languoids -- apply   --release v5.3
```

The source is the release's own files (`glottolog/glottolog`, CC BY 4.0):
one `md.ini` per languoid under `languoids/tree`, nested as the
classification is, fetched with a sparse git clone (about 110 MB, cached
under `GLOTTOLOG_CACHE`), plus the release's CLDF `values.csv` (category)
and `languages.csv` (macroareas Glottolog computes for dialects and
families). `scripts/glottolog.ts` shapes them as v2's loader did:

- `languoid`: name and level; the parent is the folder it sits in.
- `languoid_alias`: every name under `[altnames]`, by provider. A name
  tagged `[fr]` is written in the languoid whose ISO 639-3 code the tag
  maps to (`scripts/glottologLabelCodes.ts`, v2's table; a macrolanguage tag
  goes to its main language, as v2 did for Chinese, Estonian and Persian);
  an untagged name is English. Endonym when the label is the languoid
  itself. Artificial languages get no names, and placeholders such as "not
  specified" are dropped.
- `languoid_source`: the glottocode with the release, the ISO 639-3 code,
  and every link in the file, named by site with its last path segment as
  the identifier.
- `languoid_property`: `hid` and `category`; for a code ISO retired,
  `iso_retirement_reason`, `iso_retirement_note`, `iso_retirement_date` and
  `replaced_by` (the glottocodes it points to); and Glottolog's own
  judgment as `glottolog_note` (e.g. "Spurious: …").
- `languoid.location`: Glottolog's coordinates as a PostGIS point.
- `region`, `region_source`, `languoid_region`: Glottolog's six macroareas
  (level `macroarea`) and the countries each languoid names, with plain
  English country names and their ISO 3166-1 codes.
- A name of six words or more is `alias_type = 'description'` (a phrase
  used to identify the language); search leaves descriptions out. Only
  lexvo says what language a name is in; other names have no label and no
  alias type.

Ids: a languoid keeps the id it has here; one not here yet takes v2's id
when `V2_SUPABASE_ANON_KEY` (v2's publishable key) is set and it matches a
row from v2's Glottolog load (a unique ISO 639-3 code, else the chain of
names from the root, else a name and level only one languoid has);
otherwise a new UUID.

The language explorer is a page of the web app, at `/languages`
(`apps/mobile/public/languages.html` and `languages.js`, a file of its own because the site allows no inline scripts; the phone app does not have it, and
the web sidebar links to it). It reads `GET /api/languoids`, which the
Worker answers from `languoid_explorer()` and caches for an hour (about
3 MB gzipped). You can search, filter and group the languoids (what you
typed is bold in each match), follow a languoid's family tree up to the top
of its tree and down any branch, read names by the language they are
written in (with descriptions, umbrella-code labels and retired ISO codes
marked), look by region on a globe, and page through each table as it is
stored. The globe shades each nation by its languoids and draws every
languoid with a location as a dot; click a country to open it, zoom in to
click a languoid, or use "See it on the globe" from a languoid. It is
`apps/mobile/explorer/globe.mjs`, bundled with d3-geo and the Reports map's
shapes into `public/languages-globe.js` by `npm run build:explorer` (a test
holds the committed file to its source).
`npm run languoids -- explore` writes the same page with a release's
tables inside it, to check a release before loading it; it needs no
database.

`preview` stages the tables and changes nothing: every languoid that is
new, renamed, moved or gone goes to `languoid-diff.csv`, with counts of the
rows each table would gain, change or retire. `apply` makes those changes
in one transaction and records the release in `languoid_import`. The
import owns the rows with no `creator_id` on languoids that have a
glottocode (and, for properties, Glottolog's five keys). Of those, a row
the release no longer has becomes inactive; nothing is deleted, and rows
people add are left alone. Running a release twice changes nothing.

Writing to a hosted project needs `--hosted` and the owner's go-ahead.

## Finding a language

`search_languoids(search_query, result_limit, levels, region_id)` matches a
name or any other name in any language, an ISO 639-3 code or a glottocode,
ignoring accents, and tolerates typos from four letters. It ranks an exact
code first, then exact names, names that start with the text, a word that
starts with it, names that contain it, and near spellings; languages come
before dialects and families, and a languoid's own name before another's
other name (`20261009210000_search_own_name_first.sql`). It can be narrowed
to levels and to a nation or macroarea, and says which other name matched.
`list_nations_with_languages` and `list_nation_names` are v2's.

The app searches online, and phones keep no copy of these tables. Adding a
language (New language, step 1) searches languages and dialects as its name
is typed (`apps/mobile/src/org/languoidPicker.tsx`); picking one fills in the
name and gives the language the languoid's code and a `LanguageCodeSet`
linking it. Offline, or when nothing fits, the typed name and code are added
unlinked. A language's page (Languages, They translate into) says whether it is
linked, and whoever may rename it links it there, or links it again.

## A missing language

Every search of the whole list ends with "Not found? Ask to add "…""
(decision 2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request;
`LanguoidPicker`, `LanguoidAsk.tsx`). The form sends its name, its other
names and where people speak it (`languoid_request_send`, into
`languoid_requests`; nothing in any organization's log). The languoid is in
the list at once: the name, the other names as aliases, the place as the
property `spoken_in`, the asker as `creator_id`, and a `langquest` source
row as its code (`x-rasuwa-tamang`, `languoid_code()`). The search picks it.
Until staff decide it is pending: `search_languoids` returns `pending` true
and the app marks it "Pending", and anyone may link to it. A Glottolog
release leaves such a languoid alone: it has no glottocode.
`search_languoids` finds it by that code, and returns it in the
`glottocode` column when there is no glottocode, so older builds link it
too.

Staff look on the ops dashboard (Support, Language requests) or with the
script:

```
npm run language-requests -- list waiting --hosted
npm run language-requests -- found <request id> <code or languoid id> --hosted
npm run language-requests -- add <request id> [--dialect] [--parent <code>] --hosted
npm run language-requests -- decline <request id> --hosted
```

Search the list for each name first (`/languages`): a language is often
there under another name. `found` merges the pending languoid into that one
(retired, with the property `merged_into`; its name becomes an alias of
that one). `add` confirms it. `decline` retires it. The phones of people who
may link a language read `languoid_states()` for languages linked to an
`x-` code and write its `LanguageCodeSet`: to the one it was merged into, or
unlinked, code kept, when declined (`useRelinkLanguoids`).

A language's name on any screen is the app's own, else the platform's, else
this list's (`apps/mobile/src/reference/listNamesModel.ts`): the app reads the
names of the codes it cannot name from `languoid_source` (iso639-3 and glottolog, a
language's name before a dialect's, never a family's) and keeps them on the
phone, so the library's Bibles in some 1,000 languages show names, not codes
(docs/decisions/2026-12-09-a-language-without-a-name-takes-the-language-lists.md).

## Interface languages (proposed, not built)

v2 marked the languoids its interface was translated into with `ui_ready`.
Here a translation of the interface is work an organization does and
publishes, so it lives where such work lives, in the library (decision 36),
not as a flag on reference data:

- A `localization` library item: versions of a document with the
  languoid's UUID, a BCP 47 locale (`sw-TZ`), the app versions it covers
  and its strings. The organization that made it shares it, and others
  subscribe, as with templates and flows.
- Translating the interface is a language like any other: its template is
  the app's string catalog, translators and reviewers use the usual flow,
  and publishing a version produces the `localization` document.
- Whether a languoid has an interface comes from those published, shared
  items (a read model the server folds from library events), never a column
  someone has to keep true.
- The phone reads its locales, maps each to a languoid through its ISO code
  (`languoid_source`, and the tag table for two-letter codes), and offers
  the shared localizations for it; a person's choice is a small event in
  their person stream. Language names are then shown in that language from
  `languoid_alias` (label = the interface language).

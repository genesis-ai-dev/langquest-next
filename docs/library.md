# The library: content templates, review flows, reference material

Kind: reference

Content templates, review flows and reference material live in the database,
not in the app. Each organization has a **library** of items; each item has
**published versions**; an organization decides per item whether other
organizations may see it (and copy it) and whether they may subscribe to it.
The official **LangQuest** organization (`langquest`) hosts the starters:
versifications, Bible and FIA templates, the standard review flows, question
sets and FIA study material. Decision 36 in `docs/decisions.md` says why.

## Items and versions

An item is one of six kinds:

| Kind | Documents | Managed with |
| --- | --- | --- |
| `template` | `template@1`, `template@2` (a Bible broken up book by book, decision 74) | Manage Content Templates |
| `flow` | `flow@1` | Manage Review Flows |
| `material` | `study@1`, `study@2`, `collection@1`, `material@1` (a key-word list is `material@1` of kind `key_terms`, decision 172), `helps@1` with a `helpBook@1` per book (notes on verses, `docs/decisions/2026-12-02-notes-on-verses-are-a-set-of-books.md`; a picture's row may name LangQuest's copy of it by hash, `pictureFile`, beside its address, since 2026-12-11), `dictionary@1` with its `dictionaryPart@1` articles and a `dictionaryBook@1` index per book (dictionaries, lexicons and videos, `docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md`) | Manage Reference Material (guides: Write a guide) |
| `versification` | `versification@1` (Copenhagen Alliance JSON) | Manage Content Templates |
| `names` | `names@1` (a language's names for the Bible's books, decision 193) | Manage Content Templates |
| `labels` | `labels@1` (what an organization's items are called in one language, decision 195) | Manage Org Structure |

An item keeps the kind of its first event. Every library event names the
item's kind, which decides the privilege it needs, so `append_events` refuses
one that names another kind than the item's (`invalid payload: <item> is a
<kind>, not a <kind>`): whoever manages one kind cannot change, archive or
share an item of another by calling it theirs.

A version is an immutable JSON **document** named by the SHA-256 of its
canonical text (`canonicalJson` in `packages/core/src/libraryDocs.ts`: keys
sorted, no whitespace). The log never carries a document, only its hash.
Documents that refer to others list them in `deps` (a template its
versification, a collection its study guides) so they are shared together.

Templates, flows, guides, collections and `material@1` may say the language
their words are in, as an ISO 639-3 `language` ("eng", "fra"; decision 84).
It is what a team reads, not the language being translated. Lists inside a
language offer only what is in one of the team's languages, or says none;
lists of the whole organization's library name it. The editors ask for it
("Written in"), and an import writes it into each document it publishes.

Events, all in the organization stream (`packages/core/src/library.ts`):

| Event | Merge |
| --- | --- |
| `v1.LibraryItemDefined {itemId, kind, name, description, copiedFrom?}` | kind and copiedFrom earliest wins; name, description registers |
| `v1.LibraryVersionPublished {itemId, kind, docHash, note?}` | grow-only per hash, earliest wins; numbered by clock |
| `v1.LibrarySharingSet {itemId, kind, shared, subscribable}` | register (subscribable implies shared) |
| `v1.LibraryItemArchived {itemId, kind, archived}` | register |
| `v1.LibrarySubscribed {itemId, kind, sourceOrgId, sourceItemId, name, autoUpdate, active}` | register |
| `v1.LibraryPinned {itemId, kind, docHash}` | register; the server writes it for automatic updates |

The version an item is **at** (`libraryItemView(...).current`): for an
item this organization controls, its latest published version; for a
subscription, its pinned version.

## Using another organization's item

- **Copy:** the item becomes this organization's own. `LibraryItemDefined`
  with `copiedFrom`, then `LibraryVersionPublished` of the same hash. Edits
  here publish new versions here; the source never changes it again.
- **Subscribe:** only if the owner allows it. `LibrarySubscribed` (item id
  `sub.<sourceOrg>.<sourceItem>`) and `LibraryPinned` to the version taken.
  With `autoUpdate`, the server pins each new version the owner publishes;
  without it, the app says an update is available and someone takes it.
  Unsharing never takes away a version already pinned or copied.

Before either, `library_adopt` gives the organization access to the version
and everything it depends on. That copy of access is what makes it
self-contained (PLAN.md invariant 6): no live link to the other organization.
The phone then fetches the version's document and what it depends on,
except a Bible source's books and a collection's guides: only their
numbering comes, and each book or guide is fetched by its own hash when a
passage reads it (`loadDocs`; decisions.md 71, amended 2026-10-11).

A phone reads each document once at a time: screens and hooks asking for
the same document while it is being read from disk or fetched from the
server are given that read (`library/docStore.ts`), and hooks asking for
the same kind's list of what others share are given one read of it
(`library/sharedLists.ts`). What the person is looking at goes first
(`loadDocs`'s `first`): an opened passage's study guide, and the library's
own items in Reference material, are asked for at once rather than behind
a long read in the background (every kept passage's guides, every Bible
others share). A screen can hold its library reads back until
its first page is drawn by giving `LibraryWaitContext`
(`library/libraryWaitContext.ts`); New language does, until its six steps
are in (decision 146, amended 2026-12-09).

## Moving an item to another organization

An organization can hand an item it controls to another organization to host
(decisions.md 175): LangQuest's FIA copies to Word Collective, say.

1. Someone who manages that kind of item opens its settings and taps **Move
   to another organization**, finds the organization by name (those that
   share material, have a blue check or list a language), and offers it
   (`library_move_offer`). The offer can be taken back until it is taken.
2. Someone who manages that kind at the other organization sees it under
   **Offered to you** on the page for that kind (templates, review flows,
   reference material), and takes it as a new item or in place of one of
   their own of the same kind, or turns it down (`library_move_accept`,
   `library_move_decline`). As a new item, the server gives them every
   version's documents, and their app publishes the versions oldest first
   under the old item's name. Either way their app shares the item for
   following, and stops following the old item if it did (and archives the
   item that followed it).
3. When that arrives, the server (`_library_move_land`) points every
   organization that follows the old item at the new one: a
   `v1.LibrarySubscribed` with the same local item id and settings, and a
   `v1.LibraryPinned` to the new item's version for those that update
   automatically, all written as `server`, as `_library_fan_out` pins
   updates. The old item stops being shared and is archived; languages that
   use it keep it.

The move is the server's own record (`library_moves`); its state (offered,
accepted, moved, declined, withdrawn) comes from its times. A followed item
keeps its id after its source moves, so the app finds what follows an item
with core `followerItemId`, never by working out `sub.<org>.<item>`.
`server/libraryMoveSmoke.sql` holds the server's side.

## Languages

A language uses one version of a template and one of a flow. Applying one
emits the ordinary events into the language's own stream (decision 63)
(`libraryApply.ts`), with ids decided by the item, so two admins applying
offline agree:

- Template: `v1.TemplateSelected {itemId, docHash, unitPrefix, books?}`,
  `v1.UnitAdded` for parts not yet in the log (id `<itemId>/<node>`: `GEN`,
  `GEN.1`, `GEN.1.1-2.3`, or an outline id), `v1.UnitHidden` for parts the
  version no longer has (hidden, never deleted; TPL-7), `v1.UnitRenamed`
  for an outline part the version names another way, and `v1.UnitPlaced`
  for one it has in another folder or place (the first `UnitAdded` keeps
  its label, parent and order). An outline node with `children`, even none,
  is a folder, never a passage.
- Flow: `v1.ReviewKindDefined` for kinds the language lacks,
  `v1.FlowStepSet` under the version's flow id (`libraryFlowId`, steps
  `<flowId>/<step>`), and `v1.FlowSelected {flowId, itemId, docHash, name}`.

When an item a language uses moves to a new version (an edit here, or a
subscription update), the next device of someone who may apply it does so.

### Changing folders, lessons and books on the map

Someone who may edit templates changes an outline language where they use it
(`apps/mobile/src/map/OutlineEdit.tsx`): they add a lesson at the end of a
folder, add a folder at the end of the map and rename a folder on the map
itself, and "Move or remove" lists all of it to rename, move up or down or
into another folder, or remove, saved as one change
(`ArrangeOutline.tsx`). The buttons say the team's own words: the template's
first level names a folder and its last level what is recorded. On a Bible
language they add a book at the end of the book list.

Each change is for the open language only. It is published as a book divided
from the map is, with only that language chosen: the first change copies the
template for it ("Village stories (Tessa)"), so the library's template and
every other language keep what they had, and later changes are versions of
that copy
([decision](decisions/2026-11-20-add-folders-and-stories-on-the-map.md)).
What was recorded for a removed lesson stays in the log, hidden.

### Titles in the team's language

"Translate titles" on an outline language's map lists its folders and
lessons, and whoever holds `fill_reference` (translators, coordinators,
administrators) gives each a title, typed (`v1.UnitTitleSet`), recorded
(`v1.UnitTitleRecordingSet`, up to 30 seconds) or both. The typed title is
what `unitTitle` reads everywhere, over the template's; a recorded one plays
from a button beside the title on the map, and its file comes with any
passage a phone keeps for offline. A later version of the template changes neither
([decision](decisions/2026-12-26-a-team-titles-its-lessons-by-text-or-by-voice.md)).

### Breaking up the Bible book by book (decision 74)

The rules for numbering and dividing, with examples, are in
`docs/breaking-up-the-bible.md` (decision 80).

A `template@2` Bible lists its books, and each says how it is broken up:
`divide: chapters` (one part a chapter, from the versification), `divide:
passages` with its ranges, or nothing yet. A book with nothing in it is
still a unit (`<itemId>/RUT`, kind `book`) with no parts under it: the
language's `Indexes.waiting`, shown on the Map as waiting to be broken up.
Unit ids are the same as `template@1`'s, so a language keeps its parts
when it moves between the two (`asTemplateV2`), and between two ways that
agree on a piece.

LangQuest publishes the ways (`scripts/library-seed.ts` `breakupWays`):
`langquest.bible.chapters`, `langquest.bible.fia` (FIA's list from its API,
`library/fia/pericopes.tsv`; books FIA has none for wait),
`langquest.bible.unfoldingword` (`library/divisions/unfoldingword-chunks.json`),
`langquest.bible.openbible-long`, `-usual` and `-short` (sections where at
least 15, 10 or 5 of 20 English Bibles start one,
`library/divisions/openbible-section-counts.tsv`) and
`langquest.bible.book-by-book` (every book waiting). FIA's way says
`goesWith: { pattern: 'FIA' }`, and FIA's guide collections say `pattern:
'FIA'`, so a screen can say the guides go with the passages.

Breaking up one book copies that book's parts from a way into the
language's template (core `withBookBrokenUp`). The change is published for
the languages chosen (`apps/mobile/src/breakup/`): when every language using
the template is chosen and the organization controls it, as its next
version; otherwise as a copy split off for the chosen languages
(`copiedFrom` the original, its first version the one they had), each
moved there by a `TemplateSelected` that keeps its `unitPrefix`.
`library_template_users(p_org)` says which template each language of an
organization uses; offline, a change is always a copy. What a language
calls a book is `v1.BookNameSet`, read by `unitTitle` and `unitPlace`;
naming one offers what the language's Bibles call it (their `source@1`
books) and what the organization's other languages call it
(`language_book_names(p_org, p_book)`, demo ADR-042).

## Book names

A template names no language (decision 193). What a language's people read
the books as comes from an item of kind `names`, one per language
(`names@1`: `{ name, description, language, books: [{ book, name }] }`),
as FIA's guides are one collection per language. A language uses one with
`v1.BookNamesSelected`, which carries every name, so the server and a
phone without the document name passages alike. Core `bookNameOf` reads a
book's own `v1.BookNameSet` first, then the set, then the template's name.
New language picks the set in the first of the translators' languages that
has one; the content template page's Book names row changes it.

## Names in the app's languages

LangQuest publishes its items with English names, and one item of kind
`labels` per language says what each is called there (decision 195;
`labels@1`: `{ name, description, language, items: [{ itemId, name,
description? }] }`, "Library names (Hindi)"). A set names only its own
organization's items. The phone reads the sets in the language showing once
a session (`apps/mobile/src/library/labels.ts`), and a shared or followed
item shows that name; an organization's own items and its copies keep
theirs. Events and comparisons always carry the published name.

## Versification

`packages/core/src/versification.ts` reimplements the pivot method of
Frontier's versification-tool: every system is written as differences from
the Original (org) numbering, and two ranges line up where the org verses
they cover meet. Templates and study material each name their versification,
so FIA guides numbered in English land on passages a team numbers in Hebrew.
The six standard systems are in `library/versifications/` (Copenhagen JSON,
MIT, from versification-tool).

## Server contract

Tables (no direct access; only the functions below): `library_items`,
`library_versions`, `library_subscriptions` (projections of the events, kept
by `_apply_org_event`), `library_documents` (hash, format, body, deps),
`library_document_access` (which organization may read which document) and
`library_document_sizes` (how much each document brings with it, by type:
`docs/reference-material.md`, Sizes).

| Function | Who | What |
| --- | --- | --- |
| `library_template_users(p_org) → (language_id, item_id, doc_hash, unit_prefix, books)` | a member of `p_org` | each language's latest `TemplateSelected` (decision 74) |
| `language_book_names(p_org, p_book) → (language_id, name)` | a member of `p_org` | each language's latest `BookNameSet` for the book, in the languages the caller may read |
| `library_put_document(p_org, p_body) → hash` | a member of `p_org` who manages templates, flows or reference | stores a document; its deps must already be readable by `p_org` |
| `library_get_documents(p_org, p_hashes) → (hash, body)` | a member of `p_org` | documents `p_org` may read, plus current versions of shared items (for browsing) |
| `library_shared_items(p_kind, p_query, p_limit, p_offset)` | anyone signed in | shared, unarchived items of every organization, with their latest version |
| `library_open_media(p_org, p_languages)` | a member of `p_org` | names and hashes for current shared Open Bible Media editions, with access to their documents and files unless the organization turns them off |
| `library_adopt(p_org, p_source_org, p_source_item, p_hash)` | a member of `p_org` who manages that kind | gives `p_org` access to one version of a shared item and its deps |
| `library_updates(p_org)` | a member of `p_org` | each active subscription's newest available version |
| `library_move_targets`, `library_move_offer`, `library_moves_for`, `library_move_withdraw`, `library_move_decline`, `library_move_accept` | someone who manages the item's kind at that organization | moving an item to another organization (decisions.md 175) |
| `library_sizes(p_org, p_hashes) → (hash, v, sizes)` | a member of `p_org` | the sizes of documents `p_org` may read, for those worked out; at most 2,000 a call |
| `library_documents_unsized` / `library_document_sizes_put` | service role only | the pass that works sizes out (`server/librarySizes.ts`) |
| `library_seed_document` / `library_seed_events` | service role only | how `scripts/library-seed.ts` publishes the LangQuest organization |

## Content in this repository

`library/` holds what the LangQuest organization publishes: the
versifications, and the sources `scripts/library-seed.ts` turns into
documents (templates, flows, question sets). FIA study material comes in
through the FIA adapter (`scripts/fia-adapter.ts`) from the FIA API's
pericope JSON. FIA's key words come in through `scripts/fia-terms.ts` from
the file FIA's `get_terms.py` writes (`--fia-terms <file>`; without it the
Genesis 2 sample in `library/fia/terms.sample.json`): one key-word list per
language, `langquest.fia-words.<lang>` (decision 172). Sources to read and hear (`source@1`) are built by
`scripts/sources-seed.ts`: Bible Brain editions from FCBH's API (linked,
nothing of theirs stored) and the BSB read by Frederick Surrey from its
public-domain text (library/README.md). None of it ships in the app.

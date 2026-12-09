# An organization brings in Bibles from the Digital Bible Library with its own DBL key, into its own library only

Date: 2026-12-04 · By: Caleb Koster · Status: accepted

Reason: Bible Societies, Wycliffe organizations and other partners hold
licences for Bibles in the Digital Bible Library (DBL, `library.bible`), and
their teams need those texts in LangQuest as reference material, offline.
DBL gives each member organization an API key and secret ("Generate API
key"), and its public API (`api.library.bible/v1`) lists the entries the key
opens and gives short-lived links to the files of their latest release. On
2026-12-04 Caleb chose this "full DBL key" way over an admin uploading a DBL
bundle by hand. What was chosen:

- **The organization's own key, no staff step.** An admin with Manage
  Reference at the organization's level enters the key on Reference
  Material. Unlike decision 174's importers, staff do not turn the importer
  on: DBL itself decides what the key opens, so the licence check is DBL's.
  The Worker checks the key with DBL (`apps/web/worker/dbl.ts`) and only
  then keeps it (`dbl_key_put`), which turns the `dbl` importer on.
- **The key stays in Vault.** The key and secret are one Supabase Vault
  secret an organization (`langquest_dbl_key.<org>`). Only the service role
  reads it (`dbl_key_for`), for one list of Bibles or one step of a run. No
  answer, log or event carries it; the app shows only its last four
  characters (the importer's `source`). Removing it (`dbl_key_remove`)
  deletes the secret and turns the importer off; what was published stays.
- **Runs ask for Bibles, not languages.** A run takes 1 to 20 DBL entry ids
  (`_import_request`), a Bible a step, each a `source@1` of the library kind
  (`dbl.<language>.<entry id>`) with a `sourceBook@1` a book, read from the
  release's USX files (`server/dblBibles.ts`). Its numbering is the library
  numbering its `versification.vrs` gives exactly, else the one its text
  fits, as Bible Aquifer's Bibles are judged (decision
  2026-12-03-open-bibles-come-from-aquifer). The daily look finds a Bible
  whose DBL revision has grown.
- **Never shared.** The licence is the organization's, so the DBL sheet
  publishes into its own library and has no "Share with other
  organizations" switch, and the server refuses a `v1.LibrarySharingSet`
  that shares an item whose id starts with `dbl.` (core's
  `validatePayload` and `validate_payload`), so the Library's own share
  switch cannot share one either. The Bible may be kept offline (`offline:
  allowed`): the organization's licence is its own, and its teams work
  offline.
- **Text first.** Audio Bibles from DBL, and eBible.org's open Bibles for
  everyone, come in later changes.

Reverse if: DBL withdraws or changes its API keys or signing, a licensor
objects to a member's key being used by a third-party app's server, or DBL
offers a way for each person to sign in that makes a shared organization
key unnecessary.

Amended (2026-12-07, Caleb Koster): DBL's recordings come in too, joined
to their text Bible. DBL keeps a recording as its own entry (medium
`audio`), and the app shows one chosen Bible a language, so the DBL sheet
offers, under each ticked text Bible, the recordings the key opens in its
language ("Add audio"); a recording whose language has no text Bible the
key opens is listed alone. A run's part is then `<text id>-<audio id>`, or
a recording's id alone (`_import_request`, migration
20261208010000_dbl_bible_recordings.sql); the item stays the text Bible's
(`dbl.<language>.<text id>`), so adding a recording to a Bible already
published updates it. DBL's links to its files last minutes, so the
Worker copies each chapter's recording into the organization's own files
(`<org>/_org/<hash>.<ext>`, where its guide files and shared word
recordings already are, readable by its members only), ten chapters a
step, and the `sourceBook@1` names each chapter's recording by hash with
no address. Phones fetch and play such a chapter from there
(`sources/offlineModel.ts` `orgFile`); a teammate's phone may hand it on,
as any library file. A recording alone is numbered as English Bibles are,
having no text to judge by. The daily look finds a newer release of the
text or of the recording (`audio.rev.N`). Verse timings for these
recordings are not made yet.

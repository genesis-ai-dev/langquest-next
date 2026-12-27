# A team titles its folders and lessons in its own language, by text or by voice

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: a Bible book has a name in each language (decision 193), but a
folder or lesson of any other template shows the template's title to every
team, often in a language of wider communication (LAN-48). Caleb asked for
translated titles, "and also allow recordings instead of text": many of
these languages have no writing in use, so a typed title alone would leave
their teams out.
- **Its own events, not a rename.** `v1.UnitTitleSet { unitId, title }` and
  `v1.UnitTitleRecordingSet { unitId, blobHash, durationMs }` are registers
  per unit beside the template's label (`v1.UnitAdded`, `v1.UnitRenamed`).
  Rejected: writing a translation as `v1.UnitRenamed`, because the next
  template version would put the template's title back over it, and putting
  it in the language's own template copy, because a translation would then
  need the right to edit templates.
- **Two registers, not one.** Someone who types a title and someone who
  records it, both offline, keep both.
- **Who.** `fill_reference`: translators, coordinators and administrators,
  the people who already fill in the team's key words. Titling is
  translation, not administration.
- **The recording comes with any passage kept offline.** Titles are how
  someone finds their work, so a phone that keeps one passage of the
  language keeps every title's file (`blobs.ts`, as a voice note on a key
  word's row); other phones play it while connected. It is held to 30
  seconds, as a shared key word's is (`MAX_TITLE_RECORDING_MS`).
- **What shows.** The typed title replaces the template's wherever a title
  is read (`unitTitle`). A title that is only recorded leaves the template's
  text, with a button beside it that plays the recording.
Reverse if: teams want one set of translated titles shared by several
languages, as book names are; then make titles a library document.

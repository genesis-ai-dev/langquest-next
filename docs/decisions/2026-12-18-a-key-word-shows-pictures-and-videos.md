# A key word shows the pictures and videos its key-word list has for it

Date: 2026-12-18 · By: Caleb Koster · Status: accepted

Reason: a picture shows what a word is faster than a definition does, above
all for things a team has never seen: an alabaster jar, a wine press. Caleb
asked (2026-12-17) whether key words could hold pictures and videos. The
key-word fields decision had kept `picture` for this
(docs/decisions/2026-11-30-key-word-fields.md: "Picture comes later").

Caleb refused three ways of doing it before this one:

- Pictures chosen by a word's verses (2026-12-18): "There could be many
  images for a verse that have nothing to do with a particular keyword in
  that same verse."
- Files a team adds of its own (2026-12-18): it "runs a risk of people
  accidentally uploading massive files, or general UGC concerns."
- A link from a word to a picture of another reference material set
  (2026-12-18): "those images won't be available to people who just
  download or select the key term list". "Just allow plugging images and
  videos directly with key term lists."

What was chosen:

- **The list holds them.** A key-word list's word (`KeyWordDoc` in a
  `material@1` `key_terms` document) may name pictures and videos
  (`media`): each a kind (picture or video), a title, its file (LangQuest's
  copy by hash, the phone's smaller copy `lowHash`, an address, or a mix),
  for a video its still picture and length, and its own credit and licence
  (LAN-2), the list's `source` covering one with none. `validateDoc` checks
  them. The list's publisher puts them in: no one adds, changes or removes
  one in the app, and there is no new event.
- **Every team that has the list has them.** The server already serves an
  organization every file a `material@1` document it has names
  (`_library_files_named` reads each `hash`, `lowHash` and `poster`), so no
  migration. A word shows them in the list word's sheet and on its page, on the team's own
  word made from it, and in the word's sheet over the recorder.
- **A picture may be in a language** (Caleb, 2026-12-21: "maps for
  instance might be language specific"). A picture or video with words in
  it names their language (`language`, ISO 639-3 or a glottocode, as a
  document's `language`, decision 84). A team sees, and its phones keep, only
  those in one of the team's languages (decision 130: the main one and any
  others it added) and every one in no language. Let's say a list has a map
  with English names, a map with French names and a photo of a jar: a team
  that reads French sees the French map and the jar. The download sizes a
  phone shows still count every picture of a list's words, in any language.
- **The organization that publishes the list decides who sees them.**
  LangQuest's lists go to every organization that follows them. An
  organization's own copy of a list stays in that organization unless it
  shares it; a copy no longer gets the publisher's new versions.
- **A built-in field, Pictures and videos** (`picture`, after Definition),
  so admins turn the part off as any field (Reference material → Key word
  fields). A picture shows whole, a tap opening it to zoom; a video plays
  where it is (the phone's copy); the title and the credit under each.
- **Offline.** A phone keeps a list's pictures (the phone's copy) with the
  list's recordings: the words linked to a kept passage's chapters
  (`keyTerms/wordFilesModel.ts`), and teammates' phones pass them on
  (`libraryFilesOf`, kind `words`). Videos are films: a phone keeps their
  phone copies only as it keeps every video (Videos on phones), and
  otherwise plays one from the network when tapped.
- **Not built.** No list has pictures yet. An importer puts them in when a
  publisher's list has them, or LangQuest adds them to a list it publishes.

Reverse if: a list's publisher cannot keep its pictures right for its
words, or teams need pictures no publisher's list has; then a person may
put a picture on a word, through an admin first and with a size limit.

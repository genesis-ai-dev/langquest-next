# A key word shows pictures and videos that people put on it, from the reference material or, on the web, the team's own

Date: 2026-12-18 · By: Caleb Koster · Status: accepted

Reason: a picture shows what a word is faster than a definition does, above
all for things a team has never seen: an alabaster jar, a wine press. Caleb
asked (2026-12-17) whether key words could hold pictures and videos. The
key-word fields decision had kept `picture` for this
(docs/decisions/2026-11-30-key-word-fields.md: "Picture comes later"). Of
three steps proposed, Caleb (2026-12-18) chose two: someone puts a picture or
a video of the team's reference material on a word, and a team adds its own
on the web. He refused the third, showing the pictures on the verses a word
is in: "There could be many images for a verse that have nothing to do with
a particular keyword in that same verse." So nothing is put on a word by its
verses: a person always chooses.

What was chosen:

- **A built-in field, Pictures and videos** (`picture`, after Definition).
  Admins turn it off as any field (Reference material → Key word fields).
  When it is on, a word's page shows its pictures and videos under the
  definition: a picture whole, a tap opening it to zoom; a video plays where
  it is; the title and the credit under each. The word's sheet over the
  recorder shows them too, when the word has some.
- **One event, `v1.KeyTermMediaSet`**, in the word's language: a register per
  (word, picture), the later clock winning, then the higher event id;
  `shown` false takes it off. A word shows them in the order they were first
  put on. The same file is put on a word once. `fill_reference`, as every
  key-word value. A new event, so no shipped event changes;
  `REDUCER_VERSION` goes to 29 because an older reducer skips it while it
  marks it seen.
- **From the reference material.** The sheet finds, by title, every picture
  of the sets of pictures recommended to the language (UBS's) and every video
  of its dictionaries of videos. The search starts with the word itself. The
  word names LangQuest's copy (`hash`), the library item (`itemId`), the
  publisher's address and the picture's own credit (LAN-2). The Worker
  already serves LangQuest's copy to an organization that has the item.
- **The team's own, on the web only.** The browser picks the file, as the
  guide editor does (decision 145: an iPhone has no picker, so App Privacy
  needs no Photos or Videos). A picture becomes a JPEG of at most 1,200 px on
  its longest side; a video goes as it is (MP4 or WebM, up to 50 MB). It goes
  to the language's files (`<org>/<language>/<hash>.<ext>`), which whoever
  fills in key words in the language may write and its readers read, not the
  organization's guide files, which only org-level admins may write. Phones
  say "To add your own picture or video, open this word in the web app."
- **Offline.** A phone that keeps any passage of the language keeps the
  pictures on its words ahead, as the shared words' recordings
  (`study/StudyPrefetch.tsx`). Videos are not kept ahead: a phone plays a
  word's video when tapped, or from a copy it already keeps for a passage.
  The event does not name its file in `_event_files`: a phone fetches it from
  the file store as a guide's file, not with the language's recordings.
- **Not built.** The admin API and MCP do not put pictures on words yet.
  FIA guide photos are one document per passage and are not searched.

Reverse if: teams put pictures on words that mislead more than they help
(a wrong picture for a word), or the language's files fill with large
videos; then only the reference material's pictures go on words, or a
team's own goes through an admin first.

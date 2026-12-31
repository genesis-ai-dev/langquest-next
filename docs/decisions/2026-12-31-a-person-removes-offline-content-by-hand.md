# A person sees what offline content takes, and removes it by hand, but never work the server has not confirmed

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: "Ready for offline" listed only the passages of the open language. A
person whose phone is full could not see which organization or language fills
it, and could not make room. Caleb asked (2026-12-31) for the space by
organization, language, book and passage (or the template's own folders), and
for a button that removes any of them, on two conditions: nothing goes that is
not uploaded to the server, and the person is told what goes before it does.

- **What stays.** The rule is the one a phone short of room follows
  (2026-12-26-a-phone-short-of-room-clears-finished-passages.md): a recording
  goes only when the server's own `v1.BlobStored` for it is on the device with
  exactly the size of the file here. One file that is not confirmed keeps the
  whole passage. It is asked again at the moment of removal, not only when the
  sheet opens (`removableOf`, `packages/core/src/finishedAudio.ts`). Unlike
  that rule, a passage need not be finished: the person chose.
- **What does not come back by itself.** Passages in the person's own work
  download without being asked, so one removed by hand would return at once.
  The device remembers it was let go. It downloads again when the person taps
  Download, works on the passage again, or is asked to do something on it.
  This is on the device only, not an event: it is about one phone's room.
- **Reference material** goes only when no passage that stays, in any language
  here, uses it.
- **Other files.** Files that no list here names, such as another account's,
  are counted and never offered for removal.
- **The bar.** The device's whole storage as one bar: LangQuest, other and
  free. LangQuest is the files here and the app's own record of texts and
  history; the installed app counts as other, since a phone does not say its
  size, and the screen says so.
- **The mark.** Under 1 GB free, twice what is kept for recording, the sync
  cloud, "Ready for offline", and the largest organization, language and book
  carry one amber mark, so a person can follow it to what to remove. Where
  LangQuest holds little, the screen says so instead and marks no line.

Reverse if: people remove passages and then stand offline without them more
often than a full phone stops them recording. Then the button goes back to
whole languages, or asks for a connection first.

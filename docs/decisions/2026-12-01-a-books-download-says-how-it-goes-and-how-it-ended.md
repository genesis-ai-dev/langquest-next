# A book's download opens a sheet that says how it goes and how it ended, only when something can deliver it now

Date: 2026-12-01 · By: Carl Sauder · Status: accepted

Reason: testing offline on 2026-12-01, a newcomer let in offline tapped Download on
Matthew and read "Waiting for a teammate's phone · 0 of 28" for good. Nothing said
whether anything was moving, what could never come, or whether the download had
worked. Carl asked whether a download should be a blocking operation that shows its
progress and its result before the person goes on. He saw the dilemma himself: a
screen that holds until a result makes success and failure plain, but leaves no room
for a download that only finishes "eventually", so it should be offered only when
something can deliver now. He chose, on the plan he was shown
(docs/book-download-plan.md):

- **A sheet only when something can deliver now.** Online, the book's button is
  "Download · 240 MB", which asks with the size sheet as before and then opens the
  download sheet. Offline, with a teammate in range whose phone holds files the book
  lacks, the button is "Download from Sam's phone" and opens the sheet at once.
  Otherwise, offline where Share nearby runs, it is "Get when possible": it keeps the
  passages, opens nothing, and the app says once when the book finished.
- **Hide is always there.** The download goes on in the background, the book's
  progress bar, where its Download button was, says where it stands, and a tap on it
  opens the sheet again. No line of its own: one with the sheet's words moved behind
  the sheet and pushed the chapters down (Carl, 2026-12-01). Stop asks first, since it
  lets go of what the download kept.
- **Done names what is left.** A download ends done once every file that can come is
  here; files that cannot come now (study files their source refused, Bible Brain audio
  offline, reference audio with no room) are counted apart and each passage names its
  own, as docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md
  has it. Every other end says what happened and what the person can do: part from a
  teammate, out of range (Continue), connection dropped, no room (Continue).
- **A sheet over the Map**, not a full screen; **server downloads** get it too; the
  notice for "Get when possible" is **in the app only**; **one download at a time**.
- **"Held" counts the library.** A teammate's offer counts the study files and
  reference audio its phone said it holds (`nearbyLibHeld`), not only recordings, so a
  newcomer whose recordings had all come is offered the rest. A save asks for those
  files first and outside the 100 MB limit, as it does recordings.
- **The book's line says why it waits**, in place of one "Waiting for a teammate's
  phone": coming from Sam's phone now, Sam's phone nearby without these, or nobody in
  range. A passage's own line says the same. A passage's download stays one tap, with
  no sheet: people choose several passages in a row, one comes in seconds, and its
  tap already stops keeping it once kept (decision 166).

Considered: a truly blocking screen with no Hide, which traps the person through a
long download on a weak connection, and a book that can never finish offline; and
clearer lines with no sheet, which leaves the end of a download as easy to miss as
before.

This amends docs/decisions/2026-11-20-a-book-has-its-own-download-button.md (as amended
2026-11-25: the size sheet is now followed by the download sheet, and offline the
button says where the files would come from) and
docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md (the save is the
book's download button and its sheet, and counts library files). What was built is
docs/book-download-plan.md, section 9.

Reverse if: people open the sheet and wait on it where they used to go on working (the
sheet then opens only for a teammate's phone), or "Get when possible" reads as a
promise that the book will arrive by a certain time.

Amended (2026-12-09, Carl Sauder): an outline section's round mark takes a book's flow, where it had stayed one tap that downloaded at once. Carl found a language of his own outline (My Book In French) whose sections had none of what a book's Offline storage card offers: the size sheet first, with the videos row, the sheet that follows the download, "Get when possible" offline, and a teammate's phone in range. One hook now holds the flow for the book's card and the section's mark (`useGroupDownload`, `sync/offline.tsx`); the mark stays one mark, which leads as the card does (`sectionTapOf`): a download under way opens its sheet, then a teammate's phone, then the download, and letting the passages go only once every one is kept. A section looks for its videos from its first tap, since a map holds many sections. The outline's map shows a save from a teammate's phone once, over all its sections (docs/book-download-plan.md, section 9).

Amended (2026-12-11, Carl Sauder): a download from a teammate's phone will open the size sheet first too, with what that phone holds of each type of reference material, where it now opens the download's screen at once (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md). No data is spent, but the phone's room is, and the person chooses what to take. Until phase 5 of docs/offline-content-plan.md is built the code stands as above.

Amended (2026-12-16, Carl Sauder): the sheet that follows a download counts the rows the sheet that asked showed, the team's recordings and each type of the list, in place of its own three parts ("Recordings", "Study pictures and audio", "Reference audio"), and counts Bible text, which it did not count before. Carl asked whether the two sheets divided a download the same way. They did not. The choice and its reasons are docs/decisions/2026-12-16-a-downloads-sheet-counts-by-the-lists-types.md.

# An organization brings in its own Bible from USFM files, read with Aquilla's marker list

Date: 2026-12-30 · By: Caleb Koster · Status: accepted

Reason: an organization that made its own translation could not put it in
LangQuest. Only LangQuest's importers made a Bible (eBible, Aquifer, a Digital
Bible Library key). Caleb asked to build the upload on the code that Aquilla,
Frontier R&D's translation app, uses: "They spent quite a bit of time refining it
since usfm is a notoriously messy protocol." Chosen (`docs/own-content.md`, A
Bible):

- **Aquilla's knowledge, our reader.** We copied its list of markers and its check
  of a file's structure (MIT, with its notice). We did not copy its conversion:
  it makes a page to edit, with headings and references among the verses, and the
  app needs the words of each verse and nothing else. Measured on the 1,222 Bibles
  of eBible, 13.1 million verses: our new reader loses no verse that the reader of
  the eBible import finds, and finds 1,152 more in 23 Bibles, where a verse starts
  right after a heading.
- **It is another kind of file on the page an organization already has**
  (`2026-12-28-an-organization-brings-in-its-own-content.md`): the same preview,
  count, rules and publishing, in the browser, by the same people. So nobody
  approves it and nothing asks for the blue check.
- **A check says what to look at; it never refuses.** A verse left out on purpose
  and a verse lost look the same to a program. The text is corrected in the
  organization's own file, not here: with two places to correct, the next upload
  would undo one of them.
- **Its verses only.** Headings and notes stay out, as in every Bible of the app
  (`sourceBook@1`). The page says so and counts them.

The eBible import still uses its own reader. Moving it to this one would change
Bibles that teams use now, so it is a separate choice.

Rejected: USX files for now (Paratext writes USFM too); a new document for
headings and notes, which no screen would show.

Reverse if: organizations need their headings or footnotes in front of
translators, or most of what they have is USX.

Amended (2026-12-30, Caleb Koster): the eBible import uses this reader too
(`2026-12-30-ebible-bibles-are-read-as-an-organizations-own.md`).

Amended (2026-12-30, Caleb Koster): USX files are read too. Caleb asked for it with the other file types of
Aquilla. A USX file is turned into USFM, and this reader reads that, so there is one place that says what a verse
is. Compared on 43 books of 5 Bibles that another program wrote in both: all 18,810 verses are the same.

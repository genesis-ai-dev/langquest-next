# Each piece of reference material shows one licence name and one short credit

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: LAN-2 asks for the licence of each source in the app. A look at
production on 2026-12-15 found 11 gaps: no licence in any list; no
licence name for sets of notes, pictures and words; Bible Brain notices
of up to 3,000 letters, the text's repeated in the audio's; eBible
notices that say "All rights reserved" beside an open licence, or
"Public domain. Public domain."; one licence written five ways ("CC0",
"CC0 1.0 (Public Domain)", "CC0-1.0", "CC BY-SA 4"); no plain words for
what a licence lets a team do; an empty text owner ("Text: "); no
licence for each UBS picture; the review screen showing the text's owner
only; the Record screen's credit under the last verse; and an adapted
guide's licence said twice, with an organization named by an e-mail
address. Caleb saw before and after pictures of each and chose to fix all
11, with two changes: a list shows the licence's name alone ("CC BY-SA
4.0", not "CC BY-SA 4.0 · share and change, same terms") and a tap shows
the details; and the Record screen gets a small © beside the Bible's
name that shows the details, not a line that takes room. What was chosen:

- **Read, not rewritten.** A publisher's notice stays as it came in.
  Core's `sourceCredit.ts` reads any notice and gives the owners in a few
  words ("© 1996 Wycliffe Bible Translators, Inc."), the text's and the
  audio's apart only where they differ, and one licence: the one the
  document names, else the one its notices name. An open licence beside
  "All rights reserved" is the licence. Of several, the most closed one
  covers them all. A Bible read through Bible Brain whose notices give no
  open licence for its words and its recording alike is under Bible
  Brain's terms. A notice nothing can read gives no licence, never a
  guessed one. Of the 1,281 Bibles in production on 2026-12-15 every one
  got a licence this way.
- **One name for each licence.** A Creative Commons licence by its code
  with its full version ("CC BY-SA 4.0", "CC0 1.0"); public domain, all
  rights reserved and Bible Brain's terms in the reader's language.
- **Where it shows.** A list row (Reference material, New language's
  reference step) shows the name alone, and a tap opens a sheet; Add a
  Bible's row adds the name to its line, and its sheet shows the details;
  the Bible page, the Bible tab, More Bibles and the review screen show
  one short line ("abx: © 1996 Wycliffe … · CC BY-NC-ND 3.0 ·
  ebible.org/abx"); the Record screen adds a © beside the Bible's name;
  a set of notes, pictures, words, a dictionary or a guide shows its
  owners, then its licence's name, which opens the details in place. The
  details are the licence's name, a few words and one to three plain
  sentences on what the team may do, a link to the licence (or Bible
  Brain's terms), the owners, where it came from, and the full notice.
- **Each UBS picture's own credit.** UBS publishes each picture's credit
  and licence in `ubs-release.xml` (github.com/ubsicap/ubs-open-license);
  the `aquifer-ubs` importer reads it and puts it on each picture's row
  (`pictureCredit`, an optional field of a `helpBook@1` row). A picture
  the list does not name, or names with no licence, is under the set's.
  Sets imported before have none until the importer runs again.
- **No e-mail address as a name.** A guide adapted by an organization
  named by an e-mail address credits the part before "@".
- **At the source too.** The eBible importer names "CC BY-SA 4" as
  "CC BY-SA 4.0" and says "Public domain" once from its next run.

Reverse if: a publisher asks for its notice in full where the short line
shows, or a licence the reader does not name comes in often enough to need
its own words.

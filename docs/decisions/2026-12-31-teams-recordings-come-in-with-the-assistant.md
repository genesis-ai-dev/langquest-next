# Teams' own recordings come in by rules that an admin and the assistant make together

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: teams have recordings from before LangQuest and want them at their
passages. LangQuest v2 took them with a spreadsheet that said where each file
goes. That caused many problems: a language, its passages, verses, versions and
parts do not fit in the rows of a simple table. Caleb asked for another way: the
person gives all the files and says in their own words what they are, the
assistant looks through them and proposes how they match, the person tries a part
of it, and the two go on until it is right. Then a program does all of it.
Chosen (`docs/own-content.md`, Recordings):

- **Rules, not a table.** The match is kept as rules (`ContentRules.recordings`): what a
  folder or a pattern of names means. Our code reads names by itself first, so a
  folder with clear names needs no assistant. The assistant changes the rules, our
  code runs them and counts, and next month's folder goes the same way.
- **The demo is the passage.** The admin hears each passage from the computer, with its
  versions and verses, before anything is sent. What cannot be known from names is
  shown first: two files with the same verses, and verses in no file.
- **They become a team's recordings.** The events are the recorder's own, so checks,
  playback, offline use and reports need nothing new. No event's shape changes.
  The id of the recording says that it was brought in, for partners who pay by
  the chapter.
- **One file is in one passage.** We refuse a file with several passages and say to cut it.
  A cut at a wrong place would lose words, and nobody would see it in the text.
- **The browser changes the format.** Phones play AAC in M4A, and most archives are MP3 or
  WAV. Mediabunny (MPL-2.0) and its encoder (FFmpeg, LGPL, in WebAssembly) run in the
  page, as files beside the app that load with the first sound file. So the
  Worker and the server do no work for it, and an iPhone gets no format it cannot
  play.
- **What is there stays.** A passage with a published recording is left out unless the
  admin asks for the files as its newest version.

Rejected: a spreadsheet of files and places, as v2 had; the assistant hearing the
recordings to find the passage, which it cannot do in most of these languages and
which would send voices to an outside service; making the format on our server.

Reverse if: most archives have files with several passages, or names from which
neither our code nor the assistant finds the passage.

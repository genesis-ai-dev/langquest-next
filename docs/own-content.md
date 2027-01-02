# An organization's own content

Kind: reference

An organization brings in the Bible, guides, notes, pictures, recordings and
key words it already has, by itself: Reference material → Bring in our own
content (`own_content`). It is for the web on a computer; the phone app shows
the row, and the page there says to use a computer
(`docs/decisions/2026-12-28-an-organization-brings-in-its-own-content.md`).

## What happens

1. **Files.** USFM and USX (a Bible, or a whole Paratext project), Word (`.docx`), PDF, Excel (`.xlsx`), CSV and TSV,
   dictionaries (LIFT, from FLEx) and word lists (TBX), HTML, Markdown,
   plain text and JSON, pictures, recordings and videos, one by one, as a
   folder or in a ZIP, 50 MB each. The old `.doc` and `.xls` and a scanned PDF
   are not read, and the page says what to upload instead.
2. **Reading**, in the browser (`packages/own-content`): each file becomes
   parts, a paragraph, a table's row, a picture. No file leaves the computer.
3. **Rules** (`contentRules@1`): where a guide's steps start, what a style or a
   first word ("Question:") shows as, what a table's rows are and which column
   holds what, and what the admin placed or left out by hand. They are read
   off the files the first time, and changed beside the preview.
4. **Preview.** The file beside what the app shows of it, drawn with the study
   reader's own parts, with the same number on the same part. "Try as a
   translator" shows the app's side alone.
5. **Is all our content in the app?** Every part of every file is in the app,
   changed to fit (a table becomes a list), not included, or left out by the
   admin. The count looks for the words in the documents that were made
   (`count.ts`), so it does not depend on what made them. Each color lists its
   parts, why, and what to do.
6. **Publish.** The files the content names go to the organization's guide
   files, the documents to its library in batches
   (`library_put_documents`), then one version of each item is published as
   the organization's own events. It can be offered to all its languages and
   shared at once. Running it again after a failure sends only what is
   missing.

The rules are kept (`content_rules`, one row for each upload an organization
repeats), with the ids of the items they made. The next upload with the same
rules needs no choices, publishes new versions of the same items, and by
default keeps what this upload does not have.

"Save the rules as a file" keeps the rules on the computer; given with the
files another time, that file is used in place of rules read off them.

## A Bible

A USFM file is a book of a Bible, whatever its name ends with: the reader knows
it by its first line (`\id LUK`). A USX file, the same book in XML, is turned into
USFM first (`usfm/usx.ts`), so both give the same Bible. All the books of an upload become one Bible,
which is the organization's own, as one from eBible is LangQuest's
(`docs/decisions/2026-12-30-an-organization-brings-in-its-own-bible.md`).

- **Reading** (`packages/own-content/src/usfm`). What a marker is comes from the
  list in Aquilla, Frontier R&D's translation app (MIT, `LICENSE-aquilla.txt`).
  Every run of words goes to one place: a verse, or beside it (a heading, an
  introduction, a footnote, a cross reference, a caption), or in no verse. So
  each word of the file can be counted.
- **What the app shows** is the words of the verses. A Bible in the app has no
  place for headings and notes, so they are gray on "Is all our content in the
  app?", with that reason. Scripture that stands in no verse is red.
- **Check** (`check.ts`): chapters and verses that are there twice, missing, out
  of order, empty or without a number; markers that are unknown, or have no end
  or no start; letters lost in a wrong encoding. It is Aquilla's check of a
  file's structure, with three more. It is a list to look at and stops nothing:
  a translation may leave a verse out on purpose, and a correction is made in
  the organization's own file.
- **Verse numbers.** A Bible names its numbering (`library/versifications`), so
  that the same verse of each Bible stands beside it. It is the one in the
  Paratext project's settings when the verses fit it, else the one the text fits
  (`numbering.ts`, as for the library's Bibles). When none fits, the page asks.
- **Paratext.** The settings give the Bible's name, short name and copyright line,
  and `BookNames.xml` the books' names. What Paratext keeps for itself beside the
  books is no content and is not counted as missing.
- **Again.** New files with the same rules publish a new version of the same
  Bible, and by default keep the books this upload does not have.

## A PDF

A PDF holds letters at places on a page, not paragraphs. `packages/own-content/src/pdf`
finds the paragraphs again and gives the same parts as the Word file that the PDF was made from
(`docs/decisions/2026-12-30-pdf-files-and-dictionaries-are-read.md`).

- **Reading.** pdf.js (`pdfjs-dist`) opens the file in a worker of its own
  (`apps/mobile/src/ownContent/pdfReader.ts`). It loads when the first PDF is read, from
  `/pdfjs/`, and is not in the app's JavaScript. How paragraphs are found comes from Aquilla
  (`text.ts`, `blocks.ts`): by the tags that Word and browsers write down, or by gaps, indents and sizes.
- **What comes through:** headings, bold words, lists with their numbers, tables a row at a time,
  footnotes after their paragraph, and pictures where they stand. The words at the top and foot of each
  page are gray in the count, as in a Word file.
- **What does not:** links' addresses, and drawings made of lines and shapes. The count cannot see a drawing,
  so it does not name it. Pictures smaller than 16 points are ornaments.
- **Refused, with the reason:** a scan (its pages are pictures of words), a file with a password, and a file
  that takes longer than its time (20 seconds, and 1 second more for each page, 5 minutes at most). When only
  the pictures of a page cannot be read, the page is red in the count and its words are kept.

## A dictionary or a word list

A LIFT file (FLEx: File → Export → LIFT) or a TBX file is read as a table with a row for each meaning
(`readLexicon.ts`). It has columns for each language, and says itself which of them make key words, so nothing
has to be chosen. The language at the top of the page decides what they are:

- The dictionary's own language: its words, with their meanings and other forms.
- A language that the dictionary explains its words in: the meanings in that language, with the words of the
  dictionary beside them. Rows with the same meaning become one key word. Rows with no meaning in that
  language are not included, and the count says so.

## Recordings

"Recordings our teams made before" takes a folder of sound files to the passages
of the organization's languages
(`docs/decisions/2026-12-31-teams-recordings-come-in-with-the-assistant.md`). It is a
path of its own (`RecordingsPage.tsx`), since a recording is a team's work and
goes to the language, not to the library.

1. **Files.** MP3, WAV, M4A, AAC, OGG, OPUS (WhatsApp) and FLAC. The admin
   may say that all are in one language, and may add a text file or table that
   explains the names, and tell the assistant about them in words.
2. **Where each goes** (`packages/own-content/src/recordings`). `readName` finds the
   passage, verses, version and part in a name and its folders ("Luke 8_4-15 take
   2.mp3", "LUK/08/v04a.wav"), with the languages' own book names. `planRecordings`
   puts each file in the smallest passage that holds its verses. Files with
   different verses are the parts of one version. A file that has more than one
   passage is refused: we do not cut sound. Every file that has no place says why.
   The languages' passages are read from the server into memory
   (`recordingLanguages.ts`), apart from the app's own store, where the same
   language may be open.
3. **The rules** (`ContentRules.recordings`) hold what a pattern of names or a
   folder means, what a word stands for, and the files that the admin placed by
   hand. The assistant answers with changes to them, as it does for content; it
   reads names and text files and does not hear. The next upload with the same
   rules needs no choices.
4. **The demo.** A passage with its versions and parts, as its team will see it,
   played from the computer. "Look at these first" has the passages where two
   files have the same verses, or verses are missing. Nothing is sent before
   "Publish".
5. **Publish**, for the languages the admin chooses. Mediabunny makes each file into
   what phones play in the browser (AAC in M4A, one channel, 128 kb/s at most); an
   M4A of a phone stays as it is. When all files of a passage are on the server,
   its events go: `RecordingAdded`, `CardVerseSet`, `TakeComposed` and `TakeSubmitted`,
   as the recorder writes them, by the admin. Its checks then start as for any version.
   All ids come from the files, so the same upload again adds nothing twice.

- A passage that has a published recording is left out, until the admin asks to
  add the files as its newest version.
- The admin needs the right to translate in each language.
- A recording cannot be deleted once it is published (invariant: events stay), and the
  page says so before "Publish".
- `RecordingAdded`'s id starts with `upload:` (`BROUGHT_IN`), so the API tells partners
  which audio was uploaded (`docs/agent-api.md`, `origin`).

## Files in the wrong upload

"Upload files" and "Recordings our teams made before" read different things, and a
folder often has both. Each says what the other one is for
(`packages/own-content/src/otherUpload.ts`, `MoveFiles.tsx`), with one button that moves
those files there:

- Among the recordings: a Bible (USFM, USX, a Paratext project), a document or a PDF, a table, a
  dictionary, a picture, a video. A document or table that names one of the recordings stays: it is
  there to say what the names mean.
- Among the content: a sound file that no guide and no key word has.

What waits in the first upload stays as it was, with its choices: Back goes there, and so does "Go
on with your other files" when the second one is published. This needs no assistant. When there is
one, it can name more files (`other_upload`), and the same button moves them.

## From a website, app or API

An admin whose content is not in files gives its address
(`docs/decisions/2026-12-28-an-organization-gives-the-address-of-its-content.md`).

1. **Look.** `look` (`packages/own-content/src/online.ts`) finds what is there: a
   JSON list, an answer that names its lists, an OpenAPI description, WordPress,
   a website's sitemap or links, or files. When it finds nothing, the admin can
   ask the LangQuest team, and the address goes with the request.
2. **Key.** When the site asks for one, the admin enters it, or sends the message
   that the app writes. Its link (`/content-key/…`,
   `apps/web/worker/contentKeyPage.ts`) works once, for 7 days, and needs no
   account. The Worker tries the common ways to send a key and keeps the one that
   works. "The key for … is here" then shows under the bell (`content_key`).
3. **Choose.** Each list with its count. `gather` reads the chosen ones whole, as
   files with paths that stay the same, so the saved rules fit the next time.
   From here it is the same as for files.
4. **Look each day**, when the admin turns that on. A cron part of the Worker
   (`lookAtSources`) compares a fingerprint of the lists; new content puts a row
   under the bell (`content_new`). Nothing is published by itself.

A browser may not read another site, so the app asks its Worker for one address
at a time (`/api/orgs/:org/content-sources/:id/get`,
`apps/web/worker/contentSources.ts`). The Worker reads public websites only, 50 MB
and 30 seconds an answer, and looks at each redirect again. The key is in Vault
(`content_sources`, migration `20261229030000`). It goes to the origin of the
address that it was given for, and nothing gives it back.

At most 20,000 records and 3,000 web pages are read from one list. A page's menus and
footers are left out.

## Ask the LangQuest team

An admin can send the files to LangQuest in place of doing it, at the start or
from "Is all our content in the app?"
(`docs/decisions/2026-12-28-an-organization-asks-langquest-to-bring-its-content-in.md`).

1. **Send.** Each file goes to the app's Worker (`PUT
   /api/orgs/:org/content-requests/:id/files/:sha256`,
   `apps/web/worker/contentRequests.ts`), then the request
   (`content_request_send`). One that was lost on the way is sent alone the next
   time.
2. **Follow.** The request shows the day LangQuest answers (2 working days),
   then the day the content is ready to check, five steps, and messages both
   ways; a question can have answers to tap. An answer puts a row under the
   bell of the person who asked (`content_request`), and sends an email if they
   chose that (`contentEmails.ts`, words in `server/contentRequestWords.ts`).
3. **Make.** Staff work on the ops dashboard, Support → Content requests
   (`docs/admin.md`): they download the files as a ZIP, open it on this page in
   an organization of their own, correct the preview, save the rules as a file
   and choose it there. The ZIP's name (`content-<id>.zip`) tells the page to
   keep the paths that the organization gave, so the rules fit its files.
4. **Check and publish.** "See the preview" gets the organization's own files
   back, runs LangQuest's rules on them, and goes on as above. Publishing ends
   the request.

A request takes 3,000 files and 2 GB; an organization has at most 5 open and
6 GB kept. The files are deleted 30 days after the request ends, and 2 days
after an upload whose request was never sent.

## The assistant

It is on the page only while LangQuest has set its key
(`docs/decisions/2026-12-28-an-assistant-writes-the-rules-within-a-daily-limit.md`).
It writes the rules; it never makes, sees whole or changes content.

1. **The first try.** `guessRules` reads rules off the files, as without it. With
   "The assistant helps with the first try" on, the assistant then answers with
   better ones. They are kept only when no less of the content is in the app by
   them. Saved rules win, and then it is not asked.
2. **The chat** beside the preview (`AssistantPanel.tsx`, `useAssistant.ts`). The
   admin writes what to change. Under each change the page shows our own count
   before and after it, and "Undo this change". "By hand" shows the choices as
   without an assistant.

**What it knows.** In both of its jobs the model gets `ABOUT_LANGQUEST`
(`packages/own-content/src/about.ts`): every idea of the data model with what an upload can and
cannot make of it, every kind of file with what it becomes, and all four ways to bring something in
(`docs/decisions/2026-12-31-the-assistant-knows-the-whole-data-model.md`). It is held to the app:

- Each part of `OrgState` and `LanguageState`, each library document format and each kind of file has
  an entry there by type, so `npm run typecheck` fails when one is added and nobody says there what
  it is.
- The endings of files come from the reader's own list.
- What the words of an idea say is not checked by a machine. Change them when what it means changes.

It also gets the organization's library as it is now (`whatOrgHas`: names, kinds, versions; never a
person), and, for recordings, the languages, their passages and how many have a recording.

How an answer is made:

- The browser writes an `outline` (`packages/own-content/src/assistant.ts`): the
  rules, what they made, what is not in the app and why, and samples of each kind
  of file, 45,000 characters at most. It goes to
  `POST /api/orgs/:org/content-assistant` with the last 12 messages.
- The Worker takes out email addresses, and phone numbers with a country or area code (`withoutContacts`):
  the model is Claude, which gets no personal data (`docs/decisions/2026-12-31-claude-gets-no-personal-data.md`). A
  name in a file stays, and so does a bare row of digits, which looks the same as the name of a file.
- The Worker (`apps/web/worker/contentAssistant.ts`; the words and the shape are in
  `contentAssistantPrompt.ts` and `recordingsAssistantPrompt.ts`) asks the model on OpenRouter and checks the rules
  (`rulesError`). Wrong ones go back to the model once.
- The browser puts the change into the rules (`withChange`), and makes and counts
  the content again.

**The limit.** Each organization has an amount for each day (UTC):
`content_assistant_limits`, 5 dollars at first. The page shows today's use as a
share, amber from 80%, and at 100% when the assistant starts again. Everything
else goes on. Staff see and set it on the ops dashboard, Support → Assistant use
today. `content_assistant_runs` keeps what each answer cost, and nothing that
anybody said.

**To turn it on**, a person with the production key file:

1. Makes a key at openrouter.ai → Keys, with a credit limit, and adds credit.
2. Runs `npm run env:update -- production OPENROUTER_API_KEY`.
3. Runs `npm run secrets -- production`.

The assistant shows at the next opening of the page. To turn it off, take the
key off the Worker. `ASSISTANT_MODEL` (default in `contentAssistant.ts`) and
`OPENROUTER_URL` are plain settings of the Worker, for another model or another
service that answers in the same form.

## What each thing becomes

| In the files | In the app |
| --- | --- |
| A USFM or USX file | A book of the organization's Bible (`sourceBook@1`, all in one `source@1`) |
| A document (Word, PDF, HTML) about a passage | A study guide (`study@2`) in a set of guides (`collection@1`) |
| A table with a passage and a note or question | Notes or questions (`helps@1`, one `helpBook@1` a book) |
| A table with a word and its meaning, a dictionary (LIFT) or a word list (TBX) | Key words (`material@1`, kind `key_terms`) |
| A team's own recordings, given as such | The versions of their passages |
| A picture, recording or video named in a file, or named for its passage and step | On that step, or on that key word |

## Who may

Someone with Manage Reference for the whole organization
(`_may_import`, as for a publisher's import). LangQuest does not judge what an
organization brings in or who owns it; other organizations see whether it has
the blue check.

What the rules say is the organization's work, so the read-only logins that
Claude and the dashboard use cannot read their names, contents or items; they
read how many there are and the last count. The same holds for a request's words,
messages, file names and rules, which only staff see, on the dashboard. A
source's address and lists cannot be read there either.

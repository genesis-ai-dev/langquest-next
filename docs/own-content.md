# An organization's own content

Kind: reference

An organization brings in the guides, notes, pictures, recordings and key
words it already has, by itself: Reference material → Bring in our own
content (`own_content`). It is for the web on a computer; the phone app shows
the row, and the page there says to use a computer
(`docs/decisions/2026-12-28-an-organization-brings-in-its-own-content.md`).

## What happens

1. **Files.** Word (`.docx`), Excel (`.xlsx`), CSV and TSV, HTML, Markdown,
   plain text and JSON, pictures, recordings and videos, one by one, as a
   folder or in a ZIP, 50 MB each. PDF and the old `.doc` and `.xls` are not
   read, and the page says what to upload instead.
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

## What each thing becomes

| In the files | In the app |
| --- | --- |
| A document about a passage | A study guide (`study@2`) in a set of guides (`collection@1`) |
| A table with a passage and a note or question | Notes or questions (`helps@1`, one `helpBook@1` a book) |
| A table with a word and its meaning | Key words (`material@1`, kind `key_terms`) |
| A picture, recording or video named in a file, or named for its passage and step | On that step, or on that key word |

## Who may

Someone with Manage Reference for the whole organization
(`_may_import`, as for a publisher's import). LangQuest does not judge what an
organization brings in or who owns it; other organizations see whether it has
the blue check.

What the rules say is the organization's work, so the read-only logins that
Claude and the dashboard use cannot read their names, contents or items; they
read how many there are and the last count.

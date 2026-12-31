# The API takes pictures, videos, audio and whole sets of documents

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: a token could add reference material, but only as text, one document
at a time and 60 an hour
(docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md). An organization
with its own guides could not bring them in: the English FIA guides alone are
1,523 documents and thousands of recordings and pictures. Caleb asked for the
API to accept images and videos, and more documents, "like any api like this
should". People may generally import what they like: LangQuest does not judge
who owns it, and the blue check only says that an organization is who it says
it is. Chosen (`docs/agent-api.md`, Files and whole sets):

- **A file is sent on its own, named by its SHA-256**
  (`PUT /files/{sha256}.{ext}`, `apps/web/worker/agent/files.ts`), and a
  document names it by that hash, as the guide editor's files are (69). The
  caller works the hash out, so the bytes stream to R2, which refuses any that
  do not match. A route that took a file with no name would have to hold up to
  50 MB in the Worker's memory to hash it. Who may add one is `blob_access`,
  as in the app; the token needs `manage:reference` and every language.
- **Documents can be stored without an item of their own**
  (`POST /library/documents`, 200 at a time, all or none), because a set names
  its guides by hash and they must be held first. They write no event and
  show nowhere until an item names them.
- **5,000 documents and 5,000 files an hour for one token**, so a set for the
  whole Bible takes an hour or two. The limits only stop a program that has
  gone wrong.
- **A follower opens the files its publisher stored.** The Worker looked for a
  followed guide's file only under the reader's own organization and under
  LangQuest (2026-12-02-langquest-keeps-the-files-its-fia-guides-name), so
  pictures of any other publisher never came. `library_files` keeps which
  organization stored each guide file, written with `record_blob`, and
  `library_file_home` answers with one the reader may read already. An index
  on the events' hashes would have said the same, but over every event.

Not built: PDF and Word files, which no page of the app shows; files sent by
an AI agent's tool (MCP carries text, so an agent uses the HTTP route).

Reverse if: files or documents nobody names grow enough to cost something, in
which case they get an end date; or one organization's uploads slow the
others.

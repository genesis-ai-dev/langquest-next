# An organization brings in its own content, by rules that our code runs

Date: 2026-12-28 · By: Caleb Koster · Status: accepted

Reason: an organization with its own guides, notes and pictures could bring
them in only through a program of its own (the API) or an importer that
LangQuest wrote for it (`docs/publisher-imports.md`). Caleb: "Individual
organizations should really be empowered to make these importing adapters on
their own", and an admin should see what the content looks like in the app, try
it and correct it before it is published. Chosen (`docs/own-content.md`):

- **Rules, not an import by hand or by an assistant.** What maps an
  organization's files to our documents is a small saved document
  (`contentRules@1`), and our code runs it. The same files and rules always
  give the same content, so new files need no choices, and an assistant, when
  there is one, only writes the rules: "The agent is not supposed to be doing
  the importing work."
- **A program counts, and the admin sees all of it.** Every part of the files
  is shown as in the app, changed to fit, not included or left out, with the
  reason. The count searches the documents that were made for the words of the
  files, so it also finds a fault of ours.
- **Everything runs in the browser until the admin publishes**
  (`packages/own-content`). Files that an organization only wants to look at
  are never sent, and a large folder costs the server nothing. A Worker would
  have needed a store for the originals and a job to read them.
- **Only on a computer.** The files are there, and the file and the app side
  by side need the room. The phone app says so, and carries none of the code
  or its words.
- **Its rules stay on the server, not in events.** They are how content is
  made, not content, and no phone needs them. The published items are the
  organization's ordinary library events.
- **Nobody approves it.** People may bring in what they like; the blue check
  only says that an organization is who it says it is.

Not built yet: asking the LangQuest team to do it, content read from a website
or an organization's own API, and the assistant (hidden until its key is set,
with a daily limit for each organization).

Rejected: PDF files, whose text has no order that a program can trust; tables
inside a guide, which the reader cannot show (they become lists).

Amended (2026-12-28, Caleb Koster): asking the LangQuest team is built
(`2026-12-28-an-organization-asks-langquest-to-bring-its-content-in.md`).

Reverse if: organizations' files are so different that few get a useful first
preview without help.

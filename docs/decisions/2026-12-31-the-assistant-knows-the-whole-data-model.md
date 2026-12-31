# The assistant knows the whole data model and every import tool, and the compiler holds it to that

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: the assistant of the recordings knew languages, passages, versions and parts, and nothing
else. A person can add a PDF or a USFM Bible to the recordings by accident, and it did not know
that LangQuest reads them somewhere else. Caleb asked that it is completely aware of the app's
current data model and of the import tools.

Chosen (`docs/own-content.md`, The assistant; Files in the wrong upload):

- **One description for both jobs** (`packages/own-content/src/about.ts`), in words, an idea at a time:
  what it is, and what an upload can and cannot make of it. The model does not get types or events:
  it answers with rules, and those would only cost tokens.
- **"Current" is held by types.** Every part of an organization's state, a language's state, the
  library's documents and the kinds of file must name its idea there, or the code does not compile.
  A list kept by hand would be out of date with the first new feature.
- **What the organization has** goes with each question: its library now, and for recordings its
  languages and passages. Names of people never go.
- **Code finds files in the wrong upload, not only the assistant.** The page says what they are and has
  one button that moves them, also while there is no assistant. The other upload waits as it was.
- **The admin moves them.** The assistant names files and cannot move them itself, as it cannot publish.

Rejected: sending the docs or the source code with each question (large, and most of it is about
how, not what); one upload for everything, whose preview would have to show passages with recordings
and library items at once; moving files with no button, since a table can be there to explain names.

Reverse if: people still give files to the wrong upload often. Then one upload that sorts all files
itself is better.

# PDF files, FLEx dictionaries and TBX word lists are read as an organization's content

Date: 2026-12-30 · By: Caleb Koster · Status: accepted

Reason: what an organization has is often only a PDF, or a dictionary its
linguists made in FLEx. The page refused both. Aquilla, Frontier R&D's
translation app, reads them, and people who bring files there may want to bring
the same ones here, so Caleb asked for these too. Chosen (`docs/own-content.md`,
A PDF, and A dictionary or a word list):

- **A PDF gives the same parts as its Word file.** Nothing after the reader
  knows that a guide came as a PDF: the same rules, count and step ids. We took
  Aquilla's way to find paragraphs (MIT, with its notice) and changed what it
  leaves out: we keep words that the file's tags forget, table rows, pictures
  and the words at the edges, since the page promises to say what is not in the
  app. Read on a real book of 319 pages (75,900 words): only its running headers
  are left out of the text, and they are counted once.
- **pdf.js opens the file, in the browser.** So no file leaves the computer
  before it is published. It is 1.9 MB, so it is served as a file beside the app
  and loads when the first PDF is read. A PDF can be made to run forever: the
  worker has a time for the file and for each page, and is ended after it.
- **A scan is refused, not guessed.** Finding the words in a picture makes
  mistakes that nobody sees in a language few people read.
- **A dictionary says itself what its columns are.** One file has meanings in
  several languages. The language that the admin chose decides which words the
  key words are, with no rule to make. The rules (`contentRules@1`) do not
  change.

Rejected: reading files on our server, which would hold organizations' files
before they choose to publish; the assistant as a reader of PDF files, which
costs money for each page and may change words.

Reverse if: most PDF files that organizations bring are scans, or are laid out so
that the paragraphs come out wrong.

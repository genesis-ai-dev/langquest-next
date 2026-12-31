# Claude gets no personal data: a word a person wrote reaches it only when it is a word we know

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: Claude's research found two places where the privacy policy said more than was true. A developer's Claude
session could read the name of anyone who sent feedback (LAN-663), and an email to us reached Claude with the names
and most local phone numbers in its text (LAN-659). Each had a fix that closed one gap and told people about the
rest. Asked about them, Caleb Koster answered (2026-12-31): "yes, make it so that claude cannot names, emails, phone
numbers, or any other PII (so that the privacy policy is telling the truth)." So the policy does not change to fit
the code; the code changes to fit the policy, at every door at once.

Chosen (`docs/production-reads.md`, "No personal data"):

- **By what we know, not by what we look for.** The filters before this one looked for names, addresses and numbers
  in what a person wrote. No list has every name, so some always stayed. `masked.words_out` turns it around: a word
  stays only when it is on our list of ordinary words, and every other word becomes [hidden]. A new name, a local
  number and a script nobody thought of are hidden because nobody knows them. The list is made from our own texts and
  by hand (`scripts/known-words.mjs`), never from a person's words or outside data.
- **Closed in the database, for both logins.** The columns that hold a name, an address, a number, a picture, a voice
  or typed words are closed to claude_reader and agent_reader, and so is each function that would answer one. The
  views of `masked` hold what is left. An instruction to Claude is not what holds this
  ([2026-11-21-claude-reads-production-through-a-gate](./2026-11-21-claude-reads-production-through-a-gate.md)).
- **One filter for every door**: the watch, Turn into an issue, the two logins, the issues that the jobs read, the
  comments on our videos, an admin's question about a card. The logs and the stores' reviews lose names, addresses
  and typed words in the admin Worker.
- **No pictures and no voice notes.** The watch no longer hands Claude a screenshot or a picture (decisions.md 202,
  amended 2026-11-04, had added them). A picture of the app shows other people's names and work, and no filter reads a
  picture. Claude learns only that there is one, and says so in the issue.
- **What the team wrote is filtered less.** An issue, an instruction, a question in the chat of the dashboard's map
  and an organization's name lose addresses, phone numbers and the names of everyone with an account (`masked.names_out`), and keep the rest. The strict filter
  would hide the names of files, tables and products that the work is about.
- **The assistant for an organization's own content is Claude too** and must see how the files are made. Our server
  takes out email addresses, and phone numbers with a country or area code. A name in a file or in the administrator's
  words stays, and the policy tells them so.
- **Staff see everything as before** on the ops dashboard, and no row changes: the filter runs when Claude reads.

What it costs: Claude reads a report with holes in it. A word spelled wrong or of a language we have no words for is
hidden like a name, and Thai, Burmese and Chinese texts are hidden almost whole. It judges more from the phone's
records, and says when a person must read the original. Without the pictures some reports take longer to understand.

What it does not close is in `docs/production-reads.md`, "What they cannot do": above all, a name that is written
just like an ordinary word. The policy says that too.

Not chosen: the two smaller fixes with a policy that lists what can stay, because Caleb asked for the opposite; an AI
that takes the names out, because then an AI gets them first, and it misses some; and to give Claude no words at all,
because a person's few words often are the only sign of what went wrong.

Reverse if: many issues wait for a developer only because the words Claude needed were hidden. First add words to the
list; the choice of what Claude may read comes back to Caleb with the policy's words.

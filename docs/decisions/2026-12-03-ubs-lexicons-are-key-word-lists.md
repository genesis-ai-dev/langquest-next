# The UBS lexicons of animals, plants and human-made things are key-word lists, one a lexicon a language, built from Bible Aquifer's copies

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb's plan of 2026-12-02 (decision
2026-12-02-notes-on-verses-are-a-set-of-books) brings the United Bible
Societies' images and its fauna, flora and realia lexicons in third,
through LangQuest's own organization. Bible Aquifer publishes the three
lexicons, CC BY-SA 4.0, as JSON on GitHub ("Animals in the Bible", "Plants
and Trees in the Bible", "Human-made Things in the Bible", adapted from the
UBS handbooks by Edward R. Hope, Robert Koops and Ray Pritz), in English,
Simplified Chinese and Traditional Chinese. An entry ("Cattle, cow, ox,
bull") gives the Hebrew, Aramaic and Greek words with the verses each is
in, then what the thing is and how to translate it. What was chosen:

- **Key-word lists.** Each lexicon in each language is a `material@1` of
  kind `key_terms` (decision 172): `ubs-fauna.<language>`,
  `ubs-flora.<language>`, `ubs-realia.<language>`. An entry is a word,
  found by each of its names; its first sentence after its words is the
  short meaning; the article is the meaning, each original word a line
  with its verses, and a link to another entry of the same lexicon a link
  to that word. A passage shows an entry when one of its verses is in it.
  The introduction, the index of each section and the pictures are left
  out.
- **Each lexicon a set of its own.** Each has its own pattern ("UBS
  Animals", "UBS Plants and Trees", "UBS Human-made Things"), so a team
  turns on animals without plants, and chooses the language of each as of
  any set. They are not one family with each other or with FIA. The app
  shows a list's pattern as its short name ("UBS Animals key word"), so
  the pattern is words a person reads, not a code.
- **An entry only in the deuterocanonical books is kept.** "Glue" (Sirach
  22:9) has no verse in the 66 books LangQuest numbers passages by, so it
  is linked to no verse; it is found by its name in the list.
- **A new importer, `aquifer-ubs`, LangQuest's only.** It uses decision
  174's runs: a language a part, a lexicon a step (English's human-made
  things are 6 MB of JSON in 145 files, the biggest list 1.2 MB), and what
  is new comes from Aquifer's catalog. Staff ask for its runs and the
  Worker publishes them (decision 174 as amended 2026-12-03).
- **The credit is the licence's.** Every item's `source` and description
  carry the United Bible Societies' copyright, CC BY-SA 4.0, and the book
  each lexicon was adapted from.
- UBS's pictures (`UBSImages`, CC0) come next, on the verses they show, in
  a change of their own.

Reverse if: a team needs an entry's pictures in the meaning (they are left
out until the pictures come in); Aquifer stops publishing the lexicons; or
a lexicon passes the 4 MB document limit.

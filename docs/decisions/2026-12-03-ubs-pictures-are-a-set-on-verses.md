# UBS's pictures are a set of pictures on verses, one a language, built from the English pictures read once a run

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: Caleb's plan of 2026-12-02 (decision
2026-12-02-notes-on-verses-are-a-set-of-books) brings the United Bible
Societies' images in third, with its lexicons
(decision 2026-12-03-ubs-lexicons-are-key-word-lists), through LangQuest's
own organization. Bible Aquifer publishes "UBS Images" (`UBSImages`, Public
Domain CC0 or CC BY-SA 4.0, adapted by Mission Mutual) as JSON on GitHub in
18 languages: 1,054 English pictures (animals, plants, places, things), each
an article of its own with one picture on Aquifer's server
(`cdn.aquifer.bible`, about 100 KB), its title and the verses it shows; 36,773
verses in all. Each language has the same pictures and verses with its own
titles, and the English folder's `metadata.json` gives every picture's title
in every language. What was chosen:

- **A set of pictures on verses.** `helps@1` gains the kind `pictures` and
  `helpBook@1` rows an optional `picture` (an `https` address): a row for
  each run of verses a picture shows (`"1512@10:22"`), its title the row's
  text. A set says how many pictures it has (`pictures`), since a picture on
  verses far apart has a row for each. Each language is
  `ubs-images.<language>` ("UBS Images (French)"), a set of its own (pattern
  `UBS Images`): a team turns it on and picks the language of its titles as
  of any set. English's books are 5.5 MB in all, the biggest (Isaiah) 0.4 MB.
- **What a passage shows.** "What helps here" has a Pictures card: how many
  pictures the passage has, what they show, and **See the pictures**, which
  shows each picture once, whole, over its title, verse by verse, and the
  licence at the end. Reference material lists the set with the notes, as
  Pictures.
- **The pictures load from the web when the sheet opens.** They are not
  kept for offline yet, and the card does not load them, so a passage costs
  no data until someone asks to see its pictures. Keeping them for kept
  passages, as FIA's guide pictures are (decision 61), is a change of its
  own: a kept book can need several hundred pictures (Genesis 313, about
  30 MB; Isaiah 507).
- **The English pictures are read once a run.** A run's first pictures step
  reads the English folder, a file a picture (1,055 requests), and keeps the
  English set; each language's step reads it back (`import_run_documents`,
  a new function for the Worker only) and takes the language's titles from
  the English `metadata.json` (one request). A language's own folder is not
  read: 18 languages would be 19,000 requests a run to GitHub, which limits
  requests without saying how many it allows. The few pictures a language has that English
  has not (3 of 1,057 in French) are left out.
- **Requests are counted.** A Worker may make 10,000 requests a run, so a
  schedule takes no new step once it has asked for `IMPORT_REQUESTS` (5,000)
  files.
- **The same importer.** UBS's pictures come with its lexicons, in
  `aquifer-ubs`: `request langquest aquifer-ubs all` asks for every
  language either is in.

Reverse if: Aquifer gives each language's pictures or verses that English
has not; teams ask to see pictures offline (keep them for kept passages);
or a language's set passes the 4 MB document limit.

Amended (2026-12-11, Carl Sauder): the pictures will be kept for kept passages and passed between phones, the reversal named above: LangQuest keeps a copy of each, named by hash, and they are part of Notes and dictionaries on the download sheet (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md). Until phase 7 of docs/offline-content-plan.md is built they load from the web as above.

Amended (2026-12-11, Carl Sauder): phase 7 is built. The `aquifer-ubs` importer copies each picture into LangQuest's files (`langquest/_org/<sha256>.<ext>`), 40 a step, after it reads the English pictures and before it builds a set, and each language's set names the copy beside the picture's address (a row's `pictureFile`). A phone keeps the copies of the pictures on a kept passage's chapters where its download includes the set, shows a picture from its copy, and passes it to a teammate's phone. Sets imported before this name addresses alone and load from the web until the import is run again.

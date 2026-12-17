# Dictionaries are a kind of reference material of their own, linked to key words both ways but kept apart from them

Date: 2026-12-07 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-07 to bring in the rest of Bible Aquifer:
its Bible dictionaries, its lexicons of the Greek, Hebrew and Aramaic words,
and its dictionary of videos. Three homes were weighed:

- **A key-word list** (`material@1` of kind `key_terms`, decision 172). A
  key word is a word a team says in its language and checks. Aquifer's Open
  Bible Dictionary has 6,130 articles in English (21 MB of JSON); a list is
  one document, at most 4 MB, that a phone fetches whole; and Luke
  13:10–17 alone would show 15 more key words. Most articles (Aaron, the
  Book of Joel) are not words a team must say the same way each time.
- **Notes on verses** (`helps@1`, decision 2026-12-02). A note sits on one
  run of verses; an article names many (Synagogue names 33), so it would be
  copied to each, and there is no search by word.
- **A dictionary of its own.** Chosen (Caleb, 2026-12-07: "I'm okay with it
  having a new structure").

What was chosen:

- **Three formats.** A `dictionary@1` is one dictionary in one language: its
  words (headword, other spellings, Strong's number, and the part each is
  in), its articles in parts (`dictionaryPart@1`, in the order of its
  words), and an index a book (`dictionaryBook@1`: each run of verses and the
  articles that name it). A phone reads the dictionary, then fetches only
  the index of a passage's book and the parts holding the articles there,
  or the part of a word it searched for. Its kind says what it holds:
  `articles`, `lexicon` (the original words) or `videos`.
- **The same card as notes.** A dictionary is chosen for a language as a set
  of notes is (`AOBD|dictionary`, decision 84), recommended the same way,
  and shown under "What helps here" with Show here and Hide here, plus a
  search ("Look up a word").
- **Two links with key words, nothing shared.** An article has "Add to our
  key words": the team's key word keeps the article's id, as a list's word
  does (`aobd-dict:8680`, like FIA's `fia:t104`), so the two stay one word
  while the team keeps the article's spelling. A key word has
  "Look it up": the articles spelled as the key word or one of its other
  forms, those with its Strong's number, and the article it came from.
  FIA's key words name no Greek or Hebrew word, so for them it is spelling
  only. Caleb chose this (2026-12-07: "go with your recommendation"), after
  the Paratext practice of showing a term's dictionary entries beside it.
- **A video is a file kind, not Aquifer's.** An article may carry a video
  (its address or hash, a phone copy, a still picture, its length), so the
  Video Bible Dictionary is a dictionary of kind `videos`; guides and a
  team's own helps use the same file kind. How videos download is its own
  decision.
- **Only what a passage needs comes down.** A phone keeps the dictionary
  document (its words, about 250 KB for English's 6,130 articles); a
  passage's book index and an article's part come when they are opened, as
  a set of notes' books do. The article's sheet loads in the web app only
  when it opens.
- Biblica's Key Terms (551 words) stay a key-word list: a short list of
  words to render.

Reverse if: teams want a dictionary's articles counted and checked as key
words; or a dictionary's words outgrow the 4 MB document limit (they would
then go in parts of their own, as its articles do).

Amended (2026-12-07, Caleb Koster): a step shows the dictionaries as it
shows key words. "On their screen" on each step (the recording and every
check) has a Dictionary switch, on by default except at a kind that
withholds context, as every other thing there is (decision 130). The
recording screen has a Dictionary pill after Key words, and a check's Listen
has a Dictionary section, each with the passage's articles in every
dictionary the team has and Look up a word; neither shows when the team has
no dictionary. Caleb chose this over a dictionary only as a check's help
(2026-12-07). The switch is `v1.CheckShowsSet` with `what: dictionary`: one
more value, not a new shape. Every event already written stays valid and
means what it did; a phone older than this keeps such an event out of its
fold as it does any event it cannot read, and it has no pill to hide.

Amended (2026-12-07, Caleb Koster): a team may have a dictionary in more
than one language. The members of one team can know different languages
(Caleb asked on 2026-12-07 how a single language fits "Languages I know",
where each person sees the languages they know first), and a team
that had only Chinese left a reviewer who knows only English with no
dictionary. Caleb chose tick boxes over one language: the language sheet
(`GuideLanguageSheet`) ticks a dictionary's languages, each with its
articles and what a phone downloads (`dictionary@1` `bytes`, which the
importer counts: its parts, its indexes and itself), and the button says the
total; each ticked language is recommended to the team and the others hidden
(`chooseSetLanguages`). Phones download every language ticked. The pill and
the check's section list them, the team's reference language first. Guides,
key words and notes keep one language a team (decisions 84 and 172).

Amended (2026-12-08, Caleb Koster): the lexicons of the original words come
in as dictionaries of kind `lexicon`, as Caleb accepted on 2026-12-07
("lexicons are dictionaries found by original word in each verse"): UBS's
Greek New Testament and Biblical Hebrew dictionaries (CC BY-SA 4.0, in 5 and
6 languages), Abbott-Smith's Greek lexicon and Brown-Driver-Briggs' Hebrew
and Aramaic lexicons (CC0, English), through the importer `aquifer-dict`.
Each is a set of its own (its pattern). A lexicon's articles name no verses
of their own: a passage finds its words by Aquifer's alignments of the Greek
and Hebrew texts to the lexicon, so its index is numbered as those texts are
(LangQuest's `org` versification, mapped to the passage's as any other).
Every word of a verse is there, so a passage lists a lexicon's rarest words
first (each word's count of verses, `n`), each with its first meaning (`g`,
"ξαίνω · to comb wool"); a word is found by its meaning too, as a whole
word. The word-by-word place in the verse is not kept: the list is a
passage's, as an article dictionary's is.

Amended (2026-12-08, Caleb Koster): the dictionary of videos comes in as a
dictionary of kind `videos`, as Caleb asked on 2026-12-07 ("video is a
general feature"): Bible Aquifer's Video Bible Dictionary (FIA's films, Word
Collective, CC BY-SA 4.0; 99 films, titled in 18 languages), through the
importer `aquifer-dict`. An article is its film (`video`: FIA's address, its
length, and its still picture) with no words of its own. A phone does not
keep FIA's films (26 MB a minute at 720p) but LangQuest's copies of them:
360 lines, about 3 MB a minute, with a still picture each. A Worker cannot
run ffmpeg, so a GitHub job (`video-copies`, `scripts/video-copies.ts`)
makes each copy once and keeps it in the repository's public
`video-copies` release, named by its SHA-256, with `manifest.json` naming
the copies by the film's address; the importer copies them from there into
LangQuest's files (`langquest/_org/<hash>.<ext>`, as for FIA's guide files)
before it builds a language's dictionary, a dozen films a step, and the
article names the copy (`lowHash`, `lowBytes`) and the picture (`poster`) by
hash. Phones read them as they read a guide's files: a dictionary part is
read for the files it names (migration 20261208190000). A film with no copy
yet plays from FIA's address. The phone plays a film with expo-video (a
native module, so a new store build); the browser with its own player;
guide films now play on phones too. Whether phones keep the films is the
admin's choice (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md).
Considered: phones keeping FIA's 480p files (12 MB a minute, four times
ours); copies made on the developer's Mac (a step a person must remember);
Cloudflare's media transformations (a setting outside the repository, paid
past a free amount).

Amended (2026-12-14, Caleb Koster): Biblica's Key Terms (Biblica Study Notes
Key Terms, Biblica, CC BY-SA 4.0; 551 short meanings in 12 languages, 335 in
Dutch) come in through `aquifer-dict` but as a key-word list (`material@1` of
kind `key_terms`, `bkt.<language>`, decision 172), not a dictionary, as this
decision said a small list should: each term is a word, its first sentence
the short meaning and the article its meaning, by Biblica's id. Biblica
links no verses, so a passage shows a term when a Bible the team reads says
it. A language with fewer than 50 terms (Tok Pisin 2, Simplified Chinese 1,
Aquifer's catalog on 2026-12-14) gets no list until Aquifer adds more.

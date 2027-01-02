# French "le" and "la" before a name put into a sentence become "l’" in code, not in the catalog

Date: 2026-11-18 · By: Caleb Koster · Status: accepted

Reason: Caleb asked for the ops dashboard's "tutorials failed on main" line
to be cleared. The tutorial videos' frame check held French films in three
nights' runs (49 to 51) for the button "Faire la approbation finale": French
writes "l’approbation". The French catalog says "Faire la {{check}}", and
about twenty more of its sentences put "le" or "la" before a name they are
given (a check's, a language's, a Bible's). A catalog cannot know how that
name starts, and an organization names its own checks. Decided:
`apps/mobile/src/i18n/elision.ts` is an i18next post-processor on every `t`
call. In French only, it makes "le " or "la " that stands right before a
name the call gave into "l’" when the name starts with a vowel. It leaves
the catalog's own words alone, and a name that starts with h or y (French
elides before some and not others, and the letters do not say which),
"onze" and "oui". A translator writes the whole article in the catalog.
`apps/mobile/test/i18n.test.ts` holds it. It is in every visit's first
JavaScript (about 700 bytes), so the all-chunks budget in
`apps/mobile/scripts/export-web.mjs` rose by 1 KB. Rejected: French sentences
with no article ("Faire : {{check}}"), which read like a form and not like
French; a second French key for names with a vowel, which
`i18n.test.ts` refuses (every catalog holds English's keys and no others)
and which every call would have to choose; fixing only the one button, which
leaves the same fault in the other sentences. Other app languages are not
touched: the fault was found in French only.
Reverse if: the elision changes a sentence that was right (then it acts only
on keys that ask for it), or another app language needs a rule of this kind
(then the rules move into a table for each language).

Amended (2026-12-11, Carl Sauder): the same post-processor (now `frenchNames`)
also takes the capital off the app's own words inside a French sentence. The
tutorial videos' frame check found "demandé à Vous" and "en Anglais", and Carl
asked for the French capitals to be fixed. The catalog writes "Vous" and each
language's name with a capital because they also stand alone, as a button or a
row in a list. "Vous" and "Quelqu’un" are lowered after a word in small
letters; a language's name after "en", "vers", "le" and "l’", and only a name
the app itself gives (`uiLanguage.names`, `admin.languageNames`,
`imports.languages`): a name a team typed ("Kabwa", "LSF") stays as they wrote
it. Not after "de", where the name is a team's ("l’équipe de Swahili").
Rejected: a second key for each language's name, which about 40 sentences
would each have to choose. Spanish and Portuguese write a language's name
small too, and are not touched yet.

Amended (2026-12-11, Carl Sauder): Spanish and Portuguese too. They write
"en inglés" and "em inglês" as French writes "en anglais", and Carl asked for
the same capitals to be fixed there. The small letters moved to
`apps/mobile/src/i18n/ownWords.ts`, whose table has, for each app language
that needs it, the words that come before a language's name; the
post-processor is there as `fitNames`. "l’" stays French's alone, in
`elision.ts`. Spanish "You" after a preposition is "ti", not "tú" ("se pidió
a ti", "Grabado por ti"): its in-sentence word is "ti", which every caller
asking for it puts after one, and the same table names the prepositions
after which the post-processor writes "ti" for a "Tú" given alone.

Amended (2026-12-24, LAN-623 fix by the agent team): "vers" also takes the
article. Claude's nightly look at the tutorial films found "de Kabwa vers
anglais" on the passage page, where French writes "vers l’anglais" and "vers le
français" (LAN-623). `ownWords.ts` puts "le" after "vers" before a name the app
itself gives, and the elision makes it "l’" before a vowel. A name a team typed
stays as it is ("vers Kabwa"): the code cannot know its article. The rule for
names in h stands in `elision.ts`, as their letters do not say; but the app
knows its own three, so after "vers" it writes "l’hébreu", "le haoussa" and "le
hindi". A check's name is saved in the words of its day, so
`checks/stepNames.ts` (`isReviewLabel`) still knows one saved as "… vers
Anglais" or "… vers anglais" for the app's own. A first visit's budget rose by
400 bytes. Rejected: "le {{into}}" in the catalog, which gives "vers le Kabwa".

Amended (2027-01-01, LAN-676 fix by the agent team): Amharic joins a name too.
Claude's nightly look at the tutorial films found "የየአቻ ፍተሻ ቡድን" where a
translator asks the Peer Check team. Amharic writes "የ" (of), "በ" (in), "ለ"
(for) and "ከ" (from) as one word with the name after them, and a name that
starts with its own "የ" (of) loses it there: "የአቻ ፍተሻ ቡድን", and "በሐዋርያት ሥራ"
for Acts. More than 400 sentences of the Amharic catalog put a prefix before a
name. `apps/mobile/src/i18n/genitive.ts` takes the second "የ" out, called by
the same post-processor. It acts only on the app's own names of two words or
more, and on a name that ends as a check, an approval, a team or a language
does ("የሽማግሌዎች ፍተሻ"): in a person's name ("የሺ") and in Yemen ("የመን") "የ" is a
letter of the name, and stays. `checks/stepNames.ts` (`isReviewLabel`) still
knows a check's name saved with both. Rejected: sentences with no prefix,
which lose the "of"; taking "የ" off every name, which spells a person's name
wrong.

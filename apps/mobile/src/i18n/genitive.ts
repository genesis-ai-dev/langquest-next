// Amharic writes "of" ("የ"), "in" ("በ"), "for" ("ለ") and "from" ("ከ") as one
// word with the name after them, and a name that starts with its own "of"
// loses it there: "የአቻ ፍተሻ" (Peer Check) with "የ" before it is "የአቻ ፍተሻ",
// never "የየአቻ", and "የሐዋርያት ሥራ" (Acts) with "በ" is "በሐዋርያት ሥራ". A catalog
// cannot know how the name its sentence is given starts, so this does it after
// i18next has put the name in, as elision.ts does for French
// (docs/decisions/2026-11-18-french-elides-before-a-name.md). In many names
// "የ" is a letter of the name itself ("የሺ", a person; "የመን", Yemen), so it
// acts only on the app's own names and on a check's, a team's or a language's.
// It is in every visit's first JavaScript, so it is kept small.

/** One of the prefixes as a word's first letter, right before the name. */
const PREFIX = /(^|[^\p{L}])[የበለከ]$/u;
/** A name that says it is a check, an approval, a team or a language: "የሽማግሌዎች ፍተሻ". */
const OF_SOMETHING = /^የ(?!መን ).* (ፍተሻ|ማጽደቂያ|ቡድን|ቋንቋ)(?!\p{L})/u;

/** The catalog's own words that start with "የ" and have a second word, so "የ" is "of" in them; not those that take a name. */
export function genitiveNames(words: unknown): string[] {
  if (typeof words === 'string') return /^የ\S+ \S/.test(words) && !words.includes('{{') ? [words] : [];
  return Object.values(words ?? {}).flatMap(genitiveNames);
}

/** `text` with one prefix, not two, where it meets a name it was `given` that starts with "የ". `own` gives the app's own names. */
export function joinGenitive(text: string, given: Readonly<Record<string, unknown>>, own: () => readonly string[]): string {
  let out = text;
  for (const name of Object.values(given)) {
    if (typeof name !== 'string' || !name.startsWith('የ')) continue;
    // "የሐዋርያት ሥራ 2:1" and "የሐዋርያት ሥራ እና ሮሜ" start with one of the app's too.
    if (!OF_SOMETHING.test(name) && !own().some((x) => name.startsWith(x) && !/^\p{L}/u.test(name.slice(x.length)))) continue;
    for (let at = out.indexOf(name); at >= 0; at = out.indexOf(name, at + 1)) {
      if (PREFIX.test(out.slice(0, at))) out = out.slice(0, at) + out.slice(at + 1);
    }
  }
  return out;
}

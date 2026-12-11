// Two things French does to a name put into a sentence, which a catalog
// cannot know ("Faire la {{check}}" is written before anyone knows the
// check). The app does them after i18next has put the name in
// (docs/decisions/2026-11-18-french-elides-before-a-name.md), and the
// catalog's own words stay as written:
// - "le" and "la" lose their vowel before a name that starts with one:
//   "Faire l’approbation finale", never "Faire la approbation finale".
// - The app's own words that it writes with a capital to stand alone, "Vous"
//   and a language's name, take a small letter inside the sentence:
//   "demandé à vous", "en anglais". A name a team gave stays as they wrote it.
// It is in every visit's first JavaScript, so it is kept small.
import i18next from 'i18next';

/**
 * A name that takes "l’": it starts with a vowel. Not with h or y, which do
 * not always take it, nor "onze" and "oui", said with the whole article.
 */
const VOWEL = /^(?!onz|oui)[aeiouàâäæéèêëîïôöœùûü]/i;
/** "le " or "la " as a word of its own at the end: not the end of another word ("elle "), nor after a verb ("Dites-le "). */
const ARTICLE = /(^|[\s(«“])[lL][ae] $/;

/** `text` with "le " or "la " right before each of `names` that starts with a vowel made "l’". */
export function elide(text: string, names: readonly string[]): string {
  let out = text;
  for (const name of names) {
    if (!VOWEL.test(name)) continue;
    for (let at = out.indexOf(name); at >= 0; at = out.indexOf(name, at + 1)) {
      if (ARTICLE.test(out.slice(0, at))) out = `${out.slice(0, at - 2)}’${out.slice(at)}`;
    }
  }
  return out;
}

/** What a sentence calls a language it is given: not `name`, which may be a team's own ("Renommé en {{name}}"). */
const LANGUAGE_KEYS = ['language', 'languages', 'into', 'wanted', 'shown'];
/** What stands before a language spoken: not "de", which a team's language follows ("l’équipe de Swahili"). */
const BEFORE_LANGUAGE = /(^|[\s(«“])((en|vers|le) |l’)$/i;
/** A word in small letters, so the sentence has begun. */
const BEFORE_PERSON = /\p{Ll} $/u;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/**
 * `text` with the app's own words among what it was `given` in small letters inside the sentence: `people` ("Vous"),
 * and `languages`, alone or in a list ("Anglais et Kabwa", where Kabwa is a team's).
 */
export function lowerOwnWords(text: string, given: Readonly<Record<string, unknown>>, people: readonly string[], languages: readonly string[]): string {
  let out = text;
  const lower = (word: string, small: string, before: RegExp) => {
    if (small === word) return;
    for (let at = out.indexOf(word); at >= 0; at = out.indexOf(word, at + 1)) {
      if (before.test(out.slice(0, at))) out = out.slice(0, at) + small + out.slice(at + word.length);
    }
  };
  for (const [key, value] of Object.entries(given)) {
    if (typeof value !== 'string') continue;
    if (people.includes(value)) lower(value, lowerFirst(value), BEFORE_PERSON);
    if (LANGUAGE_KEYS.includes(key)) lower(value, value.split(/(, | et )/).map((x) => (languages.includes(x) ? lowerFirst(x) : x)).join(''), BEFORE_LANGUAGE);
  }
  return out;
}

/** The French catalog's words at `key`: one word, or a group's. */
const french = (key: string): string[] => {
  const words: unknown = i18next.getResource('fr', 'translation', key);
  return typeof words === 'string' ? [words] : Object.values((words ?? {}) as Record<string, string>);
};

/** The app's own words, read once: the catalog is there before French shows (start.ts). */
let own: { people: string[]; languages: string[] } | undefined;

/** The i18next post-processor: in French, what `t` returns fits the names the call gave. */
export const frenchNames = {
  type: 'postProcessor' as const,
  name: 'frenchNames',
  process: (value: string, _key: unknown, options: Record<string, unknown>, translator: { language?: string }): string => {
    if (translator.language !== 'fr' || typeof value !== 'string') return value;
    own ??= {
      people: [...french('common.you'), ...french('common.someone')],
      languages: [...french('uiLanguage.names'), ...french('admin.languageNames'), ...french('imports.languages')]
    };
    const elided = elide(value, Object.values(options).filter((v): v is string => typeof v === 'string'));
    return lowerOwnWords(elided, options, own.people, own.languages);
  }
};

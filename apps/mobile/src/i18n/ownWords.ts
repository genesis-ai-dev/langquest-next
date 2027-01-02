// The app's own words that it writes with a capital to stand alone, "You"
// and a language's name, inside a sentence in the languages that write them
// small there: French "demandé à vous" and "en anglais", Spanish "en
// inglés" and "a ti", Portuguese "em inglês". And Portuguese joins "a" to the
// article of the app's own "a equipe {{team}}": "Pedir à equipe Peer check",
// where a person has "Pedir a Ruth". A catalog cannot know which name its
// sentence will be given, so this does it after i18next has put the name in
// (docs/decisions/2026-11-18-french-elides-before-a-name.md), with French's
// "l’" (elision.ts). The catalog's own words, and a name a team gave, stay
// as written. It is in every visit's first JavaScript, so it is kept small.
import i18next from 'i18next';
import { elide } from './elision';

/** What a sentence calls a language it is given: not `name`, which may be a team's own ("Renommé en {{name}}"). */
const LANGUAGE_KEYS = ['language', 'languages', 'into', 'wanted', 'shown'];
/**
 * Each language's words before the name of a language spoken: not its "de", which a team's language follows
 * ("l’équipe de Swahili"). A language that is not here keeps its capitals.
 */
const BEFORE_LANGUAGE: Partial<Record<string, RegExp>> = {
  fr: /(^|[\s(«“])((en|vers|le) |l’)$/i,
  es: /(^|[\s(«“])(en|a|el|hay|muestra|usar|mantener) $/i,
  pt: /(^|[\s(«“])(em|para|o|há|mostra|usar|manter) $/i
};
/** Each language's words after which "You" takes another form: Spanish "a ti", "por ti", "de ti" (not "según tú"). */
const BEFORE_OBJECT_YOU: Partial<Record<string, RegExp>> = {
  es: /(^|[\s(«“])(a|de|por|para|sin|sobre|ante|hacia|desde|hasta|tras|contra) $/i
};
/** Each language's own phrases that start with the article "a", which "a" before them joins: Portuguese "a" and "a equipe" are "à equipe". */
const JOINED_KEYS: Partial<Record<string, readonly string[]>> = { pt: ['passage.record.theTeam', 'org.newLanguage.theOrganization'] };
/** Where the "a" before such a phrase may start: a word of its own. */
const BEFORE_WORD = /(^|[\s(«“])$/;
/** A word in small letters, so the sentence has begun. */
const BEFORE_PERSON = /\p{Ll} $/u;
/** Between the names in a list (`joinAnd`): "Anglais, Kabwa et Français". */
const LIST = /(, | (?:et|y|e) )/;

const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

interface OwnWords {
  people: readonly string[];
  languages: readonly string[];
  beforeLanguage: RegExp;
  /** "You" (`word`) after these words is `form`: Spanish "Tú" is "ti". */
  youAfter?: { word: string; form: string; before: RegExp };
  /** How the phrases start that "a" before them joins ("a equipe "). */
  joined?: readonly string[];
}

/**
 * `text` with the app's own words among what it was `given` in small letters inside the sentence: `people` ("Vous"),
 * and `languages`, alone or in a list ("Anglais et Kabwa", where Kabwa is a team's).
 */
export function lowerOwnWords(text: string, given: Readonly<Record<string, unknown>>, own: OwnWords): string {
  let out = text;
  const lower = (word: string, small: string, before: RegExp) => {
    if (small === word) return;
    for (let at = out.indexOf(word); at >= 0; at = out.indexOf(word, at + 1)) {
      if (before.test(out.slice(0, at))) out = out.slice(0, at) + small + out.slice(at + word.length);
    }
  };
  for (const [key, value] of Object.entries(given)) {
    if (typeof value !== 'string') continue;
    if (own.youAfter && value === own.youAfter.word) lower(value, own.youAfter.form, own.youAfter.before);
    if (own.joined?.some((start) => value.startsWith(start))) lower(`a ${value}`, `à ${value.slice(2)}`, BEFORE_WORD);
    if (own.people.includes(value)) lower(value, lowerFirst(value), BEFORE_PERSON);
    if (LANGUAGE_KEYS.includes(key)) lower(value, value.split(LIST).map((x) => (own.languages.includes(x) ? lowerFirst(x) : x)).join(''), own.beforeLanguage);
  }
  return out;
}

/** A catalog's words at `key`: one word, or a group's. */
function wordsAt(code: string, key: string): string[] {
  const words: unknown = i18next.getResource(code, 'translation', key);
  return typeof words === 'string' ? [words] : Object.values((words ?? {}) as Record<string, string>);
}

/** Each language's own words, read once: its catalog is there before it shows (start.ts). */
const kept = new Map<string, OwnWords>();

function ownWords(code: string, beforeLanguage: RegExp): OwnWords {
  const had = kept.get(code);
  if (had) return had;
  const at = (...keys: string[]) => keys.flatMap((key) => wordsAt(code, key));
  const objectYou = BEFORE_OBJECT_YOU[code];
  const [word = '', form = ''] = at('common.you', 'shell.youInSentence');
  const joined = JOINED_KEYS[code];
  const own = {
    people: at('common.you', 'common.someone'), languages: at('uiLanguage.names', 'admin.languageNames', 'imports.languages'), beforeLanguage,
    ...(objectYou && word && form ? { youAfter: { word, form, before: objectYou } } : {}),
    ...(joined ? { joined: at(...joined).map((words) => words.split('{{')[0]!) } : {})
  };
  kept.set(code, own);
  return own;
}

/**
 * French "vers" takes the article before a language: "vers le français", and "vers l’anglais" once `elide` has seen it.
 * Only before one the app itself names, all masculine: a team's own name stays as typed ("vers Kabwa"). `elide` leaves
 * every name in h alone, as its letters do not say; of the app's own, "hébreu" takes "l’" ("le haoussa", "le hindi").
 */
const articleAfterVers = (text: string, into: unknown, languages: readonly string[]) =>
  typeof into === 'string' && languages.includes(into) ? text.replace(`vers ${into}`, `vers ${into.startsWith('Hé') ? 'l’' : 'le '}${into}`) : text;

/** The article of each language's own word for a back translation, which all three make feminine. */
const THE_MADE: Partial<Record<string, string>> = { fr: 'la', es: 'la', pt: 'a' };
/**
 * What a step makes takes its article after a word of the sentence: "Enregistrer la rétrotraduction de Kabwa vers
 * l’anglais", and Portuguese "de a" is "da". Only the app's own word (`made`), in a sentence that also says what it is
 * made `from`: a step a team named stays as typed, as its letters do not say its gender. A check's saved name, read
 * back (format.ts), may hold the article already.
 */
function articleBeforeMade(text: string, { what, from }: Readonly<Record<string, unknown>>, code: string): string {
  if (from === undefined || typeof what !== 'string') return text;
  const made = wordsAt(code, 'core.kinds.bt.produces.what')[0];
  const the = `${THE_MADE[code]} ${made}`;
  if (!made || (what !== made && what !== the)) return text;
  return (what === made ? text.replace(` ${made}`, ` ${the}`) : text).replace(` de a ${made}`, ` da ${made}`);
}

/** The i18next post-processor: what `t` returns fits the names the call gave. */
export const fitNames = {
  type: 'postProcessor' as const,
  name: 'fitNames',
  process: (value: string, _key: unknown, options: Record<string, unknown>, translator: { language?: string }): string => {
    const code = translator.language ?? '';
    const before = BEFORE_LANGUAGE[code];
    if (!before || typeof value !== 'string') return value;
    const own = ownWords(code, before);
    const said = articleBeforeMade(value, options, code);
    const text = code === 'fr' ? elide(articleAfterVers(said, options.into, own.languages), Object.values(options).filter((v): v is string => typeof v === 'string')) : said;
    return lowerOwnWords(text, options, own);
  }
};

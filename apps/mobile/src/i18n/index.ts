// The app's words in the person's language (LAN-42, decisions.md 81).
//
// Every word the app shows or says is a key in `en.json` (English is the
// source) and reaches the screen through `t('area.key')`. The other
// catalogs beside it hold the same keys. Three parts keep their words apart,
// under the same rules: the disguise (src/disguise/i18n), nearby sync
// (src/nearby/i18n), which the web loads only with its screens, and backups
// (src/backup/i18n), which it loads only with their fold. So does the web's
// Bring in our own content (src/ownContent/i18n). apps/mobile/test/i18n.test.ts
// fails on a word written straight into the code, a key used but missing,
// a key no code uses, or a catalog that lacks or adds keys.
//
// - Interpolate, never concatenate: `t('passage.byWhom', { name })` with
//   "Recorded by {{name}}", so each language can put the name where it goes.
// - An Arabic line that starts with a name starts with the mark \u200f: a
//   browser runs a line in the direction of its first letter, and the name
//   may be in Latin letters (LAN-621).
// - Counts: `t('map.passages', { count })` picks `passages_one`,
//   `passages_other` (Arabic has six forms, Chinese one) and formats the
//   number for the language with `{{count, number}}`, in the language's own
//   digits (the formatter below).
// - Never call `t` at module scope: the language is known only once the app
//   starts. Wrap fixed lists in a function.
// - Dates and numbers go through `format.ts` (Intl), not hand-made strings.
// - French "le" and "la" before a name the sentence is given become "l’"
//   when the name starts with a vowel (`elision.ts`); write the whole article.
// - In French, Spanish and Portuguese, "You" and a language's name lose their
//   capital inside a sentence (`ownWords.ts`); write them as they stand alone.
//
// This module reads nothing from the device, so tests and pure models can
// import it; it starts in English. `start.ts` picks the language on a phone
// or in a browser before the first screen draws.
import i18next from 'i18next';
import { initReactI18next } from 'react-i18next';
import { ownDigits } from '@langquest-next/core';
import en from './en.json';
import { languageInfo, SOURCE_LANGUAGE, UI_LANGUAGES, type UiLanguage } from './languages';
import { installPluralFallback } from './plurals';
import { fitNames } from './ownWords';

export type Catalog = typeof en;

installPluralFallback();

void i18next.use(initReactI18next).use(fitNames).init({
  lng: SOURCE_LANGUAGE,
  fallbackLng: SOURCE_LANGUAGE,
  supportedLngs: UI_LANGUAGES.map((l) => l.code),
  load: 'currentOnly',
  resources: { en: { translation: en } },
  initAsync: false,
  nsSeparator: false,
  returnNull: false,
  returnEmptyString: false,
  interpolation: { escapeValue: false },
  postProcess: [fitNames.name],
  react: { useSuspense: false }
});

// i18next's own `number` leaves the digits to the engine, and an iPhone writes Bengali with 0 to 9 (LAN-771).
i18next.services.formatter!.addCached('number', (lng, options) => {
  const numbers = new Intl.NumberFormat(lng, options as Intl.NumberFormatOptions);
  return (n: number) => ownDigits(numbers.format(n), lng ?? SOURCE_LANGUAGE);
});

/** The app's words in the language now showing. */
export const t = i18next.t;

/** The language the app is showing. */
export function currentLanguage(): UiLanguage {
  return (i18next.language as UiLanguage) || SOURCE_LANGUAGE;
}

/** BCP 47 tag for Intl: dates, numbers and sorting in the language showing. */
export function currentLocale(): string {
  return languageInfo(currentLanguage()).locale;
}

export function isRtl(): boolean {
  return languageInfo(currentLanguage()).dir === 'rtl';
}

/** Whether some letter of `text` is written from the right (Hebrew, Arabic and the scripts between). */
export function hasRtl(text: string): boolean {
  return /[\u0590-\u08ff]/.test(text);
}

/** A part of a line, and whether it is a name to keep to itself. */
export type FactPart = readonly [text: string, alone: boolean];

/**
 * A right-to-left line of facts ("FIA study guides · 1 of 2" in Arabic) as
 * its parts and the " · " between them, for ui/text.tsx to keep each part
 * with letters written from the left to itself: a number after a Latin name
 * was taken as part of the name, and "1 of 2" came apart. False for any other
 * text, which is drawn as it is (a Bible's English words stay left to right).
 */
export function factParts(text: unknown): FactPart[] | false {
  return typeof text === 'string' && text.includes(' · ') && hasRtl(text)
    && text.split(/( · )/).map((part) => [part, /[^\P{L}\u0590-\u08ff]/u.test(part)]);
}

/** The catalogs handed to i18next so far: a language may already hold other words (addWords). */
const added = new Set<string>([SOURCE_LANGUAGE]);

/**
 * Hands a catalog to i18next; `start.ts` loads it from the bundle, tests
 * from disk. Handed over as it is: i18next copies one through JSON unless
 * told not to, which held up the first screen and kept the words twice.
 */
export function addCatalog(code: UiLanguage, catalog: object) {
  if (added.has(code)) return;
  added.add(code);
  i18next.addResourceBundle(code, 'translation', catalog, true, true, { skipCopy: true });
}

/**
 * Words kept apart from the catalogs here, for a part of the app that not
 * every build has: the Android phone's disguise (src/disguise/i18n,
 * decisions.md 171), which an iPhone build leaves out with its words. They
 * join the language showing now and each one shown after it.
 */
export function addWords(wordsFor: (code: UiLanguage) => object | null) {
  const add = (code: string) => {
    const words = wordsFor(code as UiLanguage);
    if (words) i18next.addResourceBundle(code, 'translation', words, true, true);
  };
  add(currentLanguage());
  i18next.on('languageChanged', add);
}

/** Show the app in this language from now on (its catalog must be added first). */
export function showLanguage(code: UiLanguage) {
  void i18next.changeLanguage(code);
}

export { Trans } from 'react-i18next';
export { UI_LANGUAGES, languageInfo, type UiLanguage } from './languages';

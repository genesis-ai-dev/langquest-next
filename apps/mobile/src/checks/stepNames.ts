// How a step that makes something is named for the work: by what it makes and
// its two languages, "Record Swahili to English back translation", and its
// check "Review Swahili to English back translation"
// (docs/decisions/2026-12-04-back-translation-in-stages.md, amended 2026-12-08).
import { madeFromStep, type KindDef } from '@langquest-next/core';
import { t } from '../i18n';
import { nameInSentence } from '../i18n/format';
import { checkName } from '../flows/kindsModel';

/** The language a step's output is in: a step that makes something says it in its own; the version is in the language's. */
export function outputLanguage(kinds: readonly KindDef[], kindId: string | undefined, versionLanguage: string): string {
  const k = kindId ? kinds.find((x) => x.id === kindId) : undefined;
  return k?.produces?.into || versionLanguage;
}

/** The language what a step makes is made from: the step it is made from's, or the version's. */
export function fromLanguage(kinds: readonly KindDef[], makerId: string, versionLanguage: string): string {
  return outputLanguage(kinds, madeFromStep(kinds, makerId), versionLanguage);
}

interface Made { name: string; from: string; into: string }

/** A step that makes something, as the work names it: its name and both languages. */
export function made(kinds: readonly KindDef[], makerId: string, versionLanguage: string): Made {
  return { name: checkName(makerId, [...kinds]), from: fromLanguage(kinds, makerId, versionLanguage), into: outputLanguage(kinds, makerId, versionLanguage) };
}

/** "Record Swahili to English back translation" */
export function makeLabel(m: Made): string {
  return t('passage.path.makeIt', { what: nameInSentence(m.name), from: m.from, into: m.into });
}

/** "Review Swahili to English back translation": also the name a new step's own check is given. */
export function reviewLabel(m: Made): string {
  return t('passage.path.checkIt', { what: nameInSentence(m.name), from: m.from, into: m.into });
}

/**
 * Whether a check's saved name is the one the app gives it (`label`, a `reviewLabel`). A name is saved in the words of
 * its day: French once wrote "… vers Anglais", then "… vers anglais", and now "… vers l’anglais"; and French, Spanish
 * and Portuguese once wrote no article before what is made ("Vérifier rétrotraduction", now "Vérifier la rétrotraduction").
 */
export function isReviewLabel(name: string, label: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/ vers (le |l’)/, ' vers ').replace(/^(vérifier|revisar|conferir) (la|a) /, '$1 ');
  return plain(name) === plain(label);
}

/** "Swahili to English back translation", inside a sentence ("after the Swahili to English back translation"). */
export function madeInSentence(m: Made): string {
  return t('passage.path.madeName', { what: nameInSentence(m.name), from: m.from, into: m.into });
}

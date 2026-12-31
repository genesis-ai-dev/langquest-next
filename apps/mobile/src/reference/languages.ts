// The language each piece of reference material is in (decision 84). Bibles,
// guides and notes name theirs with an ISO 639-3 code, as Bible Brain, FIA
// and the library write them ("eng", "fra"), so whoever chooses one sees
// whether their team can read it. The app's own language (decision 81) is
// the reader's first guess at what they read. And what a language is called,
// in lines like "Amharic and English Bibles". Pure, so it is tested.
import { languageInfo, type LanguageState, type LibraryDoc, type OrgState } from '@langquest-next/core';
import { currentLanguage, currentLocale, t, type UiLanguage } from '../i18n';
import { joinAnd } from '../i18n/format';
import { keptListName, listName } from './listNamesModel';
import { sameCodes, sameLanguage } from './languageCodesModel';

/** The app's languages as material writes them: the code it is usually written with first. */
const CONTENT_CODES: Record<UiLanguage, readonly string[]> = {
  en: ['eng'], es: ['spa'], pt: ['por'], fr: ['fra'], ar: ['arb', 'ara'], sw: ['swa', 'swh'], ha: ['hau'], am: ['amh'],
  hi: ['hin'], bn: ['ben'], ne: ['npi', 'nep'], id: ['ind'], 'zh-Hans': ['cmn', 'zho'], th: ['tha'], my: ['mya'],
  tl: ['tgl', 'fil']
};

export { sameCodes, sameLanguage };

/** The app's own languages as material writes them ("eng", "npi"), to choose a language from. */
export const APP_CONTENT_LANGUAGES: readonly string[] = Object.values(CONTENT_CODES).map((codes) => codes[0]!);

/** The language the app is showing, as material writes it ("fra"). */
export function readerLanguage(ui: UiLanguage = currentLanguage()): string {
  return CONTENT_CODES[ui]?.[0] ?? 'eng';
}

/** The language a library document's words are in, when it says. */
export function docLanguage(doc: LibraryDoc | null | undefined): string | null {
  if (!doc) return null;
  switch (doc.format) {
    case 'source@1': case 'study@1': case 'study@2': return doc.language || null;
    case 'collection@1': case 'material@1': case 'helps@1': case 'dictionary@1': return doc.language || null;
    case 'flow@1': case 'template@1': case 'template@2': case 'names@1': return doc.language || null;
    default: return null;
  }
}

/**
 * The codes a library document's words go by: its own, then its
 * languoid's when that is another (Aquifer's "zht", then "cmn"), so a team
 * that reads Mandarin finds material its publisher wrote by script
 * (decision 2026-12-07-imported-material-links-to-its-languoid). None
 * when it says no language.
 */
export function docCodes(doc: LibraryDoc | null | undefined): string[] {
  const own = docLanguage(doc);
  const languoid = doc && 'languoid' in doc ? doc.languoid?.code : undefined;
  return [own, languoid].filter((c, i, all): c is string => !!c && all.findIndex((x) => x && sameLanguage(x, c)) === i);
}

/** Is a library document, by its own code or its languoid's, in one of these languages? Material that says none is. */
export function docInLanguages(doc: LibraryDoc | null | undefined, languages: readonly (string | null | undefined)[]): boolean {
  // ISO zxx marks pictures with no linguistic content.
  if (doc?.format === 'helps@1' && doc.kind === 'pictures' && doc.language === 'zxx') return true;
  const codes = docCodes(doc);
  return !codes.length || codes.some((c) => languages.some((l) => sameLanguage(l, c)));
}

/** "English", "English and French", or "Language not given" when material says nothing. */
export function languagesLine(codes: readonly (string | null | undefined)[]): string {
  const known = codes.filter((c): c is string => !!c);
  return known.length ? joinAnd(known.map(languageLabel)) : t('reference.language.notGiven');
}

/**
 * The language a team's reference material is in (decision 84): its own
 * setting (`v1.ReferenceLanguageSet`), else the language it was added with
 * (`sourceCode`), else English.
 */
export function teamLanguage(org: OrgState | null | undefined, state: LanguageState | null | undefined, languageId: string | null | undefined): string {
  return state?.referenceLanguage?.value ?? (languageId ? languageInfo(org ?? null, languageId)?.sourceCode : undefined) ?? 'eng';
}

/**
 * Every language a team's reference material may be in (decision 130): the
 * main one (`teamLanguage`), then the others it added, by code.
 */
export function teamLanguages(org: OrgState | null | undefined, state: LanguageState | null | undefined, languageId: string | null | undefined): string[] {
  const main = teamLanguage(org, state, languageId);
  const added = Object.entries(state?.referenceLanguagesAdded ?? {}).filter(([code, r]) => r.value && !sameLanguage(code, main)).map(([code]) => code).sort();
  return [main, ...added];
}

/** The team's languages with the one the reader reads the app in first, when it is one of them; the rest keep their order (LAN-381). */
export function readerFirst(languages: readonly string[], reader: string): string[] {
  return [...languages.filter((l) => sameLanguage(l, reader)), ...languages.filter((l) => !sameLanguage(l, reader))];
}

/** Is a piece of material, by the language it says it is in, in one of the team's languages? Material that says none is. */
export function inLanguages(language: string | null | undefined, languages: readonly string[]): boolean {
  return !language || languages.some((l) => sameLanguage(l, language));
}

/**
 * The events that make the team's languages `next` (the first is the main
 * one), from `now`: the main one when it moves, and each other one added or
 * taken away. Undo is the same from `next` back to `now`.
 */
export function languagesSays(now: readonly string[], next: readonly string[]): { type: 'v1.ReferenceLanguageSet' | 'v1.ReferenceLanguageAdded'; payload: object }[] {
  const out: { type: 'v1.ReferenceLanguageSet' | 'v1.ReferenceLanguageAdded'; payload: object }[] = [];
  if (next[0] && !sameLanguage(next[0], now[0])) out.push({ type: 'v1.ReferenceLanguageSet', payload: { language: next[0] } });
  const others = (list: readonly string[]) => list.slice(1);
  for (const l of others(next)) if (!others(now).some((x) => sameLanguage(x, l))) out.push({ type: 'v1.ReferenceLanguageAdded', payload: { language: l, added: true } });
  for (const l of others(now)) if (!others(next).some((x) => sameLanguage(x, l))) out.push({ type: 'v1.ReferenceLanguageAdded', payload: { language: l, added: false } });
  return out;
}

// ---- what a language is called ---------------------------------------------------------

/** Names of the languages Bibles and guides are written in, for lines like "Amharic and English Bibles"; else the code. */
export function languageLabel(code: string | null | undefined): string {
  if (!code) return '';
  return appLanguageName(code) ?? displayName(code) ?? listName(code) ?? code.toUpperCase();
}

/**
 * A language's name as `languageLabel` gives it, but a name the phone does not keep yet is not asked for: for names a
 * search matches on, which are not shown, so a list of 2,000 languages does not ask for 2,000 names.
 */
export function knownLanguageLabel(code: string): string {
  return appLanguageName(code) ?? displayName(code) ?? keptListName(code) ?? code.toUpperCase();
}

/** The app's own name for a language code, in the language showing; null for a code the app does not name itself. */
export function appLanguageName(code: string): string | null {
  switch (code.toLowerCase()) {
    case 'eng': return t('admin.languageNames.eng');
    case 'amh': return t('admin.languageNames.amh');
    case 'orm': return t('admin.languageNames.orm');
    case 'fra': return t('admin.languageNames.fra');
    case 'por': return t('admin.languageNames.por');
    case 'spa': return t('admin.languageNames.spa');
    case 'hin': return t('admin.languageNames.hin');
    case 'cmn': case 'zho': return t('admin.languageNames.cmn');
    // Bible Aquifer's own codes for Chinese in each script (its key words, notes and lexicons).
    case 'zhs': return t('imports.languages.zhs');
    case 'zht': return t('imports.languages.zht');
    case 'arb': case 'ara': case 'arz': return t('admin.languageNames.arb');
    case 'apd': return t('admin.languageNames.apd');
    case 'swh': case 'swa': return t('admin.languageNames.swa');
    case 'fas': case 'pes': return t('admin.languageNames.fas');
    case 'ben': return t('admin.languageNames.ben');
    case 'npi': case 'nep': return t('admin.languageNames.npi');
    case 'mya': return t('admin.languageNames.mya');
    case 'tgl': case 'fil': return t('admin.languageNames.tgl');
    case 'tpi': return t('admin.languageNames.tpi');
    case 'bis': return t('admin.languageNames.bis');
    case 'tir': return t('admin.languageNames.tir');
    case 'som': return t('admin.languageNames.som');
    case 'hau': return t('admin.languageNames.hau');
    case 'yor': return t('admin.languageNames.yor');
    case 'ibo': return t('admin.languageNames.ibo');
    case 'rus': return t('admin.languageNames.rus');
    case 'ind': return t('admin.languageNames.ind');
    case 'zlm': case 'zsm': case 'msa': return t('admin.languageNames.zlm');
    case 'tha': return t('admin.languageNames.tha');
    case 'vie': return t('admin.languageNames.vie');
    case 'din': return t('admin.languageNames.din');
    case 'nus': return t('admin.languageNames.nus');
    case 'grc': return t('admin.languageNames.grc');
    case 'guj': return t('admin.languageNames.guj');
    case 'heb': return t('admin.languageNames.heb');
    default: return null;
  }
}

/** A language's name from the platform (browsers have it; Hermes may not), in the language showing. */
function displayName(code: string): string | null {
  try {
    const names = new Intl.DisplayNames([currentLocale()], { type: 'language', fallback: 'none' });
    return names.of(code) ?? null;
  } catch {
    return null;
  }
}

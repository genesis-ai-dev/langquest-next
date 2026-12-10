// An organization's imports of its own material (decisions.md 174), as its
// Reference Material page shows them: which languages an importer offers,
// where the latest run stands, and the line under its row. Pure.
import { t } from '../i18n';
import { languageLabel } from '../admin/adminModel';

/** What the server last found new at the source, by part (for FIA, a language): guides added, and guides at a new version. */
export type SourceNews = Record<string, { added: number; updated: number }>;

/** An importer LangQuest turned on for the organization, with what is new at its source since the last published import. */
export interface Importer { importer: string; source: string; granted_at: string; checked_at?: string | null; found?: SourceNews | null }

/** An item a run made, as the server keeps it in the run. */
export interface ImportedItem { itemId: string; kind: 'material'; name: string; description: string; docHash: string; count: number; language: string }

/** Where a run stands, worked out on the server from its times. */
export type RunState = 'waiting' | 'importing' | 'ready' | 'published' | 'failed' | 'withdrawn';

export interface ImportRun {
  id: string;
  importer: string;
  source: string;
  options: { languages?: string[]; entries?: string[] };
  state: RunState;
  requestedAt: string;
  startedAt: string | null;
  done: number;
  total: number | null;
  finishedAt: string | null;
  manifest: ImportedItem[];
  failure: string | null;
  acceptedAt: string | null;
}

/**
 * The languages Bible Aquifer publishes FIA in (its FIATranslationGuide
 * repository's folders, October 2026). English first; the run tells the
 * admin if one has gone.
 */
export const FIA_LANGUAGES = ['eng', 'apd', 'arb', 'bis', 'fas', 'fra', 'hau', 'hin', 'ind', 'nep', 'por', 'rus', 'spa', 'swh', 'tpi', 'zhs', 'zht'] as const;

/** A language's name in the language showing, Aquifer's codes for Chinese too. */
export const importLanguageName = (code: string): string => languageLabel(code);

/**
 * The languages Bible Aquifer publishes its Open Study Notes in (its
 * catalog, December 2026), by Aquifer's codes. Hindi has 1,023 notes so far,
 * Swahili about 5,000, Russian about 9,000; the rest have all or nearly all
 * of the 16,923.
 */
export const AOSN_LANGUAGES = ['eng', 'arb', 'fra', 'hin', 'ind', 'por', 'rus', 'spa', 'swh', 'zht'] as const;

/** The languages an importer offers. */
export const importLanguages = (importer: string): readonly string[] => (importer === 'aquifer-notes' ? AOSN_LANGUAGES : FIA_LANGUAGES);

/** The languages to offer, English first and the rest by name. */
export function languageChoices(importer: string): { code: string; name: string }[] {
  const [first, ...rest] = importLanguages(importer).map((code) => ({ code, name: importLanguageName(code) }));
  return [first!, ...rest.sort((a, b) => a.name.localeCompare(b.name))];
}

/** FIA's languages to offer, English first and the rest by name. */
export const fiaLanguageChoices = () => languageChoices('fia');

/** The library item a language of an import becomes (server/publisherImport.ts makes the same ids). */
export const importedItemId = (importer: string, lang: string): string => (importer === 'aquifer-notes' ? `aosn.${lang}` : `fia.${lang}`);

/** The importer's name in a row or a title ("FIA", "Aquifer Open Study Notes"). */
export function importerName(importer: string): string {
  if (importer === 'fia') return t('imports.fia.name');
  if (importer === 'aquifer-notes') return t('imports.notes.name');
  if (importer === 'dbl') return t('imports.dbl.name');
  return importer;
}

/** What the import sheet says of an importer's material, in the language showing. */
export function importerTexts(importer: string, org: string): { intro: string; languageHelp: string; updateHelp: string; startHelp: string; buildingBody: string } {
  if (importer === 'aquifer-notes') {
    return {
      intro: t('imports.notes.intro', { org }), languageHelp: t('imports.notes.languageHelp'), updateHelp: t('imports.notes.updateHelp'),
      startHelp: t('imports.notes.startHelp'), buildingBody: t('imports.notes.buildingBody')
    };
  }
  return {
    intro: t('imports.fia.intro', { org }), languageHelp: t('imports.choose.languageHelp'), updateHelp: t('imports.choose.updateHelp'),
    startHelp: t('imports.choose.startHelp'), buildingBody: t('imports.building.body')
  };
}

/** What one item a run made holds: FIA's guides, a set's notes, or its people. */
export function importedLine(it: Pick<ImportedItem, 'itemId' | 'count'>): string {
  if (it.itemId.startsWith('dbl.')) return t('imports.dbl.books', { count: it.count });
  if (it.itemId.startsWith('aosn-people.')) return t('imports.ready.people', { count: it.count });
  if (it.itemId.startsWith('aosn.')) return t('reference.notesCount', { count: it.count });
  return t('imports.ready.guides', { count: it.count });
}

/**
 * What is new at the source, as a line: FIA counts its guides; Aquifer's
 * catalog says only which of the notes' resources have grown or have a new
 * release, so the notes' line says that there is something new, not how much.
 */
export function newsTexts(importer: Importer, lang?: string): { title: string; row: string; line: string } {
  if (importer.importer === 'aquifer-notes') return { title: t('imports.notes.newsTitle'), row: t('imports.notes.rowNews'), line: t('imports.notes.newsLine') };
  const count = lang ? newsIn(importer, lang) : sourceNews(importer).count;
  return { title: t('imports.news.title', { count }), row: t('imports.row.news', { count }), line: t('imports.choose.newsLine', { count }) };
}

/** The run the page talks about: an open one if there is one, else the latest. */
export function latestRun(runs: readonly ImportRun[], importer: string): ImportRun | null {
  const mine = runs.filter((r) => r.importer === importer);
  return mine.find((r) => r.state === 'waiting' || r.state === 'importing' || r.state === 'ready') ?? mine[0] ?? null;
}

export const isOpen = (r: ImportRun | null) => r?.state === 'waiting' || r?.state === 'importing';

/** How many guides are new or updated at the source, and in which languages, newest import aside. */
export function sourceNews(importer: Importer): { count: number; languages: string[] } {
  const found = Object.entries(importer.found ?? {}).filter(([, n]) => n.added + n.updated > 0);
  return { count: found.reduce((sum, [, n]) => sum + n.added + n.updated, 0), languages: found.map(([lang]) => lang) };
}

/** The guides new or updated at the source in one language. */
export const newsIn = (importer: Importer, lang: string) => (importer.found?.[lang]?.added ?? 0) + (importer.found?.[lang]?.updated ?? 0);

/** The line under the importer's row on Reference Material. */
export function importerLine(importer: Importer, run: ImportRun | null): string {
  if (run?.state === 'waiting') return t('imports.row.waiting');
  if (run?.state === 'importing') return t('imports.row.importing', { done: run.done, total: run.total ?? run.options.languages?.length ?? 1 });
  if (run?.state === 'ready') return t('imports.row.ready', { count: run.manifest.length });
  if (sourceNews(importer).count) return newsTexts(importer).row;
  if (run?.state === 'failed') return t('imports.row.failed');
  return t('imports.row.from', { source: importer.source });
}

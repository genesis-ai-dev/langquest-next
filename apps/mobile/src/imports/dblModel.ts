// The Digital Bible Library on the Reference Material page
// (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md):
// the Bibles an organization's key opens, found by name or language, and the
// line under the row. Pure.
import { t } from '../i18n';
import type { Importer, ImportRun } from './model';

/** A Bible the key opens, as the Worker lists it (apps/web/worker/dbl.ts). */
export interface DblBible {
  uid: string;
  name: string;
  language: string;
  languageName: string;
  licensor: string;
  licensed: boolean;
  revision: number;
  /** A recording, not a text (the Worker's `recordings`). */
  audio?: boolean;
}

/** The importer's id: its row, its runs. */
export const DBL = 'dbl';

/** How many Bibles the sheet shows before "Show more". */
export const DBL_PAGE = 25;

/** How many Bibles one import may take (`_import_request`). */
export const DBL_MAX = 20;

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** The Bibles whose name, language, language code or licensor hold every word typed. */
export function findBibles(bibles: readonly DblBible[], query: string): DblBible[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [...bibles];
  return bibles.filter((b) => {
    const hay = fold(`${b.name} ${b.languageName} ${b.language} ${b.licensor}`);
    return words.every((w) => hay.includes(w));
  });
}

/** The line under a Bible in the list: its language, and whether the organization's licence or open access opens it; a recording says so first. */
export function bibleLine(b: DblBible): string {
  const how = b.licensed ? t('imports.dbl.licensed') : t('imports.dbl.open');
  return [b.audio ? t('imports.dbl.audio') : '', b.languageName || b.language, b.licensor, how].filter(Boolean).join(' · ');
}

/**
 * The list the sheet shows: the text Bibles, and the recordings of
 * languages that have none, which come in alone. A recording of a language
 * with text is offered under each ticked text Bible of it instead
 * (`recordingsFor`). Licensed ones first, then by language and name, as the
 * Worker sorts.
 */
export function sheetBibles(bibles: readonly DblBible[], recordings: readonly DblBible[]): DblBible[] {
  const withText = new Set(bibles.map((b) => b.language));
  const lone = recordings.filter((r) => !withText.has(r.language)).map((r) => ({ ...r, audio: true }));
  return [...bibles, ...lone].sort((a, b) => Number(b.licensed) - Number(a.licensed) || a.languageName.localeCompare(b.languageName) || a.name.localeCompare(b.name));
}

/** The recordings to offer with a text Bible: those in its language. */
export function recordingsFor(recordings: readonly DblBible[], bible: DblBible): DblBible[] {
  return bible.audio ? [] : recordings.filter((r) => r.language === bible.language).map((r) => ({ ...r, audio: true }));
}

/** What the run is asked for (`_import_request`): each ticked Bible, with the recording joined to it as `<text>-<audio>`. */
export function dblEntries(picked: Iterable<string>, joined: ReadonlyMap<string, string>): string[] {
  return [...picked].map((uid) => (joined.get(uid) ? `${uid}-${joined.get(uid)}` : uid));
}

/** The ticks and joined recordings of a run's parts (a part DBL has news of comes ticked). */
export function picksOf(parts: Iterable<string>): { picked: Set<string>; joined: Map<string, string> } {
  const picked = new Set<string>(), joined = new Map<string, string>();
  for (const part of parts) {
    const [text, audio] = part.toLowerCase().split('-');
    if (!text) continue;
    picked.add(text);
    if (audio) joined.set(text, audio);
  }
  return { picked, joined };
}

/** The line under the row on Reference Material: where the latest run stands, else the key it uses. */
export function dblRowLine(importer: Importer | null, run: ImportRun | null): string {
  if (!importer) return t('imports.dbl.noKeyLine');
  if (run?.state === 'waiting') return t('imports.row.waiting');
  if (run?.state === 'importing') return t('imports.dbl.importingLine', { done: run.done, total: run.total ?? run.options.entries?.length ?? 1 });
  if (run?.state === 'ready') return t('imports.row.ready', { count: run.manifest.length });
  const news = Object.values(importer.found ?? {}).reduce((n, f) => n + f.added + f.updated, 0);
  if (news) return t('imports.dbl.newsLine', { count: news });
  if (run?.state === 'failed') return t('imports.row.failed');
  return t('imports.dbl.keyLine', { end: importer.source });
}

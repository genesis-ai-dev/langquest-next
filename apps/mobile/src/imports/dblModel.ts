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

/** The line under a Bible in the list: its language, and whether the organization's licence or open access opens it. */
export function bibleLine(b: DblBible): string {
  const how = b.licensed ? t('imports.dbl.licensed') : t('imports.dbl.open');
  return [b.languageName || b.language, b.licensor, how].filter(Boolean).join(' · ');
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

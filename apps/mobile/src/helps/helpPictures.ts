// The pictures on verses kept passages take along (docs/offline-content-plan.md
// section 8): LangQuest's copies of the pictures on each kept passage's
// chapters, of the sets its download includes. What the last pass found
// (helpPicturesPass.ts, run by useHelpsAhead.ts, online or not), for
// study/StudyPrefetch.tsx, which fetches them with the passage's other files.
// Only this small store is loaded with the app: the pass loads when it first runs.
import type { GuideFile } from '../study/guideFilesAhead';

/** What the last pass found, and for which language: null until one has run. */
export interface HelpPictures { key: string; byUnit: ReadonlyMap<string, GuideFile[]> }

let now: HelpPictures | null = null;
const listeners = new Set<() => void>();

export function onHelpPictures(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

/** The last pass's pictures by passage, for this language; null until a pass has run for it. */
export function helpPicturesOf(orgId: string | null | undefined, languageId: string | null | undefined): ReadonlyMap<string, GuideFile[]> | null {
  return now && now.key === `${orgId}/${languageId}` ? now.byUnit : null;
}

/** Whether a pass has run for this language (`key`: `<org>/<language>`). */
export const helpPicturesKnown = (key: string): boolean => now?.key === key;

const same = (a: ReadonlyMap<string, GuideFile[]>, b: ReadonlyMap<string, GuideFile[]>) =>
  a.size === b.size && [...a].every(([unit, files]) => { const o = b.get(unit); return !!o && o.length === files.length && files.every((f, i) => f.hash === o[i]!.hash); });

/** What a pass found: tells whoever listens when it differs from the last. */
export function setHelpPictures(key: string, byUnit: ReadonlyMap<string, GuideFile[]>): void {
  if (now && now.key === key && same(now.byUnit, byUnit)) return;
  now = { key, byUnit };
  for (const fn of listeners) fn();
}

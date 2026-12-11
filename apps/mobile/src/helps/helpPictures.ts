// The pictures on verses kept passages take along (docs/offline-content-plan.md
// section 8): LangQuest's copies of the pictures on each kept passage's
// chapters, of the sets its download includes, worked out by the helps pass
// from the books this phone holds (`helpPicturesPass`, run by
// useHelpsAhead.ts, online or not) and read by study/StudyPrefetch.tsx,
// which fetches them with the passage's other files.
import { choiceIncludes, choiceOfUnit, contentTypeOffered, unitsByChoice } from '@langquest-next/core';
import { noteExpected } from '../diagnostics/report';
import { heldDoc } from '../library/docStore';
import { chaptersOf, unitCoordinates } from '../sources/model';
import { isStoredFormat } from '../storage/storedFormat';
import { readAskedItems } from '../study/contentList';
import type { GuideFile } from '../study/guideFilesAhead';
import { readContentChoices } from '../sync/contentChoice';
import { referenceUnits } from '../sync/offlineModel';
import type { LanguageHandle } from '../sync/useLanguage';
import type { OrgHandle } from '../sync/useOrg';
import { picturesByChapter, picturesFor, type PictureFile } from './helpPicturesModel';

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

const same = (a: ReadonlyMap<string, GuideFile[]>, b: ReadonlyMap<string, GuideFile[]>) =>
  a.size === b.size && [...a].every(([unit, files]) => { const o = b.get(unit); return !!o && o.length === files.length && files.every((f, i) => f.hash === o[i]!.hash); });

/**
 * One pass: reads only what this phone holds, so it runs offline too. Never throws: a pass that fails is noted and
 * leaves what the last one found, or none, so the language's list of files is not held back for good.
 */
export async function helpPicturesPass(language: LanguageHandle, org: OrgHandle): Promise<void> {
  const languageId = language.languageId;
  if (!language.state || !languageId) return;
  const key = `${language.orgId}/${languageId}`;
  let byUnit: Map<string, GuideFile[]>;
  try {
    byUnit = await picturesOfKept(language, org);
  } catch (e) {
    noteExpected('help pictures', e);
    if (now?.key === key) return;
    byUnit = new Map();
  }
  if (now && now.key === key && same(now.byUnit, byUnit)) return;
  now = { key, byUnit };
  for (const fn of listeners) fn();
}

async function picturesOfKept(language: LanguageHandle, org: OrgHandle): Promise<Map<string, GuideFile[]>> {
  const state = language.state!;
  const languageId = language.languageId!;
  const orgId = language.orgId;
  const byUnit = new Map<string, GuideFile[]>();
  const scope = referenceUnits(language.blobs);
  if (scope.size > 0 && contentTypeOffered(org.state, state, 'helps')) {
    const choices = await readContentChoices(orgId, languageId);
    for (const g of unitsByChoice(scope, (unitId) => choiceOfUnit(choices.kept, choices.choice, unitId))) {
      const items = await readAskedItems({ org: org.state, state, unitIds: g.unitIds, bibles: [], guides: new Map() }, { orgId, online: false });
      const index = new Map<string, PictureFile[]>();
      for (const item of items) {
        if (item.kind !== 'helps' || !choiceIncludes(g.choice, 'helps', item.itemId)) continue;
        for (const d of item.docs) {
          const doc = await heldDoc(d.hash).catch(() => null);
          if (doc?.format === 'helpBook@1') picturesByChapter(doc, index);
        }
      }
      if (index.size === 0) continue;
      for (const unitId of g.unitIds) {
        const range = unitCoordinates(unitId);
        if (!range) continue;
        const files = picturesFor(index, range.book, chaptersOf(range)).flatMap((f): GuideFile[] => (isStoredFormat(f.format) ? [{ hash: f.hash, format: f.format, url: f.url }] : []));
        if (files.length) byUnit.set(unitId, files);
      }
    }
  }
  return byUnit;
}

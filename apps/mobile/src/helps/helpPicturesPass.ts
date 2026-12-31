// Works out the pictures on verses kept passages take along
// (docs/offline-content-plan.md section 8) from the books of pictures this
// phone holds, and tells the store (helpPictures.ts). Loaded when the helps
// pass first runs (useHelpsAhead.ts), not with the app.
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
import { helpPicturesKnown, setHelpPictures } from './helpPictures';
import { articlesByChapter, picturesByChapter, picturesFor, type PictureFile } from './helpPicturesModel';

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
    if (helpPicturesKnown(key)) return;
    byUnit = new Map();
  }
  setHelpPictures(key, byUnit);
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
      const items = await readAskedItems({ org: org.state, media: org.media, state, unitIds: g.unitIds, bibles: [], guides: new Map() }, { orgId, online: false });
      const index = new Map<string, PictureFile[]>();
      for (const item of items) {
        if (item.kind !== 'helps' || !choiceIncludes(g.choice, 'helps', item.itemId)) continue;
        for (const d of item.docs) {
          const doc = await heldDoc(d.hash).catch(() => null);
          if (doc?.format === 'helpBook@1') picturesByChapter(doc, index);
          if (doc?.format === 'dictionaryPart@1') articlesByChapter(doc, index);
        }
      }
      if (index.size === 0) continue;
      for (const unitId of g.unitIds) {
        const range = unitCoordinates(unitId);
        if (!range) continue;
        const files = picturesFor(index, range.book, chaptersOf(range)).flatMap((f): GuideFile[] =>
          isStoredFormat(f.format) ? [{ hash: f.hash, format: f.format, ...(f.url ? { url: f.url } : {}) }] : []);
        if (files.length) byUnit.set(unitId, files);
      }
    }
  }
  return byUnit;
}

// Takes kept passages' study pictures and audio along (decisions.md 61):
// mounted once with the app, it finds each kept passage's guide and hands
// its addresses to `studyFiles.ts`, which downloads what is missing while
// connected, and the files a guide names by hash (a team's own, and FIA's) to
// `guideFilesAhead.ts`, which fetches them into the blob store. Draws nothing.
//
// Every passage kept on this device (`referenceUnits`): the person's own, and
// those chosen one by one or a book at a time. One guide names about a dozen
// files, so a whole book's are over a thousand: studyFiles.ts tells screens
// of their arrival at most twice a second
// (docs/decisions/2026-11-20-a-book-has-its-own-download-button.md, amended).
import { keyTermPictureFiles, ORG_STREAM, sharedRecordingsLinked } from '@langquest-next/core';
import { Suspense, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { referenceUnits } from '../sync/offlineModel';
import { useStudyGuideSet } from './useStudyGuides';
import { setStudyWanted, STUDY_FILES_OFFLINE, studyUrls } from './studyFiles';
import { guideStoredFiles, setGuideFilesWanted, type GuideFile } from './guideFilesAhead';
import { wishListWhole } from './prefetchModel';
import { useSlowly } from '../ui/useSlowly';
import { useKeptCounted } from '../sync/useKeptOffline';
import { useVideosAhead } from './videosAhead';
import { helpPicturesOf, onHelpPictures } from '../helps/helpPictures';
import { WordFilesFinder } from '../keyTerms/WordFilesFinder';
import type { WordFilesAhead } from '../keyTerms/useWordFilesAhead';
import { useContentChoice } from '../sync/useContentChoice';
import { isStoredFormat } from '../storage/storedFile';

/** How far behind the language the looking up may run. */
const FOLLOW_MS = 3000;

const NO_UNITS: string[] = [];
/** The name the shared words' recordings are kept under in the list of wanted files: no passage's id. */
const SHARED_WORDS = ':shared-words';
/** And the pictures on the language's key words. */
const WORD_PICTURES = ':key-word-pictures';

export function StudyPrefetch(props: { ctx: Ctx }) {
  const { ctx } = props;
  const state = ctx.language.state;
  const { keptUnits, scope } = ctx.language.blobs;
  const counted = useKeptCounted(ctx);
  // Worked out when the scope or the kept units change, not on every render of the app root.
  // The default scope comes worked out from the phone's table too (decisions.md 143).
  const key = useMemo(() => {
    if (!state || !STUDY_FILES_OFFLINE) return '';
    return [...referenceUnits({ scope, keptUnits })].sort().join(',');
  }, [state, scope, keptUnits]);
  // Keyed by the scope's members, so a new fold with the same scope finds the same guides.
  const unitIds = useMemo(() => (key ? key.split(',') : []), [key]);
  // The looking up follows the language a few seconds behind: a sync changes it many times a second,
  // and what a guide is chosen by (the template, what is recommended or linked) seldom changes at all.
  // Matching 97 passages on every change took most of half a second each time. The first state is
  // taken at once, so nothing waits when the language opens.
  const slow = useSlowly(state, FOLLOW_MS);
  // Each kept passage takes along what its own choice includes (docs/offline-content-plan.md section 2, sync/contentChoice.ts):
  // a passage whose choice leaves out both guides and videos has no guide read for it at all.
  const content = useContentChoice(ctx);
  const { includes } = content;
  // By their members, as the kept passages are above: a choice read again that says the same looks nothing up again.
  const guideKey = unitIds.filter((u) => includes(u, 'guides') || includes(u, 'videos')).join(',');
  const videoKey = unitIds.filter((u) => includes(u, 'videos')).join(',');
  const guideUnits = useMemo(() => (guideKey ? guideKey.split(',') : []), [guideKey]);
  const videoUnits = useMemo(() => (videoKey ? videoKey.split(',') : []), [videoKey]);
  const guideSet = useStudyGuideSet(ctx, guideUnits, { state: slow ?? state });
  const { guides, chosen } = guideSet;
  // A passage that takes no guide along is looked up already: it wants none of a guide's files.
  const lookedUp = useMemo(() => new Set([...guideSet.lookedUp, ...unitIds.filter((u) => !guideUnits.includes(u))]), [guideSet.lookedUp, unitIds, guideUnits]);
  const online = ctx.language.online !== false;
  const { orgId, languageId } = ctx.language;
  // The list names every file the kept passages need only once the language has counted what it keeps (the
  // kept list and the scope are empty until then) and every kept passage's guide has been looked up: only
  // then may study files no kept passage needs be cleared (studyFiles.ts).
  // Their videos' phone copies and still pictures too, where videos download on this phone
  // (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md).
  // The guides' films too: the guides are looked up here already, so the finder does not look them up again.
  const videos = useVideosAhead(ctx, STUDY_FILES_OFFLINE ? videoUnits : [], videoUnits.length > 0, guideSet);
  // And the recordings of the key words linked to their chapters, where a passage's download includes the list
  // (docs/offline-content-plan.md section 8): before 2026-12-11 a word's recording came only when it was tapped.
  // Every kept passage is asked where the admins offer the type: one whose choice turns the type off may still have a
  // list of its own switched on, which the finder reads list by list.
  const helpUnits = STUDY_FILES_OFFLINE && content.offered('helps') ? unitIds : NO_UNITS;
  const [words, setWords] = useState<WordFilesAhead | null>(null);
  const wordsReady = helpUnits.length === 0 || words?.ready === true;
  const wordFiles = helpUnits.length > 0 ? words?.byUnit : undefined;
  // And LangQuest's copies of the pictures on their chapters (UBS's), which the helps pass finds from the books this
  // phone holds (helps/helpPictures.ts). Until a pass has run for this language the list is not whole.
  const pictureFiles = useSyncExternalStore(onHelpPictures, () => helpPicturesOf(orgId, languageId), () => null);
  const picturesReady = helpUnits.length === 0 || pictureFiles !== null;
  // The organization's shared words the language's own words share a row with: their recordings, so a word can be
  // heard offline without having been played online first (docs/offline-content-plan.md section 8). They belong to
  // no passage, so they are kept under a name of their own while the phone keeps any passage of the language.
  const following = slow ?? state;
  const sharedWords = ctx.org.state?.sharedKeyTerms;
  const sharedFiles = useMemo((): GuideFile[] => {
    if (!STUDY_FILES_OFFLINE || !following || !sharedWords || unitIds.length === 0) return [];
    return sharedRecordingsLinked(sharedWords, following.sharedLinks, Object.keys(following.keyTerms));
  }, [following, sharedWords, unitIds.length]);
  // The pictures on the language's key words (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md), kept the
  // same way: a team's own from the language's files, the reference material's from LangQuest's copy. Not their videos.
  const wordPictures = useMemo((): GuideFile[] => {
    if (!STUDY_FILES_OFFLINE || !following || !languageId || unitIds.length === 0) return [];
    return keyTermPictureFiles(following.keyTerms).flatMap((f) => (isStoredFormat(f.format)
      ? [{ hash: f.hash, format: f.format, type: 'helps' as const, ...(f.own ? { streamId: languageId } : { streamId: ORG_STREAM }) }] : []));
  }, [following, languageId, unitIds.length]);
  // Whole only once the phone's choices are read: until then a passage's choice is not known, and nothing may be cleared.
  const complete = content.ready && wishListWhole({ open: !!state, counted, unitIds, lookedUp }) && videos.ready && wordsReady && picturesReady;
  useEffect(() => {
    if (!STUDY_FILES_OFFLINE) return;
    const next = new Map<string, string[]>();
    // A team's own guide's files, named by hash, go to the blob store (guideFilesAhead.ts, 2026-11-24).
    const stored = new Map<string, GuideFile[]>();
    for (const [unitId, guide] of guides) {
      // Its text, pictures and step recordings, where the passage's choice includes its guide; its films are videos' below.
      if (!includes(unitId, 'guides', chosen.get(unitId)?.item)) { next.set(unitId, []); continue; }
      next.set(unitId, studyUrls(guide));
      const files = guideStoredFiles(guide);
      if (files.length) stored.set(unitId, files);
    }
    // Each file says the type of the download's list it comes with, so a download's sheet counts it there
    // (sync/bookDownloadModel.ts `downloadPartsOf`); a guide's are a guide's when not said.
    for (const [unitId, films] of videos.byUnit) {
      const files: GuideFile[] = films.flatMap((f) => [
        { hash: f.hash, format: f.format, type: 'videos' as const }, ...(f.poster ? [{ hash: f.poster, format: 'jpg' as const, type: 'videos' as const }] : [])
      ]);
      stored.set(unitId, [...(stored.get(unitId) ?? []), ...files]);
    }
    if (sharedFiles.length) stored.set(SHARED_WORDS, sharedFiles.map((f) => ({ ...f, type: 'helps' as const })));
    if (wordPictures.length) stored.set(WORD_PICTURES, wordPictures);
    for (const more of [wordFiles, helpUnits.length > 0 ? pictureFiles : null]) {
      for (const [unitId, files] of more ?? []) {
        const have = stored.get(unitId) ?? [];
        const named = new Set(have.map((f) => f.hash));
        stored.set(unitId, [...have, ...files.filter((f) => !named.has(f.hash)).map((f) => ({ ...f, type: 'helps' as const }))]);
      }
    }
    // A passage with no guide here counts as having none only once its documents have been read: until
    // then it may have one, and its study files are not counted as here (decisions.md 166).
    setStudyWanted(next, online, { orgId, languageId }, lookedUp, complete);
    setGuideFilesWanted(stored, online, orgId, { orgId, languageId }, complete);
  }, [guides, chosen, includes, lookedUp, online, orgId, languageId, complete, videos.byUnit, wordFiles, pictureFiles, helpUnits.length, sharedFiles, wordPictures]);
  return (
    <>
      {videos.finder}
      {helpUnits.length > 0 ? <Suspense fallback={null}><WordFilesFinder ctx={ctx} unitIds={helpUnits} includes={includes} onChange={setWords} /></Suspense> : null}
    </>
  );
}

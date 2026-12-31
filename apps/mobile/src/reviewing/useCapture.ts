// Review it and Already happened, as they stand (screens/review.tsx Capture;
// REV-0..8, ADR-028, ADR-029): the passage and check, the review being made
// (useReviewState.ts), the request and version it answers, the check's helps
// and Background, and a phone's Back one step at a time (decision 137). It
// works while the passage loads; useReviewing.ts has the rest once it is here.
import {
  checkShows, keyTermLinksFor, keyTermsFor, languageName, madeFromStep, newestContent, questionsForKind, RECORD_STEP, SHOWN, type KindDef, type PassageNote
} from '@langquest-next/core';
import { useEffect, useMemo, useState } from 'react';
import { useHardwareBack } from '../ui/useHardwareBack';
import { unheardOf } from '../audio/clipReachModel';
import { useClipsReach } from '../audio/useClipsReach';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { useLayout } from '../ui/useLayout';
import { versionTitle, type PassageView } from '../passage/passageView';
import { usePassage } from '../passage/usePassage';
import {
  earlierReviews, noteAnchorText, requestFor, reviewStages, reviewUnheard, stageBack, stageShown, toCompareFor
} from './capture';
import { useHoldHint } from './useHoldHint';
import { usePartVerses } from '../passage/useVerses';
import { checkName } from '../flows/kindsModel';
import { useCheckHelpRows, type HelpRow as CheckHelpRow } from '../checks/useCheckHelpRows';
import { useKnownLanguages } from '../account/useKnownLanguages';
import { knownFirst } from '../reference/knownModel';
import { useDictionaries } from '../helps/useDictionaries';
import { useOfferedSources } from '../sources/useSourceChoice';
import { useUsage } from '../sources/useUsage';
import { useStudyGuide } from '../study/useStudyGuides';
import type { StudyGuide } from '../study/guides';
import { studyProgress } from '../study/progress';
import { draftKey } from '../drafts/draftModel';
import { useReviewState } from './useReviewState';
import { noteIn, type NotePlace } from '../recording/notePlace';
import { anyFrom, fromFilter } from '../checks/showsModel';
import { reviewCounts, reviewWords } from '../keyTerms/reviewWordsModel';
import { useCheckKeyWords } from '../keyTerms/useCheckKeyWords';

/** No version yet: nothing to ask the file store about. */
const NO_PARTS: readonly string[] = [];

/** The sheets a review opens, one at a time. */
export type ReviewSheet = 'background' | 'who' | 'details' | 'say' | 'retell' | 'goesTo';

/** The review being made on the screen, kept as a draft as it changes; `v` and `kind` are missing while the passage loads. */
export function useCapture(ctx: Ctx, logged: boolean) {
  const v = usePassage(ctx);
  const actorId = ctx.session.actorId;
  // Opened without a check: the passage's next one when it loads. It stays that one, whatever a teammate finishes meanwhile.
  const [nextKind, setNextKind] = useState<string | null>(null);
  if (v && nextKind === null) setNextKind(v.p.next?.step.kindIds[0] ?? v.p.flow.steps[0]?.kindIds[0] ?? 'peer');
  const kindId = ctx.params['kindId'] ?? nextKind ?? 'peer';
  const kind = v?.kind(kindId);
  const makes = logged ? kind?.produces : undefined;

  const [whyOn, setWhy] = useState(false);
  const [sheet, setSheet] = useState<ReviewSheet | null>(null);
  // The first-time hint on the first part: a hold on anything puts it away.
  const hint = useHoldHint(actorId);
  // The check's helps (decision 91), and a Bible one of them opens in Background.
  const helps = useCheckHelpRows(ctx, v?.state, kindId);
  // The languages the reviewer knows first (Me → Languages I know); the rest wait under Other languages.
  const { knows } = useKnownLanguages(actorId);
  const helpsByKnown = useMemo(() => knownFirst(helps, (h) => h.language, knows), [helps, knows]);
  const [otherHelps, setOtherHelps] = useState(false);
  // The team's dictionaries, when this check shows them (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md).
  const dictionaries = useDictionaries(ctx);
  const [bible, setBible] = useState<string | null>(null);
  // A key-word list on the check (decision 172): its words on the passage, and how many the team has a word for.
  const [wordsOf, setWordsOf] = useState<string | null>(null);
  const listsHere = useCheckKeyWords(ctx, helps.some((h) => 'words' in h.open) ? v?.unitId : null);
  const ownWords = useMemo(() => (v?.state ? keyTermsFor(v.state) : []), [v?.state]);
  const wordsLine = (itemId: string): string | undefined => {
    const rows = reviewWords(listsHere.words.filter((w) => w.list.itemId === itemId), ownWords, new Set());
    if (!rows.length) return undefined;
    const { here, have } = reviewCounts(rows);
    return t('keyTerms.review.rowSub', { count: here, have, language: v ? languageName(ctx.org.state, v.languageId) : '' });
  };
  const openHelp = (h: CheckHelpRow) => {
    if ('words' in h.open) { setWordsOf(h.open.words); return; }
    if ('bible' in h.open) { setBible(h.open.bible); setSheet('background'); return; }
    if (h.open.screen === 'study_guide') return ctx.go('study_guide', { unitId: v!.unitId, languageId: v!.languageId });
    ctx.go('material_editor', h.open.params);
  };
  // A wide window names the passage in the crumbs above the title, so the title is the kind.
  const wide = useLayout().kind !== 'phone';

  const vp = v?.p;
  const requestParam = ctx.params['requestId'];
  const request = useMemo(() => vp ? requestFor(vp, kindId, actorId, { ...(requestParam ? { requestId: requestParam } : {}), mineOnly: logged }) : undefined,
    [vp, kindId, actorId, requestParam, logged]);
  // A back translation of a back translation, added to the record, is made from the newest that step made,
  // and so from that one's version (docs/decisions/2026-12-04-back-translation-in-stages.md).
  const fromStep = v && logged ? madeFromStep(v.kinds, kindId) : undefined;
  const source = v && fromStep ? newestContent(v.p, fromStep) : undefined;
  // A check asked about one version hears that version, not the latest (docs/decisions/2026-12-02-ask-for-review-on-any-version.md).
  const opened = ctx.params['takeId'];
  // Everything said, answered, chosen or recorded here is a draft only you see, kept as you go
  // (decision 127): Back and ✕ leave it, opening this review again brings it back, sending drops it.
  const { said, change, draft, about: version } = useReviewState(
    v ? draftKey('review', actorId, v.languageId, v.unitId, kindId, logged ? 'logged' : 'live') : null, vp, opened, request?.takeId ?? source?.takeId
  );
  // Each of its voice answers and notes, with the version it is about: a draft is one check's, and an answer about an
  // earlier version does not come back in the next one's.
  const noteAt = (note: string): NotePlace => ({ ...noteIn(draft, note), loaded: draft.loaded && !!version, ...(version ? { takeId: version.takeId } : {}) });
  // A version that cannot be heard on this device is not checked from here (LAN-317,
  // docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md): Listen says why and holds the way
  // forward, and a draft left at a question or at Decide opens on Listen until the recording plays here.
  const unheard = reviewUnheard({ logged, played: !!said.played, why: unheardOf(useClipsReach(ctx.language, version?.cardHashes ?? NO_PARTS)) });
  // The verses each part holds: a note at a moment can name one (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
  const partVerses = usePartVerses(ctx, v?.state, v?.unitId, version?.cardHashes ?? NO_PARTS);
  const why = whyOn && !unheard;
  const stageNow = stageShown(said.stage, !!unheard);

  const vState = v?.state;
  const questions = useMemo(() => vState ? questionsForKind(vState, kindId, request) : [], [vState, kindId, request]);
  const guide = useStudyGuide(ctx, v?.unitId);
  // What the check shows (decisions.md 130): Background has only that, and is not there when it shows nothing.
  const shows = useMemo(() => (vState ? { ...checkShows(vState, kindId), notes: anyFrom(vState, kindId, 'notes'), earlier: anyFrom(vState, kindId, 'earlier') } : null), [vState, kindId]);
  const earlierFrom = useMemo(() => (vState ? fromFilter(vState, kindId, 'earlier') : undefined), [vState, kindId]);
  const anyShown = !!shows && SHOWN.some((w) => shows[w]);
  const context = useMemo(() => v && version && kind ? backgroundFor(v, kindId, version.takeId, guide) : null,
    [v?.state, v?.p, kindId, version?.takeId, kind, guide]); // eslint-disable-line react-hooks/exhaustive-deps -- v is new on every draw; what backgroundFor reads of it (state, p, kinds) follows v.state and v.p
  // What the Background offered and what was opened go on the record with the review (docs/reference-material.md).
  const usage = useUsage();
  const shown = !!context && anyShown;
  useOfferedSources(ctx, shown ? v?.unitId : undefined, shown ? v?.languageId : undefined, shown ? usage : undefined);
  const guideItem = guide ? guide.id.split('~')[0] ?? guide.id : null;
  useEffect(() => {
    if (shown && guide && guideItem) usage.offer([{ itemId: guideItem, name: `${guide.pattern} · ${guide.passage}`, kind: 'guide', opened: false, ref: guide.passage }]);
  }, [shown, guide, guideItem, usage]);

  // A phone's Back goes one step back (decision 137): from "What should change?" to Decide, as its arrow does;
  // else the question before, then the stage before. From Listen it leaves, and the draft stays.
  const stepBack = stageBack(reviewStages({ questions: questions.length, logged, makes: !!makes }), stageNow, said.qi, questions.length);
  useHardwareBack(why || !!stepBack, () => {
    if (why) setWhy(false);
    else if (stepBack) change(stepBack);
  });
  return {
    v, actorId, kindId, kind, makes, request, source, version, opened, unheard, partVerses, why, setWhy, stageNow, wide, said, change, draft, noteAt,
    questions, guide, shows, earlierFrom, anyShown, context, usage, guideItem, hint, helps, helpsByKnown, otherHelps, setOtherHelps, dictionaries,
    wordsLine, openHelp, bible, setBible, wordsOf, setWordsOf, sheet, setSheet
  };
}

/** A review whose passage, check and version are here. */
export type OpenCapture = ReturnType<typeof useCapture> & {
  v: PassageView; kind: KindDef; version: NonNullable<ReturnType<typeof useCapture>['version']>;
};

/** The background a reviewer may open, or null when the kind withholds it (REV-1, REV-4). */
function backgroundFor(v: PassageView, kindId: string, takeId: string, guide: StudyGuide | null) {
  const { state, p } = v;
  // The key words tied to this version, each with the translator's note on it for this version.
  const links = keyTermLinksFor(state, takeId);
  const terms = links.map((l) => l.term);
  // Notes and earlier reviews from the steps this check shows (decisions.md 130).
  const notesFrom = fromFilter(state, kindId, 'notes');
  const earlierFrom = fromFilter(state, kindId, 'earlier');
  const notes = p.notes.filter((n) => n.anchor.kind !== 'study' && notesFrom(n.kindId ?? RECORD_STEP));
  const versionN = (id: string) => p.versions.find((x) => x.takeId === id)?.n;
  const anchor = (n: PassageNote) => noteAnchorText(n.anchor, { term: (id) => state.keyTerms[id]?.term, versionN });
  const olderVersion = (n: PassageNote) => {
    const on = n.onTakeId ? versionN(n.onTakeId) : undefined;
    return n.onTakeId && n.onTakeId !== takeId && on ? versionTitle(on) : undefined;
  };
  const study = guide ? studyProgress(state, p, guide) : null;
  const compare = toCompareFor(p, v.kinds, kindId);
  // What that content was itself made from, so a check of the English hears the Swahili it was said from.
  const from = compare?.about ? p.reviews.find((r) => r.id === compare.about!.reviewId) : undefined;
  const madeFrom = from ? { review: from, language: v.kind(from.kindId).produces?.into ?? checkName(from.kindId, v.kinds) } : undefined;
  const earlier = earlierReviews(p, v.kinds, kindId).filter((r) => earlierFrom(r.kindId));
  return { terms, links, notes, anchor, olderVersion, study, compare, madeFrom, earlier };
}

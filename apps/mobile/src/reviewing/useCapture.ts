// Review it and Already happened, as they stand (screens/review.tsx Capture;
// REV-0..8, ADR-028, ADR-029): the passage and check, everything said,
// answered, chosen and recorded, the draft that keeps it (decision 127), the
// request and version it answers, the check's helps and Background, and a
// phone's Back one step at a time (decision 137). The screen draws them.
import {
  checkShows, keyTermLinksFor, keyTermsFor, languageName, madeFromStep, newestContent, questionsForKind, RECORD_STEP, SHOWN, type Card as AudioCard,
  type PassageNote
} from '@langquest-next/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useHardwareBack } from '../ui/useHardwareBack';
import { unheardOf } from '../audio/clipReachModel';
import { useClipsReach } from '../audio/useClipsReach';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { useLayout } from '../ui/useLayout';
import { versionTitle, type PassageView } from '../passage/passageView';
import { usePassage } from '../passage/usePassage';
import {
  earlierReviews, noteAnchorText, requestFor, reviewStages, reviewUnheard, stageBack, stageShown, toCompareFor, versionFor, type Answers, type Skips,
  type StageId, type VoiceAnswer
} from './capture';
import type { Noting } from './notesOn';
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
import { useDraft } from '../drafts/useDraft';
import { isStoredReview, reviewDraftOf, reviewStateOf, type ReviewDraft, type ReviewNote, type ReviewState } from './reviewDraft';
import { anyFrom, fromFilter } from '../checks/showsModel';
import { reviewCounts, reviewWords } from '../keyTerms/reviewWordsModel';
import { useCheckKeyWords } from '../keyTerms/useCheckKeyWords';

/** No version yet: nothing to ask the file store about. */
const NO_PARTS: readonly string[] = [];

/** The review being made on the screen, kept as a draft as it changes; `v` and `kind` are missing while the passage loads. */
export function useCapture(ctx: Ctx, logged: boolean) {
  const v = usePassage(ctx);
  const actorId = ctx.session.actorId;
  const kindId = ctx.params['kindId'] ?? (v ? v.p.next?.step.kindIds[0] ?? v.p.flow.steps[0]?.kindIds[0] ?? 'peer' : 'peer');
  const kind = v?.kind(kindId);
  const makes = logged ? kind?.produces : undefined;

  const [takeId, setTakeId] = useState<string | undefined>(ctx.params['takeId']);
  const [answers, setAnswers] = useState<Answers>({});
  const [voice, setVoice] = useState<Record<string, VoiceAnswer>>({});
  const [typing, setTyping] = useState<Record<string, boolean>>({});
  const [skipped, setSkipped] = useState<Skips>({});
  const [skipFor, setSkipFor] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [feedback, setFeedback] = useState<VoiceAnswer | null>(null);
  const [typeFeedback, setTypeFeedback] = useState(false);
  const [moments, setMoments] = useState<(VoiceAnswer & { atMs: number })[]>([]);
  const [people, setPeople] = useState(0);
  const [givenBy, setGivenBy] = useState('');
  const [place, setPlace] = useState('');
  const [evidence, setEvidence] = useState<VoiceAnswer | null>(null);
  const [whoSaid, setWhoSaid] = useState<VoiceAnswer | null>(null);
  const [made, setMade] = useState<AudioCard[]>([]);
  /** The version has been played here: Decide says when it has not. */
  const [played, setPlayed] = useState(false);
  /** What was said is about what should change: Looks good asks before sending it with a yes. */
  const [saidForChange, setSaidForChange] = useState(false);
  /** Looks good was tapped with words about what should change: send them too, or leave them out. */
  const [askChange, setAskChange] = useState(false);
  const [busy, setBusy] = useState(false);
  // Where you are in the review, kept with the draft: Back from a key term or the study, or opening it again, returns here.
  const [stageId, setStageId] = useState<StageId>('listen');
  const [qi, setQi] = useState(0);
  const [whyOn, setWhy] = useState(false);
  // Needs changes sent to whoever made the back translation this check hears, not to the translator.
  const [toBt, setToBt] = useState(false);
  const [sheet, setSheet] = useState<'background' | 'who' | 'details' | 'say' | 'retell' | 'goesTo' | null>(null);
  // A note being written on a part, a help or another note (decisions.md 149).
  const [noting, setNoting] = useState<Noting | null>(null);
  // Everything noted while reviewing: part of the review, sent with the verdict (decisions.md 149).
  const [notes, setNotes] = useState<ReviewNote[]>([]);
  // Feedback at the bottom of Listen and Decide, open or closed on both; and the note in it being changed.
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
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
  const version = v ? versionFor(v.p, takeId ?? request?.takeId ?? source?.takeId) : undefined;
  // A version that cannot be heard on this device is not checked from here (LAN-317,
  // docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md): Listen says why and holds the way
  // forward, and a draft left at a question or at Decide opens on Listen until the recording plays here.
  const unheard = reviewUnheard({ logged, played, why: unheardOf(useClipsReach(ctx.language, version?.cardHashes ?? NO_PARTS)) });
  // The verses each part holds: a note at a moment can name one (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
  const partVerses = usePartVerses(ctx, v?.state, v?.unitId, version?.cardHashes ?? NO_PARTS);
  const why = whyOn && !unheard;
  const stageNow = stageShown(stageId, !!unheard);

  // Everything said, answered, chosen or recorded here is a draft only you see, kept as you go
  // (decision 127): Back and ✕ leave it, opening this review again brings it back, sending drops it.
  const opened = ctx.params['takeId'];
  const draft = useDraft<ReviewDraft | null>(v ? draftKey('review', actorId, v.languageId, v.unitId, kindId, logged ? 'logged' : 'live') : null, null, isStoredReview);
  const setDraft = draft.set;
  const onScreen: ReviewState = {
    takeId, stage: stageId, qi, answers, voice, typing, skipped, comment, feedback, typeFeedback, moments, notes, people, givenBy, place, evidence, whoSaid, made,
    played, saidForChange
  };
  const kept = JSON.stringify(reviewDraftOf(onScreen, version?.takeId, opened));
  // What the draft holds: written when the screen holds something else, so a draft not yet read is never written over.
  const stored = useRef('null');
  useEffect(() => {
    const d = draft.value;
    if (draft.restoredAt === null || !d || !v) return;
    const back = reviewStateOf(d, v.p.versions.map((x) => x.takeId), opened, versionFor(v.p, opened)?.takeId);
    // Its version is gone: the review starts fresh.
    if (!back) { stored.current = 'null'; setDraft(null); return; }
    stored.current = JSON.stringify(d);
    setTakeId(back.takeId); setStageId(back.stage); setQi(back.qi); setAnswers(back.answers); setVoice(back.voice); setTyping(back.typing);
    setSkipped(back.skipped); setComment(back.comment); setFeedback(back.feedback); setTypeFeedback(back.typeFeedback); setMoments(back.moments); setNotes(back.notes);
    setPeople(back.people); setGivenBy(back.givenBy); setPlace(back.place); setEvidence(back.evidence); setWhoSaid(back.whoSaid ?? null); setMade(back.made);
    setPlayed(!!back.played); setSaidForChange(!!back.saidForChange);
  }, [draft.restoredAt]); // eslint-disable-line react-hooks/exhaustive-deps -- once per draft read: what it brings back is that read's value, versions and params
  useEffect(() => {
    if (kept === stored.current) return;
    stored.current = kept;
    setDraft(JSON.parse(kept) as ReviewDraft | null);
  }, [kept, setDraft]);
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
  const stepBack = stageBack(reviewStages({ questions: questions.length, logged, makes: !!makes }), stageNow, qi, questions.length);
  useHardwareBack(why || !!stepBack, () => {
    if (why) setWhy(false);
    else if (stepBack) { setStageId(stepBack.stage); setQi(stepBack.qi); }
  });
  return {
    v, actorId, kindId, kind, makes, request, source, version, opened, unheard, partVerses, why, stageNow, wide,
    draft, onScreen, questions, guide, shows, earlierFrom, anyShown, context, usage, guideItem,
    hint, helps, helpsByKnown, otherHelps, setOtherHelps, dictionaries, wordsLine, openHelp, bible, setBible, wordsOf, setWordsOf,
    setTakeId, answers, setAnswers, voice, setVoice, typing, setTyping, skipped, setSkipped, skipFor, setSkipFor,
    comment, setComment, feedback, setFeedback, typeFeedback, setTypeFeedback, moments, setMoments,
    people, setPeople, givenBy, setGivenBy, place, setPlace, evidence, setEvidence, whoSaid, setWhoSaid, made, setMade,
    played, setPlayed, saidForChange, setSaidForChange, askChange, setAskChange, busy, setBusy,
    setStageId, qi, setQi, setWhy, toBt, setToBt, sheet, setSheet, noting, setNoting,
    notes, setNotes, feedbackOpen, setFeedbackOpen, editing, setEditing
  };
}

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

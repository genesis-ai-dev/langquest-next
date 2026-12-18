// What the passage record (screens/passage.tsx `PassageRecord`) shows for a
// state and a person: what they may do, the main button, the ways forward
// on "Something else?", and a step sheet's rows and buttons. Pure, so the
// role-by-passage matrices of docs/ui-test-suite/05-passage-record.md are
// held here (test/passageRecordMatrix.test.ts, docs/testing.md layer 3) and
// the screen only draws them.
import {
  draftsBy, feedbackIsMine, isCompleteState,
  type FlowStepStatus, type KindDef, type KindStatus, type LanguageState, type OrgState, type PassageLines, type PassageNote, type PassageState,
  type RecordEntry, type ReviewView
} from '@langquest-next/core';
import type { ScreenId } from '../shell/flow';
import { t } from '../i18n';
import type { IconName } from '../ui/kit';
import { andList, feedbackSource, kindInSentence, versionTitle, when } from './passageView';
import { formatNumber } from '../i18n/format';
import type { GuideWait } from '../study/prefetchModel';
import { studySummary, type StudyProgress } from '../study/progress';
import { canGo, type Session } from '../shell/session';
import { checkName, stepTitle } from '../flows/kindsModel';
import { noGuideInLine } from '../reference/guideSets';
import type { PathInput, PathStep } from './pathModel';
import {
  elseChoices, kindCleared, kindRowActions, kindRowSub, type listenersOf, openCheckFor, sendTargetLabel, stepSheetSub,
  type KindRowCan, type MineFn, type NameFn, type RowAction
} from './recordTextModel';
import { usualTargetFor, type UsualTarget } from './sendTarget';

export interface RecordCan extends KindRowCan {
  record: boolean;
  override: boolean;
  undo: boolean;
  withdraw: boolean;
  note: boolean;
  keep: boolean;
}

/** What the person looking may do on a passage's record, from their privileges here. */
export function recordCan(s: Session): RecordCan {
  // Looking in, read-only (decisions.md 158): an admin's privileges still hold
  // assign_work and override_checkpoints, but nothing here is offered, so no
  // sheet, Something else? or Undo suggests a check could be asked, logged or moved past.
  if (s.readOnly) return { record: false, review: false, ask: false, log: false, skip: false, override: false, undo: false, withdraw: false, note: false, keep: false };
  return {
    record: canGo(s, 'passage_record', 'workspace'),
    review: canGo(s, 'passage_record', 'review_capture'),
    ask: canGo(s, 'passage_record', 'ask_someone'),
    log: canGo(s, 'passage_record', 'add_record'),
    skip: s.can('translate') || s.can('review') || s.can('assign_work'),
    override: s.can('override_checkpoints'),
    undo: s.can('translate') || s.can('review') || s.can('assign_work') || s.can('override_checkpoints'),
    withdraw: s.can('send_to_reviewers') || s.can('assign_work'),
    note: s.can('translate') || s.can('review') || s.can('fill_reference'),
    keep: s.can('translate')
  };
}

/**
 * May the team's check rows on the path open their step sheet? Only for someone who can do
 * something there, and only once a version is published: before that there is
 * nothing to check, and each row's status already says when it comes (LAN-127).
 */
export function teamStepsOpen(can: RecordCan, p?: Pick<PassageState, 'versions'>): boolean {
  if (p && p.versions.length === 0) return false;
  return can.ask || can.log || can.review;
}

/** Where each of the flow's checks usually goes; only whoever asks (the version's author) sends a version on (ADR-029). */
export function usualTargets(
  state: LanguageState, org: OrgState | null, o: { p: PassageState; languageId: string; me: string; asker: boolean; lines: PassageLines }
): Record<string, UsualTarget | undefined> {
  const out: Record<string, UsualTarget | undefined> = {};
  if (!o.asker) return out;
  for (const kindId of new Set(o.p.flow.steps.flatMap((st) => st.kindIds))) {
    out[kindId] = usualTargetFor(state, org, { languageId: o.languageId, kindId, me: o.me, lines: o.lines });
  }
  return out;
}

/** The path's input (pathModel.ts) as the record builds it: who each check was asked of, as people say it. */
export function recordPathInput(o: {
  p: PassageState; kinds: KindDef[]; me: string; name: NameFn; teamName: (teamId: string) => string | undefined;
  study?: PathInput['study']; latestSeconds?: number; latestVerses?: string | null;
  /** The language's name (pathModel.ts PathInput `language`). */ language?: string;
}): PathInput {
  const { p } = o;
  return {
    p, kinds: o.kinds, me: o.me, name: o.name, when,
    ...(o.language ? { language: o.language } : {}),
    study: o.study ?? null,
    latestSeconds: o.latestSeconds ?? 0,
    latestVerses: o.latestVerses ?? null,
    askedName: (kindId) => {
      const r = p.openRequests.find((x) => x.what === 'review' && x.kindId === kindId);
      if (!r) return undefined;
      // A check's team reads as one (decision 91): "asked the Peer check team".
      if (r.teamId) { const team = o.teamName(r.teamId) ?? r.team?.name; return team ? t('passage.record.theTeam', { team }) : undefined; }
      return r.profileId ? o.name(r.profileId, true) : r.guest?.name;
    }
  };
}

/** The record's one main button: what it says and where it goes (the screen holds the going). */
export type RecordMain =
  | { id: 'hearFeedback'; label: string; icon: IconName; reviewId: string }
  | { id: 'check'; label: string; icon: IconName; kindId: string; produces: boolean; requestId?: string }
  | { id: 'study'; label: string; icon: IconName }
  | { id: 'record'; label: string; icon: IconName }
  | { id: 'ask'; label: string; icon: IconName; kindId: string };

interface RecordModel {
  /** This person answers feedback on the latest version (its author, who may record and keep). */
  answersMine: boolean;
  /** The feedback "Hear the feedback" is about. */
  feedbackReview: ReviewView | undefined;
  /** This person keeps a draft here. */
  myDraft: boolean;
  /** The checks that happen next, for asking, and those only an earlier version passed; empty unless this person asks. */
  nextKinds: KindStatus[];
  nextKind: KindStatus | undefined;
  main: RecordMain | null;
}

/**
 * The main button, in order: hear the feedback that is yours to answer; do a
 * check you were asked to; study; record; ask for the next check (whoever
 * published); do the next check on someone else's version. None on an
 * earlier section (decision 80), which is kept to be heard.
 */
export function recordModel(o: {
  p: PassageState; kinds: KindDef[]; kind: (id: string) => KindDef; me: string; can: RecordCan; steps: PathStep[]; mine: MineFn;
  /** Whoever just published, or the version's author. */
  asker: boolean;
  /** The next check picked on the ask page. */
  askKindId?: string | null;
  isAuthor: boolean;
  earlier?: boolean;
  /** Nobody else here holds Review (`askCandidates` is empty): its author does the next check (decisions.md 178). */
  alone?: boolean;
  /** Checks this person has a review of kept on this phone, not sent: their button says Continue. */
  reviewDrafts?: ReadonlySet<string>;
}): RecordModel {
  const { p, kinds, me, can } = o;
  const nameOf = (kindId: string) => checkName(kindId, kinds);
  const answersMine = can.record && can.keep && feedbackIsMine(p, me);
  const myDraft = draftsBy(p, me).length > 0;
  const lit = o.steps.find((st) => st.state === 'current');
  const feedbackReview = o.steps.find((st) => st.kind === 'feedback')?.review;
  const nextStep = p.next;
  // Not a check whose feedback waits for its answer: that one goes back to its reviewer once answered.
  const suggested = o.asker && can.ask && nextStep ? nextStep.kinds.filter((k) => !kindCleared(k, nextStep) && !k.request && k.state !== 'suggestions') : [];
  // And, never picked for the person, a check only an earlier version passed (edits never force re-review):
  // the latest may go to it again (docs/decisions/2026-12-11-a-new-version-may-go-to-any-check-again.md).
  const again = (k: KindStatus, s: FlowStepStatus) => kindCleared(k, s) && !k.request && !!p.latest && (!k.review || k.review.versionN < p.latest.n);
  const nextKinds = o.asker && can.ask && nextStep
    ? p.steps.filter((s) => s.index <= nextStep.index && !s.override).flatMap((s) => s.kinds.filter((k) => suggested.includes(k) || again(k, s)))
    : [];
  const nextKind = nextKinds.find((k) => k.kindId === o.askKindId) ?? suggested[0];
  // A check someone asked of this person.
  const myCheck = p.steps.flatMap((st) => st.kinds.map((k) => ({ k, st })))
    .find(({ k }) => k.request && k.request.status === 'open' && !isCompleteState(k.state) && o.mine(k.request));
  // A check this person may do without being asked (the next one, on someone else's version): none while
  // feedback waits on the translator, since the next check is best done on the version they keep.
  const openCheck = openCheckFor(p, { isAuthor: o.isAuthor, canReview: can.review, alone: !!o.alone });
  const check = (kindId: string, requestId?: string): RecordMain => {
    const produces = !!o.kind(kindId).produces;
    const button = !produces && o.reviewDrafts?.has(kindId)
      ? { label: t('passage.page.main.continueCheck', { check: kindInSentence(nameOf(kindId)) }), icon: 'check' as const }
      : doCheckButton(o.kind(kindId), kinds);
    return { id: 'check', kindId, produces, ...(requestId ? { requestId } : {}), ...button };
  };

  // Feedback on what this person made at a step that makes something: they make it again (docs/decisions/2026-12-04-back-translation-in-stages.md).
  const remake = can.review ? p.madeFeedback.find((r) => r.about?.by === me)?.about : undefined;

  let main: RecordMain | null = null;
  if (answersMine && feedbackReview) {
    main = { id: 'hearFeedback', label: t('passage.page.main.hearFeedback'), icon: 'listen', reviewId: feedbackReview.id };
  } else if (remake) {
    main = { id: 'check', kindId: remake.kindId, produces: true, label: t('passage.page.main.again', { action: doCheckButton(o.kind(remake.kindId), kinds).label }), icon: 'globe' };
  } else if (myCheck) {
    main = check(myCheck.k.kindId, myCheck.k.request?.id);
  } else if (lit?.kind === 'study') {
    main = { id: 'study', label: t('passage.page.main.study'), icon: 'star' };
  } else if (lit?.kind === 'record' && can.record) {
    main = { id: 'record', label: myDraft ? t('passage.page.continueRecording') : t('passage.page.main.record'), icon: 'mic' };
  } else if (o.isAuthor && o.alone && openCheck) {
    // Nobody else could be asked: the author does it, and asking stays under Something else? (decisions.md 178).
    main = check(openCheck.kindId);
  } else if (nextKind && can.ask) {
    main = { id: 'ask', label: askForLabel(nextKind.kindId, kinds, p), icon: 'send', kindId: nextKind.kindId };
  } else if (openCheck) {
    main = check(openCheck.kindId);
  }
  if (o.earlier) main = null;
  return { answersMine, feedbackReview, myDraft, nextKinds, nextKind, main };
}

/**
 * The checkpoint a recorded passage is held at, for someone who may move it
 * past and has no main button there (a lead who neither recorded it nor
 * reviews): the record says it waits there and offers moving past, which
 * was only under Something else? (UI audit, finding 90).
 */
export function heldAtCheckpoint(p: PassageState, can: RecordCan, hasMain: boolean): FlowStepStatus | undefined {
  const step = p.next;
  if (!can.override || hasMain || !step) return undefined;
  return step.step.checkpoint && !step.complete && !step.override && !step.lockedBy ? step : undefined;
}

/** The button that does a check now: "Do the peer check", or "Back-translate it" for a check that records. */
export function doCheckButton(kind: KindDef, kinds: KindDef[]): { label: string; icon: IconName } {
  return kind.produces
    // A step that makes something says what it does: "Back-translate it", "Record it".
    ? { label: kind.produces.action || t('passage.page.main.backTranslate'), icon: 'globe' }
    : { label: t('passage.page.main.doCheck', { check: kindInSentence(checkName(kind.id, kinds)) }), icon: 'check' };
}

/** "Waiting on Tom to answer the Peer check feedback.", for everyone but whoever answers it. */
export function waitingOnAnswer(o: { p: PassageState; kinds: KindDef[]; answersMine: boolean; name: NameFn }): string | null {
  const { p } = o;
  if (p.awaitingResponse.length === 0 || o.answersMine) return null;
  return t('passage.page.waitingOnAnswer', {
    name: p.latest ? o.name(p.latest.by, true) : t('passage.record.theTranslator'),
    kinds: feedbackNames(p, o.kinds)
  });
}

/** The checks whose feedback waits for an answer, by their one names: "Peer check and Community check". */
function feedbackNames(p: PassageState, kinds: KindDef[]): string {
  return andList([...new Set(p.awaitingResponse.map((r) => r.kindId))].map((id) => checkName(id, kinds)));
}

/** The step the passage is at, and its first check not yet cleared. */
export function currentCheck(p: PassageState, currentStepId: string | undefined): { step: FlowStepStatus; kind: KindStatus } | undefined {
  const step = p.steps.find((st) => st.step.id === currentStepId);
  const kind = step ? (step.kinds.find((k) => !kindCleared(k, step)) ?? step.kinds[0]) : undefined;
  return step && kind ? { step, kind } : undefined;
}

type ElseOptionId = 'recordSomeone' | 'checkSomeone' | 'myself' | 'already' | 'notNow' | 'newVersion' | 'movePast';
export interface ElseOption { id: ElseOptionId; label: string; sub: string; icon: IconName; kindId?: string; stepId?: string; produces?: boolean }

/**
 * The ways forward on "Something else?" (demo a-else), top to bottom: someone
 * else records it, or does the current check; its author does it themselves
 * (decisions.md 178); it already happened; not now; a new version; move past
 * the checkpoint the passage is at. Notes and What helps here follow as tiles.
 */
export function elseOptions(o: {
  p: PassageState; kinds: KindDef[]; can: RecordCan; current: { step: FlowStepStatus; kind: KindStatus } | undefined;
  answersMine: boolean; myDraft: boolean;
  /** The person looking recorded the latest version. */
  isAuthor?: boolean;
  /** Nobody else here holds Review: the main button already does the check, so it is not offered again here. */
  alone?: boolean;
}): ElseOption[] {
  const { p, can, current } = o;
  const nameOf = (kindId: string) => checkName(kindId, o.kinds);
  const offers = current ? elseChoices(current.kind, current.step, { recorded: p.recorded }) : { ask: false, log: false, skip: false };
  const out: ElseOption[] = [];
  if (!p.recorded && can.ask) {
    out.push({ id: 'recordSomeone', icon: 'people', label: t('passage.else.someoneElse'), sub: t('passage.else.someoneElseRecord') });
  }
  if (current && offers.ask && can.ask) {
    out.push({ id: 'checkSomeone', icon: 'people', label: t('passage.else.someoneElse'), sub: t('passage.else.someoneElseCheck', { kind: nameOf(current.kind.kindId) }), kindId: current.kind.kindId });
  }
  // Doing it yourself: offered to its author, whose main button asks someone (decisions.md 178).
  if (current && offers.log && can.review && o.isAuthor && !o.alone) {
    const produces = !!o.kinds.find((k) => k.id === current.kind.kindId)?.produces;
    out.push({ id: 'myself', icon: produces ? 'globe' : 'check', label: t('passage.else.myself'),
      sub: t(produces ? 'passage.else.myselfMakesSub' : 'passage.else.myselfSub', { kind: nameOf(current.kind.kindId) }), kindId: current.kind.kindId, produces });
  }
  if (current && offers.log && can.log) {
    out.push({ id: 'already', icon: 'check', label: t('passage.else.alreadyDid'), sub: t('passage.else.alreadyDidSub', { check: kindInSentence(nameOf(current.kind.kindId)) }), kindId: current.kind.kindId });
  }
  if (current && offers.skip && can.skip) {
    // Said as what it does: "Not now" closes the Ask page, but this goes on the record (UI audit, finding 88).
    out.push({ id: 'notNow', icon: 'skip', label: t('passage.else.setAside', { check: kindInSentence(nameOf(current.kind.kindId)) }), sub: t('passage.else.setAsideSub'),
      kindId: current.kind.kindId, stepId: current.step.step.id });
  }
  if (can.record && p.recorded && !o.answersMine) {
    out.push({ id: 'newVersion', icon: 'mic', label: o.myDraft ? t('passage.page.continueRecording') : t('passage.else.newVersion'), sub: t('passage.else.newVersionSub') });
  }
  // Moving past is offered at the checkpoint itself, when it is the step the passage is at.
  const locked = can.override && current?.step.step.checkpoint && !current.step.complete && !current.step.override ? current.step : undefined;
  if (locked) {
    out.push({ id: 'movePast', icon: 'lock', label: t('passage.else.movePast'), sub: t('passage.else.movePastSub', { step: stepTitle(locked.step.kindIds, o.kinds) }), stepId: locked.step.id });
  }
  return out;
}

/** The checkpoint a step waits for, by its checks' one names (decision 91). */
function lockedNameFor(p: PassageState, step: FlowStepStatus, kinds: KindDef[]): string | undefined {
  const gate = step.lockedBy ? p.steps.slice(0, step.index).find((st) => st.step.checkpoint && !st.complete && !st.override) : undefined;
  return gate ? stepTitle(gate.step.kindIds, kinds) : undefined;
}

export interface SheetRow {
  status: KindStatus;
  name: string;
  /** The line under its name: state, who, advice. */
  sub: string;
  acts: ReturnType<typeof kindRowActions>;
  /** Plain rather than primary: it is best done after the feedback is answered. */
  waits: boolean;
}

/** The buttons a step sheet's row shows, in order (none once the check needs nothing). */
export function rowButtons(acts: SheetRow['acts']): RowAction[] {
  if (!acts.actionable) return [];
  return [acts.primary, acts.second, ...acts.rest].filter((a): a is RowAction => !!a);
}

/**
 * How many actions a check's row holds beyond its main button, and whether
 * the compact row (on the path) shows its buttons: only with something to
 * do, as the main button and/or More (ADR-029).
 */
export function rowBar(acts: SheetRow['acts'], compact: boolean): { others: number; compactButtons: boolean } {
  const others = (acts.second ? 1 : 0) + acts.rest.length;
  return { others, compactButtons: acts.actionable && compact && (!!acts.primary || others > 0) };
}

/** A team step's sheet: its name, what it waits for, each check with its buttons, and moving past a checkpoint. */
export function stepSheet(o: {
  p: PassageState; kinds: KindDef[]; kind: (id: string) => KindDef; step: FlowStepStatus; can: RecordCan; isAuthor: boolean; me: string;
  mine: MineFn; name: NameFn; teamName: (teamId: string) => string | undefined; targets: Record<string, UsualTarget | undefined>;
  /** Nobody else here holds Review: the author's own review leads each row (decisions.md 178). */
  alone?: boolean;
}): { title: string; sub: string; rows: SheetRow[]; movePast: boolean } {
  const { p, step, kinds } = o;
  const nameOf = (kindId: string) => checkName(kindId, kinds);
  const lockedName = lockedNameFor(p, step, kinds);
  const fbKindIds = p.awaitingResponse.map((r) => r.kindId);
  const fbNames = feedbackNames(p, kinds);
  const rows = step.kinds.map((status): SheetRow => {
    const kind = o.kind(status.kindId);
    const target = o.targets[status.kindId];
    const waitFor = fbKindIds.length && !fbKindIds.includes(status.kindId) ? fbNames : undefined;
    const checkedBy = kind.produces ? nameOf(kind.produces.checkedBy) : undefined;
    const acts = kindRowActions({ status, kind, step, can: o.can, isAuthor: o.isAuthor, me: o.me, mine: o.mine, alone: !!o.alone, ...(target ? { sendTo: sendTargetLabel(target, o.name) } : {}) });
    const sub = kindRowSub({
      status, kind, step, me: o.me, name: o.name, mine: o.mine, teamName: o.teamName,
      ...(checkedBy ? { checkedBy } : {}), ...(waitFor ? { waitFor } : {}), ...(lockedName ? { lockedName } : {})
    });
    return { status, name: nameOf(status.kindId), sub, acts, waits: !!waitFor };
  });
  return {
    title: stepTitle(step.step.kindIds, kinds),
    sub: stepSheetSub(step, lockedName),
    rows,
    // Only at the checkpoint the passage is held at, not one still behind it (UI audit, finding 91; as elseOptions).
    movePast: o.can.override && step.step.checkpoint && !step.complete && !step.override && !step.lockedBy
  };
}

// ---- where a tap goes, and what the record's pages say -----------------------------

/**
 * Where a tap on the record goes, for the screen to carry out: along a flow
 * edge (`go`), to the person's draft (or to Versions to pick one when there
 * are several), or to the ask page.
 */
export type RecordMove =
  | { id: 'go'; to: ScreenId; extra: Record<string, string> }
  | { id: 'recordOrPick' }
  | { id: 'openAsk' };

const goTo = (to: ScreenId, extra: Record<string, string> = {}): RecordMove => ({ id: 'go', to, extra });

/** Where the main button goes. */
export function mainMove(m: RecordMain): RecordMove {
  if (m.id === 'hearFeedback') return goTo('review_detail', { reviewId: m.reviewId });
  if (m.id === 'check') return goTo(m.produces ? 'back_translation' : 'review_capture', { kindId: m.kindId, ...(m.requestId ? { requestId: m.requestId } : {}) });
  if (m.id === 'study') return goTo('study_guide');
  if (m.id === 'record') return { id: 'recordOrPick' };
  return { id: 'openAsk' };
}

/**
 * What tapping a step of the path does, if anything: open the version it
 * made, the study, the feedback, or the person's draft. An earlier section
 * (decision 80) is kept to be heard, not worked on: only its version opens.
 */
export function stepMove(st: PathStep, o: { p: PassageState; can: RecordCan; earlier: boolean; feedbackReview: ReviewView | undefined }): RecordMove | undefined {
  const { p, can } = o;
  const doneVersion = (): RecordMove | undefined => (st.state === 'done' && p.latest ? goTo('version_detail', { takeId: p.latest.takeId }) : undefined);
  if (o.earlier) return st.kind === 'record' || st.kind === 'publish' ? doneVersion() : undefined;
  if (st.kind === 'study') return goTo('study_guide');
  if (st.kind === 'record') return doneVersion() ?? (can.record ? { id: 'recordOrPick' } : undefined);
  if (st.kind === 'publish') return doneVersion() ?? (can.record && p.drafting ? { id: 'recordOrPick' } : undefined);
  if ((st.kind === 'feedback' || st.kind === 'fix') && o.feedbackReview) return goTo('review_detail', { reviewId: o.feedbackReview.id });
  return undefined;
}

/** What a button on a check's row does: along an edge, send it on with one tap, set it aside (after the sheet closes), or take back your review. */
type RowMove = RecordMove | { id: 'send'; kindId: string } | { id: 'skip'; kindId: string; stepId: string } | { id: 'undoReview'; reviewId: string };

/** Where a check's row button goes; a request asked of this person travels with "do" (the check answers it). */
export function rowMove(a: RowAction, k: KindStatus, o: { produces: boolean; stepId: string; askedMe: boolean }): RowMove | undefined {
  const request: Record<string, string> = o.askedMe && k.request ? { requestId: k.request.id } : {};
  if (a.id === 'do') return goTo(o.produces ? 'back_translation' : 'review_capture', { kindId: k.kindId, ...request });
  if (a.id === 'send') return { id: 'send', kindId: k.kindId };
  if (a.id === 'ask') return goTo('ask_someone', { what: 'review', kindId: k.kindId });
  if (a.id === 'log') return goTo('add_record', { kindId: k.kindId });
  if (a.id === 'skip') return { id: 'skip', kindId: k.kindId, stepId: o.stepId };
  if (a.id === 'undo' && k.review) return { id: 'undoReview', reviewId: k.review.id };
  return undefined;
}

/** The ways forward on "Something else?" that move: someone else, already done, new version, and the rest are sheets (the screen's). */
type ElseMove = RecordMove | { id: 'skip'; kindId: string; stepId: string } | { id: 'override'; stepId: string };

export function elseMove(o: ElseOption): ElseMove {
  if (o.id === 'recordSomeone') return goTo('ask_someone', { what: 'record' });
  if (o.id === 'checkSomeone') return goTo('ask_someone', { what: 'review', kindId: o.kindId! });
  if (o.id === 'myself') return goTo(o.produces ? 'back_translation' : 'review_capture', { kindId: o.kindId! });
  if (o.id === 'already') return goTo('add_record', { kindId: o.kindId! });
  if (o.id === 'notNow') return { id: 'skip', kindId: o.kindId!, stepId: o.stepId! };
  if (o.id === 'newVersion') return { id: 'recordOrPick' };
  return { id: 'override', stepId: o.stepId! };
}

/**
 * Who records a passage nobody has recorded yet, for the person line on its
 * Record step (docs/decisions/2026-12-16-the-record-step-shows-who-records-it.md):
 * the people and teams asked to record it, both empty when nobody is. None for
 * someone who may not ask, once a version is published, or on an earlier
 * section, which is kept to be heard, not worked on (decision 80).
 */
export function recordAskLine(p: Pick<PassageState, 'recorded' | 'openRequests'>, o: { can: Pick<RecordCan, 'ask'>; earlier: boolean }): { people: string[]; teams: string[] } | undefined {
  if (p.recorded || !o.can.ask || o.earlier) return undefined;
  const asks = p.openRequests.filter((r) => r.what === 'record');
  const people = [...new Set(asks.flatMap((r) => (r.profileId ? [r.profileId] : [])))];
  const teams = [...new Set(asks.flatMap((r) => (!r.profileId && r.team ? [r.team.name] : [])))];
  return { people, teams };
}

/** The teammate's latest note on the whole passage, shown in the lit Record step (not your own). */
export function passageNoteFor(p: PassageState, me: string): PassageNote | undefined {
  return p.notes.filter((n) => n.anchor.kind === 'passage' && n.by !== me).at(-1);
}

/** The study step of the path: its name, how many steps, how many done; none when the guide has no steps. */
export function studyPathInfo(study: StudyProgress | null): PathInput['study'] {
  return study && study.steps.length > 0 ? { name: t('passage.page.studyGuideName', { pattern: study.guide.pattern }), total: study.steps.length, done: study.doneCount } : null;
}

/**
 * The short line over the path when the passage has no guide and the team
 * chose a guide set's languages: "No FIA guide in Swahili for this passage",
 * each chosen language named (LAN-383). Out of the numbered steps, so Record
 * stays step 1. None when there is a guide, or no such choice.
 */
export function noStudyLine(study: StudyProgress | null, missing: { pattern: string; languages: readonly string[] } | null): string | null {
  return study ? null : noGuideInLine(missing);
}

/**
 * What the Study screen says when the passage has no guide on screen. Until
 * its guides are looked up (`wait`), that one is coming, or needs a
 * connection after a read failed, as the passage's path says: a guide that
 * had not loaded yet read as none. Then the path's line when the guide
 * languages the team chose have none here, so it does not blame the
 * organization's material; else that there is none, and where guides come from.
 */
export function noGuideWords(missing: { pattern: string; languages: readonly string[] } | null, wait: GuideWait = null): { title: string; sub?: string; busy?: true } {
  if (wait === 'coming') return { title: t('getReady.helps.lookingForGuides'), busy: true };
  if (wait === 'connection') return { title: t('passage.path.connectForGuides') };
  const line = noGuideInLine(missing);
  return line ? { title: line } : { title: t('study.screen.noGuide'), sub: t('study.screen.noGuideSub') };
}

/** The line over the study details: how far along, or that it has not started. */
export function studyLine(study: StudyProgress): string {
  return study.doneCount || study.noteCount ? studySummary(study) : t('passage.page.studyNotStarted');
}

/**
 * The checks to ask for once this is done (decision 127), worked out before
 * it is: Done offers "Ask Rebecca" on the same screen, so the next step is
 * one tap. A new version answers the feedback on the latest one (so that
 * check reads as addressed, as derivePassage will say once it is
 * published); a check that makes content (a back translation) is recorded,
 * so it is approved. Then, as on the record, the first step still open and
 * not locked behind a checkpoint, and of it the checks nobody is asked for
 * yet: the first of them is `pick`.
 *
 * Publishing a new version also offers again every check an earlier version
 * passed, up to that step, or all of them once every step is done: edits
 * after review never force re-review, so none is picked, but the person may
 * send the new version to any of them (docs/decisions/2026-12-11-a-new-version-may-go-to-any-check-again.md).
 */
export function nextAfterDone(p: Pick<PassageState, 'steps'>, o: { publishing?: boolean; recordedKindId?: string }): { kinds: KindStatus[]; pick?: string } | undefined {
  const offered: KindStatus[] = [];
  let pick: string | undefined;
  for (const s of p.steps) {
    if (s.override) continue;
    const kinds: KindStatus[] = s.kinds.map((k) => {
      const state = k.state === 'locked' ? 'todo' : k.state;
      return { ...k, state: o.publishing && state === 'suggestions' ? 'addressed' : state };
    });
    const cleared = (k: KindStatus) => k.kindId === o.recordedKindId || kindCleared(k, s);
    // Not a check already asked for, nor one whose feedback waits for its answer.
    const askable = (k: KindStatus) => !k.request && k.state !== 'suggestions';
    if (kinds.every(cleared)) {
      if (o.publishing) offered.push(...kinds.filter(askable));
      continue;
    }
    offered.push(...kinds.filter((k) => askable(k) && (o.publishing || !cleared(k))));
    pick = kinds.find((k) => askable(k) && !cleared(k))?.kindId;
    break;
  }
  return offered.length ? { kinds: offered, ...(pick ? { pick } : {}) } : undefined;
}

/**
 * The toast after sending a check on with one tap: to the team or to the
 * person. Offline nothing has been sent yet, so it says when it will be
 * (decisions.md 166).
 */
export function sentText(target: UsualTarget, label: string, offline = false): string {
  if (offline) return t('passage.page.askedOffline', { target: label });
  return 'teamId' in target ? t('passage.page.sentToTeam', { target: label }) : t('passage.page.sentToPerson', { target: label });
}

/** A message about work made on this device, with when the team gets it when the device is offline (decisions.md 166). */
export function goesWhenConnected(message: string, offline: boolean): string {
  return offline ? t('shell.toast.goesWhenConnected', { message }) : message;
}

/**
 * The ask page's main button: ask the usual people, or ask for the check by
 * name; "again" once the check was done here before (LAN-200).
 */
export function askButtonLabel(o: { target: UsualTarget | undefined; kindId: string; kinds: KindDef[]; name: NameFn; p?: Pick<PassageState, 'reviews'> }): string {
  if (!o.target) return askForLabel(o.kindId, o.kinds, o.p);
  const target = sendTargetLabel(o.target, o.name);
  return o.p && lastReview(o.p, o.kindId) ? t('passage.published.askTargetAgain', { target }) : t('passage.published.askTarget', { target });
}

/** "Ask for the peer check", or "Ask for the peer check again" once it was done here before (LAN-200). */
export function askForLabel(kindId: string, kinds: KindDef[], p?: Pick<PassageState, 'reviews'>): string {
  const check = kindInSentence(checkName(kindId, kinds));
  return p && lastReview(p, kindId) ? t('passage.page.askForAgain', { check }) : t('passage.page.askFor', { check });
}

/**
 * The last review of a check on this passage, whatever it said and however
 * it was given: a review through a link that the step does not count is
 * still a check that was done (LAN-200).
 */
function lastReview(p: Pick<PassageState, 'reviews'>, kindId: string): ReviewView | undefined {
  return [...p.reviews].reverse().find((r) => r.kindId === kindId);
}

/**
 * Where a check is asked for, what happened the last time it was done here
 * (LAN-200): "Dana checked version 1: needs changes, answered in version 2".
 * Null when it was never done.
 */
export function lastCheckLine(p: Pick<PassageState, 'reviews' | 'versions'>, kindId: string, name: NameFn): string | null {
  const r = lastReview(p, kindId);
  if (!r) return null;
  const who = feedbackSource(r, name);
  const version = formatNumber(r.versionN);
  if (r.outcome === 'looks_good') return t('passage.ask.last.good', { name: who, version });
  if (r.outcome === 'recorded') return t('passage.ask.last.recorded', { name: who, version });
  if (r.response?.decision === 'kept') return t('passage.ask.last.kept', { name: who, version });
  const answer = r.response?.decision === 'revised' ? p.versions.find((v) => v.takeId === r.response!.revisedTakeId)?.n : undefined;
  return answer !== undefined
    ? t('passage.ask.last.answered', { name: who, version, answer: formatNumber(answer) })
    : t('passage.ask.last.changes', { name: who, version });
}

/** What the ask page says when there is no next check to ask for. */
export function nothingToAsk(p: PassageState): string {
  return p.done ? t('passage.published.allDone') : t('passage.published.alreadyAsked');
}

/** A history entry's tap: the version, review or study step it is about. */
export function historyMove(e: RecordEntry): RecordMove | undefined {
  if (e.type === 'version') return goTo('version_detail', { takeId: e.version.takeId });
  if (e.type === 'review' || e.type === 'response') return goTo('review_detail', { reviewId: e.review.id });
  if (e.type === 'study') return goTo('study_step', { stepId: e.stepId });
  return undefined;
}

/** What help mode says a history entry's tap opens. */
export function historyHelp(e: RecordEntry): string | undefined {
  if (e.type === 'version') return t('passage.page.openVersionHelp');
  if (e.type === 'review' || e.type === 'response') return t('passage.page.openReviewHelp');
  if (e.type === 'study') return t('passage.page.openStudyStepHelp');
  return undefined;
}

/** The one small button on a history entry: take it back, withdraw it, or report it. */
type HistoryAction =
  | { id: 'undo'; departureId: string; type: string }
  | { id: 'undoReview'; reviewId: string }
  | { id: 'undoNote'; noteId: string }
  | { id: 'withdraw'; requestId: string }
  | { id: 'reportNote'; noteId: string; by: string }
  | { id: 'reportRequest'; requestId: string; by: string };

/**
 * Taking back a departure, or withdrawing an open request, when this person
 * may; else the flag to report what only shows here (a note on the whole
 * passage, a request with words of its own; versions and reviews open their
 * page, which has the flag, decisions.md 48). Taking back an override is the
 * override's own permission (decided 2026-10-13, PASS-056; may_emit holds it).
 */
export function historyAction(e: RecordEntry, o: { can: RecordCan; me: string; assigns: boolean }): HistoryAction | undefined {
  if (e.type === 'departure' && !e.departure.undone && (e.departure.type === 'override' ? o.can.override : o.can.undo)) {
    return { id: 'undo', departureId: e.departure.id, type: e.departure.type };
  }
  if (e.type === 'request' && e.request.status === 'open' && o.can.withdraw && (e.request.by === o.me || o.assigns)) {
    return { id: 'withdraw', requestId: e.request.id };
  }
  // Your own review or note, taken back by its author only (decisions.md 111).
  if (e.type === 'review' && !e.review.withdrawn && e.review.by === o.me) return { id: 'undoReview', reviewId: e.review.id };
  if (e.type === 'note' && e.note.by === o.me) return { id: 'undoNote', noteId: e.note.id };
  if (e.type === 'note') return { id: 'reportNote', noteId: e.note.id, by: e.by };
  if (e.type === 'request' && e.request.by && (e.request.note || e.request.noteBlobHash)) return { id: 'reportRequest', requestId: e.request.id, by: e.request.by };
  return undefined;
}

/** The line over the listeners details: where a version is live, else how many listened. */
export function listenersLine(live: ReturnType<typeof listenersOf>['live'], listened: ReviewView[]): string {
  return live.length ? t('passage.page.liveIn', { channel: live[0]!.channel, version: versionTitle(live[0]!.versionN) }) : t('passage.page.listenerCount', { count: listened.length });
}

/** One listener's row: their words, else what they decided. */
export function listenerLabel(r: Pick<ReviewView, 'comment' | 'outcome'>): string {
  return r.comment ? t('passage.quote', { text: r.comment }) : r.outcome === 'needs_changes' ? t('passage.view.outcomeStart.needsChanges') : t('passage.view.outcomeStart.looksGood');
}

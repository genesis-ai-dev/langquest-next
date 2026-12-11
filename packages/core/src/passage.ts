import type { Hlc } from './hlc';
import type { Indexes } from './indexes';
import type { Departure, KindDef, KindReview, PassageNote, PassageRequest, QuestionSpec, Undo } from './record';
import { checkTeamFor, teamMembers } from './checks';
import type { LanguageState } from './state';
import { stepName, type FlowStep, type LanguageFlow } from './passageFlow';
import { byHlc, recordIndexes, withdrawnBy } from './passageIndexes';
import { noteReview } from './passageNotes';

/**
 * Reading a passage's record against its language's flow (UX demo
 * `domain/record.ts`, ADR-004). Nothing in the record says "current stage".
 * Each kind in the flow is looked up in the record (reviews, departures,
 * open requests); a step is complete when all its kinds are; a checkpoint
 * that is not complete (or overridden) locks the steps after it. Done =
 * recorded and every step complete; with no flow, recorded is done.
 *
 * Everything here is a pure function of the fold. The per-state indexes
 * (`passageIndexes.ts`) are cached by state identity, so a screen that asks
 * for many passages pays for one pass over the record. The vocabulary and
 * flow are `passageFlow.ts`, notes' anchors `passageNotes.ts`, where a unit
 * sits `unitPlace.ts`, and the Inbox `inboxUpdates.ts`.
 */

// ---- content a step made (the vocabulary and flow are passageFlow.ts) ----------------

/** The newest content a step made for the passage (a back translation), from any version; none yet. */
export function newestContent(p: Pick<PassageState, 'reviews'>, kindId: string): ReviewView | undefined {
  for (let i = p.reviews.length - 1; i >= 0; i--) {
    const r = p.reviews[i]!;
    if (r.kindId === kindId && r.outcome === 'recorded') return r;
  }
  return undefined;
}

/**
 * The content a review names (record.ts `of`) when it is on the record and
 * not taken back: for a back translation, the one it was made from; for
 * feedback, the back translation to fix. None for anything else.
 */
function contentNamed(reviews: readonly ReviewView[], r: Pick<ReviewView, 'id' | 'of'>): ReviewView | undefined {
  if (typeof r.of !== 'string' || r.of === r.id) return undefined;
  return reviews.find((x) => x.id === r.of && x.outcome === 'recorded');
}

// ---- views -----------------------------------------------------------------------

interface DeletedVersion extends Version { deleted: { hlc: Hlc; by: string } }

export interface Version {
  takeId: string;
  /** 1-based, in order of publishing. */
  n: number;
  by: string;
  hlc: Hlc;
  cardHashes: string[];
  parentTakeId: string | null;
  /** What changed, said when publishing; "First recording." is implied for v1 with none. */
  changeNote?: string;
  changeBlobHash?: string;
}

interface ResponseView {
  decision: 'revised' | 'kept';
  by: string;
  hlc: Hlc;
  note?: string;
  blobHash?: string;
  revisedTakeId?: string;
  /** Feedback on content (a back translation) is answered by the content made again: its review id. */
  revisedReviewId?: string;
  departureId?: string;
}

export interface ReviewView extends Omit<KindReview, 'eventId'> {
  /** The version it heard. */
  versionN: number;
  /**
   * The content it is about (record.ts `of`), when that is on the record: for
   * a back translation, the one it was made from; for feedback, the back
   * translation to fix, which whoever made it (`by`) answers by making it
   * again (docs/decisions/2026-12-04-back-translation-in-stages.md).
   */
  about?: { reviewId: string; kindId: string; by: string };
  response?: ResponseView;
  /** Its author took it back (decisions.md 111): only `withdrawnReviews` and the history hold these. */
  withdrawn?: Undo;
}

type RequestStatus = 'open' | 'done' | 'withdrawn';

export interface RequestView extends Omit<PassageRequest, 'eventId'> {
  status: RequestStatus;
  /** The number of the version a v2 request asks about; none for a v1 request, which follows the latest. */
  versionN?: number;
  /** Sent to a review team: its name and the members it is open to (not the asker). */
  team?: { name: string; memberIds: string[] };
}

interface DepartureView extends Omit<Departure, 'eventId'> {
  undone?: { by: string; hlc: Hlc };
}

export type KindState = 'todo' | 'asked' | 'suggestions' | 'addressed' | 'approved' | 'skipped' | 'locked';

/** Every state a kind of review can be in, in the order the API lists them. */
export const KIND_STATES: readonly KindState[] = ['todo', 'asked', 'suggestions', 'addressed', 'approved', 'skipped', 'locked'];

// Answered feedback is not a verdict: the check stays open until its reviewer
// listens again and says it looks good (decided 2026-10-13, JRN-002/JRN-011).
const COMPLETE: KindState[] = ['approved', 'skipped'];
export const isCompleteState = (s: KindState): boolean => COMPLETE.includes(s);

export interface KindStatus {
  kindId: string;
  state: KindState;
  review?: ReviewView;
  request?: RequestView;
  departure?: DepartureView;
}

export interface FlowStepStatus {
  step: FlowStep;
  index: number;
  kinds: KindStatus[];
  complete: boolean;
  /**
   * Do reviews given through a shared link count here (`v1.FlowStepLinksSet`,
   * `stepAllowsLinks`)? Where they do not, a link review is read as feedback:
   * it never completes the step, whenever it was given (decisions.md 75).
   */
  linksAllowed: boolean;
  /** Name of the checkpoint this step waits for. */
  lockedBy?: string;
  override?: DepartureView;
}

/**
 * An unpublished draft (decisions.md 83). Every change to a draft composes a
 * new take whose parent is the one before, so a draft is that line of takes:
 * `takeId` is where it is now, `rootTakeId` where it started, which stays the
 * same through every change and so names the draft.
 */
export interface DraftView {
  takeId: string;
  rootTakeId: string;
  by: string;
  cardHashes: string[];
  /** When it was started, and last changed. */
  startedHlc: Hlc;
  hlc: Hlc;
  /** The version it started from, when it started from one. */
  basedOnTakeId?: string;
}

export interface PassageState {
  unitId: string;
  flow: LanguageFlow;
  versions: Version[];
  /**
   * Versions their publisher deleted (LAN-83): tombstones. Each keeps its
   * number, so the next version never reuses it; none counts for the path.
   */
  deletedVersions: DeletedVersion[];
  /** Checks of deleted versions, given before or after the delete reached the reviewer: kept to read, counted for nothing. */
  reviewsOfDeleted: ReviewView[];
  /** The number the next version published will have. */
  nextVersionN: number;
  latest?: Version;
  recorded: boolean;
  /** An unpublished take exists (someone's draft). */
  drafting: boolean;
  /** The draft changed last, anyone's. */
  draftTakeId?: string;
  draftBy?: string;
  /** Every open draft, anyone's, in the order they were started: a person may keep several (decisions.md 83). */
  drafts: DraftView[];
  reviews: ReviewView[];
  /** Reviews their own authors took back (decisions.md 111), for the history only: nothing else counts them. */
  withdrawnReviews: (ReviewView & { withdrawn: Undo })[];
  departures: DepartureView[];
  requests: RequestView[];
  openRequests: RequestView[];
  steps: FlowStepStatus[];
  done: boolean;
  /** First step that isn't complete, locked, or overridden: the suggestion. */
  next?: FlowStepStatus;
  /** Feedback on the latest version nobody answered yet. */
  awaitingResponse: ReviewView[];
  /**
   * Feedback on a back translation, not on the version, nobody answered yet:
   * whoever made it (`about.by`) answers it by making it again, or keeps it.
   * Never the translator's (`awaitingResponse`).
   */
  madeFeedback: ReviewView[];
  notes: PassageNote[];
}

// ---- the passage -----------------------------------------------------------------

/**
 * Whether a person may delete a version (LAN-83): whoever published it, or
 * an admin of the language (`admin`: they hold `manage_roles` there, as an
 * Organization Admin or a Language Admin does), who may delete anyone's, so
 * a passage whose work should not count (an import whose audio was lost)
 * shows as not started again (decisions.md 124, amended 2026-11-13).
 * Deleting leaves a tombstone, since a reviewer offline may already hold
 * it and check it later: that check is kept to read and counts for nothing.
 */
export function canDeleteVersion(p: Pick<PassageState, 'versions'>, takeId: string, actorId: string, admin = false): boolean {
  return p.versions.some((v) => v.takeId === takeId && (admin || v.by === actorId));
}

export function derivePassage(state: LanguageState, unitId: string, idx?: Indexes): PassageState {
  const ri = recordIndexes(state, idx);
  const key = unitId;
  const hit = ri.passages.get(key);
  if (hit) return hit;
  const flow = ri.flow;

  const everyVersion: Version[] = (ri.versions.get(key) ?? []).map((takeId, i) => {
    const t = state.takes[takeId]!;
    const response = state.responses[takeId];
    const change = ri.changeNotes.get(takeId);
    const note = response?.note ?? change?.text;
    const blob = response?.blobHash ?? change?.blobHash;
    return {
      takeId, n: i + 1, by: state.submissions[takeId]?.actorId ?? t.actorId, hlc: state.submissions[takeId]!.hlc,
      cardHashes: t.cardHashes, parentTakeId: t.parentTakeId,
      ...(note ? { changeNote: note } : {}), ...(blob ? { changeBlobHash: blob } : {})
    };
  });
  // A deleted version is a tombstone (LAN-83): it keeps its number and its
  // checks, but it is not a version the passage has any more.
  const deletedVersions: DeletedVersion[] = everyVersion.flatMap((v) => {
    const t = state.takes[v.takeId]!;
    return t.archived ? [{ ...v, deleted: t.archivedAt ?? { hlc: v.hlc, by: v.by } }] : [];
  });
  const versions = everyVersion.filter((v) => !state.takes[v.takeId]!.archived);
  const reviewsOfDeleted: ReviewView[] = deletedVersions
    .flatMap((v) => (ri.reviewsByTake.get(v.takeId) ?? []).map(({ eventId: _e, ...r }) => ({ ...r, versionN: v.n })))
    .sort(byHlc);

  const departures: DepartureView[] = (ri.departures.get(key) ?? []).map(({ eventId: _e, ...d }) => {
    const undone = state.undoneDepartures[d.id];
    return undone ? { ...d, undone } : d;
  });
  const active = (match: (d: DepartureView) => boolean) => [...departures].reverse().find((d) => match(d) && !d.undone);

  const withdrawnReviews = versions
    .flatMap((v) => (ri.withdrawnByTake.get(v.takeId) ?? []).map(({ eventId: _e, ...r }) => ({ ...r, versionN: v.n })))
    .sort(byHlc);
  const heardAll: ReviewView[] = versions
    .flatMap((v) => (ri.reviewsByTake.get(v.takeId) ?? []).map(({ eventId: _e, ...r }) => ({ ...r, versionN: v.n })))
    .sort(byHlc);
  const reviews: ReviewView[] = heardAll.map((r) => {
    // A review may name the content it is about: the back translation it was made from, or the one
    // its feedback asks to fix (docs/decisions/2026-12-04-back-translation-in-stages.md).
    const content = contentNamed(heardAll, r);
    const about = content && { reviewId: content.id, kindId: content.kindId, by: content.by };
    const base: ReviewView = about ? { ...r, about } : r;
    if (r.outcome !== 'needs_changes') return base;
    const kept = departures.find((d) => d.type === 'keep' && d.reviewId === r.id && !d.undone);
    // Only a version published after the review answers it: one already
    // out when the review was given could not have heard it, so that
    // feedback waits for the next one (docs/decisions/2026-12-02-a-version-answers-only-feedback-given-before-it.md).
    // Feedback on a back translation is answered the same way by that step's content made after it, and
    // never by a version.
    const revised = about ? undefined : versions.find((v) => v.n > r.versionN && v.hlc > r.hlc);
    const remade = about ? heardAll.find((x) => x.kindId === about.kindId && x.outcome === 'recorded' && x.hlc > r.hlc) : undefined;
    const keptResponse: ResponseView | undefined = kept && {
      decision: 'kept', by: kept.by, hlc: kept.hlc, note: kept.reason, departureId: kept.id,
      ...(kept.reasonBlobHash ? { blobHash: kept.reasonBlobHash } : {})
    };
    const revisedResponse: ResponseView | undefined = revised ? {
      decision: 'revised', by: revised.by, hlc: revised.hlc, revisedTakeId: revised.takeId,
      ...(revised.changeNote ? { note: revised.changeNote } : {}), ...(revised.changeBlobHash ? { blobHash: revised.changeBlobHash } : {})
    } : remade ? { decision: 'revised', by: remade.by, hlc: remade.hlc, revisedReviewId: remade.id } : undefined;
    const response = keptResponse && revisedResponse ? (keptResponse.hlc < revisedResponse.hlc ? keptResponse : revisedResponse) : keptResponse ?? revisedResponse;
    return response ? { ...base, response } : base;
  });

  const requests: RequestView[] = (ri.requests.get(key) ?? []).map(({ eventId: _e, ...r }) => {
    // A request about one version (v2) is answered by a check of that version or a newer one;
    // a v1 request by a check of any version (docs/decisions/2026-12-02-ask-for-review-on-any-version.md).
    const named = r.takeId !== undefined ? everyVersion.find((v) => v.takeId === r.takeId) : undefined;
    const heard = (x: ReviewView) => !named || x.versionN >= named.n;
    let status: RequestStatus = 'open';
    if (state.withdrawnRequests[r.id]) status = 'withdrawn';
    // The version it asks about was deleted: there is nothing left to check.
    else if (r.takeId !== undefined && (!named || state.takes[r.takeId]?.archived)) status = 'withdrawn';
    else if (r.what === 'record' && versions.some((v) => v.hlc > r.hlc)) status = 'done';
    else if (r.what === 'review' && reviews.some((x) => x.requestId === r.id || (x.kindId === r.kindId && x.hlc > r.hlc && heard(x)))) status = 'done';
    const team = r.teamId ? { name: state.teams[r.teamId]?.name.value ?? '', memberIds: teamMembers(state, r.teamId).filter((id) => id !== r.by) } : undefined;
    return { ...r, status, ...(named ? { versionN: named.n } : {}), ...(team ? { team } : {}) };
  });
  const openRequests = requests.filter((r) => r.status === 'open');

  const kindStatus = (kindId: string, linksAllowed: boolean): KindStatus => {
    const review = [...reviews].reverse().find((r) => r.kindId === kindId && (linksAllowed || r.via !== 'link'));
    const request = openRequests.find((r) => r.what === 'review' && r.kindId === kindId);
    const departure = active((d) => d.type === 'skip' && d.kindId === kindId);
    const base = { kindId, ...(review ? { review } : {}) };
    // "Recorded" completes only a kind that makes content; anywhere else it
    // is not a verdict, so it reads as not done yet.
    const producing = !!ri.kinds.find((k) => k.id === kindId)?.produces;
    if (review && (review.outcome === 'looks_good' || (review.outcome === 'recorded' && producing))) {
      return { ...base, state: 'approved', ...(request ? { request } : {}) };
    }
    if (review?.outcome === 'recorded') return request ? { kindId, state: 'asked', request } : { kindId, state: 'todo' };
    if (request) return { ...base, state: 'asked', request };
    if (review) return { ...base, state: review.response ? 'addressed' : 'suggestions' };
    if (departure) return { kindId, state: 'skipped', departure };
    return { kindId, state: 'todo' };
  };

  const steps: FlowStepStatus[] = [];
  let gate: string | undefined;
  flow.steps.forEach((step, index) => {
    const linksAllowed = stepAllowsLinks(state, step);
    const statuses = step.kindIds.map((kindId) => kindStatus(kindId, linksAllowed));
    const override = active((d) => d.type === 'override' && d.stepId === step.id);
    const lockedBy = gate;
    const kindsShown = lockedBy ? statuses.map((s) => (s.state === 'todo' ? { ...s, state: 'locked' as const } : s)) : statuses;
    // A checkpoint is a hard stop: only approval given in the app clears it.
    // Answering its feedback sends it back to the reviewer, and a check
    // logged afterwards (which a translator may do) or a review through a
    // shared link (recorded by whoever shared it, decisions.md 72) completes
    // ordinary steps but never a checkpoint: moving past one without its
    // reviewer is an override, which needs its own permission (decision 29).
    const clears = (s: KindStatus) => s.state === 'approved' && s.review?.via === 'app';
    const complete = statuses.every((s) => (step.checkpoint ? clears(s) : isCompleteState(s.state)));
    steps.push({ step, index, kinds: kindsShown, complete, linksAllowed, ...(lockedBy ? { lockedBy } : {}), ...(override ? { override } : {}) });
    if (!gate && step.checkpoint && !complete && !override) gate = stepName(ri.kinds, step);
  });

  const recorded = versions.length > 0;
  const open = steps.filter((s) => !s.complete && !s.lockedBy);
  const latest = versions.at(-1);
  const draftTakeId = ri.drafts.get(key)?.[0];
  const drafts = (ri.drafts.get(key) ?? []).map((takeId) => draftView(state, takeId))
    .sort((a, b) => (a.startedHlc < b.startedHlc ? -1 : a.startedHlc > b.startedHlc ? 1 : a.rootTakeId < b.rootTakeId ? -1 : 1));
  // An overridden checkpoint is cleared (decision 29): it is never next, and it does not hold the passage back from done.
  const next = recorded ? open.find((s) => !s.override) : undefined;
  const result: PassageState = {
    unitId, flow, versions, deletedVersions, reviewsOfDeleted, nextVersionN: everyVersion.length + 1, recorded, departures, reviews, withdrawnReviews, requests, openRequests, steps, drafts,
    drafting: draftTakeId !== undefined,
    done: recorded && steps.every((s) => s.complete || !!s.override),
    // Feedback that names a back translation to fix is never the translator's, even once that one is taken back.
    awaitingResponse: reviews.filter((r) => r.outcome === 'needs_changes' && !r.response && r.versionN === latest?.n && !namesContent(r)),
    madeFeedback: madeFeedbackOf(reviews),
    notes: ri.notes.get(key) ?? [],
    ...(latest ? { latest } : {}),
    ...(draftTakeId ? { draftTakeId, draftBy: state.takes[draftTakeId]!.actorId } : {}),
    ...(next ? { next } : {})
  };
  ri.passages.set(key, result);
  return result;
}

/** Shared by every passage with no feedback on content, so a passage's state carries no list of its own for it. */
const NO_REVIEWS: ReviewView[] = Object.freeze([]) as unknown as ReviewView[];

/**
 * Feedback on a back translation nobody answered yet (PassageState `madeFeedback`), of any version: a newer
 * version does not answer it, a newer back translation does.
 */
function madeFeedbackOf(reviews: readonly ReviewView[]): ReviewView[] {
  const out = reviews.filter((r) => r.outcome === 'needs_changes' && !r.response && !!r.about);
  return out.length ? out : NO_REVIEWS;
}

/** A review that names content (record.ts `of`), on the record or not. */
function namesContent(r: Pick<ReviewView, 'of'>): boolean {
  return typeof r.of === 'string' && r.of !== '';
}

/** A draft's line: back through its parents while they are unpublished takes of the passage. */
function draftView(state: LanguageState, takeId: string): DraftView {
  const t = state.takes[takeId]!;
  const seen = new Set<string>([takeId]);
  let root = takeId;
  let basedOn: string | undefined;
  for (;;) {
    const parent = state.takes[root]!.parentTakeId;
    if (!parent || seen.has(parent)) break;
    if (state.submissions[parent]) { basedOn = parent; break; }
    const pt = state.takes[parent];
    if (!pt || pt.unitId !== t.unitId) break;
    seen.add(parent);
    root = parent;
  }
  return {
    takeId, rootTakeId: root, by: t.actorId, cardHashes: t.cardHashes, startedHlc: state.takes[root]!.hlc, hlc: t.hlc,
    ...(basedOn ? { basedOnTakeId: basedOn } : {})
  };
}

/** A person's open drafts of a passage, in the order they started them. */
export function draftsBy(s: Pick<PassageState, 'drafts'>, actorId: string): DraftView[] {
  return s.drafts.filter((d) => d.by === actorId);
}

/** The draft a person changed last, if they have one. */
export function latestDraftBy(s: Pick<PassageState, 'drafts'>, actorId: string): DraftView | undefined {
  let out: DraftView | undefined;
  for (const d of s.drafts) if (d.by === actorId && (!out || d.hlc > out.hlc || (d.hlc === out.hlc && d.takeId > out.takeId))) out = d;
  return out;
}

/** Feedback waits on whoever recorded the latest version: only they can answer it (REC-5). */
export function feedbackIsMine(s: Pick<PassageState, 'awaitingResponse'> & { latest?: Pick<Version, 'by'> }, actorId: string): boolean {
  return s.awaitingResponse.length > 0 && s.latest?.by === actorId;
}

// ---- who a request is for (ADR-029) ------------------------------------------------

type Addressed = Pick<PassageRequest, 'profileId' | 'guest' | 'teamId'> & { by?: string };

/**
 * The request is this person's to do: addressed to them, or to a review
 * team they are on (and they did not send it). Use this, not a profileId
 * comparison, wherever "this request is mine" is decided.
 */
export function requestIsFor(state: LanguageState, request: Addressed, profileId: string): boolean {
  if (request.profileId === profileId) return true;
  if (!request.teamId || request.by === profileId) return false;
  return teamMembers(state, request.teamId).includes(profileId);
}

export type UsualTarget = { teamId: string; name: string } | { profileId: string };

/**
 * Where a kind of review usually goes in the language (ADR-029, "Send to the
 * usual reviewer"): its review team, else the one person who usually does
 * it; undefined when neither is clear (then the app opens Ask someone).
 * Advice only: anyone with the permission may still be asked.
 *
 * - Team: the check's people (decisions.md 91, `checkTeamFor`): its own
 *   team, else an older team set to the kind or to any kind, with at least
 *   one member other than `me`.
 * - Person: exactly one person other than `me` who reviewed this kind in
 *   the app before.
 *
 * `eligible` narrows both, for example to people who still hold Review here.
 */
export function usualTarget(
  state: LanguageState,
  kindId: string,
  me: string,
  opts: { eligible?: (profileId: string) => boolean; reviewers?: ReadonlyMap<string, boolean> } = {}
): UsualTarget | undefined {
  const ok = (id: string) => id !== me && (opts.eligible?.(id) ?? true);
  const teamId = checkTeamFor(state, kindId, me, opts.eligible);
  if (teamId) return { teamId, name: state.teams[teamId]!.name.value };
  const did = new Set<string>();
  // A language kept on disk passes who reviewed what, read off its lines (`reviewersOf`); a review taken back does not count (decisions.md 111).
  if (opts.reviewers) for (const [by, app] of opts.reviewers) { if (app) did.add(by); }
  else for (const r of Object.values(state.kindReviews)) if (r.kindId === kindId && r.via === 'app' && !withdrawnBy(state.withdrawnReviews, r.id, r)) did.add(r.by);
  const people = [...did].filter(ok);
  return people.length === 1 ? { profileId: people[0]! } : undefined;
}

// ---- progress: several counts, not one number ------------------------------------

export interface LanguageProgress {
  total: number;
  recorded: number;
  done: number;
  steps: { name: string; cleared: number; checkpoint: boolean }[];
  /** Passages with a review asked for. */
  waiting: number;
  /** Passages whose latest version has feedback nobody answered. */
  feedback: number;
}

export function percent(n: number, total: number): number {
  return total === 0 ? 0 : Math.round((n / total) * 100);
}

// ---- review questions: one combined list, labelled by source ------------------------

export interface SourcedQuestion {
  q: QuestionSpec;
  /** The check's own, as the language's team wrote them, or the asker's for this request. */
  source: 'language' | 'request';
  required: boolean;
}

/**
 * Questions for a kind of review (REV-2): the language's question-set
 * materials for the kind (`scope.stepId` = kind id), then the asker's own.
 * LangQuest's checks come with no questions (LAN-85): a team writes its own
 * on each check.
 */
export function questionsForKind(state: LanguageState, kindId: string, request?: RequestView): SourcedQuestion[] {
  const out: SourcedQuestion[] = [];
  const sets = Object.entries(state.materials).filter(([, m]) => m.kind === 'questions' && m.scope.stepId === kindId && !m.scope.unitId)
    .sort(([a], [b]) => (a < b ? -1 : 1));
  for (const [id, m] of sets) {
    for (const [fieldId, f] of Object.entries(m.fields).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const text = f.value.text?.trim();
      if (!text) continue;
      const [type, required, body] = parseQuestionField(text);
      out.push({ q: { id: `${id}#${fieldId}`, text: body, type, ...(required ? { required } : {}) }, source: 'language', required });
    }
  }
  for (const q of request?.questions ?? []) out.push({ q, source: 'request', required: !!q.required });
  return out;
}

/** Question fields may carry a type and a required mark: `[yesno!] Is it clear?`. Plain text is a text question. */
export function parseQuestionField(text: string): [QuestionSpec['type'], boolean, string] {
  const m = /^\[(rating|yesno|text)(!)?\]\s*(.*)$/s.exec(text);
  return m ? [m[1] as QuestionSpec['type'], !!m[2], m[3]!] : ['text', false, text];
}

export function formatQuestionField(q: Omit<QuestionSpec, 'id'>): string {
  return `[${q.type}${q.required ? '!' : ''}] ${q.text}`;
}

// ---- the record timeline ---------------------------------------------------------

export type RecordEntry =
  | { type: 'version'; hlc: Hlc; by: string; version: Version }
  | { type: 'deleted'; hlc: Hlc; by: string; version: DeletedVersion }
  | { type: 'review'; hlc: Hlc; by: string; review: ReviewView }
  | { type: 'response'; hlc: Hlc; by: string; review: ReviewView; response: ResponseView }
  | { type: 'request'; hlc: Hlc; by: string; request: RequestView }
  | { type: 'departure'; hlc: Hlc; by: string; departure: DepartureView }
  | { type: 'note'; hlc: Hlc; by: string; note: PassageNote }
  | { type: 'study'; hlc: Hlc; by: string; guideId: string; stepId: string };

/** Everything on the record, newest first (REC-8). Study notes stay with the study; finished steps are one entry each. */
export function recordTimeline(state: LanguageState, s: PassageState): RecordEntry[] {
  const out: RecordEntry[] = [
    ...s.versions.map((v) => ({ type: 'version' as const, hlc: v.hlc, by: v.by, version: v })),
    // A deleted version stays on the record where it was published, and its deletion is an entry of its own.
    ...s.deletedVersions.flatMap((v) => [{ type: 'version' as const, hlc: v.hlc, by: v.by, version: v }, { type: 'deleted' as const, hlc: v.deleted.hlc, by: v.deleted.by, version: v }]),
    ...[...s.reviews, ...s.withdrawnReviews, ...s.reviewsOfDeleted].map((r) => ({ type: 'review' as const, hlc: r.hlc, by: r.by, review: r })),
    ...s.reviews.filter((r) => r.response?.decision === 'revised').map((r) => ({ type: 'response' as const, hlc: r.response!.hlc, by: r.response!.by, review: r, response: r.response! })),
    ...s.requests.map((r) => ({ type: 'request' as const, hlc: r.hlc, by: r.by, request: r })),
    ...s.departures.map((d) => ({ type: 'departure' as const, hlc: d.hlc, by: d.by, departure: d })),
    // A review's own notes are part of its entry (decisions.md 149).
    ...s.notes.filter((n) => n.anchor.kind !== 'study' && !noteReview(n)).map((n) => ({ type: 'note' as const, hlc: n.hlc, by: n.by, note: n })),
    ...studyMarksFor(state, s.unitId).map((m) => ({ type: 'study' as const, hlc: m.hlc, by: m.by, guideId: m.guideId, stepId: m.stepId }))
  ];
  // Same instant (a version and the feedback it answered): the day's usual
  // order, so the answer reads above the version that carries it.
  const rank: Record<RecordEntry['type'], number> = { study: 0, version: 0, deleted: 0, note: 1, request: 2, review: 3, departure: 3, response: 4 };
  return out.sort((a, b) => (a.hlc < b.hlc ? 1 : a.hlc > b.hlc ? -1 : rank[b.type] - rank[a.type]));
}

/** Versions newest first × kinds: which versions have had which kinds of review (REC-8). */
export function reviewGrid(s: PassageState, kindIds: string[]): { version: Version; cells: { kindId: string; reviews: ReviewView[] }[] }[] {
  return [...s.versions].reverse().map((version) => ({
    version,
    cells: kindIds.map((kindId) => ({ kindId, reviews: s.reviews.filter((r) => r.versionN === version.n && r.kindId === kindId) }))
  }));
}

// ---- study progress --------------------------------------------------------------

interface StudyMark {
  guideId: string;
  stepId: string;
  by: string;
  hlc: Hlc;
}

/** Finished study steps for one passage (ADR-018); an un-finished mark is not listed. */
export function studyMarksFor(state: LanguageState, unitId: string, guideId?: string): StudyMark[] {
  const prefix = `${unitId}:`;
  const out: StudyMark[] = [];
  for (const [key, reg] of Object.entries(state.studyMarks)) {
    if (!key.startsWith(prefix) || !reg.value.done) continue;
    // Step ids never hold a colon; guide ids may ("fia:luke1").
    const rest = key.slice(prefix.length);
    const cut = rest.lastIndexOf(':');
    const g = rest.slice(0, cut);
    const stepId = rest.slice(cut + 1);
    if (guideId && g !== guideId) continue;
    out.push({ guideId: g, stepId, by: reg.value.by, hlc: reg.hlc });
  }
  return out.sort(byHlc);
}

/** Notes on a passage's study: on a section of a step, a moment in its audio, or the step itself. */
export function studyNotesFor(s: PassageState, guideId: string, stepId?: string): PassageNote[] {
  return s.notes.filter((n) => n.anchor.kind === 'study' && n.anchor.guideId === guideId && (stepId === undefined || n.anchor.stepId === stepId));
}

/**
 * Audio that belongs to the record rather than to the passage's reference
 * material: voice notes, spoken feedback and reasons, what-changed notes,
 * directions, and what a producing kind made (a back translation). These
 * are source-language cards like reference audio, so lists of "source
 * audio" must leave them out.
 */
export function recordAudioHashes(state: LanguageState): Set<string> {
  const out = new Set<string>();
  const add = (h?: string) => { if (h) out.add(h); };
  for (const n of Object.values(state.notes ?? {})) { add(n.blobHash); add(n.photoHash); }
  for (const r of Object.values(state.kindReviews ?? {})) { add(r.commentBlobHash); for (const c of r.artifacts ?? []) add(c.hash); }
  for (const d of Object.values(state.departures ?? {})) add(d.reasonBlobHash);
  for (const r of Object.values(state.requests ?? {})) add(r.noteBlobHash);
  for (const r of Object.values(state.responses ?? {})) add(r.blobHash);
  for (const t of Object.values(state.keyTerms ?? {})) { for (const a of Object.values(t.adjustments)) add(a.blobHash); for (const a of Object.values(t.audioRenderings ?? {})) add(a.blobHash); }
  return out;
}

/**
 * The newest version every step cleared on its own: each kind's latest
 * review of that very version approves it (a checkpoint not by a logged
 * check or a shared link), or the kind was set aside, or the step overridden. `done` is
 * looser, since it reads each kind's latest review of any version, so a
 * re-recorded passage stays done while its new audio is still unheard.
 * What leaves the team (decisions.md 72) must be a version someone actually
 * approved, so this is what the access-token API serves and may be released.
 */
export function approvedVersion(s: PassageState): Version | null {
  for (let i = s.versions.length - 1; i >= 0; i -= 1) {
    const v = s.versions[i]!;
    const cleared = s.steps.every((st) => !!st.override || st.step.kindIds.every((kindId, k) => {
      const status = st.kinds[k];
      if (status?.state === 'skipped') return true;
      let last: ReviewView | undefined;
      // Reviews are in clock order; a link review does not count where the step does not take links.
      for (const r of s.reviews) if (r.kindId === kindId && r.takeId === v.takeId && (st.linksAllowed || r.via !== 'link')) last = r;
      if (!last) return false;
      const approves = last.outcome === 'looks_good' || (last.outcome === 'recorded' && status?.state === 'approved');
      return approves && (!st.step.checkpoint || last.via === 'app');
    }));
    if (cleared) return v;
  }
  return null;
}

/** Where one version stands with one check (docs/decisions/2026-12-02-ask-for-review-on-any-version.md). */
type VersionCheckState = 'passed' | 'asked' | 'todo' | 'locked';

interface VersionCheck {
  kindId: string;
  /** The step of the language's flow it is in. */
  stepIndex: number;
  state: VersionCheckState;
  /** This check's latest review of this very version. */
  review?: ReviewView;
  /** The open request for this check that this version answers. */
  request?: RequestView;
}

/**
 * Every check of the language's flow, in order, for one version: passed
 * (its latest review of this version approves it, as `approvedVersion`
 * counts it, or it was set aside, or its step overridden), asked (an open
 * request for it is about this version: a v2 request naming it, or a v1
 * request while it is the latest), locked (behind a checkpoint this version
 * has not cleared), else to do. `next` is the first to do: what "Ask for
 * review" picks for this version. Each version has its own, so Version 1
 * may be at the community check while Version 2 is at the peer check.
 */
export function versionChecks(s: PassageState, takeId: string, kinds: readonly Pick<KindDef, 'id' | 'produces'>[]): { checks: VersionCheck[]; next?: VersionCheck } {
  const v = s.versions.find((x) => x.takeId === takeId);
  const checks: VersionCheck[] = [];
  if (!v) return { checks };
  const latest = s.latest?.takeId === takeId;
  const active = (match: (d: PassageState['departures'][number]) => boolean) => [...s.departures].reverse().find((d) => match(d) && !d.undone);
  let gated = false;
  for (const st of s.steps) {
    const overridden = !!st.override;
    let cleared = true;
    for (const kindId of st.step.kindIds) {
      let review: ReviewView | undefined;
      for (const r of s.reviews) if (r.kindId === kindId && r.takeId === takeId && (st.linksAllowed || r.via !== 'link')) review = r;
      const producing = !!kinds.find((k) => k.id === kindId)?.produces;
      const approves = !!review && (review.outcome === 'looks_good' || (review.outcome === 'recorded' && producing)) && (!st.step.checkpoint || review.via === 'app');
      const skipped = !!active((d) => d.type === 'skip' && d.kindId === kindId);
      const request = s.openRequests.find((r) => r.what === 'review' && r.kindId === kindId && (r.takeId !== undefined ? r.takeId === takeId : latest));
      let state: VersionCheckState;
      if (overridden || approves || skipped) state = 'passed';
      else if (request) state = 'asked';
      else state = gated ? 'locked' : 'todo';
      if (state !== 'passed') cleared = false;
      checks.push({ kindId, stepIndex: st.index, state, ...(review ? { review } : {}), ...(request ? { request } : {}) });
    }
    if (st.step.checkpoint && !cleared && !overridden) gated = true;
  }
  const next = checks.find((c) => c.state === 'todo');
  return { checks, ...(next ? { next } : {}) };
}

/**
 * May people share a link to review this step (decisions.md 72)? The
 * language's own setting, else any step but a checkpoint, which a link
 * review never clears.
 */
export function stepAllowsLinks(state: LanguageState, step: FlowStep): boolean {
  return state.stepLinks?.[step.id]?.value ?? !step.checkpoint;
}

/** Where a passage's versions are live, one entry per channel: the newest version reported live there. */
interface Release {
  channel: string;
  takeId: string;
  versionN: number;
  url?: string;
  by: string;
  hlc: Hlc;
}

export function releasesOf(state: LanguageState, s: PassageState): Release[] {
  const out = new Map<string, Release>();
  for (const v of s.versions) {
    for (const [channel, reg] of Object.entries(state.releases?.[v.takeId] ?? {})) {
      if (!reg.value.live) continue;
      const known = out.get(channel);
      if (!known || v.n > known.versionN) {
        out.set(channel, { channel, takeId: v.takeId, versionN: v.n, by: reg.value.by, hlc: reg.hlc, ...(reg.value.url !== undefined ? { url: reg.value.url } : {}) });
      }
    }
  }
  return [...out.values()].sort((a, b) => (a.channel < b.channel ? -1 : a.channel > b.channel ? 1 : 0));
}

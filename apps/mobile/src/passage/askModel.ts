// What "Someone else" (screens/askSomeone.tsx, ASK-1..5) shows and
// sends for what the person has picked so far: the title, who is listed first,
// who the request goes to, whether Ask is enabled, the ask command's input,
// and the review link someone without the app gets instead
// (docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md). Pure, so the choices are held by tests
// (test/askModel.test.ts) and the screen only draws and collects them.
import { checkPeople, isStored, questionsForKind, stepAllowsLinks, type Commands, type OrgState, type PassageLines, type QuestionSpec } from '@langquest-next/core';
import { checkName } from '../flows/kindsModel';
import { t } from '../i18n';
import { firstName } from '../ui/people';
import type { PassageView } from './passageView';
import { sendTargetLabel, type NameFn } from './recordTextModel';
import { usualTargetFor, type UsualTarget } from './sendTarget';

/** The ask screen's choice of a check's whole team (decision 91), beside one person's id. */
export const TEAM = '\u0000team';

/** A teammate who may be asked, as `askCandidates` gives them. */
interface Candidate { profileId: string; sub: string; usual: boolean; onCheck: boolean }

export interface AskPicks {
  /** A teammate, or someone without the app, who gets a review link. */
  mode: 'team' | 'outside';
  /** The teammate picked, or null (the check's team is then the choice, when it has one). */
  who: string | null;
}

/** A review link's options, behind "More options". Whoever opens the link types their own name. */
export interface LinkPicks {
  /** Who it is for: the link's page shows it. */
  forWhom: string;
  /** Do answers count toward the step, where they may (`linkMayCount`)? Else they are feedback. */
  counts: boolean;
  days: number;
}

/** What the server makes a link from (server/reviewLinks.ts). */
interface LinkSpec {
  orgId: string;
  languageId: string;
  unitId: string;
  takeId: string;
  kindId: string;
  counts: boolean;
  label?: string;
  expiresInDays: number;
}

/** The days a sharer may pick; the server takes 1 to 90 (apps/web/worker/agent/links.ts). */
export const LINK_DAYS = [7, 14, 30, 90] as const;
export const NO_LINK_PICKS: LinkPicks = { forWhom: '', counts: true, days: 14 };

export interface AskModel {
  isRecord: boolean;
  kindId: string | undefined;
  /** The check's one name (decision 91); empty when asking for a recording. */
  check: string;
  title: string;
  /** Teammates usually asked, the check's people first, then by name. */
  usual: Candidate[];
  /** Everyone else who may be asked, by name. */
  others: Candidate[];
  /** The check's team, when the check has one (decision 91): everyone on it gets the request. */
  team: Extract<UsualTarget, { teamId: string }> | undefined;
  teamPeople: string[];
  /** What is chosen: a person's id, or TEAM, or null. */
  chosen: string | null;
  /** The check's own questions, which the people asked will answer. */
  asked: ReturnType<typeof questionsForKind>;
  /** Asking someone without the app: the button makes a review link. */
  outside: boolean;
  /** May a link's answers count toward this check's step? Else they are feedback only. */
  linkMayCount: boolean;
  /** Who the request goes to, as the button says it; empty when nobody is chosen. */
  target: string;
  /** May Ask be pressed. */
  ready: boolean;
  /** The Ask button's label. */
  buttonLabel: string;
}

/**
 * May answers through a link count toward this check's step? The page behind
 * a link plays the version and takes "good" or "needs changes", so not where
 * that cannot do the step's work: a step that makes something (a back
 * translation), the check that hears what one makes, a checkpoint (decision
 * 72), or a step the language closed to links.
 */
function linkMayCount(v: PassageView, kindId: string): boolean {
  const step = v.p.flow.steps.find((st) => st.kindIds.includes(kindId));
  if (!step || step.checkpoint || !stepAllowsLinks(v.state, step)) return false;
  const inFlow = new Set(v.p.flow.steps.flatMap((st) => st.kindIds));
  return !v.kinds.some((k) => k.produces && (k.id === kindId || (inFlow.has(k.id) && k.produces.checkedBy === kindId)));
}

/** Everything the screen derives from the passage, the people and the picks so far. */
export function askModel(o: {
  v: PassageView; org: OrgState | null; me: string; name: NameFn; what: 'record' | 'review'; kindId: string | undefined;
  candidates: Candidate[]; picks: AskPicks;
  /** The passages' lines: who usually reviews a check is read off them (decisions.md 143). */
  lines: PassageLines;
}): AskModel {
  const { v, kindId, picks } = o;
  const isRecord = o.what === 'record';
  const check = kindId ? checkName(kindId, v.kinds) : '';
  const kind = kindId ? v.kind(kindId) : undefined;
  const title = isRecord ? (v.p.recorded ? t('passage.ask.titleNewVersion') : t('passage.ask.titleRecord'))
    : kind ? t('passage.ask.titleKind', { kind: check }) : t('passage.ask.titleReview');
  const byName = (a: { profileId: string }, b: { profileId: string }) => o.name(a.profileId).localeCompare(o.name(b.profileId));
  const usual = o.candidates.filter((c) => c.usual).sort((a, b) => Number(b.onCheck) - Number(a.onCheck) || byName(a, b));
  const others = o.candidates.filter((c) => !c.usual).sort(byName);
  const usualTo = !isRecord && kindId ? usualTargetFor(v.state, o.org, { languageId: v.languageId, kindId, me: o.me, lines: o.lines }) : undefined;
  const team = usualTo && 'teamId' in usualTo ? usualTo : undefined;
  const teamPeople = team && kindId ? checkPeople(v.state, kindId).filter((id) => id !== o.me) : [];
  const chosen = picks.who ?? (team ? TEAM : null);
  const asked = kindId ? questionsForKind(v.state, kindId) : [];
  const outside = picks.mode === 'outside' && !isRecord;
  const target = outside ? '' : chosen === TEAM && team ? sendTargetLabel(team, o.name) : chosen ? o.name(chosen) : '';
  const ready = outside || !!target;
  const buttonLabel = outside ? t('passage.ask.makeLink')
    : chosen === TEAM && team ? t('passage.published.askTarget', { target })
    : target ? t('passage.ask.askName', { name: firstName(target) }) : t('passage.ask.chooseSomeone');
  return { isRecord, kindId, check, title, usual, others, team, teamPeople, chosen, asked, outside, linkMayCount: !!kindId && linkMayCount(v, kindId), target, ready, buttonLabel };
}

/** The toast after asking: who it went to; offline, that they get it once the device is connected (decisions.md 166). */
export function askDoneText(m: Pick<AskModel, 'target'>, offline = false): string {
  return offline ? t('passage.page.askedOffline', { target: m.target }) : t('passage.ask.doneTeam', { name: m.target });
}

/** Whether this link's answers count: the sharer's pick, where they may. */
export function linkCounts(m: Pick<AskModel, 'linkMayCount'>, picks: LinkPicks): boolean {
  return m.linkMayCount && picks.counts;
}

/** What the link will do, in one line, under "More options". */
export function linkSummary(m: Pick<AskModel, 'linkMayCount'>, picks: LinkPicks): string {
  return [linkCounts(m, picks) ? t('passage.ask.linkCounts') : t('passage.ask.linkFeedback'), t('passage.ask.linkDays', { count: picks.days })].join(' · ');
}

/**
 * The review link to make (server/reviewLinks.ts): of the version its button
 * belonged to, else the latest. Null while the server does not have all of
 * that version's sound: the link's page would play nothing.
 */
export function linkSpec(o: { v: PassageView; orgId: string; model: AskModel; picks: LinkPicks; takeId?: string }): LinkSpec | null {
  const { v, model, picks } = o;
  const version = (o.takeId ? v.p.versions.find((x) => x.takeId === o.takeId) : undefined) ?? v.p.latest;
  if (!version || !model.kindId || !version.cardHashes.every((h) => isStored(v.state, h))) return null;
  const forWhom = picks.forWhom.trim();
  return {
    orgId: o.orgId, languageId: v.languageId, unitId: v.unitId, takeId: version.takeId, kindId: model.kindId,
    counts: linkCounts(model, picks), expiresInDays: picks.days, ...(forWhom ? { label: forWhom.slice(0, LABEL_MAX) } : {})
  };
}

/** The longest name the server keeps with a link (apps/web/worker/agent/links.ts). */
const LABEL_MAX = 120;

/** The message to share: the greeting, any words typed, then the link. */
export function linkMessage(o: { passage: string; language: string; url: string; words: string }): string {
  return [t('passage.record.guestMessageNoName', { passage: o.passage, language: o.language }), o.words.trim(), o.url].filter(Boolean).join('\n\n');
}

/** The ask command's input: to the check's team or one person; the questions only on a check. */
export function askInput(o: {
  commandId: string; unitId: string; what: 'record' | 'review'; model: AskModel; note: string; noteHash: string | null; questions: QuestionSpec[];
}): Parameters<Commands['ask']>[0] {
  const { model: m } = o;
  return {
    commandId: o.commandId, unitId: o.unitId, what: o.what,
    ...(m.kindId ? { kindId: m.kindId } : {}),
    ...(m.chosen === TEAM && m.team ? { teamId: m.team.teamId } : m.chosen ? { profileId: m.chosen } : {}),
    ...(o.note.trim() ? { note: o.note.trim() } : {}),
    ...(o.noteHash ? { noteBlobHash: o.noteHash } : {}),
    ...(!m.isRecord && o.questions.length ? { questions: o.questions } : {})
  };
}

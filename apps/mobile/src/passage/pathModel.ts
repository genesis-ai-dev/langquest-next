// The passage path (decision 71, demo ADR-033): the recording's own steps,
// numbered top to bottom, then the team's checks. Built from what is
// attached and what the record says, never a fixed sequence: Study only
// when a study guide with steps is attached, then Record, which Done in the
// recording ends, so it has no step of its own (Caleb Koster, 2026-12-18); when
// feedback comes back, Hear the feedback and Fix it join the path. The
// language's flow follows on the same numbered line: a step's number says
// its place, and checks that happen at the same time share one number, so
// no words say the order (Caleb Koster, 2026-12-18). Pure, for tests.
import { isCompleteState, type FlowStepStatus, type KindDef, type PassageState, type ReviewView } from '@langquest-next/core';
import { checkName } from '../flows/kindsModel';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { versionTitle } from './passageView';
import { kindCleared } from './recordTextModel';
import { made, makeLabel, reviewLabel } from '../checks/stepNames';

export type PathStepKind = 'study' | 'record' | 'feedback' | 'fix';
/** done: finished; current: the lit step; todo: still to come; passed: left behind (a study nobody finished before recording). */
type PathStepState = 'done' | 'current' | 'todo' | 'passed';

export interface PathStep {
  kind: PathStepKind;
  title: string;
  sub: string;
  state: PathStepState;
  /** Feedback the step is about (Hear the feedback). */
  review?: ReviewView;
}

export interface TeamStep {
  /**
   * The row's own name in the list. A `check` row shares its step and kind with the checking kind's own row
   * (the consultant check), so it is named by the row it checks.
   */
  key: string;
  stepId: string;
  /** One check per row (decision 91); `together` when it happens with the one above. */
  kindId: string;
  together: boolean;
  name: string;
  /** What is happening with it now: "asked Mary", "needs changes", "looks good"; empty while nothing is. Never its place in the order: the number says that. */
  status: string;
  /** Its flow step's place among the team's steps, from 0: rows with the same stage happen at the same time and show one number. */
  stage: number;
  /**
   * `done` only for a check that passed or whose feedback was answered; a
   * check set aside, or a checkpoint moved past without it, is behind the
   * passage too but did not pass, and never looks as if it had (UI audit,
   * finding 86).
   */
  state: 'done' | 'setAside' | 'movedPast' | 'attention' | 'waiting' | 'todo' | 'locked';
  checkpoint: boolean;
  /**
   * A kind that makes new content (a back translation) is two rows: `make` is the kind's own row, `check` is
   * the check that follows it, by the check that compares it (LAN-234). Neither is a peer review.
   */
  part?: 'make' | 'check';
}

export interface PathInput {
  p: PassageState;
  kinds: KindDef[];
  me: string;
  name: (profileId: string, lower?: boolean) => string;
  /** The attached study guide's progress, when it has steps. */
  study?: { name: string; total: number; done: number } | null;
  /** When the latest version was published ("Tuesday", "Just now"). */
  when: (hlc: string) => string;
  /** Seconds in the latest version, when known. */
  latestSeconds?: number;
  /** The verses the latest version holds ("Verses 1–4"), when its parts have any. */
  latestVerses?: string | null;
  /** Who a request went to, as a sentence says it ("the Community team", "Mary", "you"). */
  askedName?: (kindId: string) => string | undefined;
  /** The language's name, what the version is in: a step that makes something names it ("Record Kabwa to Swahili back translation"). */
  language?: string;
}

// A check's one name on every screen (decision 91).
const kindName = (kinds: KindDef[], id: string) => checkName(id, kinds);

/** The first check the flow asks for after a version, if any. */
function firstCheck(p: PassageState): { kindId: string; step: FlowStepStatus } | undefined {
  for (const step of p.steps) {
    const k = step.kinds.find((x) => !isCompleteState(x.state)) ?? step.kinds[0];
    if (k) return { kindId: k.kindId, step };
  }
  return undefined;
}

/** The recording's own steps, top to bottom. */
export function pathSteps(input: PathInput): PathStep[] {
  const { p, kinds, me } = input;
  const out: PathStep[] = [];
  const latest = p.latest;
  const feedback = latest ? p.awaitingResponse.filter((r) => r.versionN === latest.n) : [];
  // Hear the feedback and Fix it are the steps of whoever answers it, the latest version's author
  // (core feedbackIsMine); everyone else reads that the passage waits on them.
  const answering = feedback.length > 0 && latest?.by === me;

  if (input.study && input.study.total > 0) {
    const finished = input.study.done >= input.study.total;
    out.push({
      kind: 'study', title: t('passage.path.study'),
      sub: finished ? t('passage.path.studyDone', { name: input.study.name })
        : t('passage.path.studySteps', { name: input.study.name, done: formatNumber(input.study.done), count: input.study.total }),
      state: finished ? 'done' : p.recorded || p.drafting ? 'passed' : 'current'
    });
  }

  const recordAsk = p.openRequests.find((r) => r.what === 'record');
  const askedLine = recordAsk ? whoAsked(recordAsk, input) : '';
  out.push({
    kind: 'record', title: t('passage.path.record'),
    // Recorded and Done: the version, when it was published and whom it went to (the player under it says how long it is).
    sub: p.recorded && latest
      ? [versionTitle(latest.n), input.latestVerses ?? '', publishedLine(input.when(latest.hlc)), firstAskedLine(p, input)].filter(Boolean).join(' · ')
      : p.drafting
        ? (p.draftBy === me ? t('passage.path.yourParts') : t('passage.path.someParts'))
        : askedLine ? t('passage.path.recordHintAsked', { asked: askedLine }) : t('passage.path.recordHint'),
    state: p.recorded ? 'done' : 'todo'
  });


  if (answering) {
    const r = feedback[0]!;
    out.push({ kind: 'feedback', title: t('passage.path.hearFeedback'), sub: t('passage.path.feedbackSub', { kind: kindName(kinds, r.kindId) }), state: 'todo', review: r });
    out.push({ kind: 'fix', title: t('passage.path.fix'), sub: '', state: 'todo' });
  }

  // The lit step: the first one not done (a study left behind is passed, not current).
  const lit = out.find((s) => s.state !== 'done' && s.state !== 'passed');
  if (lit) lit.state = 'current';
  return out;
}

/** Whom the first check was asked of, after the version was done: "asked Mary". */
function firstAskedLine(p: PassageState, input: PathInput): string {
  const first = firstCheck(p);
  const asked = first ? first.step.kinds.find((k) => k.kindId === first.kindId)?.request : undefined;
  if (!asked) return '';
  return t('passage.path.status.askedWho', { who: input.askedName?.(asked.kindId ?? '') ?? (asked.profileId ? input.name(asked.profileId, true) : asked.team?.name ?? t('passage.path.someoneInSentence')) });
}

/** "Published Tuesday", or "Published just now" (the time word is a sentence's start on its own). */
function publishedLine(when: string): string {
  return when === t('time.justNow') ? t('passage.path.publishedJustNow') : t('passage.path.publishedWhen', { when });
}

/** Who asked for the recording, and of whom: "Mary asked you", "You asked Akol". */
function whoAsked(r: { by?: string; profileId?: string }, input: PathInput): string {
  const { me } = input;
  if (r.by === me) {
    if (r.profileId === me) return t('passage.path.asked.youAskedYou');
    return r.profileId ? t('passage.path.asked.youAskedName', { name: input.name(r.profileId) }) : t('passage.path.asked.youAskedSomeone');
  }
  const by = r.by ? input.name(r.by) : t('common.someone');
  if (r.profileId === me) return t('passage.path.asked.askedYou', { by });
  return r.profileId ? t('passage.path.asked.askedName', { by, name: input.name(r.profileId) }) : t('passage.path.asked.askedSomeone', { by });
}

/** The team's checks after the recording, one row each in the flow's order (decision 91). */
export function teamSteps(input: PathInput): TeamStep[] {
  // A back translation's check is done in its checking kind's step, so it sits with that step's rows and shares its number.
  return teamRows(input).map((row, i) => ({ row, i }))
    .sort((a, b) => a.row.stage - b.row.stage || (a.row.part === 'check' ? 1 : 0) - (b.row.part === 'check' ? 1 : 0) || a.i - b.i)
    .map((x) => x.row);
}

/**
 * The team's rows in runs that share a number, and each run's number: they go on from the recording's own
 * steps (`pathLength` of them), and a run of checks at the same time shares one (Caleb Koster, 2026-12-18).
 */
export function teamRuns(team: TeamStep[], pathLength: number): { n: number; rows: TeamStep[] }[] {
  const runs: { n: number; rows: TeamStep[] }[] = [];
  for (const row of team) {
    const run = runs[runs.length - 1];
    if (run && run.rows[0]!.stage === row.stage) run.rows.push(row);
    else runs.push({ n: pathLength + runs.length + 1, rows: [row] });
  }
  return runs;
}

function teamRows(input: PathInput): TeamStep[] {
  const { p, kinds } = input;
  const madeOf = (kindId: string) => made(kinds, kindId, input.language ?? '');
  return p.steps.flatMap((s, stage) => {
    const rows = s.kinds.map((k, j): TeamStep => {
      const makes = kinds.find((d) => d.id === k.kindId)?.produces;
      // A step that makes something is named for the work by what it makes and its two languages (Caleb Koster, 2026-12-07).
      const name = makes ? makeLabel(madeOf(k.kindId)) : kindName(kinds, k.kindId);
      let status: string;
      let state: TeamStep['state'];
      // A checkpoint clears only with approval given in the app (decision 72; core derivePassage), so a check
      // logged afterwards leaves it open; moving past it (an override) is done for the path, though core never counts it complete.
      const kindDone = kindCleared(k, s);
      // A step still behind an earlier checkpoint waits for it, even moved past or logged (UI audit, finding 91).
      const behind = !!s.lockedBy && !s.complete;
      if (!behind && (s.complete || s.override || kindDone)) {
        const movedPast = !!s.override && !kindDone;
        state = movedPast ? 'movedPast' : k.state === 'skipped' ? 'setAside' : 'done';
        status = movedPast ? (s.override?.reason ? t('passage.path.status.movedPastWhy', { reason: s.override.reason }) : t('passage.path.status.movedPast'))
          : k.state === 'skipped' ? t('passage.path.status.setAside')
          : k.state === 'addressed' ? t('passage.path.status.answered') : makes ? t('passage.path.status.made') : t('passage.path.status.looksGood');
      } else if (k.state === 'suggestions') {
        state = 'attention'; status = t('passage.path.status.needsChanges');
      } else if (k.state === 'addressed' && !s.lockedBy) {
        // Answered feedback goes back to the check (decided 2026-10-13).
        state = 'todo'; status = t('passage.path.status.answeredBack');
      } else if (s.lockedBy) {
        // The lock on the step before says why it waits.
        state = 'locked'; status = '';
      } else if (k.state === 'asked') {
        state = 'waiting';
        const who = k.request ? (input.askedName?.(k.kindId) ?? (k.request.profileId ? input.name(k.request.profileId, true) : k.request.team?.name ?? k.request.guest?.name)) : undefined;
        status = who ? t('passage.path.status.askedWho', { who }) : t('passage.path.status.asked');
        // Asked about one version, not the latest: the row says which (docs/decisions/2026-12-02-ask-for-review-on-any-version.md).
        if (k.request?.versionN !== undefined) status = [versionTitle(k.request.versionN), status].join(' · ');
      } else {
        // Still to come: its number on the path says when, so the row says nothing.
        state = 'todo'; status = '';
      }
      const row: TeamStep = { key: `${s.step.id}:${k.kindId}`, stepId: s.step.id, kindId: k.kindId, together: j > 0, name, status, state, stage, checkpoint: s.step.checkpoint, ...(makes ? { part: 'make' as const } : {}) };
      return row;
    });
    return rows.flatMap((row) => {
      const makes = kinds.find((d) => d.id === row.kindId)?.produces;
      const checker = makes ? p.steps.flatMap((st) => st.kinds.map((c) => ({ st, c }))).find((x) => x.c.kindId === makes.checkedBy) : undefined;
      if (!makes || !checker || row.state === 'setAside' || row.state === 'movedPast') return [row];
      const checkName = kindName(kinds, checker.c.kindId);
      const label = reviewLabel(madeOf(row.kindId));
      // A check made for this step alone already says so by its own row ("Review Swahili to English back translation").
      if (checkName.toLocaleLowerCase() === label.toLocaleLowerCase()) return [row];
      const made = row.state === 'done';
      // The checking kind (the consultant check) is a check of the version on its own too, so its approval checks
      // the back translation only when it came after the back translation was made (LAN-352): a check given before
      // there was one, or before a newer one, never heard it.
      const madeHlc = p.steps.find((st) => st.step.id === row.stepId)?.kinds.find((c) => c.kindId === row.kindId)?.review?.hlc;
      const checkHlc = checker.c.review?.hlc;
      const checked = made && kindCleared(checker.c, checker.st) && (!madeHlc || (!!checkHlc && checkHlc > madeHlc));
      // It happens in the checking kind's step, so it shows that step's number.
      const check: TeamStep = {
        key: `${row.key}:check`, stepId: checker.st.step.id, kindId: checker.c.kindId, together: false, part: 'check',
        stage: p.steps.indexOf(checker.st),
        name: label,
        status: checked ? t('passage.path.status.checked') : '',
        state: checked ? 'done' : 'todo', checkpoint: false
      };
      return [row, check];
    });
  });
}

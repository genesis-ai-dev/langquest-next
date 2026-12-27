import { feedbackIsMine, isCompleteState, type FlowStepStatus, type KindStatus, type PassageState, type Version } from './passage';

/**
 * The one-line state of a passage, for the person looking, as a key and
 * what it names (docs/decisions/2026-12-10-core-builds-org-events-and-returns-keys-not-english.md).
 * Core decides which line it is; the app says it in the language showing
 * (i18n/coreText.ts), naming the people and kinds of review its own way.
 *
 * - `recordedDone`: done, with no checks to pass; `done`: every step passed.
 * - `recording`: a draft and no version; `notStarted`: neither.
 * - `feedbackForYou`: feedback the looker must answer; `waitingOnFeedback`:
 *   feedback `profileId` (who recorded the version) must answer.
 * - `yourTurn`: a check the looker was asked for; `waitingOnTeam`: one a
 *   team was asked for, `team` null when it has no name; `waitingOnPerson`:
 *   one a person was asked for, `who` a profile id or a guest's name, null
 *   when nobody was named.
 * - `next`: the next step's kinds still to do; `version`: none of these, by
 *   its number.
 */
export type PassageSummary =
  | { key: 'recordedDone' | 'done' | 'recording' | 'notStarted' | 'feedbackForYou' }
  | { key: 'waitingOnFeedback'; profileId: string }
  | { key: 'yourTurn'; kindId: string }
  | { key: 'waitingOnTeam'; kindId: string; team: string | null }
  | { key: 'waitingOnPerson'; kindId: string; who: string | null }
  | { key: 'next'; kindIds: string[] }
  | { key: 'version'; n: number };

/** What the summary reads: a derived passage, or its line in a list (passageLines.ts `PassageGlance`). */
export type SummaryOf = Pick<PassageState, 'done' | 'recorded' | 'drafting' | 'awaitingResponse'> & {
  latest?: Pick<Version, 'n' | 'by'>;
  steps: { kinds: Pick<KindStatus, 'kindId' | 'state' | 'request'>[] }[];
  next?: Pick<FlowStepStatus, 'step' | 'index'>;
};

export function passageSummary(s: SummaryOf, actorId: string): PassageSummary {
  if (s.done) return { key: s.steps.length === 0 ? 'recordedDone' : 'done' };
  if (!s.recorded) return { key: s.drafting ? 'recording' : 'notStarted' };
  if (s.awaitingResponse.length) {
    return feedbackIsMine(s, actorId) ? { key: 'feedbackForYou' } : { key: 'waitingOnFeedback', profileId: s.latest?.by ?? '' };
  }
  const asked = s.steps.flatMap((st) => st.kinds).find((k) => k.state === 'asked');
  if (asked) {
    const r = asked.request;
    if (r?.profileId === actorId || r?.team?.memberIds.includes(actorId)) return { key: 'yourTurn', kindId: asked.kindId };
    if (r?.team) return { key: 'waitingOnTeam', kindId: asked.kindId, team: r.team.name || null };
    return { key: 'waitingOnPerson', kindId: asked.kindId, who: r?.profileId ?? r?.guest?.name ?? null };
  }
  if (s.next) {
    const open = (s.steps[s.next.index]?.kinds ?? []).filter((k) => !isCompleteState(k.state)).map((k) => k.kindId);
    // None open in a step that is not complete: a checkpoint cleared only by approval given in the app, so all of it is still to do.
    return { key: 'next', kindIds: open.length ? open : s.next.step.kindIds };
  }
  return { key: 'version', n: s.latest?.n ?? 1 };
}

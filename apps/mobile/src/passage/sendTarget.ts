// Send to the usual reviewer (ADR-029, REC-3): where a kind usually goes in
// a language, and whether a request is for the person looking. Core owns
// the rules (`usualTarget`, `requestIsFor`, `requestAddresseeName`, and
// `commands.ask` with a `teamId`, emitting v1.RequestMade); the app adds who
// may review here, from the org's roles, which core does not hold.
import {
  requestIsFor, reviewersOf, usualTarget,
  type Commands, type KindDef, type OrgState, type LanguageState, type PassageLines, type UsualTarget
} from '@langquest-next/core';
import { reviewTeamName } from '../flows/kindsModel';
import { deriveKinds } from '../i18n/coreText';
import { holdsIn, type MineFn } from './recordTextModel';

export type { UsualTarget };

/** Where `kindId` usually goes in this language, as `me` would send it; undefined when nobody usually does it. */
export function usualTargetFor(state: LanguageState, org: OrgState | null, o: { languageId: string; kindId: string; me: string; lines: PassageLines }): UsualTarget | undefined {
  // Who did this kind before is read off the passages' lines (decisions.md 143), not every review.
  const target = usualTarget(state, o.kindId, o.me, { eligible: (id) => holdsIn(org, id, o.languageId, 'review'), reviewers: reviewersOf(o.lines, o.kindId) });
  return target && 'teamId' in target ? { ...target, name: reviewTeamName(target.teamId, target.name, deriveKinds(state)) } : target;
}

/** Is a request for `me`: to them, or to a review team they are on. */
export function requestIsMine(state: LanguageState, me: string): MineFn {
  return (r) => requestIsFor(state, r, me);
}

/** A review team's name, for "Waiting on the Community team". */
export function teamNameIn(state: LanguageState, kinds: readonly KindDef[]): (teamId: string) => string | undefined {
  return (teamId) => reviewTeamName(teamId, state.teams[teamId]?.name.value ?? '', kinds) || undefined;
}

/** The ask command's input for sending a kind to its usual target: a team (open to every member) or one person. */
export function sendToInput(o: { commandId: string; unitId: string; kindId: string; target: UsualTarget }): Parameters<Commands['ask']>[0] {
  const base = { commandId: o.commandId, unitId: o.unitId, what: 'review' as const, kindId: o.kindId };
  return 'teamId' in o.target ? { ...base, teamId: o.target.teamId } : { ...base, profileId: o.target.profileId };
}

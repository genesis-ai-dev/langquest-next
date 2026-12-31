// A flow's checks in plain words, the same on every screen (decisions.md 91):
// one check's name, a step's, who usually does it, a language's checks on one
// line, and a flow's title and count. The admin's words, never the model's:
// each whole catalog string, so every language says it its own way. Pure, so
// it is tested (test/adminModel.test.ts). It loads with the first visit, as
// the passage, review and My Work screens name checks; the flow editor's own
// model (model.ts here) loads with the configuration screens.
import { checkTeamId, CUSTOM_FLOW, flowTemplate, type KindDef, type LanguageState } from '@langquest-next/core';
import { currentLocale, t } from '../i18n';
import { joinAnd } from '../i18n/format';

/**
 * A kind of check in an admin's words, each a whole catalog string so every
 * language says it its own way:
 * - `step`, the step's name ("Peer check"), and `stepLater`, the same after
 *   another in one step ("Peer check and back translation");
 * - `who` does it ("Another translator");
 * - `noun` for a flow's title, first (`nounFirst`, "Team, …") or later
 *   ("…, then a consultant"), and `short`/`shortFirst` for the summary line
 *   ("Team, community, consultant");
 * - `just`, the title of a flow with only this check ("Just the community").
 * Final approval is never a check, so it has only its step and who.
 */
interface PlainKind { step: string; stepLater: string; who: string; noun: string; nounFirst: string; short: string; shortFirst: string; just: string }

function plainKind(id: string, kinds: readonly KindDef[]): PlainKind {
  switch (id) {
    case 'peer': return {
      step: t('admin.kinds.peer.step'), stepLater: t('admin.kinds.peer.stepLater'), who: t('admin.kinds.peer.who'),
      noun: t('admin.kinds.peer.noun'), nounFirst: t('admin.kinds.peer.nounFirst'), short: t('admin.kinds.peer.short'),
      shortFirst: t('admin.kinds.peer.shortFirst'), just: t('admin.kinds.peer.just')
    };
    case 'bt': return {
      step: t('admin.kinds.bt.step'), stepLater: t('admin.kinds.bt.stepLater'), who: t('admin.kinds.bt.who'),
      noun: t('admin.kinds.bt.noun'), nounFirst: t('admin.kinds.bt.nounFirst'), short: t('admin.kinds.bt.short'),
      shortFirst: t('admin.kinds.bt.shortFirst'), just: t('admin.kinds.bt.just')
    };
    case 'community': return {
      step: t('admin.kinds.community.step'), stepLater: t('admin.kinds.community.stepLater'), who: t('admin.kinds.community.who'),
      noun: t('admin.kinds.community.noun'), nounFirst: t('admin.kinds.community.nounFirst'), short: t('admin.kinds.community.short'),
      shortFirst: t('admin.kinds.community.shortFirst'), just: t('admin.kinds.community.just')
    };
    case 'consultant': return {
      step: t('admin.kinds.consultant.step'), stepLater: t('admin.kinds.consultant.stepLater'), who: t('admin.kinds.consultant.who'),
      noun: t('admin.kinds.consultant.noun'), nounFirst: t('admin.kinds.consultant.nounFirst'), short: t('admin.kinds.consultant.short'),
      shortFirst: t('admin.kinds.consultant.shortFirst'), just: t('admin.kinds.consultant.just')
    };
    case 'final': {
      // Never a check (`checks` leaves it out), so it is never a flow's noun.
      const step = t('admin.kinds.final.step');
      return { step, stepLater: t('admin.kinds.final.stepLater'), who: t('admin.kinds.final.who'), noun: step, nounFirst: step, short: step, shortFirst: step, just: step };
    }
    case 'retell': return {
      step: t('admin.kinds.retell.step'), stepLater: t('admin.kinds.retell.stepLater'), who: t('admin.kinds.retell.who'),
      noun: t('admin.kinds.retell.noun'), nounFirst: t('admin.kinds.retell.nounFirst'), short: t('admin.kinds.retell.short'),
      shortFirst: t('admin.kinds.retell.shortFirst'), just: t('admin.kinds.retell.just')
    };
    case 'local': return {
      step: t('admin.kinds.local.step'), stepLater: t('admin.kinds.local.stepLater'), who: t('admin.kinds.local.who'),
      noun: t('admin.kinds.local.noun'), nounFirst: t('admin.kinds.local.nounFirst'), short: t('admin.kinds.local.short'),
      shortFirst: t('admin.kinds.local.shortFirst'), just: t('admin.kinds.local.just')
    };
  }
  // A kind the organization made: its own name, as it typed it, placed in a
  // sentence the way every cased language this app speaks does (lower case
  // mid-sentence, a capital to start).
  const k = kinds.find((x) => x.id === id);
  const name = k?.name ?? id.replace(/_/g, ' ');
  const lower = name.toLowerCase();
  const first = lower.charAt(0).toUpperCase() + lower.slice(1);
  return {
    step: name, stepLater: name.charAt(0).toLowerCase() + name.slice(1), who: k?.usualReviewer || name,
    noun: lower, nounFirst: first, short: lower, shortFirst: first, just: t('admin.flow.justKind', { kind: lower })
  };
}

interface PlainStep {
  kindIds: readonly string[];
  checkpoint?: boolean;
}

/** One check's name, the same on every screen (decisions.md 91): "Peer check", or the name an organization gave its own. */
export function checkName(kindId: string, kinds: readonly KindDef[]): string {
  return plainKind(kindId, kinds).step;
}

/**
 * A review team's name. A check's own team is called by its check (decisions.md 91), in the language showing:
 * its `saved` name is in the language of whoever put its people there. An older team keeps the name it was given.
 */
export function reviewTeamName(teamId: string, saved: string, kinds: readonly KindDef[]): string {
  const kind = kinds.find((k) => checkTeamId(k.id) === teamId);
  return kind ? checkName(kind.id, kinds) : saved;
}

/**
 * The same checks in the same order, with the same ones that must pass:
 * a language's checks still exactly as a ready-made set made them, so
 * choosing that set again brings them back (decision 134).
 */
export function sameChecks(a: readonly PlainStep[], b: readonly PlainStep[]): boolean {
  return a.length === b.length && a.every((s, i) => {
    const o = b[i]!;
    return !!s.checkpoint === !!o.checkpoint && s.kindIds.length === o.kindIds.length && s.kindIds.every((k, j) => k === o.kindIds[j]);
  });
}

/** A language's checks in order on one line: "Peer check + back translation → Community check → Final approval". */
export function checksLine(steps: readonly PlainStep[], kinds: readonly KindDef[]): string {
  if (steps.length === 0) return t('admin.flow.noChecks');
  return steps.map((s) => s.kindIds.map((id, i) => (i === 0 ? plainKind(id, kinds).step : plainKind(id, kinds).stepLater)).join(t('checks.together')))
    .join(t('checks.then'));
}

/** "Peer check and back translation": a step's kinds, joined. */
export function stepTitle(kindIds: readonly string[], kinds: readonly KindDef[]): string {
  return joinAnd(kindIds.map((id, i) => (i === 0 ? plainKind(id, kinds).step : plainKind(id, kinds).stepLater)), false);
}

/**
 * Who usually does a step, as a short line ("Another translator"). Checks made
 * at the same time are each named, as the flow's title names them (decision
 * 91): "Another translator and a back-translator".
 */
export function stepWho(kindIds: readonly string[], kinds: readonly KindDef[]): string {
  const locale = currentLocale();
  return joinAnd(kindIds.map((id, i) => {
    const who = plainKind(id, kinds).who;
    return i === 0 ? who : who.charAt(0).toLocaleLowerCase(locale) + who.slice(1);
  }));
}

/** The checks a flow makes before approval (an approval-only step is not a check). */
function checks(steps: readonly PlainStep[]): PlainStep[] {
  return steps.filter((s) => s.kindIds.some((k) => k !== 'final'));
}

/**
 * The kinds of check a flow makes, in order, a kind repeated in a row said
 * once. Checks made at the same time are each named (decision 91): a step of
 * community and retelling is two checks, not "Just the community".
 */
function checkKinds(steps: readonly PlainStep[], kinds: readonly KindDef[], by: (k: PlainKind) => string): PlainKind[] {
  const out: PlainKind[] = [];
  for (const s of checks(steps)) {
    for (const id of s.kindIds.filter((k) => k !== 'final')) {
      const k = plainKind(id, kinds);
      if (!out.length || by(out.at(-1)!) !== by(k)) out.push(k);
    }
  }
  return out;
}

/** "Team, community, then a consultant"; "Just the community"; "No checks". */
export function flowTitle(steps: readonly PlainStep[], kinds: readonly KindDef[]): string {
  const list = checkKinds(steps, kinds, (k) => k.noun);
  if (list.length === 0) return steps.length ? t('admin.flow.justApproval') : t('admin.flow.noChecks');
  if (list.length === 1) return list[0]!.just;
  const before = [list[0]!.nounFirst, ...list.slice(1, -1).map((k) => k.noun)].join(t('admin.list.separator'));
  return t('admin.flow.then', { before, last: list.at(-1)!.noun });
}

/** "One check", "3 checks", "Done once recorded". */
export function flowSub(steps: readonly PlainStep[]): string {
  // Each check counts, two at the same time as two (decision 91).
  const n = checks(steps).reduce((sum, s) => sum + s.kindIds.filter((k) => k !== 'final').length, 0);
  if (steps.length === 0) return t('admin.flow.doneOnceRecorded');
  if (n === 0) return t('admin.flow.youApprove');
  return t('admin.flow.checks', { count: n });
}

/** The numbered lines under a choice: who does each step, and whether it must pass. */
export function flowWho(steps: readonly PlainStep[], kinds: readonly KindDef[]): { label: string; lock: boolean }[] {
  return steps.map((s) => ({ label: stepWho(s.kindIds, kinds), lock: !!s.checkpoint }));
}

/**
 * What a language's flow is called, the same on every screen: core's
 * `deriveFlow(...).name` in the language showing. Checks copied from a
 * ready-made flow go by that flow's name until someone changes them; a
 * change saves them without a name, and they are a custom flow from then on.
 */
export function flowName(state: LanguageState): string {
  const selection = state.flow?.value;
  if (!selection) return t('config.flows.noReviewFlow');
  if (selection.name) return selection.name;
  if (selection.flowId === CUSTOM_FLOW) return t('config.flows.customFlow');
  return flowTemplate(selection.flowId)?.name ?? t('config.flows.reviewFlow');
}

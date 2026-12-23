import type { AppFix, Suggestion } from '../../../../server/tutorialFeedback';
import type { FixPr } from './fixes';
import { fixNoteParts } from '../../../../scripts/card-words.mjs';

/**
 * The Tutorial videos page's timeline (pageLineVideos.ts, docs/decisions/2026-12-15-timelines-on-research-videos-and-uploads.md):
 * each change asked of a video, from the moment it was asked to the film that has it. A change is a suggestion that
 * names a video (a held or failed film, a comment, a screen change) or an admin's instruction. Its moments come from
 * what ops.tutorial_suggestions keeps: when it was made and decided, where its fix is now and when that last moved,
 * the pull request that fixed it when its fix failed, and the films of the video. The table keeps only the last move
 * of a fix, so a fix's earlier states are not on the bar: the bar says what is known.
 */

/** A state of a change on the timeline; `filmed`, `unneeded`, `rejected`, `closed` and `linear` end its bar. */
export type ChangeState = 'you' | 'claude' | 'test' | 'film' | 'app' | 'filmed' | 'unneeded' | 'rejected' | 'closed' | 'linear';
/**
 * One change: which video, in which language, in a line; its Linear issue when it has one; the moments its state
 * changed, the oldest first (ins: an admin's instruction to Claude moved it); and the instructions that carry it on
 * (also: their ids, whose cards are this change's cards too).
 */
export interface LineChange {
  id: string; tutorial: string; language: string; video: string; change: string; issue: string | null;
  moments: { at: string; st: ChangeState; ins?: true }[]; also: string[];
}

type LineSuggestion = Pick<Suggestion, 'id' | 'kind' | 'tutorial' | 'title' | 'detail' | 'madeAt' | 'decision' | 'decidedAt' | 'clear' | 'issue'> & {
  kind: Suggestion['kind'] | 'instruction'; language?: string | null;
  fix?: { state: string; at: string; tries?: number; note?: string | null } | null;
  fixedBy?: { mergedAt: string; filmedAt: string } | null;
  app?: AppFix | null;
};
type LineFilm = { tutorial: string; language: string; madeAt: string };

/** What Claude changes in a video itself: its script, screens or voice, or what an admin told it. */
const FIXABLE = new Set(['script', 'screen', 'voice', 'instruction']);
/** A failed change Claude tries again by itself, up to 3 times, for 3 days, when one of these stopped it (sources/videos.ts RETRIES). */
const RETRIES = 3;
const RETRIED: readonly string[] = ['filmHeld', 'checksFailed', 'tooSlow', 'broke'];

/** The moments of one change. films: the films of its video in its language, any order. */
export function changeMoments(s: LineSuggestion, films: LineFilm[], prs: FixPr[] | null | undefined, now: number): LineChange['moments'] {
  const m: LineChange['moments'] = [{ at: s.madeAt, st: s.clear ? 'claude' : 'you' }];
  const filmAfter = (iso: string) => films.map((f) => f.madeAt).filter((t) => t > iso).sort()[0] ?? null;
  if (!s.decision || !s.decidedAt) return m;
  if (s.decision === 'rejected') return [...m, { at: s.decidedAt, st: 'rejected' }];
  // A fix in the app (Fix it on the card): Claude's agent team, then the pull request, then the new film.
  if (s.app) {
    const app = s.app, fix = app.fix;
    const named = (prs ?? []).filter((p) => !!s.issue && p.issues.includes(s.issue));
    const merged = named.find((p) => p.state === 'merged' && p.mergedAt);
    const work: LineChange['moments'] = [{ at: app.askedAt, st: 'app' }];
    // A fix that waits on the admin (sources/videos.ts appStage: yours, none) waits until an instruction on its
    // issue ("merge it", or what to change): then the agent team has it, until it answers.
    // Claude's own hand-over that has no answer yet is tried again: nobody has to act (scripts/user-issues.mjs retake).
    const tried = app.byClaude && app.notes[0] && !app.notes[0].answeredAt;
    if (fix && fix.decision !== 'merge' && !tried) {
      work.push({ at: fix.at, st: 'you' });
      for (const n of [...app.notes].sort((a, b) => Date.parse(a.at) - Date.parse(b.at))) {
        if (!(Date.parse(n.at) > Date.parse(fix.at))) continue;
        work.push({ at: n.at, st: 'app', ins: true });
        if (n.answeredAt) work.push({ at: n.answeredAt, st: 'you' });
      }
    }
    // A merge ends the work: what the records say after it does not count.
    m.push(...(merged?.mergedAt ? work.filter((x) => Date.parse(x.at) <= Date.parse(merged.mergedAt!)) : work));
    if (merged?.mergedAt) m.push({ at: merged.mergedAt, st: 'film' });
    if (app.filmedAt) m.push({ at: app.filmedAt, st: 'filmed' });
    return m;
  }
  // The app's words of one language that Claude found clear, and a problem that is gone, are Claude's too.
  if (!FIXABLE.has(s.kind) && !s.clear && !s.fix) return [...m, { at: s.decidedAt, st: 'linear' }];
  m.push({ at: s.decidedAt, st: 'claude' });
  const fix = s.fix;
  if (!fix) return m;
  if (fix.state === 'open') m.push({ at: fix.at, st: 'test' });
  if (fix.state === 'merged') {
    m.push({ at: fix.at, st: 'film' });
    const filmed = filmAfter(fix.at);
    if (filmed) m.push({ at: filmed, st: 'filmed' });
  }
  if (fix.state === 'closed' || fix.state === 'unneeded') m.push({ at: fix.at, st: fix.state });
  if (fix.state === 'failed') {
    if (s.fixedBy) m.push({ at: fix.at, st: 'you' }, { at: s.fixedBy.mergedAt, st: 'film' }, { at: s.fixedBy.filmedAt, st: 'filmed' });
    // Claude tries again by itself (sources/videos.ts retrying): it stays Claude's.
    else {
      const retrying = (fix.tries ?? RETRIES) < RETRIES && now - Date.parse(fix.at) < 3 * 24 * 3600_000 && /^why=/.test(fix.note ?? '') && RETRIED.includes(fixNoteParts(fix.note, false).why);
      m.push({ at: fix.at, st: retrying ? 'claude' : 'you' });
    }
  }
  return m;
}

/**
 * Every change that names a video, the newest first. title: a video's title.
 *
 * An admin's instruction from a card (a suggestion of kind 'instruction') carries on each change Claude could not make
 * that waits on the admin for the same video in the same language: the change's bar goes on in the instruction's
 * states, from the moment it was sent, as its card does (sources/videos.ts: the card takes the newest instruction for
 * its video since its problem began, and Claude acts next). An instruction that carries a change on has no bar of its
 * own. A suggestion that waits for Accept or Reject takes no instruction, so none carries it on.
 */
export function changeLine(suggestions: LineSuggestion[], films: LineFilm[] | null, prs: FixPr[] | null | undefined, title: (t: string) => string, now: number): LineChange[] {
  const all = suggestions.filter((s) => !!s.tutorial).map((s) => {
    const language = s.language ?? 'en';
    const own = (films ?? []).filter((f) => f.tutorial === s.tutorial && f.language === language);
    // Its card takes an instruction (sources/videos.ts: the card of a change Claude could not make) while it waits.
    const told = s.fix?.state === 'failed' && !s.app && !s.fixedBy;
    return { kind: s.kind, told, c: { id: s.id, tutorial: s.tutorial!, language, video: title(s.tutorial!), change: s.kind === 'instruction' ? s.detail : s.title, issue: s.issue ?? null, moments: changeMoments(s, own, prs, now), also: [] as string[] } };
  });
  const instructions = all.filter((x) => x.kind === 'instruction').sort((a, b) => Date.parse(a.c.moments[0]!.at) - Date.parse(b.c.moments[0]!.at));
  const carried = new Set<string>();
  const line = all.map(({ c, told }) => {
    let moments = c.moments, takes = told;
    const also: string[] = [];
    for (;;) {
      const last = moments[moments.length - 1]!;
      if (last.st !== 'you' || !takes) break;
      const found = instructions.find(({ c: i }) => i.id !== c.id && !also.includes(i.id) && i.tutorial === c.tutorial && i.language === c.language && Date.parse(i.moments[0]!.at) >= Date.parse(last.at));
      if (!found) break;
      const next = found.c;
      also.push(next.id); carried.add(next.id); takes = found.told;
      // Sent: Claude acts next, then the instruction's own states.
      const sent: LineChange['moments'][number] = { at: next.moments[0]!.at, st: 'claude', ins: true };
      moments = [...moments, sent, ...next.moments.slice(1)]
        .filter((x, i, l) => i === 0 || x.st !== l[i - 1]!.st);
    }
    return { ...c, moments, also };
  });
  return line.filter((c) => !carried.has(c.id))
    .sort((a, b) => b.moments[0]!.at.localeCompare(a.moments[0]!.at));
}

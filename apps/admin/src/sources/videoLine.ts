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
/** One change: which video, in which language, in a line; the moments its state changed, the oldest first. */
export interface LineChange { id: string; tutorial: string; language: string; video: string; change: string; moments: { at: string; st: ChangeState }[] }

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
    m.push({ at: s.app.askedAt, st: 'app' });
    const named = (prs ?? []).filter((p) => !!s.issue && p.issues.includes(s.issue));
    const merged = named.find((p) => p.state === 'merged' && p.mergedAt);
    if (merged?.mergedAt) m.push({ at: merged.mergedAt, st: 'film' });
    else if (s.app.fix && s.app.fix.decision !== 'merge') m.push({ at: s.app.fix.at, st: 'you' });
    if (s.app.filmedAt) m.push({ at: s.app.filmedAt, st: 'filmed' });
    return m;
  }
  if (!FIXABLE.has(s.kind)) return [...m, { at: s.decidedAt, st: 'linear' }];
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

/** Every change that names a video, the newest first. title: a video's title. */
export function changeLine(suggestions: LineSuggestion[], films: LineFilm[] | null, prs: FixPr[] | null | undefined, title: (t: string) => string, now: number): LineChange[] {
  return suggestions.filter((s) => !!s.tutorial).map((s) => {
    const language = s.language ?? 'en';
    const own = (films ?? []).filter((f) => f.tutorial === s.tutorial && f.language === language);
    return { id: s.id, tutorial: s.tutorial!, language, video: title(s.tutorial!), change: s.kind === 'instruction' ? s.detail : s.title, moments: changeMoments(s, own, prs, now) };
  }).sort((a, b) => b.moments[0]!.at.localeCompare(a.moments[0]!.at));
}

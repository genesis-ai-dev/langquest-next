/**
 * What the ops dashboard's pages say for each answer of the one rule (server/issueWay.ts, docs/dashboard-truth.md
 * "One rule"). The rule decides where an issue is and who acts next; a page only looks its words up here. So a page
 * has no rule of its own, and a new answer of the rule does not compile before it has words.
 *
 * - tab, pill, level, at: the User issues page (pageIssues.ts issueWay): its tab, its pill and the pill's colour, and
 *   the step the card waits at (ISSUE_STEPS).
 * - bar: the state of its bar on the timelines (pageIssueLine.ts IL_SAID).
 * - said: what the Overview's row says (pageStart.ts claudeWork).
 * - research: the Research page's tab, pill and colour (pageResearch.ts researchWay).
 */
import type { Why } from '../../../server/issueWay';

type Level = 'you' | 'claude' | 'done' | '';
export interface WayWords {
  tab: 'you' | 'nofix' | 'claude' | 'merged' | 'closed';
  pill: string; level: Level; at: number;
  bar: 'nofix' | 'claude' | 'proves' | 'you' | 'merging' | 'merged' | 'closed' | 'canceled';
  said: string;
  research: [tab: 'you' | 'team' | 'fixed' | 'reject', pill: string, level: Level];
}

/** A person decides: the pill is the same for each, and What to do says what to decide (pageFace.ts issueNext). */
const you = (at: number, said: string, pill = 'Waits on you'): WayWords => ({ tab: 'you', pill: 'Waits on you', level: 'you', at, bar: 'you', said, research: ['you', pill, 'you'] });
/** Claude has the next step, and no fix is there to merge. */
const claude = (pill: string, said: string, more: Partial<WayWords> = {}): WayWords => ({ tab: 'nofix', pill, level: 'claude', at: 3, bar: 'claude', said, research: ['team', pill, 'claude'], ...more });
/** Its pull request merges without a person. */
const merges = (pill: string, said: string): WayWords => ({ tab: 'claude', pill, level: 'claude', at: 4, bar: 'merging', said, research: ['team', pill, 'claude'] });

export const WAY_WORDS: Record<Why, WayWords> = {
  closed: { tab: 'closed', pill: 'Closed', level: 'done', at: 6, bar: 'closed', said: 'It is closed.', research: ['fixed', 'Fixed', 'done'] },
  canceled: { tab: 'closed', pill: 'Canceled', level: '', at: 0, bar: 'canceled', said: 'It closed with no fix.', research: ['reject', 'Closed with no fix', ''] },
  told: claude('Claude acts next', 'Claude has your message, and answers it next.'),
  again: claude('Claude writes it again', 'The daily check found something in this fix, and Claude writes it again.', { at: 4 }),
  repairs: merges('Claude repairs it', 'Claude wrote a fix that cannot merge now, and repairs it.'),
  working: claude('Claude works on it', 'Claude works on it now.', { research: ['team', 'The fix team has it', 'claude'] }),
  plan: claude('Claude proves the cause', 'Claude proves the cause first, then writes the fix.', { bar: 'proves' }),
  writesAgain: claude('Claude acts next', 'Claude writes the fix again when its turn comes.'),
  queued: claude('Claude acts next', 'Claude takes it when its turn comes.', { research: ['team', 'Waits on the fix team', ''] }),
  'video-change': claude('Claude acts next', 'Claude changes the video.'),
  merges: merges('Merges when checks pass', 'Claude wrote a fix. It merges when its checks pass.'),
  day: merges('Merges by itself', 'Claude wrote a fix. It merges by itself.'),
  deploys: { tab: 'merged', pill: 'Merged', level: 'claude', at: 5, bar: 'merged', said: 'The fix is merged, and goes live by itself.', research: ['fixed', 'Merged', 'done'] },
  outage: you(5, 'The fix merged and did not go live.'),
  read: you(4, 'Claude wrote a fix. It waits for you to read it.', 'Fix waits on you'),
  stuck: you(4, 'Its fix cannot merge, and no agent repairs it.', 'Fix waits on you'),
  choice: you(3, 'Claude asks you for a choice.', 'Your choice'),
  noBug: you(3, 'Claude found no bug. Close it if you agree.'),
  stopped: you(3, 'Claude tried and stopped.'),
  noAnswer: you(3, 'Claude started and gave no answer.'),
  over: you(3, 'Its pull request is not open now, but the issue is open.'),
  video: you(3, 'A video waits for your answer.'),
  developer: { tab: 'nofix', pill: 'A developer has it', level: '', at: 3, bar: 'nofix', said: 'A developer works on it.', research: ['team', 'A developer has it', ''] },
  new: { tab: 'nofix', pill: 'No fix yet', level: '', at: 3, bar: 'nofix', said: 'Nobody took it yet.', research: ['team', 'No fix yet', ''] }
};

/**
 * What a page adds to the rule by itself, in the page's script: a person's message to Claude has no answer yet. It is
 * true as soon as it is sent, before the rule has read it.
 */
export const WAY_LOGIC = String.raw`const toldNow = (notes) => (notes || []).some((n) => !n.claude && (n.state === 'waiting' || n.state === 'working'));`;

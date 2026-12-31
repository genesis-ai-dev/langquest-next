/**
 * What the ops dashboard's pages say for each answer of the one rule (server/issueWay.ts, docs/dashboard-truth.md
 * "One rule"). The rule decides where an issue is and who acts next; a page only looks its words up here. So a page
 * has no rule of its own, and a new answer of the rule does not compile before it has words.
 *
 * - tab, pill, level, at: the User issues page (pageIssues.ts issueWay): its tab, its pill and the pill's colour, and
 *   the step the card waits at (ISSUE_STEPS).
 * - bar: the state of its bar on the timelines (pageIssueLine.ts IL_SAID).
 * - said: what the Overview's row says (pageStart.ts claudeWork).
 * - who, how: who acts next, in the one name and the one colour that every page uses (WHO), and what they do.
 * - research: the Research page's tab, pill and colour (pageResearch.ts researchWay).
 */
import type { Why } from '../../../server/issueWay';

/**
 * Who acts next: one name and one colour (a CSS variable of pageBase.ts) on every page
 * (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md). A page says You, and never "Needs you",
 * "You decide" or "Waits on staff".
 */
export const WHO = {
  you: { name: 'You', said: 'A person must answer' },
  claude: { name: 'Claude', said: 'Claude does the next step' },
  check: { name: 'Check', said: 'A check runs now' },
  store: { name: 'Store', said: 'Apple or Google decides' },
  later: { name: 'Later', said: 'You put it aside' },
  done: { name: 'Done', said: 'Finished' }
} as const;
export type WhoActs = keyof typeof WHO;

type Level = 'you' | 'claude' | 'done' | '';
export interface WayWords {
  tab: 'you' | 'nofix' | 'claude' | 'merged' | 'closed';
  pill: string; level: Level; at: number;
  bar: 'nofix' | 'claude' | 'proves' | 'you' | 'merging' | 'merged' | 'closed' | 'canceled';
  said: string;
  research: [tab: 'you' | 'team' | 'fixed' | 'reject', pill: string, level: Level];
  who: WhoActs; how: string;
}

/** A person must answer: the pill is the same for each, and What to do says what to decide (pageFace.ts issueNext). */
const you = (at: number, said: string, how: string): WayWords => ({ tab: 'you', pill: 'You', level: 'you', at, bar: 'you', said, research: ['you', 'You', 'you'], who: 'you', how });
/** Claude has the next step, and no fix is there to merge. */
const claude = (pill: string, said: string, how: string, more: Partial<WayWords> = {}): WayWords => ({ tab: 'nofix', pill, level: 'claude', at: 3, bar: 'claude', said, research: ['team', pill, 'claude'], who: 'claude', how, ...more });
/** Its pull request merges without a person: a check runs, or Claude repairs it first. */
const merges = (pill: string, said: string, how: string, who: WhoActs = 'check'): WayWords => ({ tab: 'claude', pill, level: 'claude', at: 4, bar: 'merging', said, research: ['team', pill, 'claude'], who, how });

export const WAY_WORDS: Record<Why, WayWords> = {
  closed: { tab: 'closed', pill: 'Done', level: 'done', at: 6, bar: 'closed', said: 'It is closed.', research: ['fixed', 'Fixed', 'done'], who: 'done', how: 'Fixed' },
  canceled: { tab: 'closed', pill: 'Closed with no fix', level: '', at: 0, bar: 'canceled', said: 'It closed with no fix.', research: ['reject', 'Closed with no fix', ''], who: 'done', how: 'Closed with no fix' },
  told: claude('Claude reads your message', 'Claude has your message, and answers it next.', 'Reads your message'),
  again: claude('Claude writes it again', 'The daily check found something in this fix, and Claude writes it again.', 'Writes the fix again', { at: 4 }),
  repairs: merges('Claude repairs it', 'Claude wrote a fix that cannot merge now, and repairs it.', 'Repairs its fix', 'claude'),
  working: claude('Claude works on it', 'Claude works on it now.', 'Works on it now'),
  plan: claude('Claude proves the cause', 'Claude proves the cause first, then writes the fix.', 'Proves the cause', { bar: 'proves' }),
  writesAgain: claude('Claude acts next', 'Claude writes the fix again when its turn comes.', 'Writes the fix again at its turn'),
  queued: claude('Claude acts next', 'Claude takes it when its turn comes.', 'Takes it at its turn'),
  'video-change': claude('Claude acts next', 'Claude changes the video.', 'Changes the video'),
  merges: merges('Check runs', 'Claude wrote a fix. It merges when its checks pass.', 'Merges when its checks pass'),
  day: merges('Check runs', 'Claude wrote a fix. It merges by itself.', 'Merges by itself'),
  deploys: { tab: 'merged', pill: 'Merged', level: 'claude', at: 5, bar: 'merged', said: 'The fix is merged, and goes live by itself.', research: ['fixed', 'Merged', 'done'], who: 'check', how: 'Merged, goes live by itself' },
  outage: you(5, 'The fix merged and did not go live.', 'Put the fix live'),
  read: you(4, 'Claude wrote a fix. It waits for you to read it.', 'Read the fix'),
  stuck: you(4, 'Its fix cannot merge, and no agent repairs it.', 'Say what to do with the fix'),
  choice: you(3, 'Claude asks you for a choice.', 'Choose one'),
  noBug: you(3, 'Claude found no bug. Close it if you agree.', 'Yes or no'),
  stopped: you(3, 'Claude tried and stopped.', 'Write an answer'),
  noAnswer: you(3, 'Claude started and gave no answer.', 'Write an answer'),
  over: you(3, 'Its pull request is not open now, but the issue is open.', 'Write an answer'),
  video: you(3, 'A video waits for your answer.', 'Answer about a video'),
  developer: { tab: 'nofix', pill: 'A developer has it', level: '', at: 3, bar: 'nofix', said: 'A developer works on it.', research: ['team', 'A developer has it', ''], who: 'later', how: 'A developer has it' },
  new: { tab: 'nofix', pill: 'Later', level: '', at: 3, bar: 'nofix', said: 'Nobody took it yet.', research: ['team', 'Later', ''], who: 'later', how: 'Nobody took it yet' }
};

/**
 * What a page adds to the rule by itself, in the page's script: a person's message to Claude has no answer yet. It is
 * true as soon as it is sent, before the rule has read it.
 *
 * whoOf(way) is who acts next for a way of the rule ({ why } or null): its who and what they do, and "Open" when the rule
 * was not read, because a page never guesses. whoMark draws it: the dot in the colour of who, the name, and the words.
 */
export const WAY_LOGIC = String.raw`/** An issue's title without the name of who found it in front: a page says that in a place of its own. */
const plainTitle = (t) => { const s = String(t || '').replace(/^(?:(?:research|user issue|nightly|tutorial feedback|tutorial|video|test agents?|dashboard)\s*:\s*)+/i, ''); return /^[a-z][A-Z]/.test(s) ? s : s.charAt(0).toUpperCase() + s.slice(1); };
const toldNow = (notes) => (notes || []).some((n) => !n.claude && (n.state === 'waiting' || n.state === 'working'));
const whoOf = (way) => { const w = way && WAY_WORDS[way.why]; return w ? { who: w.who, how: w.how } : { who: '', how: '' }; };
const whoName = (who) => (WHO[who] ? WHO[who].name : 'Open');
const whoMark = (who, how) => '<span class="who ' + (who || 'open') + '"' + (WHO[who] ? ' title="' + esc(WHO[who].said) + '"' : '') + '>' + whoName(who) + '</span>' + (how ? '<small class="how">' + esc(how) + '</small>' : '');`;

/** One dot and one colour for each who, inside page.ts's style element. */
export const WAY_CSS = String.raw`
.who { display: inline-flex; align-items: center; gap: 8px; font-weight: 600; white-space: nowrap; --w: var(--grey); }
.who::before { content: ""; width: 11px; height: 11px; border-radius: 50%; background: var(--w); flex: none; }
.who.you { --w: var(--yellow); } .who.claude { --w: var(--primary); } .who.check { --w: var(--blue); } .who.done { --w: var(--green); } .who.later::before { opacity: .5; } .who.open::before { background: none; border: 2px solid var(--grey); }
.how { display: block; color: var(--muted); font-size: 12.5px; padding-inline-start: 19px; }
`;

import { describe, expect, it } from 'vitest';
import { IT_LOGIC } from '../src/pageIssueTable';
import { NOW_LOGIC } from '../src/pageNow';
import { WAITS_LOGIC } from '../src/pageWaits';
import { WAY_WORDS, WHO } from '../src/wayWords';
import { WAY_JS } from './ruled';

/** The list of the Issues page, and what Claude's work counts from it (docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md). */
type Row = Record<string, unknown>;
interface T { issue: string; title: string; found: string; who: string; how: string; at: string; row: Row }
interface Said { tone: string; text: string }
const logic = new Function('esc', `${WAY_JS} ${WAITS_LOGIC} ${IT_LOGIC} ${NOW_LOGIC}; return { foundBy, issueTable, whoCounts, issueOrder, issuesSaid, FOUND_BY, WHO_FILTERS, plainTitle, claudeBySource, claudeSaid, whoMark };`)(String) as {
  foundBy: (r: Row) => string;
  issueTable: (issues: Row[], ways: Record<string, Row>, questions: Record<string, Row>) => T[];
  whoCounts: (rows: T[]) => Record<string, number>;
  issueOrder: (rows: T[], who: string, order: Record<string, number>) => T[];
  issuesSaid: (n: Record<string, number>) => Said;
  FOUND_BY: [string, string][]; WHO_FILTERS: string[];
  plainTitle: (t: string) => string;
  claudeBySource: (rows: T[]) => [string, string, number][];
  claudeSaid: (n: number | null, plan: Row) => Said;
  whoMark: (who: string, how: string) => string;
};
const row = (n: number, more: Row = {}): Row => ({ issue: `LAN-${n}`, title: `Issue ${n}`, labels: [], closed: false, state: 'Todo', priority: 0, createdAt: `2026-12-${String(n).padStart(2, '0')}T00:00:00Z`, closedAt: null, ...more });

describe('who acts next has one name and one colour', () => {
  it('has a name for each answer of the one rule, and says You for each that a person must give', () => {
    for (const [why, w] of Object.entries(WAY_WORDS)) {
      expect(WHO[w.who], why).toBeTruthy();
      expect(w.how, why).toBeTruthy();
      expect(w.who === 'you', why).toBe(w.tab === 'you');
      if (w.who === 'you') expect([w.pill, w.research[1]], why).toEqual(['You', 'You']);
    }
    expect(Object.values(WHO).map((w) => w.name)).toEqual(['You', 'Claude', 'Check', 'Store', 'Later', 'Done']);
    expect(logic.whoMark('you', 'Choose one')).toContain('<span class="who you"');
    // The rule was not read: Open, never a guess.
    expect(logic.whoMark('', '')).toBe('<span class="who open">Open</span>');
  });
});

describe('the list of issues', () => {
  it('says who found an issue, and leaves that out of its title', () => {
    expect([row(1, { title: 'Research: A hole' }), row(2, { labels: ['User issue'] }), row(3, { title: 'Tutorial feedback: Verses' }), row(4, { title: 'Nightly: Web UI failed' }), row(5, { labels: ['Agents: team'] }), row(6)].map(logic.foundBy))
      .toEqual(['research', 'users', 'videos', 'night', 'agents', 'team']);
    expect(logic.plainTitle('User issue: the button is hidden')).toBe('The button is hidden');
    expect(logic.plainTitle('Research: iPhone users wait')).toBe('iPhone users wait');
  });

  it('counts each issue one time in who acts next and one time in who found it', () => {
    const rows = logic.issueTable([row(1), row(2), row(3), row(4), row(5, { closed: true, state: 'Live', closedAt: '2026-12-30T00:00:00Z' })],
      { 'LAN-1': { why: 'choice' }, 'LAN-2': { why: 'queued' }, 'LAN-3': { why: 'merges' } }, { 'LAN-1': { kind: 'yesno', at: '2026-12-10' } });
    expect(rows.map((r) => [r.who, r.how])).toEqual([['you', 'Yes or no'], ['claude', 'Takes it at its turn'], ['check', 'Merges when its checks pass'], ['open', ''], ['done', 'Fixed']]);
    const n = logic.whoCounts(rows);
    expect(n).toEqual({ all: 4, you: 1, claude: 1, check: 1, store: 0, later: 0, open: 1, done: 1 });
    expect(logic.WHO_FILTERS.filter((w) => w !== 'done').reduce((a, w) => a + n[w]!, 0)).toBe(n.all);
    expect(logic.FOUND_BY.reduce((a, [id]) => a + rows.filter((r) => r.found === id).length, 0)).toBe(rows.length);
    expect(logic.issuesSaid(n)).toEqual({ tone: 'watch', text: '4 issues are open. 1 waits for you.' });
    expect(logic.issuesSaid({ all: 0, you: 0 })).toEqual({ tone: 'ok', text: 'No issue is open.' });
  });

  it('has the order of the Overview for a person, then the priority and the longest wait, and the newest first for Done', () => {
    const rows = logic.issueTable([row(1, { priority: 3 }), row(2, { priority: 1 }), row(3, { priority: 3 }), row(4)], {}, {});
    expect(logic.issueOrder(rows, 'all', {}).map((r) => r.issue)).toEqual(['LAN-2', 'LAN-1', 'LAN-3', 'LAN-4']);
    expect(logic.issueOrder(rows, 'you', { 'LAN-3': 0, 'LAN-4': 1 }).map((r) => r.issue).slice(0, 2)).toEqual(['LAN-3', 'LAN-4']);
    expect(logic.issueOrder(rows, 'done', {}).map((r) => r.issue)).toEqual(['LAN-4', 'LAN-3', 'LAN-2', 'LAN-1']);
  });
});

describe('Claude\'s work, Now', () => {
  it('counts the issues that Claude acts on by who found them, the same as the Issues page', () => {
    const rows = logic.issueTable([row(1), row(2, { title: 'Research: x' }), row(3, { title: 'Research: y' }), row(4)], { 'LAN-1': { why: 'queued' }, 'LAN-2': { why: 'plan' }, 'LAN-3': { why: 'told' }, 'LAN-4': { why: 'choice' } }, {});
    const by = logic.claudeBySource(rows);
    expect(by).toEqual([['research', 'Research', 2], ['team', 'Our team', 1]]);
    expect(by.reduce((a, x) => a + x[2], 0)).toBe(logic.whoCounts(rows).claude);
  });
  it('says only what it read', () => {
    expect(logic.claudeSaid(91, { used: 0.32, level: 'ok' })).toEqual({ tone: 'claude', text: 'Claude acts next on 91 issues. Claude used 32% of the plan for this week.' });
    expect(logic.claudeSaid(null, { used: null, level: 'none' })).toEqual({ tone: 'wait', text: 'Checking…' });
  });
});

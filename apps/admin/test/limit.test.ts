import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { LIMIT_LOGIC, LIMIT_SCRIPT } from '../src/pageLimit';

// The Claude plan at its limit (docs/decisions/2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md):
// when the page says the plan is used up, and which actions it then holds.

interface Limit { window: 'week' | 'fiveHour'; resetsAt: string }
const logic = new Function(`${LIMIT_LOGIC}; return { claudeLimit, claudeLoses, limitSaid, heldSaid, LIMIT_TRUST_H };`)() as {
  claudeLimit: (results: Record<string, unknown>, now: number) => Limit | null;
  claudeLoses: (action: Record<string, unknown> | null) => boolean;
  limitSaid: (limit: Limit, when: string) => { title: string; text: string };
  heldSaid: (when: string) => string;
  LIMIT_TRUST_H: number;
};

const NOW = Date.parse('2026-12-21T12:00:00Z');
const H = 36e5;
const at = (hours: number) => new Date(NOW + hours * H).toISOString();
const win = (used: number, hours: number) => ({ used, resetsAt: at(hours) });
const plan = (week: unknown, fiveHour: unknown, readHoursAgo = 0.5) => ({ claudeplan: { state: 'ok', alerts: [], data: { week, fiveHour, status: 'rejected', readAt: at(-readHoursAgo), said: null } } });

describe('the Claude plan at its limit', () => {
  it('is the full window, until it starts again', () => {
    expect(logic.claudeLimit(plan(win(1, 40), win(0, 3)), NOW)).toEqual({ window: 'week', resetsAt: at(40) });
    expect(logic.claudeLimit(plan(win(0.6, 40), win(1, 3)), NOW)).toEqual({ window: 'fiveHour', resetsAt: at(3) });
    expect(logic.claudeLimit(plan(null, win(1.02, 3)), NOW)).toEqual({ window: 'fiveHour', resetsAt: at(3) });
  });

  it('with both windows full, lasts until the later one starts again', () => {
    expect(logic.claudeLimit(plan(win(1, 40), win(1, 3)), NOW)).toEqual({ window: 'week', resetsAt: at(40) });
  });

  it('is none while the plan has room, once the window started again, and without a reading', () => {
    expect(logic.claudeLimit(plan(win(0.99, 40), win(0.2, 3)), NOW)).toBeNull();
    expect(logic.claudeLimit(plan(win(1, -0.1), null), NOW)).toBeNull();
    expect(logic.claudeLimit(plan(null, null), NOW)).toBeNull();
    expect(logic.claudeLimit({}, NOW)).toBeNull();
    expect(logic.claudeLimit({ claudeplan: { state: 'error', alerts: [], error: 'x' } }, NOW)).toBeNull();
    expect(logic.claudeLimit({ claudeplan: { state: 'ok', alerts: [], data: { week: win(1, 40), fiveHour: null, readAt: null } } }, NOW)).toBeNull();
  });

  it('holds nothing on an old reading: the plan may have been filled again since', () => {
    expect(logic.claudeLimit(plan(win(1, 40), null, logic.LIMIT_TRUST_H - 0.1), NOW)).not.toBeNull();
    expect(logic.claudeLimit(plan(win(1, 40), null, logic.LIMIT_TRUST_H + 0.1), NOW)).toBeNull();
  });
});

describe('what Claude would lose', () => {
  it('is what a run takes once: an instruction on an issue or a video, and Fix it', () => {
    expect(logic.claudeLoses({ kind: 'user-issue-note', issue: 'LAN-7', text: 'merge it' })).toBe(true);
    expect(logic.claudeLoses({ kind: 'tutorial-note', tutorial: 'share', text: 'x', instruct: true })).toBe(true);
    expect(logic.claudeLoses({ kind: 'tutorial-fix', id: 'a', askFirst: false })).toBe(true);
  });

  it('is not what waits for Claude in the database, nor what needs no Claude', () => {
    for (const action of [
      { kind: 'card-question', card: 'c', text: 'why?' }, { kind: 'line-resolve', lines: [] }, { kind: 'tutorial-note', tutorial: null, text: 'for the next look' },
      { kind: 'report-issue', source: 'report', id: '1' }, { kind: 'feedback', id: '1', status: 'done' }, { kind: 'issue-close', issue: 'LAN-7', as: 'completed' }, { kind: 'run', key: 'k' }
    ]) expect(logic.claudeLoses(action), action.kind).toBe(false);
    expect(logic.claudeLoses(null)).toBe(false);
  });
});

describe('what the page says', () => {
  it('says which window is full, when it starts again, what is kept and what is off', () => {
    const week = logic.limitSaid({ window: 'week', resetsAt: at(40) }, 'Wed 14:00');
    expect(week.title).toBe('Claude\'s plan for this week is used up. It starts again Wed 14:00.');
    expect(week.text).toContain('are kept');
    expect(week.text).toContain('are off until then');
    expect(logic.limitSaid({ window: 'fiveHour', resetsAt: at(3) }, '15:00').title).toBe('Claude\'s plan is used up for now. It starts again 15:00.');
    expect(logic.heldSaid('Wed 14:00')).toBe('Not sent: Claude\'s plan is used up, so Claude would lose it. Send it after the plan starts again, Wed 14:00.');
  });
});

describe('the page', async () => {
  const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();

  it('has the line under the top bar, hidden until a reading says the plan is full', () => {
    expect(html).toContain('<div id="claude-limit" role="status" hidden></div>');
    expect(html).toContain("if (id === 'claudeplan') drawLimit();");
  });

  it('sends nothing Claude would lose: the one function every action goes through asks first, before it empties the box', () => {
    const perform = html.slice(html.indexOf('async function perform(action, button, opts) {'));
    const gate = perform.indexOf('const held = claudeHolds(action, button);');
    expect(gate).toBeGreaterThan(0);
    expect(perform.indexOf("if (held) { const why = heldSaid(limitWhen(held)); say(why, 'red'); sayAt(button, why, 'red'); return; }")).toBeGreaterThan(gate);
    expect(gate).toBeLessThan(perform.indexOf('button.disabled = true;'));
    expect(gate).toBeLessThan(perform.indexOf('await post(action)'));
  });

  it('turns off the buttons of those actions, and no other: not Ask Claude, not a part\'s Try again', () => {
    const off = /const CLAUDE_OFF = '([^']+)' \+\n\s+'([^']+)';/.exec(LIMIT_SCRIPT)!;
    const selectors = (off[1]! + off[2]!).split(', ');
    expect(selectors).toEqual(['[data-uinote]', '[data-uioffer]', '[data-appmerge]', '[data-issuemerge]', '[data-instruct]', '[data-fixapp]', '[data-again-issues]', '[data-rchoice]',
      'button.vretry[data-retry]', '[data-sg][data-decision="accept"]:not([data-kind="code"]):not([data-kind="new"])']);
    // Each marker is one the page draws.
    for (const s of selectors) expect(html, s).toContain(/data-[a-z-]+/.exec(s)![0]);
    // Try again on a video is the only data-retry held: a part that could not be read keeps its own (pageLoading.ts).
    expect(html).toContain('class="vretry');
  });
});

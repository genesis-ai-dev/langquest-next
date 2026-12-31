import { describe, expect, it } from 'vitest';
import { page } from '../src/page';
import { LIMIT_LOGIC } from '../src/pageLimit';

// The Claude plan at its limit (docs/decisions/2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md):
// when the page says the plan is used up, and that what is sent is kept.

interface Limit { window: 'week' | 'fiveHour'; resetsAt: string }
const logic = new Function(`${LIMIT_LOGIC}; return { claudeLimit, limitSaid, LIMIT_TRUST_H };`)() as {
  claudeLimit: (results: Record<string, unknown>, now: number) => Limit | null;
  limitSaid: (limit: Limit, when: string) => { title: string; text: string };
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

  it('says nothing on an old reading: the plan may have been filled again since', () => {
    expect(logic.claudeLimit(plan(win(1, 40), null, logic.LIMIT_TRUST_H - 0.1), NOW)).not.toBeNull();
    expect(logic.claudeLimit(plan(win(1, 40), null, logic.LIMIT_TRUST_H + 0.1), NOW)).toBeNull();
  });
});

describe('what the page says', () => {
  it('says which window is full, when it starts again, and that what is sent is kept', () => {
    const week = logic.limitSaid({ window: 'week', resetsAt: at(40) }, 'Wed 14:00');
    expect(week.title).toBe('Claude\'s plan for this week is used up. It starts again Wed 14:00.');
    expect(week.text).toContain('Everything you send to Claude is kept');
    expect(week.text).toContain('you need not send it again');
    expect(logic.limitSaid({ window: 'fiveHour', resetsAt: at(3) }, '15:00').title).toBe('Claude\'s plan is used up for now. It starts again 15:00.');
  });
});

describe('the page', async () => {
  const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();

  it('has the line under the top bar, hidden until a reading says the plan is full', () => {
    expect(html).toContain('<div id="claude-limit" role="status" hidden></div>');
    expect(html).toContain("if (id === 'claudeplan') drawLimit();");
  });

  it('turns no button off: the workflows keep what is sent, and the answer to a tap says until when', () => {
    expect(html).not.toContain('data-claude-off');
    expect(html).not.toContain('claudeHolds');
    expect(html).toContain("keptUntil: full ? limitWhen(full) : ''");
  });
});

import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { IL_LOGIC, IL_SCRIPT } from '../src/pageIssueLine';
import { page } from '../src/page';
import { CARD_SCRIPT } from '../src/pageCards';
import { WAY_WORDS } from '../src/wayWords';
import type { Why } from '../../../server/issueWay';
import { WAY_JS } from './ruled';

type Seg = { s: number; e: number; st: string };
type Life = { segs: Seg[]; start: number; end: number | null; endAs: string | null; now: string };
type Step = { at: string; k: string; dec?: string | undefined; ver?: string | undefined; st?: string | undefined; pr?: number };
type Way = { why: string; tab: string; pill: string; pr?: { mergeStartedAt?: string; mergedAt?: string } };

type Claims = Record<string, { who: string; at: string; mine: boolean }> | null;
/** The timeline's pure parts, as the page runs them (pageIssueLine.ts IL_LOGIC). */
const logic = new Function(`${WAY_JS} ${IL_LOGIC}; return { IL_SAID, ilAfter, ilWayState, ilLife, ilPack, ilSpanSaid, ilFound, ilClaimOf, ilClaimChoices, ilNoneSaid, ilNowSaid, ilTip, ilSaid };`)() as {
  ilClaimOf: (issue: string, claims: Claims) => string;
  ilClaimChoices: (claims: Claims, chosen: string) => [string, string][];
  ilNoneSaid: (find: string, chosen: string) => string;
  ilNowSaid: (st: string, next: { todo: string; short?: string } | null) => string;
  ilTip: (st: string, since: string, next: { todo: string } | null, gone: boolean) => string;
  ilSaid: (waiting: number) => string;
  ilFound: (typed: string, text: string) => boolean;
  IL_SAID: Record<string, string>;
  ilWayState: (way: Way | null) => string | null;
  ilLife: (steps: Step[] | null, r: { firstAt?: string; closedAt?: string | null; state?: string | null } | null, way: Way | null, now: number, notes?: { at: string; state: string }[]) => Life;
  ilPack: (items: { id: string; start: number; end: number | null; row?: number }[], gap: number) => number;
  ilSpanSaid: (hours: number) => string;
};
const H = 3_600_000;
const T = Date.parse('2026-12-01T12:00:00Z');
const at = (h: number) => new Date(T + h * H).toISOString();
const NOW = T + 100 * H;
const states = (l: Life) => l.segs.map((g) => g.st);
/** What the issue's card says for an answer of the one rule (pageIssues.ts issueWay). */
const say = (why: Why, pr?: Way['pr']): Way => ({ why, tab: WAY_WORDS[why].tab, pill: WAY_WORDS[why].pill, ...(pr ? { pr } : {}) });

describe('the states of an issue over time', () => {
  // Caleb 12-15: after a message to Claude the bar must say what the card says, from the message on.
  it('is Claude\'s from an instruction sent from its card, and waits on the developer up to it', () => {
    const steps = [{ at: at(0), k: 'filed' }, { at: at(0), k: 'handed' }, { at: at(1), k: 'fix', dec: 'waits', ver: 'review', pr: 5 }];
    const l = logic.ilLife(steps, { firstAt: at(0) }, say('told'), NOW, [{ at: at(50), state: 'waiting' }]);
    expect(l.segs.map((g) => [g.st, (g.s - T) / H])).toEqual([['claude', 0], ['you', 1], ['claude', 50]]);
    expect(l.now).toBe('claude');
    // An answered instruction does not move the bar; the card's pill says the state.
    const back = logic.ilLife(steps, { firstAt: at(0) }, say('read'), NOW, [{ at: at(50), state: 'answered' }]);
    expect(states(back)).toEqual(['claude', 'you']);
  });

  // Caleb Koster, 2026-12-22, on LAN-295: the bar's end said "Waits on you" while the card said that the checks run.
  it('is a merge from the moment it started, and waits on the developer only up to it', () => {
    const steps = [{ at: at(0), k: 'filed' }, { at: at(1), k: 'fix', dec: 'waits', ver: 'review', pr: 5 }];
    const bar = (way: Way) => logic.ilLife(steps, { firstAt: at(0) }, way, NOW).segs.map((g) => [g.st, (g.s - T) / H]);
    expect(bar(say('merges', { mergeStartedAt: at(99) }))).toEqual([['nofix', 0], ['you', 1], ['merging', 99]]);
    expect(bar(say('deploys', { mergedAt: at(98) }))).toEqual([['nofix', 0], ['you', 1], ['merged', 98]]);
    // No time, or one before the last step: the state now from the last step on, as before.
    expect(bar(say('merges', {}))).toEqual([['nofix', 0], ['merging', 1]]);
    expect(bar(say('merges', { mergeStartedAt: at(0.5) }))).toEqual([['nofix', 0], ['merging', 1]]);
  });

  it('follows the steps: found, Claude tries, a fix waits on a developer, merged, closed', () => {
    const l = logic.ilLife([
      { at: at(0), k: 'filed' }, { at: at(0), k: 'handed' }, { at: at(1), k: 'fix', dec: 'waits', ver: 'review', pr: 5 },
      { at: at(10), k: 'merged', pr: 5 }, { at: at(10), k: 'state', st: 'Deploying' }, { at: at(12), k: 'state', st: 'Live' }, { at: at(12), k: 'closed', st: 'Deploying' }
    ], { firstAt: at(0) }, say('closed'), NOW);
    expect(states(l)).toEqual(['claude', 'you', 'merged']);
    expect(l.start).toBe(T);
    expect(l.end).toBe(T + 12 * H);
    expect(l.endAs).toBe('closed');
  });

  it('says Claude proves the cause while its plan goes on, and merges by itself for a fix that keeps the rules', () => {
    const l = logic.ilLife([
      { at: at(0), k: 'filed' }, { at: at(1), k: 'handed' }, { at: at(2), k: 'fix', ver: 'unconfirmed' }, { at: at(2.05), k: 'plan' },
      { at: at(8), k: 'handed' }, { at: at(9), k: 'fix', dec: 'merge', ver: 'fix', pr: 7 }
    ], { firstAt: at(0) }, say('merges'), NOW);
    expect(states(l)).toEqual(['nofix', 'claude', 'proves', 'claude', 'merging']);
    expect(l.end).toBeNull();
    expect(l.segs.at(-1)!.e).toBe(NOW);
  });

  it('ends the open bar in the state the card says now', () => {
    const l = logic.ilLife([{ at: at(0), k: 'filed' }, { at: at(1), k: 'fix', dec: 'none', ver: 'decision' }], { firstAt: at(0) }, say('read'), NOW);
    expect(states(l)).toEqual(['nofix', 'you']);
    expect(l.now).toBe('you');
  });

  it('keeps a close and an opening again in one bar, with the closed time between', () => {
    const l = logic.ilLife([
      { at: at(0), k: 'filed' }, { at: at(2), k: 'merged', pr: 3 }, { at: at(3), k: 'closed' }, { at: at(40), k: 'reopened' }, { at: at(41), k: 'fix', dec: 'waits', ver: 'review' }
    ], { firstAt: at(0) }, say('read'), NOW);
    expect(states(l)).toEqual(['nofix', 'merged', 'closed', 'claude', 'you']);
    expect(l.end).toBeNull();
  });

  it('ends an issue Linear closed with no close among its steps, and says canceled for a canceled one', () => {
    const l = logic.ilLife([{ at: at(0), k: 'filed' }], { firstAt: at(0), closedAt: at(30), state: 'Canceled' }, say('canceled'), NOW);
    expect(l.end).toBe(T + 30 * H);
    expect(l.endAs).toBe('canceled');
    expect(states(l)).toEqual(['nofix']);
  });

  it('draws an issue with no steps from when it was first seen, in the state of its card', () => {
    const l = logic.ilLife(null, { firstAt: at(5) }, say('new'), NOW);
    expect(l.segs).toEqual([{ s: T + 5 * H, e: NOW, st: 'nofix' }]);
  });

  it('gives each part the card pill\'s words', () => {
    for (const [why, st] of [['read', 'you'], ['new', 'nofix'], ['plan', 'proves'], ['told', 'claude'], ['merges', 'merging'], ['deploys', 'merged']] as const) {
      expect(logic.ilWayState(say(why))).toBe(st);
      expect(logic.IL_SAID[st]).toBe(say(why).pill);
    }
    // Each answer of the rule has a state with words, and the bar waits on you when the card does.
    for (const why of Object.keys(WAY_WORDS) as Why[]) {
      const st = logic.ilWayState(say(why))!;
      expect(logic.IL_SAID[st], why).toBeTruthy();
      expect(st === 'you', why).toBe(say(why).tab === 'you');
    }
    expect(logic.ilWayState({ why: 'back', tab: 'nofix', pill: 'Claude looks again' })).toBe('claude');
    expect(logic.ilWayState({ why: '', tab: 'open', pill: 'Open' })).toBeNull();
  });

  it('never draws a part that ends before it starts, and the parts follow each other', () => {
    const kinds = ['filed', 'handed', 'taken', 'plan', 'fix', 'merged', 'state', 'closed', 'reopened', 'grew'];
    const step = fc.record({ h: fc.integer({ min: 0, max: 90 }), k: fc.constantFrom(...kinds), dec: fc.constantFrom(undefined, 'merge', 'waits', 'none'),
      ver: fc.constantFrom(undefined, 'unconfirmed', 'decision', 'review'), st: fc.constantFrom(undefined, 'Todo', 'Deploying', 'Live', 'Canceled') });
    fc.assert(fc.property(fc.array(step, { maxLength: 30 }), (list) => {
      const l = logic.ilLife(list.map((x) => ({ at: at(x.h), k: x.k, dec: x.dec, ver: x.ver, st: x.st })), { firstAt: at(0) }, null, NOW);
      for (const g of l.segs) expect(g.e).toBeGreaterThanOrEqual(g.s);
      for (let i = 1; i < l.segs.length; i++) expect(l.segs[i]!.s).toBe(l.segs[i - 1]!.e);
      if (l.end === null) expect(l.segs.at(-1)!.e).toBe(NOW);
    }));
  });
});

describe('the rows', () => {
  it('gives each issue a row, and a row to a later issue only after its issue closed', () => {
    const items = [
      { id: 'A', start: 0, end: 10 * H }, { id: 'B', start: 2 * H, end: null }, { id: 'C', start: 20 * H, end: 30 * H }, { id: 'D', start: 12 * H, end: null }
    ];
    expect(logic.ilPack(items, 8 * H)).toBe(3);
    const row = Object.fromEntries(items.map((x) => [x.id, (x as { row?: number }).row]));
    expect(row).toEqual({ A: 0, B: 1, D: 2, C: 0 });
  });

  it('never puts two issues in one row at the same time', () => {
    fc.assert(fc.property(fc.array(fc.record({ s: fc.integer({ min: 0, max: 500 }), d: fc.option(fc.integer({ min: 1, max: 200 })) }), { maxLength: 40 }), (list) => {
      const items = list.map((x, i) => ({ id: String(i), start: x.s * H, end: x.d === null ? null : (x.s + x.d) * H, row: -1 }));
      logic.ilPack(items, 8 * H);
      for (const a of items) for (const b of items) {
        if (a === b || a.row !== b.row) continue;
        const [p, q] = a.start <= b.start ? [a, b] : [b, a];
        expect(p.end).not.toBeNull();
        expect(p.end! + 8 * H).toBeLessThanOrEqual(q.start);
      }
    }));
  });
});

describe('the zoom', () => {
  it('says the time on screen as the Releases page does', () => {
    expect(logic.ilSpanSaid(336)).toBe('About 14 days on screen');
    expect(logic.ilSpanSaid(24)).toBe('About 24 hours on screen');
  });
});

// Caleb 12-16: a box over the timeline finds issues.
describe('the find box', () => {
  const card = 'LAN-378 Two taps on Study show "That can\'t be opened from here" Waits on you The study guide opens twice';
  it('finds an issue by its LAN number in any form', () => {
    for (const q of ['LAN-378', 'lan-378', '378', 'lan 378', '#378', '  LAN-378  ']) expect(logic.ilFound(q, card)).toBe(true);
    expect(logic.ilFound('LAN-379', card)).toBe(false);
  });
  it('finds by the title and the card\'s words, with every word typed, in any case', () => {
    expect(logic.ilFound('study TWICE', card)).toBe(true);
    expect(logic.ilFound('study android', card)).toBe(false);
  });
  it('finds every issue with no word typed', () => {
    expect(logic.ilFound('', card)).toBe(true);
    expect(logic.ilFound('   ', '')).toBe(true);
  });
  it('is drawn over the timeline, and leaves the tabs when it holds a word', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    const frame = html.slice(html.indexOf('function ilFrame('), html.indexOf('function ilAfterDraw('));
    expect(frame.indexOf('id="il-find"')).toBeGreaterThan(-1);
    expect(frame.indexOf('id="il-find"')).toBeLessThan(frame.indexOf('id="il-view"'));
    expect(html).toMatch(/find \? ilFound\(find, x\.r\.issue \+ ' ' \+ \(x\.r\.title \|\| ''\) \+ ' ' \+ \(cards\.get\(x\.r\.issue\) \|\| ''\)\) : onTab\(/);
  });
});

// Caleb 12-22: "have a custom filter: claimed by: (you, [other team members], no one)".
describe('the Claimed by row', () => {
  const claim = (who: string, mine = false) => ({ who, at: at(1), mine });
  const claims = { 'LAN-1': claim('Caleb', true), 'LAN-2': claim('Maria'), 'LAN-3': claim('Carl'), 'LAN-4': claim('Maria') };
  it('says who claimed each issue', () => {
    expect(['LAN-1', 'LAN-2', 'LAN-3', 'LAN-9'].map((i) => logic.ilClaimOf(i, claims))).toEqual(['you', 'who:Maria', 'who:Carl', 'none']);
    // A developer with the admin's own name, or named "none", is still another developer.
    expect(logic.ilClaimOf('LAN-5', { 'LAN-5': claim('none') })).toBe('who:none');
    expect(logic.ilClaimOf('LAN-5', { 'LAN-5': claim('Caleb') })).toBe('who:Caleb');
  });
  it('offers you, each other developer once by name, and no one', () => {
    expect(logic.ilClaimChoices(claims, '')).toEqual([['', 'All'], ['you', 'You'], ['who:Carl', 'Carl'], ['who:Maria', 'Maria'], ['none', 'No one']]);
    expect(logic.ilClaimChoices({}, '').map((c) => c[1])).toEqual(['All', 'You', 'No one']);
  });
  it('keeps the developer chosen after their last claim is released', () => {
    expect(logic.ilClaimChoices({}, 'who:Carl').map((c) => c[1])).toEqual(['All', 'You', 'Carl', 'No one']);
  });
  it('says why no issue shows', () => {
    expect(logic.ilNoneSaid('', '')).toBe('');
    expect(logic.ilNoneSaid('', 'you')).toBe('This tab has no issue that you claimed.');
    expect(logic.ilNoneSaid('', 'who:Carl')).toBe('This tab has no issue that Carl claimed.');
    expect(logic.ilNoneSaid('study', 'none')).toBe('No issue that no one claimed has these words.');
    expect(logic.ilNoneSaid('study', '')).toBe('No issue on any tab has these words.');
  });
});

describe('what an issue says beside its bar', () => {
  // Caleb 12-27: "The dashboard isn't clear about what action I should take here, if any."
  it('names the action when a person must act', () => {
    expect(logic.ilNowSaid('you', { todo: 'Choose a way.', short: 'choose a way' })).toBe('Waits on you: choose a way');
    expect(logic.ilNowSaid('you', null)).toBe('Waits on you');
    expect(logic.ilNowSaid('claude', { todo: 'Nothing.' })).toBe('Claude acts next');
  });
  it('says under the pointer since when, what to do, and that the problem does not show now', () => {
    expect(logic.ilTip('nofix', 'Dec 23, 4:41 AM (3 days)', { todo: 'Nothing. Claude looks.' }, true))
      .toBe('No fix yet since Dec 23, 4:41 AM (3 days).\nWhat to do: Nothing. Claude looks.\nThe dashboard does not show this problem now, but no fix is live yet.');
    expect(logic.ilTip('you', 'Dec 23', null, false)).toBe('Waits on you since Dec 23.');
  });
  it('says under the timeline how many wait on the admin', () => {
    expect(logic.ilSaid(0)).toBe('No issue here waits on you. Tap an issue to open its card.');
    expect(logic.ilSaid(1)).toContain('1 issue here waits on you');
    expect(logic.ilSaid(6)).toContain('6 issues here wait on you');
  });
});

describe('the page', () => {
  it('has the switch, the timeline and the card window, with no inline style', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    for (const f of ['function ilFrame(', 'function ilOpen(', 'function ilCardAgain(', "'/ops/api/issueline'", 'ilAfterDraw();', 'ilLoad(fresh)']) expect(html).toContain(f);
    expect(html).not.toMatch(/ style="/);
  });

  // Caleb 12-16: a reply in the bell named an issue, and its tap opened only the User issues page, with no card.
  it('opens a linked issue\'s card in its window over the timeline, not in the hidden card list', () => {
    const focus = CARD_SCRIPT.slice(CARD_SCRIPT.indexOf('function focusCard() {'), CARD_SCRIPT.indexOf('el.scrollIntoView('));
    const line = focus.slice(focus.indexOf("ilMode === 'line'"));
    expect(line).toMatch(/^ilMode === 'line' && el\.closest\('\.icards'\)\) \{/);
    // It marks the link as opened, so the redraw of the page does not open the window a second time.
    expect(line.slice(0, line.indexOf('return;'))).toMatch(/ilMarked = markedAt;[\s\S]*ilOpen\(id\);/);
  });

  // Caleb 12-27: "I don't even know what the dashed color means, and don't see a legend note indicating it."
  it('has a legend note for every state an open bar can show', () => {
    const frame = IL_SCRIPT.slice(IL_SCRIPT.indexOf('const legend = ['), IL_SCRIPT.indexOf('].map((k)'));
    for (const st of Object.keys(logic.IL_SAID)) if (st !== 'closed' && st !== 'canceled') expect(frame).toContain("'" + st + "'");
  });

  // Caleb 12-16: after a merge from the card, the state now showed only in a thin part at the bar's end.
  it('starts each issue\'s name with its state now, and colours the open bar\'s arrow by it', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain("ilEl('span', 'il-now il-n-' + x.now, now)");
    expect(html).toContain("'il-go il-n-' + x.now");
    for (const st of ['nofix', 'claude', 'proves', 'you', 'merging', 'merged', 'closed', 'canceled']) expect(html).toContain('.il-n-' + st);
  });
});

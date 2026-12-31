import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { LN_LOGIC } from '../src/pageLine';
import { IL_LOGIC } from '../src/pageIssueLine';
import { RSL_LOGIC } from '../src/pageLineResearch';
import { VL_LOGIC } from '../src/pageLineVideos';
import { UL_LOGIC } from '../src/pageLineUploads';
import { changeLine, changeMoments } from '../src/sources/videoLine';
import { page } from '../src/page';
import { WAY_WORDS } from '../src/wayWords';
import type { Why } from '../../../server/issueWay';
import { WAY_JS } from './ruled';

type Seg = { s: number; e: number; st: string; text?: string; tip?: string };
type Life = { segs: Seg[]; start: number; end: number | null; endAs: string | null; now: string | null };
type Way = { why: string; tab: string; pill: [string, string] };

/** The timelines' pure parts, as the page runs them. */
const logic = new Function(`${WAY_JS} ${LN_LOGIC}; ${IL_LOGIC}; ${RSL_LOGIC}; ${VL_LOGIC}; ${UL_LOGIC};
  return { lnParts, lnPack, lnSpanSaid, lnNowPill, rslLife, rslWayState, vlLife, vlSent, ulCells, ulState, ulUsual, ulShort };`)() as {
  lnParts: (m: { t: number; st: string }[], ends: string[], now: number) => Life;
  lnPack: (items: { id: string; start: number; end: number | null; row?: number }[], gap: number) => number;
  lnSpanSaid: (hours: number) => string;
  lnNowPill: (spec: { states?: Record<string, [string, string]>; ends?: Record<string, [string, string, boolean?]>; cells?: boolean }, x: { end: number | null; endAs: string | null; now: string | null }) => { text: string; cls: string; colour: string | null } | null;
  rslLife: (item: object, steps: object[] | null, fix: object | null, notes: object[] | null, way: Way | null, now: number) => Life;
  rslWayState: (way: Way | null, cur: string) => string;
  vlLife: (c: { moments: { at: string; st: string }[]; issue?: string | null }, now: number, sent?: number | null) => Life;
  vlSent: (sends: Map<string, { at: number; state: string }>, keys: string[]) => number | null;
  ulCells: (counts: number[], lastDay: string, usual: number, label: string) => Seg[];
  ulState: (n: number, usual: number) => string;
  ulUsual: (l: { avg4?: number; recorded?: number[] }, mode: string) => number;
  ulShort: (n: number) => string;
};
const H = 3_600_000;
const T = Date.parse('2026-12-01T12:00:00Z');
const at = (h: number) => new Date(T + h * H).toISOString();
const NOW = T + 100 * H;
const states = (l: Life) => l.segs.map((g) => g.st);

describe('a bar from the moments its state changed', () => {
  it('joins moments in the same state and ends at an end', () => {
    const l = logic.lnParts([{ t: T, st: 'a' }, { t: T + H, st: 'a' }, { t: T + 2 * H, st: 'b' }, { t: T + 5 * H, st: 'done' }, { t: T + 9 * H, st: 'a' }], ['done'], NOW);
    expect(l.segs).toEqual([{ s: T, e: T + 2 * H, st: 'a' }, { s: T + 2 * H, e: T + 5 * H, st: 'b' }]);
    expect([l.start, l.end, l.endAs, l.now]).toEqual([T, T + 5 * H, 'done', 'done']);
  });

  it('goes on to now while no end came, and shows a thing answered as it was found as a mark', () => {
    expect(logic.lnParts([{ t: T, st: 'a' }], ['done'], NOW)).toMatchObject({ segs: [{ s: T, e: NOW, st: 'a' }], end: null, now: 'a' });
    expect(logic.lnParts([{ t: T, st: 'done' }], ['done'], NOW)).toMatchObject({ segs: [{ s: T, e: T }], end: T, endAs: 'done' });
    expect(logic.lnParts([], ['done'], NOW).segs).toEqual([]);
  });

  it('never makes a part that ends before it starts, and its parts follow each other with no gap', () => {
    fc.assert(fc.property(fc.array(fc.record({ t: fc.integer({ min: 0, max: 1000 }), st: fc.constantFrom('a', 'b', 'c', 'end') }), { maxLength: 20 }), (raw) => {
      const l = logic.lnParts(raw.map((m) => ({ t: T + m.t * H, st: m.st })), ['end'], T + 2000 * H);
      for (const g of l.segs) expect(g.e).toBeGreaterThanOrEqual(g.s);
      for (let i = 1; i < l.segs.length; i++) expect(l.segs[i]!.s).toBe(l.segs[i - 1]!.e);
    }));
  });

  it('puts a bar in a row only after the row\'s last bar ended, with the gap', () => {
    const items = [{ id: 'a', start: 0, end: 10 * H }, { id: 'b', start: 12 * H, end: null }, { id: 'c', start: 30 * H, end: 40 * H }];
    expect(logic.lnPack(items, 8 * H)).toBe(2);
    expect(items.map((x) => (x as { row?: number }).row)).toEqual([0, 1, 0]);
  });
});

describe('the Research page\'s timeline', () => {
  const item = (o: object) => ({ tag: 't1', title: 'A hole', decision: 'recommend', action: 'fix', issue: 'LAN-1', firstAt: at(0), at: at(0), ...o });
  /** Where the item's card says it is, for an answer of the one rule (pageResearch.ts researchWay). */
  const say = (why: Why): Way => ({ why, tab: WAY_WORDS[why].research[0], pill: [WAY_WORDS[why].research[1], WAY_WORDS[why].research[2]] });

  it('goes from found to the fix team to a fix that merges, and ends Fixed', () => {
    const l = logic.rslLife(item({}), [{ at: at(0), k: 'filed' }, { at: at(1), k: 'handed' }, { at: at(5), k: 'fix', dec: 'merge', ver: 'fix', pr: 9 }], { decision: 'merge', at: at(5) }, null,
      say('closed'), NOW);
    expect(states(l)).toEqual(['team', 'claude']);
    expect([l.end, l.endAs]).toEqual([T + 5 * H, 'fixed']);
  });

  it('waits on the developer for a choice until the answer, then Claude acts', () => {
    const l = logic.rslLife(item({ action: 'ask' }), [], null, [{ at: at(20), state: 'working' }], say('told'), NOW);
    expect(states(l)).toEqual(['you', 'claude']);
    expect(l.end).toBeNull();
    expect(l.segs[1]!.e).toBe(NOW);
  });

  it('a fix that waits on the developer is Claude\'s from the instruction sent from its card', () => {
    const l = logic.rslLife(item({}), [{ at: at(1), k: 'handed' }, { at: at(2), k: 'fix', dec: 'waits', ver: 'review', pr: 3 }], { decision: 'waits', pr: 3, at: at(2) },
      [{ at: at(40), state: 'waiting', local: true }], say('told'), NOW);
    expect(l.segs.map((g) => [g.st, (g.s - T) / H])).toEqual([['team', 0], ['claude', 1], ['you', 2], ['claude', 40]]);
  });

  it('ends a rejected item where it was found, and keeps a watched item open', () => {
    expect(logic.rslLife(item({ decision: 'reject' }), null, null, null, { why: '', tab: 'reject', pill: ['Rejected', ''] }, NOW)).toMatchObject({ end: T, endAs: 'reject' });
    expect(logic.rslLife(item({ decision: 'watch' }), null, null, null, { why: '', tab: 'watch', pill: ['Claude watches it', ''] }, NOW)).toMatchObject({ end: null, now: 'watch' });
  });

  it('ends the open bar in the state the card\'s pill says now', () => {
    const l = logic.rslLife(item({}), [{ at: at(1), k: 'handed' }, { at: at(2), k: 'fix', dec: 'waits', ver: 'review', pr: 3 }], { decision: 'waits', pr: 3, at: at(2) }, null,
      say('read'), NOW);
    expect(states(l)).toEqual(['team', 'claude', 'you']);
    expect(logic.rslWayState(say('plan'), 'claude')).toBe('proves');
    expect(logic.rslWayState(say('working'), 'proves')).toBe('claude');
    expect(logic.rslWayState(say('queued'), 'claude')).toBe('team');
    // The rule could not be read: the steps say it.
    expect(logic.rslWayState({ why: '', tab: 'team', pill: ['Open', ''] }, 'proves')).toBe('proves');
    for (const why of Object.keys(WAY_WORDS) as Why[]) expect(logic.rslWayState(say(why), 'x') === 'you', why).toBe(say(why).tab === 'you');
  });
});

describe('the Tutorial videos page\'s timeline', () => {
  type Sg = Parameters<typeof changeMoments>[0];
  const s = (o: object): Sg => ({ id: 's1', kind: 'screen', tutorial: 'record', title: 'A cut word', detail: 'd', madeAt: at(0), decision: null, decidedAt: null, issue: null, ...o }) as Sg;
  const film = (h: number) => ({ tutorial: 'record', language: 'en', madeAt: at(h) });

  it('waits on the admin until an answer, then Claude, the test film, the merge, and ends at the next film', () => {
    const m = changeMoments(s({ decision: 'accepted', decidedAt: at(2), fix: { state: 'merged', at: at(6) } }), [film(-5), film(30)], null, NOW);
    expect(m.map((x) => x.st)).toEqual(['you', 'claude', 'film', 'filmed']);
    const l = logic.vlLife({ moments: m }, NOW);
    expect(states(l)).toEqual(['you', 'claude', 'film']);
    expect([l.end, l.endAs]).toEqual([T + 30 * H, 'filmed']);
  });

  it('says Claude for a clear fix, a rejected suggestion ends, and an app issue goes to Linear', () => {
    expect(changeMoments(s({ clear: true, decision: 'accepted', decidedAt: at(0), fix: { state: 'open', at: at(1) } }), [], null, NOW).map((x) => x.st)).toEqual(['claude', 'claude', 'test']);
    expect(changeMoments(s({ decision: 'rejected', decidedAt: at(3) }), [], null, NOW).map((x) => x.st)).toEqual(['you', 'rejected']);
    expect(changeMoments(s({ kind: 'code', decision: 'accepted', decidedAt: at(3) }), [], null, NOW).map((x) => x.st)).toEqual(['you', 'linear']);
  });

  it('a failed change waits on the admin, unless Claude tries again, or a pull request of its own fixed it', () => {
    const failed = (o: object) => s({ decision: 'accepted', decidedAt: at(1), fix: { state: 'failed', at: at(2), tries: 1, note: 'why=checksFailed\nThe checks failed.\n', ...o } });
    expect(changeMoments(failed({}), [], null, T + 10 * H).at(-1)!.st).toBe('claude');
    expect(changeMoments(failed({ tries: 3 }), [], null, T + 10 * H).at(-1)!.st).toBe('you');
    expect(changeMoments({ ...failed({ tries: 3 }), fixedBy: { mergedAt: at(8), filmedAt: at(20) } }, [], null, NOW).map((x) => x.st)).toEqual(['you', 'claude', 'you', 'film', 'filmed']);
  });

  // Caleb 12-15: an instruction sent from a card that waits on him left the bar yellow ("Waits for you").
  describe('after a message to Claude from a card', () => {
    const failed = (o: object) => s({ decision: 'accepted', decidedAt: at(1), fix: { state: 'failed', at: at(2), tries: 3, note: 'why=checksFailed\nThe checks failed.\n' }, ...o });
    const ins = (o: object) => s({ id: 'i1', kind: 'instruction', title: 'Claude could not make the change', detail: 'Cut less of the G', madeAt: at(50), decision: 'accepted', decidedAt: at(50), ...o });

    it('goes on as Claude\'s from the instruction, in the instruction\'s states, with no bar of its own', () => {
      const line = changeLine([failed({}), ins({ fix: { state: 'working', at: at(51) } })], [], null, (t) => t, NOW);
      expect(line.map((c) => [c.id, c.also])).toEqual([['s1', ['i1']]]);
      expect(line[0]!.moments.map((x) => [x.st, x.ins ?? false])).toEqual([['you', false], ['claude', false], ['you', false], ['claude', true]]);
      const l = logic.vlLife(line[0]!, NOW);
      expect(states(l)).toEqual(['you', 'claude', 'you', 'claude']);
      expect(l.segs.at(-1)).toMatchObject({ s: T + 50 * H, e: NOW });
      expect(l.now).toBe('claude');
    });

    it('waits on the admin again when the instruction fails too, and goes on with the next instruction', () => {
      const line = changeLine([failed({}), ins({ fix: { state: 'failed', at: at(60), tries: 3, note: 'why=checksFailed\nNo.\n' } }), ins({ id: 'i2', madeAt: at(70), decidedAt: at(70), fix: { state: 'merged', at: at(72) } })],
        [{ tutorial: 'record', language: 'en', madeAt: at(80) }], null, (t) => t, NOW);
      expect(line.map((c) => [c.id, c.also])).toEqual([['s1', ['i1', 'i2']]]);
      expect(line[0]!.moments.map((x) => x.st)).toEqual(['you', 'claude', 'you', 'claude', 'you', 'claude', 'film', 'filmed']);
    });

    it('is not carried on by an instruction from before it waited, or for another video or language', () => {
      const line = changeLine([failed({}), ins({ madeAt: at(1), decidedAt: at(1) }), ins({ id: 'i2', tutorial: 'other' }), ins({ id: 'i3', language: 'fr' })], [], null, (t) => t, NOW);
      expect(line.find((c) => c.id === 's1')!.moments.at(-1)!.st).toBe('you');
      expect(line.map((c) => c.id).sort()).toEqual(['i1', 'i2', 'i3', 's1']);
      // A suggestion that waits for Accept or Reject on its card takes no instruction.
      const asked = changeLine([s({ id: 'q' }), ins({})], [], null, (t) => t, NOW);
      expect(asked.map((c) => [c.id, c.moments.map((x) => x.st)])).toEqual([['i1', ['you', 'claude']], ['q', ['you']]]);
    });

    it('a fix in the app that waits on the admin is the agent team\'s again from an instruction on its issue until its answer', () => {
      const app = (notes: object[]) => s({ kind: 'code', issue: 'LAN-9', decision: 'accepted', decidedAt: at(1), app: { askedAt: at(1), notes,
        fix: { decision: 'waits', reason: null, why: null, pr: 4, verdict: null, summary: null, cause: null, review: null, runUrl: null, at: at(5), before: false, beforeAfter: false } } });
      const note = (h: number, answered: number | null) => ({ at: at(h), text: 'merge it', takenAt: null, tries: 0, answeredAt: answered === null ? null : at(answered), result: null, answer: null, pr: null });
      expect(changeMoments(app([note(1, 2)]), [], null, NOW).map((x) => x.st)).toEqual(['you', 'app', 'you']);
      expect(changeMoments(app([note(20, null), note(1, 2)]), [], null, NOW).map((x) => x.st)).toEqual(['you', 'app', 'you', 'app']);
      expect(changeMoments(app([note(30, null), note(20, 25), note(1, 2)]), [], null, NOW).map((x) => x.st)).toEqual(['you', 'app', 'you', 'app', 'you', 'app']);
    });

    it('turns at once on the page, from when the message was sent, before the server has it', () => {
      const c = { moments: [{ at: at(0), st: 'you' }] };
      const sends = new Map([['video:a', { at: T + 40 * H, state: 'sent' }], ['video:b', { at: T + 45 * H, state: 'sending' }]]);
      const sent = logic.vlSent(sends, ['video:a', 'video:b', 'video:c']);
      expect(sent).toBe(T + 40 * H);
      expect(logic.vlLife(c, NOW, sent).segs).toEqual([{ s: T, e: T + 40 * H, st: 'you' }, { s: T + 40 * H, e: NOW, st: 'claude' }]);
      // Not while it is only sending, and not on a bar that waits on Claude already or that waited only after the send.
      expect(states(logic.vlLife(c, NOW, null))).toEqual(['you']);
      expect(states(logic.vlLife({ moments: [{ at: at(0), st: 'claude' }] }, NOW, sent))).toEqual(['claude']);
      expect(states(logic.vlLife({ moments: [{ at: at(0), st: 'claude' }, { at: at(41), st: 'you' }] }, NOW, sent))).toEqual(['claude', 'you']);
    });
  });

  it('lists only changes that name a video, the newest first, in the film\'s language', () => {
    const line = changeLine([s({ id: 'a' }), s({ id: 'b', madeAt: at(5), language: 'fr' }), s({ id: 'c', tutorial: null })], [], null, (t) => 'Video ' + t, NOW);
    expect(line.map((c) => [c.id, c.language, c.video])).toEqual([['b', 'fr', 'Video record'], ['a', 'en', 'Video record']]);
  });
});

describe('the Uploads page\'s timeline', () => {
  it('colours a day against the usual day', () => {
    expect([0, 10, 50, 99, 100, 400].map((n) => logic.ulState(n, 100))).toEqual(['none', 'low', 'mid', 'mid', 'high', 'high']);
    expect(logic.ulState(3, 0)).toBe('high');
  });

  it('makes one box for each day, ending on the last day, in UTC', () => {
    const c = logic.ulCells([0, 5, 1200], '2026-12-15', 7, 'arrived');
    expect(c.map((x) => new Date(x.s).toISOString().slice(0, 10))).toEqual(['2026-12-13', '2026-12-14', '2026-12-15']);
    expect(c.map((x) => [x.st, x.text])).toEqual([['none', '0'], ['mid', '5'], ['high', '1.2k']]);
    expect(c[1]!.e - c[1]!.s).toBe(24 * H);
    expect(c[2]!.tip).toBe('Dec 15: 1200 arrived; a usual day is 7');
  });

  it('takes the usual day from the usual week, or from the made days before the newest 7', () => {
    expect(logic.ulUsual({ avg4: 70 }, 'arrived')).toBe(10);
    expect(logic.ulUsual({ recorded: [4, 4, 0, 0, 0, 0, 0, 0, 0] }, 'recorded')).toBe(4);
    expect(logic.ulShort(25300)).toBe('25k');
  });
});

describe('the page with the timelines', () => {
  it('holds each page\'s timeline and its switch', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    for (const f of ["key: 'research'", "key: 'videos'", "key: 'uploads'", 'function lnDraw(', 'function researchLine(', 'function videoLine(', 'data-lnview', 'ln-dlg']) expect(html).toContain(f);
  });
});

// Caleb 12-16: after Fix it on a tutorial video card, the timeline's bar looked the same: the new state was a few
// minutes at the end of a bar weeks long, too thin to see at one week. Each bar's name now starts with its state now.
describe('the pill that says a bar\'s state now', () => {
  const spec = { states: { you: ['Waits for you', 'lnc-vl-you'], app: ['Claude fixes the app', 'lnc-vl-app'] } as Record<string, [string, string]>, ends: { filmed: ['✓', 'Filmed again'], rejected: ['×', 'Rejected', true] } as Record<string, [string, string, boolean?]> };
  it('names the state now of a bar that goes on, in its colour, solid', () => {
    const b = logic.lnParts([{ t: T, st: 'you' }, { t: NOW - 60_000, st: 'app' }], ['filmed', 'rejected'], NOW);
    expect(logic.lnNowPill(spec, b)).toEqual({ text: 'Claude fixes the app', cls: 'ln-now lnc-vl-app', colour: 'var(--lnc-vl-app)' });
  });
  it('names the end of a bar that ended, green or grey', () => {
    expect(logic.lnNowPill(spec, logic.lnParts([{ t: T, st: 'you' }, { t: T + H, st: 'filmed' }], ['filmed', 'rejected'], NOW))).toEqual({ text: 'Filmed again', cls: 'ln-now ln-now-end', colour: null });
    expect(logic.lnNowPill(spec, logic.lnParts([{ t: T, st: 'you' }, { t: T + H, st: 'rejected' }], ['filmed', 'rejected'], NOW))?.cls).toBe('ln-now ln-now-no');
  });
  it('shows none on a page of day boxes, or for a state with no words', () => {
    expect(logic.lnNowPill({ ...spec, cells: true }, { end: null, endAs: null, now: 'you' })).toBeNull();
    expect(logic.lnNowPill(spec, { end: null, endAs: null, now: 'other' })).toBeNull();
  });
  it('is drawn before each name, and colours the arrow of a bar that goes on', async () => {
    const html = await page({ supabaseUrl: 'https://abc.supabase.co', anonKey: 'k' }, 'n').text();
    expect(html).toContain('const pill = lnNowPill(s, x);');
    expect(html).toContain('go.style.borderLeftColor = pill.colour');
    expect(html).not.toMatch(/ style="/);
  });
});

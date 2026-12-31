import { describe, expect, it } from 'vitest';
import { ISSUE_LOGIC } from '../src/pageIssues';
import { fixPrs, withChecks, type FixPr } from '../src/sources/fixes';

// Where an issue is now, as a row of dots on its card (pageTrack.ts). Caleb Koster, 2026-12-22, after he tapped
// "merge it" on the LAN-300 card: the card must show at once what happens now, so the reader knows whether to act.

type Row = Record<string, unknown>;
type Dot = { key: string; words: string; sub: string; state: string; ran?: string };
type Track = { dots: Dot[]; who: string; chip: string };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const logic = new Function('esc', `${ISSUE_LOGIC}; return { issueTrack, issueWay, trackHtml, trackDot, issueTodo, issueNext, issueSoFar, runFailed, howLong };`)(esc) as {
  issueWay: (r: Row, prs: Row[], notes?: Row[] | null, fix?: Row | null) => Row & { tab: string; pill: string; pr: Row | null };
  howLong: (since: string | null, now: number) => string;
  issueTrack: (o: Row) => Track; trackHtml: (id: string, t: Track) => string; trackDot: (t: Track) => string;
  issueTodo: (o: Row) => string; issueNext: (o: Row) => { todo: string; ask: { label: string; text: string } | null }; issueSoFar: (o: Row) => string; runFailed: (got: unknown) => boolean;
};

const NOW = Date.parse('2026-12-22T00:30:00Z');
const PR_1312 = { number: 1312, state: 'open', draft: true, title: 'LAN-300: Spanish tutorial videos', mergedAt: null };
const LAN_300 = { firstAt: '2026-11-18T04:48:00Z', closedAt: null, state: 'Todo', now: NOW, nextWatch: 'at about 5:45 PM' };
const MERGE_IT = { at: '2026-12-22T00:16:04Z', text: 'merge it', state: 'working', runUrl: 'https://github.com/o/r/actions/runs/50933277740' };
const said = (t: Track) => t.dots.map((d) => d.words + ':' + d.state);

describe('the dots of an issue', () => {
  it('shows a fix that waits on a person: amber at the merge, and "Your turn"', () => {
    const t = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [] });
    expect(said(t)).toEqual(['Found:done', 'Fix written:done', 'Merge:you', 'Checks:next', 'Merged:next', 'Live:next']);
    expect(t.dots[2]!.sub).toBe('draft waits on your yes');
    expect([t.who, t.chip]).toEqual(['you', 'Your turn']);
  });

  it('puts the message and Claude\'s work after the last done dot, the moment it is sent', () => {
    const sending = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [{ ...MERGE_IT, state: 'sending', local: true }] });
    expect(said(sending)).toEqual(['Found:done', 'Fix written:done', 'Sending your message:now']);
    expect(sending.chip).toBe('Nothing for you to do now');
    const waiting = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [{ ...MERGE_IT, state: 'waiting' }] });
    expect(said(waiting).slice(2, 4)).toEqual(['You wrote "merge it":done', 'Waits for Claude:wait']);
    expect(waiting.dots[3]!.sub).toBe('at about 5:45 PM');
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR_1312, notes: [{ ...MERGE_IT, state: 'waiting' }], track: waiting })).toBe('Nothing. Claude reads your message at about 5:45 PM.');
    // Claude decides from the message what comes next, so no dot after its work says that something merges.
    expect(said(waiting)).toHaveLength(4);
    // A merge that has started goes on by itself, whatever the message says.
    expect(said(logic.issueTrack({ ...LAN_300, way: { tab: 'claude', pr: { ...PR_1312, draft: false, autoMerge: true, checks: 'running' } }, notes: [MERGE_IT] })).slice(-3)).toEqual(['Checks run:next', 'Merged:next', 'Live:next']);
    const working = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [MERGE_IT] });
    expect(said(working).slice(2, 4)).toEqual(['You wrote "merge it":done', 'Claude works on it:now']);
  });

  it('shows a failed run in red, and What to do says the same (LAN-300 on 2026-12-22)', () => {
    const got = { run: { run: { status: 'completed', conclusion: 'failure', createdAt: '2026-12-22T00:16:05Z' }, stages: [{ key: 'watch', state: 'failed' }] } };
    expect(logic.runFailed(got)).toBe(true);
    const t = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [MERGE_IT], got });
    expect(said(t)[3]).toBe('Claude\'s run failed:failed');
    expect([t.who, t.chip]).toEqual(['failed', 'Failed · Claude tries again']);
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR_1312, notes: [MERGE_IT], issue: 'LAN-300', track: t }))
      .toBe('Nothing. Claude\'s run failed. Claude tries again at about 5:45 PM.');
    // Two runs took it and neither answered: the reader sends it again.
    const stopped = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [{ ...MERGE_IT, state: 'stopped' }] });
    expect(stopped.chip).toBe('Failed · tell Claude');
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR_1312, notes: [], track: stopped })).toBe('Claude did not answer your message. Send it again, in the box below.');
    // With the message on the page, one tap sends the same words again.
    expect(logic.issueNext({ way: { tab: 'you' }, pr: PR_1312, notes: [{ ...MERGE_IT, state: 'stopped' }], track: stopped }))
      .toEqual({ todo: 'Claude did not answer your message. Tap Send it again.', ask: { label: 'Send it again', text: MERGE_IT.text }, short: 'tap Send it again' });
  });

  it('says Claude tries again when the run that took a message ended long ago with no answer', () => {
    const t = logic.issueTrack({ ...LAN_300, now: Date.parse(MERGE_IT.at) + 2 * 3600000, way: { tab: 'you', pr: PR_1312 }, notes: [MERGE_IT] });
    expect(said(t)[3]).toBe('Claude tries again:wait');
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR_1312, notes: [MERGE_IT], track: t })).toBe('Nothing. Claude tries again at about 5:45 PM.');
  });

  it('follows the merge: checks run, then the merge queue, then merged, then live', () => {
    const pr = { ...PR_1312, draft: false, autoMerge: true };
    const running = logic.issueTrack({ ...LAN_300, way: { tab: 'claude', pr: { ...pr, checks: 'running' } }, notes: [] });
    expect(said(running)).toEqual(['Found:done', 'Fix written:done', 'Merge started:done', 'Checks run:now', 'Merged:next', 'Live:next']);
    expect(running.chip).toBe('Nothing for you to do now');
    expect(said(logic.issueTrack({ ...LAN_300, way: { tab: 'claude', pr: { ...pr, checks: 'passed' } }, notes: [] }))[3]).toBe('In the merge queue:now');
    const failed = logic.issueTrack({ ...LAN_300, way: { tab: 'claude', pr: { ...pr, checks: 'failed' } }, notes: [] });
    expect(said(failed)[3]).toBe('Checks failed:failed');
    expect(logic.issueNext({ way: { tab: 'claude' }, pr, notes: [], track: failed }))
      .toEqual({ todo: 'The checks of pull request 1312 failed. Tap Fix the checks.', ask: { label: 'Fix the checks', text: 'Fix the failed checks of pull request 1312.' }, short: 'tap Fix the checks' });
    const merged = logic.issueTrack({ ...LAN_300, way: { tab: 'merged', pr: { number: 1312, state: 'merged', mergedAt: '2026-12-22T01:00:00Z' } }, notes: [] });
    expect(said(merged)).toEqual(['Found:done', 'Fix written:done', 'Merge started:done', 'Checks passed:done', 'Merged:done', 'Live:now']);
    expect(merged.dots[5]!.sub).toBe('goes live by itself');
    const live = logic.issueTrack({ ...LAN_300, closedAt: '2026-12-22T02:00:00Z', state: 'Live', way: { tab: 'closed', pr: { number: 1312, state: 'merged', mergedAt: '2026-12-22T01:00:00Z' } }, notes: [] });
    expect(live.dots.every((d) => d.state === 'done')).toBe(true);
    expect([live.who, live.chip]).toEqual(['done', 'Done']);
  });

  it('shows a fix that no longer fits the code, and one Claude still proves', () => {
    const conflict = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: { ...PR_1312, conflict: true } }, notes: [] });
    expect(said(conflict)[2]).toBe('Merge:failed');
    expect(conflict.chip).toBe('Failed · tell Claude');
    const proving = logic.issueTrack({ ...LAN_300, way: { tab: 'nofix', pr: null }, fix: { plan: { next: 'Read the runs', tries: 1, nextAt: '2026-12-22T03:00:00Z' } }, notes: [] });
    // No fix is written, so the row ends here (docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md).
    expect(said(proving)).toEqual(['Found:done', 'Claude proves the cause:now']);
    expect(logic.trackDot(proving)).toBe('<i class="tdot" aria-hidden="true"></i>');
    const closed = logic.issueTrack({ ...LAN_300, closedAt: '2026-12-20T00:00:00Z', state: 'Canceled', way: { tab: 'closed', pr: null }, notes: [] });
    expect(said(closed)).toEqual(['Found:done', 'Canceled:done']);
  });

  it('draws each dot with its state in words, and escapes what people wrote', () => {
    const t = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [{ ...MERGE_IT, text: '<b>merge</b> it' }] });
    const html = logic.trackHtml('LAN-300', t);
    expect(html).toContain('<div class="itrack" data-track="LAN-300" data-who="busy" role="group" aria-label="Where LAN-300 is now">');
    expect(html).toContain('<li class="tnow"><i aria-hidden="true"></i><span>Claude works on it</span><b class="vh">, happens now</b></li>');
    expect(html).toContain('&#60;b&#62;merge&#60;/b&#62;');
    expect(html).not.toContain('<b>merge</b>');
  });
});

// Caleb Koster, 2026-12-22, on LAN-295: "I should be able to see how long a step in progress has been running for."
describe('how long a step goes on', () => {
  const ago = (min: number) => new Date(NOW - min * 60000).toISOString();
  const ran = (o: Row) => logic.issueTrack({ ...LAN_300, notes: [], ...o }).dots.filter((d) => d.ran).map((d) => d.words + ': ' + d.ran);

  it('says a time in at most two units, and nothing for a time it cannot read', () => {
    expect([0, 0.5, 1, 12, 60, 65, 24 * 60, 51 * 60].map((m) => logic.howLong(ago(m), NOW)))
      .toEqual(['less than 1 min', 'less than 1 min', '1 min', '12 min', '1 h', '1 h 5 min', '1 day', '2 days 3 h']);
    expect(logic.howLong(ago(-1), NOW)).toBe('less than 1 min');
    expect([logic.howLong(null, NOW), logic.howLong('x', NOW), logic.howLong(ago(-60), NOW)]).toEqual(['', '', '']);
  });

  it('is under the dot of what happens now, and only there', () => {
    const pr = { ...PR_1312, draft: false, autoMerge: true, checks: 'running', checksAt: ago(7) };
    expect(ran({ way: { tab: 'claude', pr } })).toEqual(['Checks run: running for 7 min']);
    expect(ran({ way: { tab: 'claude', pr: { ...pr, checks: 'passed', checksAt: ago(2) } } })).toEqual(['In the merge queue: running for 2 min']);
    expect(ran({ way: { tab: 'claude', pr: { ...pr, checksAt: undefined } } })).toEqual([]);
    expect(ran({ way: { tab: 'claude', pr: { ...pr, checks: 'failed' } } })).toEqual([]);
    expect(ran({ way: { tab: 'merged', pr: { number: 1312, state: 'merged', mergedAt: ago(20) } } })).toEqual(['Live: running for 20 min']);
    // While a message waits, the merge's dots wait on it.
    expect(ran({ way: { tab: 'claude', pr }, notes: [{ at: ago(3), text: 'stop', state: 'waiting' }] })).toEqual(['Waits for Claude: waiting for 3 min']);
    const got = { run: { run: { status: 'in_progress', createdAt: ago(5) }, stages: [] } };
    expect(ran({ way: { tab: 'you', pr: PR_1312 }, notes: [{ at: ago(6), text: 'merge it', state: 'working' }], got })).toEqual(['Claude works on it: running for 5 min']);
    // Between two tries to prove the cause nothing runs.
    expect(ran({ way: { tab: 'nofix', pr: null }, fix: { plan: { next: 'Read the runs', tries: 1, at: ago(90) } } })).toEqual(['Claude proves the cause: last try 1 h 30 min ago']);
    expect(logic.trackHtml('LAN-1', logic.issueTrack({ ...LAN_300, notes: [], way: { tab: 'claude', pr } }))).toContain('<small>on GitHub</small><small class="tran">running for 7 min</small>');
  });
});

// The same card said "Nothing for you to do now" in its dots, and "Waits on you" in its pill, What to do and the timeline.
describe('the pill, What to do and the dots say who acts, the same', () => {
  const row = { issue: 'LAN-300', state: 'Todo', closedAt: null };
  const FIX = { pr: 1312, decision: 'waits', verdict: 'fix' };
  it('for each state of a pull request, with Claude\'s record and without', () => {
    const prs = [{}, { draft: true }, { conflict: true }, { autoMerge: true }, ...['running', 'passed', 'failed'].map((checks) => ({ autoMerge: true, checks })), { autoMerge: true, conflict: true, checks: 'running' }];
    for (const over of prs) for (const fix of [null, FIX, { ...FIX, decision: 'merge' }]) {
      const way = logic.issueWay(row, [{ ...PR_1312, draft: false, issues: ['LAN-300'], ...over }], null, fix);
      const track = logic.issueTrack({ ...LAN_300, way, fix, notes: [] });
      const todo = logic.issueTodo({ way, pr: way.pr, fix, notes: [], issue: 'LAN-300', track });
      const said = JSON.stringify([over, fix, way.pill, track.chip, todo]);
      expect(way.pill === 'Waits on you', said).toBe(/^(Your turn|Failed · tell Claude)$/.test(track.chip));
      expect(todo.startsWith('Nothing.'), said).toBe(way.pill !== 'Waits on you');
    }
  });

  it('follows the pull request of Claude\'s record, not another that names the issue (LAN-295 on 2026-12-22)', () => {
    const other = { number: 1383, state: 'open', title: 'Make each issue card say how the cause leads to what people see', autoMerge: true, checks: 'running', issues: ['LAN-300'] };
    const fix = { ...PR_1312, issues: ['LAN-300'] };
    expect(logic.issueWay(row, [other, fix], null, FIX)).toMatchObject({ tab: 'you', pill: 'Waits on you', pr: { number: 1312 } });
    // With no open pull request in the record, the one that names the issue is the fix.
    expect(logic.issueWay(row, [other], null, null)).toMatchObject({ tab: 'claude', pill: 'Merges when checks pass', pr: { number: 1383 } });
  });
});

describe('So far and an open pull request', () => {
  it('never says a pull request merged that GitHub says is open (LAN-300: Linear was set Live with 1312 linked)', () => {
    const steps = [{ kind: 'fix', pr: 1312, at: '2026-12-17T15:05:38Z' }, { kind: 'merged', pr: 1312, at: '2026-12-17T19:11:03Z' }];
    expect(logic.issueSoFar({ firstAt: LAN_300.firstAt, steps, notes: [] })).toContain('Pull request 1312 merged on Dec 17.');
    const now = logic.issueSoFar({ firstAt: LAN_300.firstAt, steps, notes: [], openPrs: [1312] });
    expect(now).not.toContain('merged');
    expect(now).toContain('Claude wrote pull request 1312 on Dec 17.');
  });
});

describe('the merge of a pull request, as GitHub says it', () => {
  it('marks a pull request whose auto-merge is on', () => {
    const p = { number: 1, title: 'LAN-1: x', html_url: 'u', state: 'open', merged_at: null, updated_at: '', body: null };
    expect(fixPrs([{ ...p, auto_merge: { merge_method: 'merge' } }, { ...p, number: 2, title: 'LAN-2: y', auto_merge: null }], NOW).map((x) => !!x.autoMerge)).toEqual([true, false]);
  });

  it('reads the checks of each pull request whose merge started: running, failed or passed', async () => {
    const prs: FixPr[] = [1, 2, 3, 4, 5].map((n) => ({ number: n, title: 't', url: 'u', state: 'open', mergedAt: null, issues: ['LAN-' + n], autoMerge: n !== 5 }));
    const gha = { slug: 'github-actions' };
    const runs: Record<number, unknown[]> = {
      1: [{ name: 'unit (1)', status: 'in_progress', conclusion: null, app: gha }],
      2: [{ name: 'unit (1)', status: 'completed', conclusion: 'failure', app: gha }],
      3: [{ name: 'gate', status: 'completed', conclusion: 'success', app: gha }, { name: 'Supabase Preview', status: 'completed', conclusion: 'failure', app: { slug: 'supabase' } }]
    };
    const read: number[] = [];
    await withChecks(prs, async (n) => { read.push(n); if (n === 4) throw new Error('down'); return { check_runs: runs[n] as never }; });
    expect(read.sort()).toEqual([1, 2, 3, 4]);
    expect(prs.map((p) => p.checks ?? null)).toEqual(['running', 'failed', 'passed', null, null]);
  });

  it('reads when the merge, its checks and the merge queue began', async () => {
    const at = (min: number) => `2026-12-22T04:${String(min).padStart(2, '0')}:00Z`;
    const gha = { slug: 'github-actions' };
    const prs: FixPr[] = [1, 2, 3, 4].map((n) => ({ number: n, title: 't', url: 'u', state: 'open', mergedAt: null, issues: ['LAN-' + n], autoMerge: true }));
    const done = { name: 'gate', status: 'completed', conclusion: 'success', app: gha, started_at: at(20), completed_at: at(30) };
    const runs: Record<number, unknown[]> = {
      1: [{ name: 'unit (2)', status: 'in_progress', conclusion: null, app: gha, started_at: at(12) }, { name: 'unit (1)', status: 'completed', conclusion: 'success', app: gha, started_at: at(10), completed_at: at(15) }],
      2: [{ ...done, conclusion: 'failure' }], 3: [done], 4: [done]
    };
    const events: Record<number, { event: string; created_at: string }[]> = {
      1: [{ event: 'auto_merge_enabled', created_at: at(1) }, { event: 'auto_merge_disabled', created_at: at(2) }, { event: 'auto_merge_enabled', created_at: at(9) }],
      2: [], 3: [{ event: 'auto_merge_enabled', created_at: at(9) }, { event: 'added_to_merge_queue', created_at: at(31) }]
    };
    await withChecks(prs, async (n) => ({ check_runs: runs[n] as never }), async (n) => { if (n === 4) throw new Error('down'); return events[n]!; });
    expect(prs.map((p) => [p.mergeStartedAt ?? null, p.checksAt ?? null])).toEqual([[at(9), at(10)], [null, at(30)], [at(9), at(31)], [null, at(30)]]);
  });
});

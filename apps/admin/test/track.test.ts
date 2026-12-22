import { describe, expect, it } from 'vitest';
import { ISSUE_LOGIC } from '../src/pageIssues';
import { fixPrs, withChecks, type FixPr } from '../src/sources/fixes';

// Where an issue is now, as a row of dots on its card (pageTrack.ts). Caleb Koster, 2026-12-22, after he tapped
// "merge it" on the LAN-300 card: the card must show at once what happens now, so the reader knows whether to act.

type Row = Record<string, unknown>;
type Dot = { key: string; words: string; sub: string; state: string };
type Track = { dots: Dot[]; who: string; chip: string };
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';');
const logic = new Function('esc', `${ISSUE_LOGIC}; return { issueTrack, trackHtml, trackDot, issueTodo, issueNext, issueSoFar, runFailed };`)(esc) as {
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
    expect(said(sending)).toEqual(['Found:done', 'Fix written:done', 'Sending your message:now', 'Merge:next', 'Checks:next', 'Merged:next', 'Live:next']);
    expect(sending.chip).toBe('Nothing for you to do now');
    const waiting = logic.issueTrack({ ...LAN_300, way: { tab: 'you', pr: PR_1312 }, notes: [{ ...MERGE_IT, state: 'waiting' }] });
    expect(said(waiting).slice(2, 4)).toEqual(['You wrote "merge it":done', 'Waits for Claude:wait']);
    expect(waiting.dots[3]!.sub).toBe('at about 5:45 PM');
    expect(logic.issueTodo({ way: { tab: 'you' }, pr: PR_1312, notes: [{ ...MERGE_IT, state: 'waiting' }], track: waiting })).toBe('Nothing. Claude reads your message at about 5:45 PM.');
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
      .toEqual({ todo: 'Claude did not answer your message. Tap Send it again.', ask: { label: 'Send it again', text: MERGE_IT.text } });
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
      .toEqual({ todo: 'The checks of pull request 1312 failed. Tap Fix the checks.', ask: { label: 'Fix the checks', text: 'Fix the failed checks of pull request 1312.' } });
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
    expect(said(proving)[1]).toBe('Claude proves the cause:now');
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
});

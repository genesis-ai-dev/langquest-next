import { checkMark, claudeStarted, cleanProofs, fixedTarget, holdFor, lastTry, linearCommentFor, PER_JOB, provenBefore, roomFor, shardsFor, toLinear, TRIES } from './merge-checks.mjs';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('./flow.mjs', () => import('./testFlow'));
vi.mock('./flow.json', () => import('./testFlow.json'));

// The proof of each item a merge may have fixed
// (docs/decisions/2026-12-15-a-merge-check-proves-the-fix-before-it-closes.md). These tests hold what keeps a
// guess from closing an issue: a fix needs records, a test or a reproduction, a check with no pull request needs
// the one Claude found, a check Claude left out counts as a try, and Linear hears each thing once.

const NOW = Date.parse('2026-12-16T00:00:00Z');
const PROOF = 'Translators on update 3.4.2 no longer lose a recording: 0 of 412 uploads failed since 15:10 UTC, against 37 a day before.';
const MISSING = 'Only 6 phones run the update; a day of records on 50 phones can show it.';
const merge = { pr: 674, sha: 'a'.repeat(40), mergedAt: '2026-12-15T23:00:00Z', title: 'Uploads resume', files: ['apps/mobile/src/a.ts'] };
const check = (id: number, over: Record<string, unknown> = {}) => ({ id, item: 'LAN-1', pr: 674, tries: 0, merge, ...over });

describe('Claude\'s proofs', () => {
  it('keep a fix proven by records, a test or a reproduction, and make a fix read from the code wait', () => {
    const { proofs } = cleanProofs({ proofs: [
      { id: 1, finding: 'fixed', by: 'records', proof: PROOF },
      { id: 2, finding: 'fixed', by: 'code', proof: PROOF },
      { id: 3, finding: 'fixed', by: 'test' }
    ] }, [check(1), check(2), check(3)], () => true, NOW);
    expect(proofs.map((p) => `${p.id}:${p.finding}`)).toEqual(['1:fixed', '2:wait', '3:wait']);
    expect(proofs[1]!.missing).toMatch(/reading the code is not a proof/);
    expect(proofs[2]!.missing).toBe('Claude wrote no proof.');
  });

  it('a recheck with no pull request: fixed only with the pull request Claude found on main, else gone', () => {
    const { proofs } = cleanProofs({ proofs: [
      { id: 1, finding: 'fixed', by: 'records', proof: PROOF, foundPr: 900 },
      { id: 2, finding: 'fixed', by: 'records', proof: PROOF, foundPr: 901 },
      { id: 3, finding: 'not', by: 'records', proof: PROOF }
    ] }, [check(1, { pr: null }), check(2, { pr: null }), check(3, { pr: null })], (pr) => pr === 900, NOW);
    expect(proofs.map((p) => `${p.id}:${p.finding}:${p.foundPr}`)).toEqual(['1:fixed:900', '2:gone:null', '3:still:null']);
  });

  it('a wait says what is missing and when, between 30 minutes and 7 days from now; a check left out waits too', () => {
    const { proofs, refused } = cleanProofs({ proofs: [
      { id: 1, finding: 'wait', missing: MISSING, checkAt: '2026-12-16T00:05:00Z' },
      { id: 2, finding: 'wait', missing: MISSING, checkAt: '2027-03-01T00:00:00Z' },
      { id: 9, finding: 'fixed', by: 'records', proof: PROOF }
    ] }, [check(1), check(2), check(3)], () => true, NOW);
    expect(proofs.map((p) => `${p.id}:${p.finding}:${p.checkAt}`)).toEqual([
      '1:wait:2026-12-16T00:30:00.000Z', '2:wait:2026-12-23T00:00:00.000Z', '3:wait:2026-12-16T01:00:00.000Z'
    ]);
    expect(refused).toEqual(['9: not a check of this run']);
  });

  it('carry no link and no address', () => {
    const { proofs } = cleanProofs({ proofs: [{ id: 1, finding: 'still', by: 'records', proof: `${PROOF} See https://example.com and ask a@b.org.` }] }, [check(1)], () => true, NOW);
    expect(proofs[0]!.proof).not.toMatch(/https|@/);
  });
});

describe('what Linear hears', () => {
  it('a proven fix, the first wait, the last try and a recheck\'s answer; never a "not"', () => {
    const p = (finding: string, over: Record<string, unknown> = {}) => ({ id: 1, finding, by: 'records', proof: PROOF, missing: MISSING, foundPr: null, checkAt: '2026-12-16T18:00:00.000Z', ...over });
    expect(linearCommentFor(check(1), p('fixed'), 'o/r')!.body).toContain('**Fixed by [PR 674](https://github.com/o/r/pull/674), proven.**');
    expect(linearCommentFor(check(1), p('wait'), 'o/r')!.body).toContain('Claude checks again at 2026-12-16 18:00 UTC');
    expect(linearCommentFor(check(1, { tries: 1 }), p('wait'), 'o/r')).toBeNull();
    expect(lastTry(check(1, { tries: TRIES - 1 }))).toBe(true);
    expect(linearCommentFor(check(1, { tries: TRIES - 1 }), p('wait'), 'o/r')!.mark).toBe(checkMark(674, 'unproven'));
    expect(linearCommentFor(check(1), p('not'), 'o/r')).toBeNull();
    expect(linearCommentFor(check(1), p('still'), 'o/r')).toBeNull();
    expect(linearCommentFor(check(1, { pr: null }), p('gone'), 'o/r')!.body).toContain('Close it from its card');
    expect(linearCommentFor(check(1, { pr: null }), p('still'), 'o/r')!.body).toContain('still a problem now');
  });

  it('a proven fix is Live when it shipped or records proved it, else it waits for its builds', () => {
    expect(fixedTarget({ by: 'records' }, merge, NOW).state).toBe('Live');
    expect(fixedTarget({ by: 'test' }, merge, NOW).state).toBe('Deploying');
    expect(fixedTarget({ by: 'test' }, merge, NOW + 3 * 3600_000).state).toBe('Live');
  });

  type Issue = { id: string; identifier: string; state: string; comments: string[] };
  it('moves only a proven fix, links its pull request, and never tells an issue the same thing twice', async () => {
    const issues: Issue[] = [
      { id: 'i1', identifier: 'LAN-1', state: 'Backlog', comments: [] },
      { id: 'i2', identifier: 'LAN-2', state: 'Todo', comments: [] },
      { id: 'i3', identifier: 'LAN-3', state: 'Todo', comments: [checkMark(674, 'wait')] }
    ];
    const calls: string[] = [];
    const api = {
      getIssue: async (id: string) => issues.find((i) => i.identifier === id) ?? null,
      comment: async (id: string) => { calls.push(`comment ${id}`); },
      setState: async (issue: Issue, name: string) => { calls.push(`move ${issue.identifier} ${name}`); },
      link: async (id: string, url: string) => { calls.push(`link ${id} ${url}`); }
    };
    const checks = [check(1), check(2, { item: 'LAN-2' }), check(3, { item: 'LAN-3' }), check(4, { item: 'research:sqlite-wal-size' })];
    const proofs = [
      { id: 1, finding: 'fixed', by: 'records', proof: PROOF, missing: null, foundPr: null, checkAt: null },
      { id: 2, finding: 'not', by: 'code', proof: null, missing: MISSING, foundPr: null, checkAt: null },
      { id: 3, finding: 'wait', by: null, proof: null, missing: MISSING, foundPr: null, checkAt: '2026-12-16T18:00:00.000Z' },
      { id: 4, finding: 'fixed', by: 'test', proof: PROOF, missing: null, foundPr: null, checkAt: null }
    ];
    const lines = await toLinear(api, proofs, checks, { repo: 'o/r', now: NOW });
    expect(lines).toEqual(['LAN-1 Backlog → Live (fixed by PR 674, proven by records)', 'LAN-3 already heard: PR 674 wait']);
    expect(calls).toEqual(['link i1 https://github.com/o/r/pull/674', 'comment i1', 'move LAN-1 Live']);
  });
});

describe('the proof jobs', () => {
  it('start one job for each six checks that wait, three at most', () => {
    expect(shardsFor(0)).toEqual([]);
    expect(shardsFor(1)).toEqual([1]);
    expect(shardsFor(PER_JOB + 1)).toEqual([1, 2]);
    expect(shardsFor(150)).toEqual([1, 2, 3]);
  });

  // 12-16: 250 rechecks in three jobs filled the plan's five hours, and the fix team could not work for three hours.
  it('use only the room the Claude plan has, so the fix team never waits', () => {
    const plan = (five: number, week: number) => ({ fiveHour: { used: five, resetsAt: '' }, week: { used: week, resetsAt: '' } });
    expect(roomFor(null).room).toBe(0);
    expect(roomFor(plan(0.05, 0.1)).room).toBe(3);
    expect(roomFor(plan(0.2, 0.1)).room).toBe(1);
    expect(roomFor(plan(0.45, 0.1)).room).toBe(0);
    expect(roomFor(plan(0.05, 0.65)).room).toBe(0);
    expect(roomFor(plan(0.45, 0.1)).why).toMatch(/45%/);
    expect(shardsFor(150, 1)).toEqual([1]);
    expect(shardsFor(150, 0)).toEqual([]);
  });

  it('count no try for a session that did no work', () => {
    const refused = [{ type: 'system' }, { type: 'result', subtype: 'success', num_turns: 1 }];
    const worked = [{ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash' }] } }];
    expect(claudeStarted(refused)).toBe(false);
    expect(claudeStarted(null)).toBe(false);
    expect(claudeStarted(worked)).toBe(true);
  });
});

describe('prove once, before the merge (docs/decisions/2026-12-17-prove-once-before-the-merge.md)', () => {
  it('holds a recheck while the item\'s fix waits for its merge, and only a recheck', () => {
    expect(holdFor({ pr: null }, [{ pr: 1090, open: true }])).toBe(1090);
    expect(holdFor({ pr: null }, [{ pr: 1090, open: false }])).toBeNull();
    expect(holdFor({ pr: null }, [])).toBeNull();
    // A merge that may fix it is a new fact: it is checked.
    expect(holdFor({ pr: 1294 }, [{ pr: 1090, open: true }])).toBeNull();
  });

  it('takes the fix job\'s proof only from the team\'s own fix of the item', () => {
    const pull = { head: { ref: 'user-issue/lan-418' }, body: '**Cause:** x\n\n**Proof:** The new test fails on main and passes with the fix.\n\nMore.' };
    expect(provenBefore('LAN-418', pull)).toBe('The new test fails on main and passes with the fix.');
    expect(provenBefore('LAN-419', pull)).toBeNull();
    expect(provenBefore('LAN-418', { ...pull, body: '**Cause:** x' })).toBeNull();
    expect(provenBefore('LAN-418', null)).toBeNull();
  });
});

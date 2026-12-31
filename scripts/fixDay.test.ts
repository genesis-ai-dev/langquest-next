import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  changesOf, claimStops, DAY_HOURS, dayEnd, dayOf, dayStep, decisionLines, follow, gate, keepsWork, MERGE_MARK, onlyOwnTools, overBody, pathRefusal, retryOf, reviewNeeded, saidWhen, startedBody, STOP_IT, STOPPED_WHY, verdictOf, waitedItsDay, waitingBody, waitsOnFlow
} from './agent-team.mjs';

// A flow with the stage `day`, which stays as it is (testFlowDay.ts).
vi.mock('./flow.mjs', () => import('./testFlowDay'));
const door = vi.hoisted(() => ({ notes: {} as Record<string, unknown>, sent: [] as Record<string, unknown>[] }));
vi.mock('./user-issues-evidence.mjs', async (whole) => ({
  ...(await whole<Record<string, unknown>>()),
  call: async (method: string, body?: Record<string, unknown>, query = '') => {
    if (method === 'POST') { door.sent.push(body!); return {}; }
    const issue = /^\?notes=(LAN-\d+)$/.exec(query)?.[1];
    const notes = issue ? door.notes[issue] : undefined;
    if (notes === undefined) throw new Error('the server did not answer');
    return notes;
  }
}));

/** What merges with no person, at once or after one day (docs/decisions/2026-12-31-a-fix-with-no-choice-merges-after-one-day.md). */

const verdict = (over: Record<string, unknown> = {}) => verdictOf({
  verdict: 'fix', cause: 'save() closes the file before the last part is written.', proof: 'recorder.test.ts fails without the change.', why: '', ...over
});
const TEST = { file: 'apps/mobile/test/recorder.test.ts', lines: 20 };
const files = (...names: string[]) => names.map((file) => ({ file, lines: 6 }));
const SCREEN = [...files('apps/mobile/src/recording/recorder.ts'), TEST];
const all = (over: Record<string, unknown> = {}) => ({ verdict: verdict(), changes: SCREEN, checks: { typecheck: 'passed', tests: 'passed' }, vet: { ok: true, why: 'It does what it says.' }, phone: { seen: { id: 1, phones: ['Android emulator'], run: null }, picture: true, before: true, why: null }, ...over });
const way = (over: Record<string, unknown> = {}) => { const d = gate(all(over)); return d.merge ? 'now' : d.day ? 'day' : d.reason; };

describe('what merges with no person', () => {
  it('merges a small repair of our own tools at once', () => {
    for (const p of ['apps/admin/src/pageIssues.ts', 'apps/admin/map/draw.ts', 'e2e/tutorials/share.ts', 'docs/production-reads.md', 'scripts/ci-android-emulator.sh', 'e2e/ui/06-recording.spec.ts']) {
      expect(way({ changes: [...files(p), { file: 'apps/admin/test/page.test.ts', lines: 9 }] }), p).toBe('now');
    }
    // Big, or with a risk: the manager says `review`, and it waits its day.
    expect(way({ changes: [...files('apps/admin/src/pageIssues.ts'), TEST], verdict: verdict({ verdict: 'review', why: 'It is big.' }) })).toBe('day');
    // One file of the app beside them: a translator can see it, so it waits its day.
    expect(way({ changes: [...files('apps/admin/src/pageIssues.ts', 'apps/mobile/src/ui/kit.tsx'), TEST] })).toBe('day');
    // A decision, a store answer and the dashboard's sign-in are never our tools.
    for (const p of ['docs/decisions/README.md', 'docs/play-store-declarations.md', 'docs/app-store-declarations.md', 'apps/admin/src/auth.ts']) {
      expect(onlyOwnTools(files(p)), p).toBe(false);
      expect(way({ changes: [...files(p), TEST] }), p).toBe('paths');
    }
    expect(onlyOwnTools([])).toBe(false);
  });

  it('merges a repair with no choice in it after one day', () => {
    expect(gate(all())).toEqual({ merge: false, day: true, reason: null, why: 'The fix has only one correct answer. It does what it says.' });
    // Sync and the servers, which can lose work: the day, also for a small repair, and also when an admin said Fix it.
    for (const p of ['packages/sync/src/push.ts', 'server/reconcileJob.ts', 'apps/web/worker/blobs.ts', 'apps/mobile/src/sync/pull.ts']) {
      expect(keepsWork(files(p)), p).toBe(p);
      expect(way({ changes: [...files(p), TEST] }), p).toBe('day');
      expect(way({ changes: [...files(p), TEST], go: true, instructed: true }), p).toBe('day');
    }
    expect(way({ go: true, instructed: true })).toBe('now');
    // The second Claude reads it before its day starts, and its no sends it back to be written again.
    const { vet: _, ...unread } = all({ verdict: verdict({ verdict: 'review' }) });
    expect(reviewNeeded(unread)).toBe(true);
    expect(way({ vet: { ok: false, why: 'A tap does something else now.' } })).toBe('reviewer');
    expect(retryOf({ decision: gate(all({ vet: { ok: false, why: 'No.' }, verdict: verdict({ verdict: 'review' }) })), verdict: verdict({ verdict: 'review' }) })?.do).toContain('try 2 of 3');
  });

  it('waits for a yes when a person must choose', () => {
    // The database, sign-in, permissions, privacy, packages, native code, the agents and their rules.
    for (const p of ['supabase/migrations/20270101000000_x.sql', 'apps/mobile/src/auth/signIn.ts', 'apps/mobile/src/roles/model.ts', 'server/accountDelete.ts', 'server/diagnostics.ts', 'apps/web/worker/agent/store.ts', 'apps/web/worker/userIssues.ts',
      'package-lock.json', 'apps/mobile/app.json', 'apps/mobile/modules/nearby-link/ios/Link.swift', 'scripts/agent-team.mjs', 'scripts/flow.json', '.github/workflows/user-issues.yml', 'packages/core/src/events.ts', 'packages/sync/src/nearbyBundle.ts']) {
      expect(pathRefusal(p), p).not.toBeNull();
      expect(way({ changes: [...files(p), TEST] }), p).toBe('paths');
      // Nor when an admin said Fix it, nor when the manager calls it big.
      expect(way({ changes: [...files(p), TEST], go: true, instructed: true }), p).toBe('paths');
      expect(way({ changes: [...files(p), TEST], verdict: verdict({ verdict: 'review' }) }), p).toBe('paths');
    }
    // How a screen looks or works, as the manager or the second Claude says, and the words that people read.
    expect(way({ verdict: verdict({ looks: true, why: 'The button moves.' }) })).toBe('review');
    expect(gate(all({ vet: { ok: true, looks: true, why: 'The button moves.' } })).why).toBe('The button moves.');
    expect(way({ vet: { ok: false, looks: true, why: 'The button moves.' } })).toBe('review');
    expect(way({ changes: [...SCREEN, ...files('apps/mobile/src/i18n/en.json')] })).toBe('review');
    // A choice, a cause nobody proved, a claim, "ask me first", an instruction.
    expect(way({ verdict: verdict({ verdict: 'decision', why: 'Two places fit.' }) })).toBe('decision');
    expect(way({ verdict: verdict({ verdict: 'unconfirmed' }) })).toBe('review');
    expect(way({ claimed: true })).toBe('claimed');
    expect(way({ verdict: verdict({ askFirst: true }) })).toBe('review');
    expect(way({ instructed: true })).toBe('instruction');
    expect(way({ app: false })).toBe('app');
  });

  it('waits for a yes when a phone\'s tables change or what it saved is deleted', () => {
    const patch = (line: string, file = 'apps/mobile/src/storage/keptTable.ts') => `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1 +1 @@\n${line}\n`;
    const changed = (line: string, file?: string) => changesOf(`1\t0\t${file ?? 'apps/mobile/src/storage/keptTable.ts'}\0`, patch(line, file))[0]!;
    for (const line of ['+  db.execSync(`CREATE TABLE IF NOT EXISTS answers (k text primary key)`);', '+  await db.runAsync(\'delete from sound where k = ?\', k);', '-  alter table outbox add column tries integer;', '+PRAGMA user_version = 4;']) {
      expect(changed(line).keeps, line).toBe(true);
      expect(way({ changes: [changed(line), TEST] }), line).toBe('paths');
    }
    expect(changed('+  await db.getAllAsync(\'select v from sound\');').keeps).toBeUndefined();
    // A test may make and empty its own tables.
    expect(changed('+  delete from sound;', 'apps/mobile/test/sound.test.ts').keeps).toBeUndefined();
  });
});

describe('the day of a pull request', () => {
  const at = '2027-01-01T16:00:00.000Z';
  const rest = '\n\nA fix for LAN-1, written by Claude.\n\n**This pull request merges by itself** are Claude\'s own words.';
  const body = decisionLines({ day: true, at, why: 'Because.' }).join('\n') + rest;

  it('is a hidden line at the top of its body, which only the script writes', () => {
    expect(DAY_HOURS).toBe(24);
    expect(dayEnd(Date.parse('2026-12-31T16:00:00Z'))).toBe(at);
    expect(saidWhen(at)).toBe('Jan 1, 16:00 UTC');
    expect(dayOf(body)).toBe(at);
    expect(dayOf(body.replace(/\n/g, '\r\n'))).toBe(at);
    expect(dayOf(`Claude's words.\n\nMore.\n\n${body}`)).toBeNull();
    expect(dayOf('<!-- agent-team: merges after soon -->')).toBeNull();
    expect(body).not.toContain(MERGE_MARK);
    expect(body).toContain('merges by itself after 24 hours');
    expect(claimStops(body, true)).toBe(true);
  });

  it('ends in a merge, or in a draft that waits', () => {
    const over = overBody(body);
    expect(over.split('\n')[0]).toBe(MERGE_MARK);
    expect(over).toContain('**This pull request merges without a person when its checks pass** (docs/agent-team.md). Nobody stopped it for 24 hours. Because.');
    expect(over.endsWith(rest.trimStart())).toBe(true);
    expect([dayOf(over), waitedItsDay(over), waitedItsDay(body)]).toEqual([null, true, false]);
    const stopped = waitingBody(body, STOPPED_WHY);
    expect(stopped).toBe(`**It waits for a developer.** ${STOPPED_WHY}${rest}`);
    expect(waitingBody(over, 'Why.')).toBe(`**It waits for a developer.** Why.${rest}`);
  });

  it('starts for a draft that waited only on the old flow', () => {
    const waited = decisionLines({ merge: false, reason: 'mode', why: 'The approved flow says that a developer reads this fix before it merges. The fix passed every other part of the rule.' }).join('\n') + rest;
    expect(waitsOnFlow(waited)).toBe(true);
    expect(waitsOnFlow(decisionLines({ merge: false, reason: 'decision', why: 'Two places fit.' }).join('\n') + rest)).toBe(false);
    expect(waitsOnFlow(body)).toBe(false);
    expect(dayOf(startedBody(waited, at))).toBe(at);
    expect(startedBody(waited, at).endsWith(rest)).toBe(true);
  });

  it('stops when a person says so, holds while a message waits, and never ends without the server\'s answer', () => {
    const now = Date.parse(at);
    const note = (text: string, over = {}) => ({ id: 'n1', at: '2026-12-31T20:00:00Z', text, ...over });
    expect(dayStep(at, { waiting: [] }, now)).toEqual({ act: 'merge' });
    expect(dayStep(at, { waiting: [] }, now - 1)).toEqual({ act: 'watch' });
    expect(dayStep(at, null, now)).toEqual({ act: 'hold' });
    expect(dayStep(at, { waiting: [note(STOP_IT)] }, now)).toEqual({ act: 'stop', ids: ['n1'], why: STOPPED_WHY, reason: 'instruction' });
    // More than Stop it: it stops, and the issue's manager reads the message.
    expect(dayStep(at, { waiting: [note('Don\'t merge it. Make the button blue.')] }, now)).toMatchObject({ act: 'stop', ids: [] });
    expect(dayStep(at, { waiting: [note('What does this change?')] }, now)).toEqual({ act: 'hold' });
    expect(dayStep(at, { waiting: [note('Claude\'s own hand-over.', { claude: true })] }, now)).toEqual({ act: 'merge' });
    expect(dayStep(at, { waiting: [], claimed: true }, now)).toMatchObject({ act: 'stop', reason: 'claimed' });
  });
});

describe('the job that follows the day', () => {
  const day = (at: string) => `${decisionLines({ day: true, at, why: 'Because.' }).join('\n')}\n\nA fix.`;
  const PAST = '2026-01-01T00:00:00.000Z', LATER = '2099-01-01T00:00:00.000Z';

  /** `follow` with these open pull requests: what it asked GitHub to change, what it merged, and what it told the server. */
  async function run(pulls: Record<string, unknown>[], notes: Record<string, unknown>) {
    const dir = mkdtempSync(join(tmpdir(), 'fix-day-'));
    writeFileSync(join(dir, 'gh'), `#!/bin/sh\necho "$@" >> ${dir}/merged\n`);
    chmodSync(join(dir, 'gh'), 0o755);
    const env = { PATH: `${dir}:${process.env['PATH']}`, GITHUB_TOKEN: 'g', PR_TOKEN: 'app', GITHUB_OUTPUT: join(dir, 'out'), REPAIR_DIR: join(dir, 'repairs'), HAS_TEAM_TOKEN: 'true' };
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const asked: string[] = [];
    const bodies: Record<number, string> = {};
    vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
      const path = String(url).replace(/^.*\/repos\/[^/]+\/[^/]+/, '');
      const answer = (json: unknown) => new Response(JSON.stringify(json));
      if (path.endsWith('/graphql')) {
        const ready = init.body!.includes('markPullRequestReadyForReview');
        asked.push(ready ? 'ready' : 'draft');
        return answer({ data: ready ? { markPullRequestReadyForReview: { pullRequest: { isDraft: false } } } : { convertPullRequestToDraft: { pullRequest: { isDraft: true } } } });
      }
      if (path.startsWith('/pulls?')) return answer(pulls);
      const one = /^\/pulls\/(\d+)$/.exec(path);
      if (one && init.method === 'PATCH') { bodies[Number(one[1])] = JSON.parse(init.body!).body; return answer({}); }
      if (one) return answer(pulls.find((p) => p['number'] === Number(one[1])));
      if (path.includes('/check-runs')) return answer({ check_runs: [{ status: 'completed', conclusion: 'success', started_at: '2026-01-01T00:00:00Z' }] });
      return answer({});
    });
    door.notes = notes;
    door.sent = [];
    await follow();
    return { asked, bodies, merged: existsSync(join(dir, 'merged')) ? readFileSync(join(dir, 'merged'), 'utf8') : '', sent: door.sent[0] as { fixes?: Record<string, unknown>[]; notes?: Record<string, unknown>[] } | undefined };
  }
  const pull = (number: number, body: string, over = {}) => ({ number, body, draft: false, node_id: `P${number}`, head: { ref: `user-issue/lan-${number}`, sha: 'a'.repeat(40) }, created_at: '2026-01-01T00:00:00Z', mergeable_state: 'blocked', auto_merge: null, ...over });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it('merges one whose day is over, and leaves one whose day goes on', async () => {
    const got = await run([pull(1, day(PAST)), pull(2, day(LATER))], { 'LAN-1': { waiting: [] }, 'LAN-2': { waiting: [] } });
    expect(got.merged).toMatch(/^pr merge 1 --auto/);
    expect(got.merged.trim().split('\n')).toHaveLength(1);
    expect(waitedItsDay(got.bodies[1])).toBe(true);
    expect(got.bodies[2]).toBeUndefined();
    expect(got.sent?.fixes).toEqual([expect.objectContaining({ issue: 'LAN-1', decision: 'merge', reason: null, pr: 1 })]);
  });

  it('makes one a draft when a person taps Stop it, and answers the person', async () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const got = await run([pull(1, day(PAST))], { 'LAN-1': { waiting: [{ id, text: STOP_IT }] } });
    expect(got.merged).toBe('');
    expect(got.asked).toEqual(['draft']);
    expect(got.bodies[1]).toContain(`**It waits for a developer.** ${STOPPED_WHY}`);
    expect(got.sent?.fixes).toEqual([expect.objectContaining({ issue: 'LAN-1', decision: 'waits', reason: 'instruction', why: STOPPED_WHY })]);
    expect(got.sent?.notes).toEqual([{ id, result: 'answered', answer: expect.stringContaining('waits for your yes'), pr: 1 }]);
  });

  it('merges nothing when the server does not answer', async () => {
    const got = await run([pull(1, day(PAST))], {});
    expect([got.merged, got.asked, got.sent]).toEqual(['', [], undefined]);
  });

  it('starts the day of a draft that waited only on the old flow, never of one a developer claimed', async () => {
    const body = '**It waits for a developer.** The approved flow says that a developer reads this fix before it merges. The fix passed every other part of the rule.\n\nA fix.';
    const got = await run([pull(1, body, { draft: true }), pull(2, body, { draft: true })], { 'LAN-1': { waiting: [] }, 'LAN-2': { waiting: [], claimed: true } });
    expect(got.asked).toEqual(['ready']);
    expect(dayOf(got.bodies[1])).not.toBeNull();
    expect(got.bodies[2]).toBeUndefined();
    expect(got.merged).toBe('');
    expect(got.sent?.fixes).toHaveLength(1);
  });
});

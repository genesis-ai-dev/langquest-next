import { describe, expect, it } from 'vitest';
import { CLAUDE_SESSIONS_RULE, handleClaudeSessions, parseReadings, parseSessions, SessionRefused, type ClaudeSessionsDeps } from '../worker/claudeSessions';

/**
 * The door that keeps each Claude session's tokens (docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md):
 * who gets in, and what it may send. Names and numbers only: no link, no address, nothing a person wrote.
 */

const SESSION = {
  job: 61234, n: 0, run: 49953344135, attempt: 1, workflow: 'linear-sync', jobName: 'prove (1)', agent: 'merge proofs',
  task: 'research LAN-98 LAN-86 LAN-60 LAN-58 LAN-508', startedAt: '2026-12-17T01:46:40Z', completedAt: '2026-12-17T01:58:55Z',
  tokens: 7223439, input: 30, output: 30000, cacheRead: 7000000, cacheWrite: 193409, usd: 4.1, turns: 15, minutes: 8.2, exact: true,
  models: { 'claude-sonnet-5-5[1m]': { input: 30, output: 30000, cacheRead: 7000000, cacheWrite: 193409, usd: 4.1 } }
};

/** One hourly reading of the Frontier plan (claude-plan.yml), as scripts/claude-sessions.mjs sends it. */
const READING = { run: 50843657832, readAt: '2026-12-20T14:18:38Z', fiveUsed: 0, fiveResets: '2026-12-20T19:10:00Z', weekUsed: 0.99,
  weekResets: '2026-12-21T18:00:00Z', status: 'allowed_warning', none: false };

function deps() {
  const kept: unknown[] = [], readings: unknown[] = [];
  const d: ClaudeSessionsDeps = {
    verify: async (token, rule) => (token === 'good' && rule === CLAUDE_SESSIONS_RULE ? { runId: '1', workflowRef: rule.workflowRef } as never : null),
    put: async (s) => { kept.push(...s); return s.length; },
    putReadings: async (r) => { readings.push(...r); return r.length; }
  };
  return { d, kept, readings };
}
const req = (auth: string | null, body: unknown, method = 'POST') =>
  new Request('https://next.langquest.org/api/claude-sessions', { method, headers: auth ? { authorization: `Bearer ${auth}` } : {}, ...(method === 'POST' ? { body: JSON.stringify(body) } : {}) });

describe('what the workflow sends', () => {
  it('takes a session\'s names and numbers', () => {
    expect(parseSessions({ sessions: [SESSION] })[0]).toMatchObject({ job: 61234, agent: 'merge proofs', tokens: 7223439, startedAt: '2026-12-17T01:46:40.000Z' });
    expect(parseSessions({ sessions: [{ ...SESSION, task: null, models: undefined }] })[0]).toMatchObject({ task: null, models: {} });
  });

  it('refuses words that are not names, links, addresses, the same session twice, and bad counts', () => {
    const bad = (s: Record<string, unknown>) => () => parseSessions({ sessions: [{ ...SESSION, ...s }] });
    expect(bad({ task: 'see https://example.com' })).toThrow(SessionRefused);
    expect(bad({ agent: 'someone@example.org' })).toThrow(SessionRefused);
    expect(bad({ task: 'line one\nline two' })).toThrow(SessionRefused);
    expect(bad({ tokens: -1 })).toThrow(SessionRefused);
    expect(bad({ tokens: null })).toThrow(SessionRefused);
    expect(bad({ job: 1.5 })).toThrow(SessionRefused);
    expect(bad({ startedAt: 'yesterday' })).toThrow(SessionRefused);
    expect(() => parseSessions({ sessions: [SESSION, SESSION] })).toThrow(SessionRefused);
    expect(() => parseSessions({ sessions: new Array(1001).fill(SESSION) })).toThrow(SessionRefused);
  });
});

describe('the door', () => {
  it('is for claude-sessions.yml run from main, and nothing else', async () => {
    expect(CLAUDE_SESSIONS_RULE).toEqual({
      audience: 'https://next.langquest.org/api/claude-sessions',
      workflowRef: 'genesis-ai-dev/langquest-next/.github/workflows/claude-sessions.yml@refs/heads/main'
    });
    const { d, kept } = deps();
    expect((await handleClaudeSessions(req(null, { sessions: [SESSION] }), d)).status).toBe(401);
    expect((await handleClaudeSessions(req('bad', { sessions: [SESSION] }), d)).status).toBe(401);
    expect((await handleClaudeSessions(req('good', null, 'GET'), d)).status).toBe(405);
    expect(kept).toEqual([]);
  });

  it('keeps what it takes, and says why it refuses the rest', async () => {
    const { d, kept } = deps();
    const ok = await handleClaudeSessions(req('good', { sessions: [SESSION] }), d);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ kept: 1, readings: 0 });
    expect(kept).toHaveLength(1);
    const no = await handleClaudeSessions(req('good', { sessions: [{ ...SESSION, agent: '' }] }), d);
    expect(no.status).toBe(400);
    expect((await no.json() as { error: string }).error).toMatch(/agent/);
  });
});

describe('the plan readings (docs/decisions/2026-12-21-every-dashboard-page-shows-the-claude-plan-line.md)', () => {
  it('takes the shares and times, and a run with no reading', () => {
    expect(parseReadings({ sessions: [] })).toEqual([]);
    expect(parseReadings({ readings: [READING] })[0]).toEqual({ ...READING, readAt: '2026-12-20T14:18:38.000Z', fiveResets: '2026-12-20T19:10:00.000Z', weekResets: '2026-12-21T18:00:00.000Z' });
    expect(parseReadings({ readings: [{ run: 7, readAt: '2026-12-20T15:13:08Z', none: true }] })[0])
      .toEqual({ run: 7, readAt: '2026-12-20T15:13:08.000Z', fiveUsed: null, fiveResets: null, weekUsed: null, weekResets: null, status: null, none: true });
  });

  it('refuses a share out of range, a word that is not a status, a run twice, and a bad time', () => {
    const bad = (r: Record<string, unknown>) => () => parseReadings({ readings: [{ ...READING, ...r }] });
    expect(bad({ weekUsed: 3 })).toThrow(SessionRefused);
    expect(bad({ fiveUsed: -0.1 })).toThrow(SessionRefused);
    expect(bad({ status: 'see https://example.com' })).toThrow(SessionRefused);
    expect(bad({ readAt: 'now' })).toThrow(SessionRefused);
    expect(bad({ none: 'yes' })).toThrow(SessionRefused);
    expect(() => parseReadings({ readings: [READING, READING] })).toThrow(SessionRefused);
  });

  it('keeps readings sent with no sessions', async () => {
    const { d, kept, readings } = deps();
    const ok = await handleClaudeSessions(req('good', { sessions: [], readings: [READING] }), d);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ kept: 0, readings: 1 });
    expect(kept).toEqual([]);
    expect(readings).toHaveLength(1);
  });
});

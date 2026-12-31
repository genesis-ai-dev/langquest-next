import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { recordOf } from '../../../scripts/app-agents/sessions.mjs';
import { GROUPS } from '../../../scripts/app-agents/groups.mjs';
import { AGENT_GROUPS, AGENT_RUNS_RULE, AgentRunRefused, handleAgentRuns, parseAgentRun, type AgentRun, type AgentRunsDeps } from '../worker/agentRuns';

/**
 * The door that keeps a brief record of each session of the agents that use the app (docs/app-agents.md, "Each session
 * on the dashboard"): who gets in, what it may send, and that the workflow's own script sends only what the door takes.
 */

const SESSION = {
  who: 'Neema, a new translator', goal: 'Say Ruth chapter 1', ended: 'stopped', steps: 14, minutes: 6.2, did: 'Neema opened the passage. She did not find the button.',
  features: ['record passage'], finding: 0, picture: 'lan/0a1b/session-new-people-1.jpg', look: null
};
const RUN = { group: 'new-people', situation: 'Two villages share one phone.', findings: [{ title: 'New translators cannot find where to record', issue: 'LAN-901' }], sessions: [SESSION] };

function deps() {
  const kept: unknown[] = [];
  const d: AgentRunsDeps = {
    verify: async (token, rule) => (token === 'good' && rule === AGENT_RUNS_RULE ? { runId: '51234567890', runAttempt: '2', workflowRef: rule.workflowRef } as never : null),
    put: async (run) => { kept.push(run); return run.sessions.length; }
  };
  return { d, kept };
}
const req = (auth: string | null, body: unknown, method = 'POST') =>
  new Request('https://next.langquest.org/api/agent-runs', { method, headers: auth ? { authorization: `Bearer ${auth}` } : {}, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) });

describe('what the workflow sends', () => {
  it('takes a group\'s sessions, and a group that had none', () => {
    expect(parseAgentRun(RUN)).toEqual(RUN);
    expect(parseAgentRun({ group: 'full-team', sessions: [] })).toEqual({ group: 'full-team', situation: null, findings: [], sessions: [] });
    expect(parseAgentRun({ group: 'team-followers', sessions: [{ who: 'Team C', goal: 'See why it stopped', ended: 'done', look: 'https://app.langquest.org/ops-dashboard/org/org-0a1b2c3d' }] }).sessions[0])
      .toEqual({ who: 'Team C', goal: 'See why it stopped', ended: 'done', steps: null, minutes: null, did: null, features: [], finding: null, picture: null, look: 'https://app.langquest.org/ops-dashboard/org/org-0a1b2c3d' });
  });

  it('refuses an email, a link, a line break, half a letter, and what is too long or missing', () => {
    const bad = (s: Record<string, unknown>) => () => parseAgentRun({ ...RUN, sessions: [{ ...SESSION, ...s }] });
    for (const s of [
      { who: 'someone@example.org' }, { did: 'See https://example.com' }, { did: 'See www.example.com' }, { goal: 'one\ntwo' }, { did: 'half \ud83d' }, { who: '' }, { who: null },
      { did: 'x'.repeat(301) }, { goal: 7 }, { ended: 'won' }, { steps: -1 }, { steps: 1.5 }, { minutes: 'long' }, { features: 'all' }, { features: ['x'.repeat(61)] }, { features: Array(41).fill('a') },
      { finding: 1 }, { finding: 0.5 }, { picture: 'https://example.com/a.jpg' }, { picture: 'lan/../secret' }, { look: 'javascript:alert(1)' }, { look: 'https://app.langquest.org/ops-dashboard/org/a?b=c' }
    ]) expect(bad(s), JSON.stringify(s)).toThrow(AgentRunRefused);
    for (const r of [{ group: 'somebody' }, { situation: 'x'.repeat(601) }, { sessions: null }, { sessions: Array(61).fill(SESSION) }, { findings: [{ title: 'T', issue: 'PR 12' }] }, { findings: Array(11).fill(RUN.findings[0]) }, { findings: ['x'] }]) {
      expect(() => parseAgentRun({ ...RUN, ...r }), JSON.stringify(r).slice(0, 60)).toThrow(AgentRunRefused);
    }
    expect(() => parseAgentRun(null)).toThrow(AgentRunRefused);
  });

  it('is always what the door takes, whatever an agent wrote', () => {
    const word = fc.oneof(fc.string({ unit: 'binary' }), fc.string(), fc.constantFrom('a@b.c', 'https://x.y/z', 'www.', '//', 'http:', '@', '.', '\ud83d', ' ', '…', 'one two three '));
    const text = fc.oneof(fc.array(word, { maxLength: 40 }).map((w) => w.join('')), fc.array(word, { maxLength: 6 }).map((w) => w.join(' ')), fc.constant(null), fc.integer());
    const ran = fc.record({
      who: text, goal: text, ended: fc.constantFrom('done', 'stopped', 'failed', 'won'), steps: fc.oneof(fc.double(), fc.integer()), minutes: fc.double(), did: text,
      features: fc.oneof(fc.array(text, { maxLength: 50 }), text), finding: fc.oneof(fc.integer({ min: -1, max: 12 }), text), picture: fc.constant(null), look: text
    }, { requiredKeys: [] });
    fc.assert(fc.property(fc.record({ situation: text, ran: fc.array(ran, { maxLength: 5 }), findings: fc.array(fc.record({ title: text }), { maxLength: 12 }) }), fc.array(fc.constantFrom('LAN-1', 'x', null)), (raw, issues) => {
      const { record } = recordOf('new-people', raw, issues as never) as unknown as { record: AgentRun };
      const sent = JSON.parse(JSON.stringify(record)) as AgentRun;
      expect(parseAgentRun(sent)).toEqual(sent);
    }), { numRuns: 300 });
  });

  it('comes from the groups there are', () => {
    expect([...AGENT_GROUPS]).toEqual(Object.keys(GROUPS as object));
  });
});

describe('the door', () => {
  it('is for app-agents.yml run from main, and nothing else', async () => {
    expect(AGENT_RUNS_RULE).toEqual({
      audience: 'https://next.langquest.org/api/agent-runs',
      workflowRef: 'genesis-ai-dev/langquest-next/.github/workflows/app-agents.yml@refs/heads/main'
    });
    const { d, kept } = deps();
    expect((await handleAgentRuns(req(null, RUN), d)).status).toBe(401);
    expect((await handleAgentRuns(req('bad', RUN), d)).status).toBe(401);
    expect((await handleAgentRuns(req('good', null, 'GET'), d)).status).toBe(405);
    expect(kept).toEqual([]);
  });

  it('keeps what it takes under the run of the token, and says why it refuses the rest', async () => {
    const { d, kept } = deps();
    const ok = await handleAgentRuns(req('good', { ...RUN, run: 1, attempt: 9 }), d);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ kept: 1 });
    expect(kept).toEqual([{ run: 51234567890, attempt: 2, ...RUN }]);
    const no = await handleAgentRuns(req('good', { ...RUN, sessions: [{ ...SESSION, who: 'a@b.org' }] }), d);
    expect(no.status).toBe(400);
    expect(await no.json()).toEqual({ error: 'sessions[0].who: no email address' });
    expect((await handleAgentRuns(req('good', '{'), d)).status).toBe(400);
    expect((await handleAgentRuns(req('good', 'x'.repeat(300 * 1024)), d)).status).toBe(413);
    expect(kept).toHaveLength(1);
  });
});

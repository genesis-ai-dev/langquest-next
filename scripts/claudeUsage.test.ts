import { describe, expect, it } from 'vitest';
import { agentOfJob, annotation, messagesOf, parseNote, planOf, recordOf, refusedOf, sumRecords, tokensOf } from './claude-usage.mjs';

// Each Claude session of the agents notes its own tokens on its job
// (docs/decisions/2026-12-16-each-claude-run-notes-its-tokens.md). These tests hold that the count is Claude
// Code's own when it gave one, says so when it is not whole, and carries numbers and names only.

const result = {
  type: 'result', subtype: 'success', is_error: false, num_turns: 46, duration_ms: 420_000, total_cost_usd: 12.5,
  result: 'private words of the session',
  modelUsage: {
    'claude-opus-5-5': { inputTokens: 1_000, outputTokens: 40_000, cacheReadInputTokens: 2_000_000, cacheCreationInputTokens: 300_000, costUSD: 12.4 },
    'claude-haiku-5-5': { inputTokens: 500, outputTokens: 100, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.1 }
  }
};
const limit = (used: number) => ({
  type: 'rate_limit_event',
  rate_limit_info: { status: 'allowed', unifiedWindows: { seven_day: { utilization: used, resetsAt: 1_800_000_000 }, five_hour: { utilization: used * 2, resetsAt: 1_799_000_000 } } }
});

describe('tokensOf', () => {
  it('takes Claude Code\'s own count of every model, the helpers\' too', () => {
    const t = tokensOf([{ type: 'system', subtype: 'init', model: 'claude-opus-5-5' }, result])!;
    expect(t.exact).toBe(true);
    expect(t.input).toBe(1_500);
    expect(t.output).toBe(40_100);
    expect(t.cacheRead).toBe(2_000_000);
    expect(t.cacheWrite).toBe(300_000);
    expect(t.tokens).toBe(2_341_600);
    expect(t.usd).toBe(12.5);
    expect(t.turns).toBe(46);
    expect(t.minutes).toBe(7);
    expect(Object.keys(t.models)).toEqual(['claude-opus-5-5', 'claude-haiku-5-5']);
  });

  it('takes the result\'s usage when the models carry no numbers (the action\'s log shape)', () => {
    const t = tokensOf([{ type: 'system', subtype: 'init', model: 'claude-sonnet-5-5' }, {
      type: 'result', total_cost_usd: 0.13, num_turns: 10,
      modelUsage: { 'claude-sonnet-5-5': { contextWindow: 1_000_000, maxOutputTokens: 128_000 } },
      usage: { input_tokens: 20, output_tokens: 3_000, cache_read_input_tokens: 90_000, cache_creation_input_tokens: 10_000 }
    }])!;
    expect(t).toMatchObject({ exact: true, tokens: 103_020, usd: 0.13, models: { 'claude-sonnet-5-5': { output: 3_000 } } });
  });

  it('adds each answer once when the session had no result, and says the count is not whole', () => {
    const part = (id: string, output: number) => ({ type: 'assistant', message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 5, output_tokens: output, cache_read_input_tokens: 1_000, cache_creation_input_tokens: 100 } } });
    const t = tokensOf([part('a', 10), part('a', 50), part('b', 20)])!;
    expect(t.exact).toBe(false);
    expect(t.output).toBe(70);
    expect(t.cacheRead).toBe(2_000);
    expect(t.usd).toBeNull();
  });

  it('is null when nothing counts tokens', () => {
    expect(tokensOf([])).toBeNull();
    expect(tokensOf([{ type: 'system', subtype: 'init' }])).toBeNull();
  });
});

describe('planOf', () => {
  it('gives the plan\'s share of the week at the first and the last reading', () => {
    expect(planOf([limit(0.3), result, limit(0.32)])).toEqual({ weekFrom: 0.3, weekTo: 0.32, fiveHourFrom: 0.6, fiveHourTo: 0.64 });
    expect(planOf([result])).toBeNull();
  });
});

describe('the note', () => {
  it('holds names and numbers only, on one line', () => {
    const record = recordOf({ agent: 'fix team', task: 'LAN-396', messages: [limit(0.3), result] });
    const line = annotation(record);
    expect(line.startsWith('::notice title=Claude usage::')).toBe(true);
    expect(line).not.toContain('\n');
    expect(line).not.toContain('private words');
    expect(parseNote(line.slice('::notice title=Claude usage::'.length))).toMatchObject({ v: 1, agent: 'fix team', task: 'LAN-396', tokens: 2_341_600, plan: { weekFrom: 0.3 } });
  });

  it('keeps a name to one line and escapes what the runner reads as a command', () => {
    const record = recordOf({ agent: 'a\nb', task: '100% of it', messages: [result] });
    expect(record.agent).toBe('a b');
    expect(record.task).toBe('100 of it');
    expect(annotation({ ...record, agent: 'x%y' })).toContain('x%25y');
  });

  it('reads the session from a list, one object or JSON lines', () => {
    expect(messagesOf(JSON.stringify([result]))).toHaveLength(1);
    expect(messagesOf(JSON.stringify(result))).toHaveLength(1);
    expect(messagesOf(`not json\n${JSON.stringify(limit(0.1))}\n${JSON.stringify(result)}\n`)).toHaveLength(2);
    expect(messagesOf('')).toEqual([]);
  });
});

// A session the plan refused before it did any work is not a try
// (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
describe('refusedOf', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const later = Math.floor(now / 1000) + 40 * 3600;
  const refusal = { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'seven_day', resetsAt: later } };
  const result = { type: 'result', subtype: 'success', is_error: true, num_turns: 1 };
  const worked = { type: 'assistant', message: { content: [{ type: 'text', text: 'I read the file.' }, { type: 'tool_use', name: 'Read', input: {} }] } };

  it('is the refusal of a session that used no tool, with when the plan starts again', () => {
    expect(refusedOf([{ type: 'system', subtype: 'init' }, refusal, result], now)).toEqual({ until: new Date(later * 1000).toISOString() });
    // Words with no tool are not work: a refused session can carry the refusal as an assistant's text.
    expect(refusedOf([refusal, { type: 'assistant', message: { content: [{ type: 'text', text: 'Limit reached.' }] } }, result], now)).not.toBeNull();
  });

  it('is null for a session that worked before the plan filled, one with room, and none at all', () => {
    expect(refusedOf([worked, refusal, result], now)).toBeNull();
    expect(refusedOf([{ type: 'rate_limit_event', rate_limit_info: { status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.4, resetsAt: later } } } }, result], now)).toBeNull();
    expect(refusedOf([result], now)).toBeNull();
    expect(refusedOf([], now)).toBeNull();
    expect(refusedOf(null, now)).toBeNull();
  });
});

describe('sumRecords', () => {
  it('adds the sessions of one step, and is not exact when one of them is not', () => {
    const a = recordOf({ agent: 'r', messages: [result] });
    const b = { ...recordOf({ agent: 'r', messages: [result] }), exact: false, usd: null };
    const s = sumRecords([a, b])!;
    expect(s.tokens).toBe(2 * 2_341_600);
    expect(s.exact).toBe(false);
    expect(s.usd).toBeNull();
    expect(s.models['claude-opus-5-5']!.output).toBe(80_000);
    expect(sumRecords([recordOf({ agent: 'r', messages: [] })])).toBeNull();
  });
});

describe('agentOfJob', () => {
  it('names the agent of a job that came before the notes', () => {
    expect(agentOfJob('user-issues', 'fix (LAN-396)')).toBe('fix team');
    expect(agentOfJob('linear-sync', 'prove (2)')).toBe('merge proofs');
    expect(agentOfJob('linear-sync', 'waiting-look (1)')).toBe('waiting fixes');
    expect(agentOfJob('card-questions', 'ask')).toBe('card answers');
  });
});

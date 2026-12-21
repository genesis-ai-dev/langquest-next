import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { annotation, errorsOf, readingOf, shapeOf, TITLE } from './claude-plan.mjs';
import { parsePlan } from '../apps/admin/src/sources/claudePlan';

const NOW = new Date('2026-11-21T02:00:00Z');
const event = (info: unknown) => JSON.stringify({ type: 'rate_limit_event', rate_limit_info: info, uuid: 'u', session_id: 's' });

describe('the Claude plan reading (claude-plan.mjs)', () => {
  it('keeps the week and the five hours from the newest event', () => {
    const lines = [
      JSON.stringify({ type: 'system', subtype: 'init' }),
      event({ status: 'allowed', rateLimitType: 'seven_day', unifiedWindows: { seven_day: { utilization: 0.3, resetsAt: 1795651200 } } }),
      'not json',
      event({ status: 'allowed', rateLimitType: 'seven_day', unifiedWindows: { seven_day: { utilization: 0.35, resetsAt: 1795651200 }, five_hour: { utilization: 0.1, resetsAt: 1795600000 } } }),
      JSON.stringify({ type: 'result', subtype: 'success' })
    ];
    expect(readingOf(lines, NOW)).toEqual({
      week: { used: 0.35, resetsAt: new Date(1795651200 * 1000).toISOString() },
      fiveHour: { used: 0.1, resetsAt: new Date(1795600000 * 1000).toISOString() },
      status: 'allowed', readAt: NOW.toISOString()
    });
  });

  it('reads the event wherever it sits, and the older shape with only the window that binds', () => {
    const wrapped = JSON.stringify({ rate_limit_event: { internal_anthropic_catchall: { rate_limit_info: { rateLimitType: 'seven_day', utilization: 0.5, resetsAt: 1795651200, status: 'allowed' } } } });
    expect(readingOf([wrapped], NOW)?.week?.used).toBe(0.5);
  });

  it('gives no reading without the event or its numbers, never a zero', () => {
    expect(readingOf([JSON.stringify({ type: 'result' })], NOW)).toBeNull();
    expect(readingOf([event({ status: 'allowed', unifiedWindows: {} })], NOW)).toBeNull();
  });

  it('leaves one line of JSON the dashboard parses back, and says why when it has none', () => {
    const reading = readingOf([event({ unifiedWindows: { seven_day: { utilization: 0.35, resetsAt: 1795651200 } } })], NOW)!;
    const line = annotation(reading);
    const [, title, message] = /^::notice title=([^:]+)::(.*)$/.exec(line)!;
    expect(title).toBe(TITLE);
    expect(parsePlan(title!, message!)).toEqual({ week: reading.week, fiveHour: null, status: null, readAt: NOW.toISOString(), said: null });
    const none = annotation(null, 'Claude Code stopped (exit 1):\n100% refused');
    expect(none).toBe('::warning title=Claude plan::No reading: Claude Code stopped (exit 1): 100 refused');
    expect(parsePlan(TITLE, none.split('::')[2]!)).toMatchObject({ week: null, said: 'Claude Code stopped (exit 1): 100 refused' });
  });

  it('reads a full plan as a reading: the refusal names the window and when it starts again', () => {
    const at = new Date(1795651200 * 1000).toISOString();
    // As the watch's sessions saw it on 2026-12-21: an event with the numbers, then one that only refuses.
    const full = readingOf([
      event({ status: 'allowed_warning', rateLimitType: 'seven_day', unifiedWindows: { seven_day: { utilization: 1, resetsAt: 1795651200 }, five_hour: { utilization: 0, resetsAt: 1795600000 } } }),
      event({ status: 'rejected', rateLimitType: 'seven_day', resetsAt: 1795651200, isUsingOverage: false }),
      JSON.stringify({ type: 'result', subtype: 'success', is_error: true })
    ], NOW)!;
    expect(full.week).toEqual({ used: 1, resetsAt: at });
    expect(full.fiveHour?.used).toBe(0);
    expect(full.status).toBe('rejected');
    // Only the refusal: the window it names is full, and a week of one model is the week.
    expect(readingOf([event({ status: 'rejected', rateLimitType: 'seven_day_sonnet', resetsAt: 1795651200 })], NOW)).toMatchObject({ week: { used: 1, resetsAt: at }, fiveHour: null, status: 'rejected' });
    expect(readingOf([event({ status: 'rejected', rateLimitType: 'five_hour', resetsAt: 1795600000 })], NOW)).toMatchObject({ week: null, fiveHour: { used: 1 }, status: 'rejected' });
    // A refusal that carries a lower share is still full; one that names no window is no reading.
    expect(readingOf([event({ status: 'rejected', rateLimitType: 'seven_day', utilization: 0.97, resetsAt: 1795651200 })], NOW)?.week?.used).toBe(1);
    expect(readingOf([event({ status: 'rejected', resetsAt: 1795651200 })], NOW)).toBeNull();
    // An event without numbers after one with them does not hide them.
    expect(readingOf([event({ status: 'allowed', unifiedWindows: { seven_day: { utilization: 0.4, resetsAt: 1795651200 } } }), event({ status: 'allowed' })], NOW)?.week?.used).toBe(0.4);
  });

  it('says in the log what Claude Code printed when it gave no reading, names only', () => {
    expect(shapeOf([JSON.stringify({ type: 'system', subtype: 'init' }), 'plain words', '', event({ status: 'rejected', resetsAt: 1795651200, secret: 'x' }), JSON.stringify({ type: 'result', subtype: 'success' })]))
      .toBe('system:init text rate_limit_event{resetsAt,secret,status;status=rejected} result:success');
  });

  it('says Claude Code\'s own error when there is no reading', () => {
    expect(errorsOf([JSON.stringify({ type: 'result', is_error: true, result: ' You have hit your limit. ' })])).toBe('You have hit your limit.');
    expect(errorsOf([JSON.stringify({ type: 'result', is_error: true, errors: ['Invalid token.'] }), 'x'])).toBe('Invalid token.');
    expect(errorsOf([JSON.stringify({ type: 'result', is_error: false })])).toBe('');
  });

  it('passes the token to Claude Code only in its environment', () => {
    const workflow = readFileSync(new URL('../.github/workflows/claude-plan.yml', import.meta.url), 'utf8');
    expect(workflow).toContain('CLAUDE_CODE_OAUTH_TOKEN: ${{ secrets.AGENT_TEAM_CLAUDE_TOKEN }}');
    expect(workflow.match(/secrets\.\w+/g)).toEqual(['secrets.AGENT_TEAM_CLAUDE_TOKEN']);
    expect(readFileSync(new URL('./claude-plan.mjs', import.meta.url), 'utf8')).not.toMatch(/args[^\n]*OAUTH/);
  });
});

// claude-plan.mjs and claude-usage.mjs import each other. A dynamic import of claude-usage.mjs inside main()
// once waited for this file's own top-level await, so every hourly reading stopped with exit 13 (12-16).
describe('the script, run as the workflow runs it', () => {
  it('reads the plan and notes its tokens, with a stand-in for Claude Code', async () => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, writeFileSync, chmodSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const bin = mkdtempSync(join(tmpdir(), 'plan-'));
    const lines = [
      { type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { seven_day: { utilization: 0.4, resetsAt: 1797800000 }, five_hour: { utilization: 0.2, resetsAt: 1797500000 } } } },
      { type: 'result', num_turns: 1, duration_ms: 900, modelUsage: { 'claude-haiku-5-5': { inputTokens: 10, outputTokens: 5, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.001 } } },
    ];
    writeFileSync(join(bin, 'npx'), `#!/bin/sh\ncat <<'END'\n${lines.map((l) => JSON.stringify(l)).join('\n')}\nEND\n`);
    chmodSync(join(bin, 'npx'), 0o755);
    const out = execFileSync(process.execPath, ['scripts/claude-plan.mjs'], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_CODE_OAUTH_TOKEN: 'stand-in' }, encoding: 'utf8', timeout: 20_000,
    });
    expect(out).toContain('::notice title=Claude usage::');
    expect(out).toContain('::notice title=Claude plan::{"week":{"used":0.4');
  });
});

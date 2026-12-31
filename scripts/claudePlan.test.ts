import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { annotation, errorsOf, fullOf, gateLines, readingOf, shapeOf, TITLE } from './claude-plan.mjs';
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
// The gate of the workflows that run Claude (docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md).
describe('whether the plan is full (fullOf, gateLines)', () => {
  const now = Date.parse('2026-12-21T12:00:00Z');
  const at = (hours: number) => new Date(now + hours * 36e5).toISOString();
  const win = (used: number, hours: number) => ({ used, resetsAt: at(hours) });

  it('is full while a window is used up, until the later full window starts again', () => {
    expect(fullOf({ week: win(1, 40), fiveHour: win(0.1, 3), status: 'rejected' }, now)).toEqual({ until: at(40) });
    expect(fullOf({ week: win(0.5, 40), fiveHour: win(1, 3), status: 'rejected' }, now)).toEqual({ until: at(3) });
    expect(fullOf({ week: win(1, 40), fiveHour: win(1.2, 3), status: null }, now)).toEqual({ until: at(40) });
  });

  it('has room below the limit, once the window started again, and without a reading', () => {
    expect(fullOf({ week: win(0.99, 40), fiveHour: win(0.4, 3), status: 'allowed_warning' }, now)).toBeNull();
    expect(fullOf({ week: win(1, -1), fiveHour: null, status: 'allowed' }, now)).toBeNull();
    expect(fullOf(null, now)).toBeNull();
  });

  it('is full on a refusal that names no time', () => {
    expect(fullOf({ week: null, fiveHour: null, status: 'rejected' }, now)).toEqual({ until: null });
  });

  it('gives the step its outputs and one line for the log; no reading is not a full plan', () => {
    const full = gateLines({ week: win(1, 40), fiveHour: null, status: 'rejected' }, null, now);
    expect(full.outputs).toEqual({ full: 'true', until: at(40) });
    expect(full.said).toContain('::notice title=Claude plan full::The Claude plan is used up until ' + at(40));
    expect(full.said).toContain('no try is counted');
    expect(gateLines({ week: win(0.3, 40), fiveHour: null, status: 'allowed' }, null, now)).toEqual({ outputs: { full: 'false', until: '' }, said: 'The Claude plan has room.' });
    const none = gateLines(null, 'Claude Code stopped (exit 1)\n::error::x%0A', now);
    expect(none.outputs).toEqual({ full: 'false', until: '' });
    expect(none.said).toMatch(/^::warning::The Claude plan gave no reading \(Claude Code stopped \(exit 1\) ::error::x 0A\): the run goes on as if it had room\.$/);
  });
});

describe('the script, run as the workflow runs it', () => {
  it('as a gate, writes whether the plan is full to the step\'s outputs and leaves no reading for the dashboard', async () => {
    const { execFileSync } = await import('node:child_process');
    const { mkdtempSync, writeFileSync, chmodSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const bin = mkdtempSync(join(tmpdir(), 'plan-gate-'));
    const later = Math.floor(Date.now() / 1000) + 86400;
    const lines = [
      { type: 'rate_limit_event', rate_limit_info: { status: 'rejected', rateLimitType: 'seven_day', resetsAt: later } },
      { type: 'result', subtype: 'success', is_error: true, num_turns: 1 },
    ];
    // The stand-in also says what reached it: only the token and what npx needs, never the step's other tokens.
    writeFileSync(join(bin, 'npx'), `#!/bin/sh\necho "$OTHER_TOKEN$GITHUB_TOKEN" > "${join(bin, 'seen')}"\ncat <<'END'\n${lines.map((l) => JSON.stringify(l)).join('\n')}\nEND\nexit 1\n`);
    chmodSync(join(bin, 'npx'), 0o755);
    const outputs = join(bin, 'outputs');
    writeFileSync(outputs, '');
    const out = execFileSync(process.execPath, ['scripts/claude-plan.mjs', 'gate'], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_CODE_OAUTH_TOKEN: 'stand-in', GITHUB_OUTPUT: outputs, OTHER_TOKEN: 'secret-a', GITHUB_TOKEN: 'secret-b' }, encoding: 'utf8', timeout: 20_000,
    });
    expect(readFileSync(outputs, 'utf8')).toBe(`full=true\nuntil=${new Date(later * 1000).toISOString()}\n`);
    expect(out).toContain('::notice title=Claude plan full::');
    expect(out).not.toContain(`title=${TITLE}::`);
    expect(readFileSync(join(bin, 'seen'), 'utf8').trim()).toBe('');
  });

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

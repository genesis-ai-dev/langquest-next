import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseStuckLook, WARNING_TEXT_MAX, WARNINGS_MAX as DOOR_MAX } from '../server/stuckLook';
import { cleanWarnings, TEXT_MAX, WARNINGS_MAX } from './stuck-look.mjs';

/** What Claude writes about stuck work, before it goes to the dashboard (docs/stage-map.md, "Claude's warnings"). */

const facts = { issues: [{ issue: 'LAN-1' }, { issue: 'LAN-2' }], videos: { round: [{ video: 'record-a-passage/es' }], changes: [] } };
const w = (on: string, over = {}) => ({ on, see: 'It goes round.', do: 'A developer reads it.', now: false, ...over });

describe("Claude's warnings", () => {
  it('have the limits of the door, and what is left passes it', () => {
    expect([WARNINGS_MAX, TEXT_MAX]).toEqual([DOOR_MAX, WARNING_TEXT_MAX]);
    const { warnings } = cleanWarnings([w('stage:yes'), w('issue:LAN-1'), w('video:record-a-passage/es')], facts);
    expect(parseStuckLook({ runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', warnings }).warnings).toHaveLength(3);
  });
  it('are only about what Claude read, once each', () => {
    const { warnings, left } = cleanWarnings([w('stage:yes'), w('stage:nowhere'), w('issue:LAN-9'), w('issue:LAN-1'), w('issue:LAN-1'), w('issue:LAN-2', { see: 'Ask ana@example.org.' }), null], facts);
    expect(warnings.map((x: { on: string }) => x.on)).toEqual(['stage:yes', 'issue:LAN-1']);
    expect(left).toBe(5);
  });
  it('put what must not wait first', () => {
    expect(cleanWarnings([w('issue:LAN-1'), w('stage:yes', { now: true })], facts).warnings.map((x: { on: string }) => x.on)).toEqual(['stage:yes', 'issue:LAN-1']);
  });
  it('are not guessed when Claude wrote something else', () => {
    expect(() => cleanWarnings({ warnings: [] }, facts)).toThrow();
  });
});

describe('the workflow', () => {
  const yml = readFileSync(new URL('../.github/workflows/stuck-look.yml', import.meta.url), 'utf8');
  it('copies every script that the steps after Claude need', () => {
    const copied = new Set(/cp (scripts\/.*) "\$RUNNER_TEMP/.exec(yml)![1]!.split(' ').map((f) => f.replace('scripts/', '')));
    for (const file of copied) {
      if (!file.endsWith('.mjs')) continue;
      for (const [, name] of readFileSync(new URL(file, import.meta.url), 'utf8').matchAll(/(?:from |import\(|new URL\()'\.\/([\w.-]+)'/g)) expect(copied, `${file} needs ${name}`).toContain(name);
    }
  });
  it('gives Claude no web, no key and no production reads', () => {
    expect(yml).toContain('--allowedTools "Read,Glob,Grep,Write,Bash(node /home/runner/work/_temp/stuck/card-words.mjs:*)"');
    expect(yml).not.toContain('PROD_READ_RELAY');
  });
});

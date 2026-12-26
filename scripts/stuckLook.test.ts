import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MINUTES_MAX as DOOR_MINUTES, parseStuckLook, RESULTS as DOOR_RESULTS, WARNING_TEXT_MAX, WARNINGS_MAX as DOOR_MAX } from '../server/stuckLook';
import { MAP_PROMPT } from '../apps/admin/map/prompt';
import { ADVICE } from './advice.mjs';
import { cleanEarlier, cleanWarnings, earlierAdvice, faultsOf, MINUTES_MAX, pullsIn, readPulls, RESULTS, sameAdvice, TEXT_MAX, WARNINGS_MAX } from './stuck-look.mjs';

/** What Claude writes about stuck work, before it goes to the dashboard (docs/stage-map.md, "Claude's warnings"). */

const facts = { issues: [{ issue: 'LAN-1' }, { issue: 'LAN-2' }], videos: { round: [{ video: 'record-a-passage/es' }], changes: [] },
  pullRequests: { 1399: { state: 'open' }, 1362: { state: 'merged', day: '2026-12-22' } }, earlier: { now: [], dropped: [] } };
const w = (on: string, over = {}) => ({ on, see: 'It goes round.', do: 'A developer reads it.', minutes: 10, now: false, ...over });

describe("Claude's warnings", () => {
  it('have the limits of the door, and what is left passes it', () => {
    expect([WARNINGS_MAX, TEXT_MAX, MINUTES_MAX, RESULTS]).toEqual([DOOR_MAX, WARNING_TEXT_MAX, DOOR_MINUTES, DOOR_RESULTS]);
    const { warnings } = cleanWarnings([w('stage:yes'), w('issue:LAN-1'), w('video:record-a-passage/es')], facts);
    expect(parseStuckLook({ runUrl: 'https://github.com/genesis-ai-dev/langquest-next/actions/runs/1', warnings }).warnings).toHaveLength(3);
  });
  it('are only about what Claude read, once each', () => {
    const { warnings, left } = cleanWarnings([w('stage:yes'), w('stage:nowhere'), w('issue:LAN-9'), w('issue:LAN-1'), w('issue:LAN-1'), w('issue:LAN-2', { see: 'Ask ana@example.org.' }), w('issue:LAN-2', { minutes: undefined }), null], facts);
    expect(warnings.map((x: { on: string }) => x.on)).toEqual(['stage:yes', 'issue:LAN-1']);
    expect(left).toBe(6);
  });
  it('put what must not wait first', () => {
    expect(cleanWarnings([w('issue:LAN-1'), w('stage:yes', { now: true })], facts).warnings.map((x: { on: string }) => x.on)).toEqual(['stage:yes', 'issue:LAN-1']);
  });
  it('are not guessed when Claude wrote something else', () => {
    expect(() => cleanWarnings({ warnings: [] }, facts)).toThrow();
  });
});

describe('pull requests in the warnings', () => {
  it('are found in the words', () => {
    expect(pullsIn('A developer opens pull requests 1399, 1360 and 1362, and merges the 3 by hand.')).toEqual([1399, 1360, 1362]);
    expect(pullsIn('PR #12 waits 3 days. Pull request 1341 and 2 others wait. LAN-552 cost $33.')).toEqual([12, 1341]);
  });
  it('have their state from GitHub, and no answer from GitHub means no look', async () => {
    const answers: Record<string, [number, object]> = {
      1: [200, { state: 'closed', merged_at: '2026-12-22T15:11:53Z', closed_at: '2026-12-22T15:11:53Z' }], 2: [200, { state: 'closed', merged_at: null, closed_at: '2026-12-20T01:00:00Z' }],
      3: [200, { state: 'open', merged_at: null, created_at: '2026-12-19T01:00:00Z', draft: true, mergeable_state: 'dirty' }], 4: [404, {}], 5: [500, {}]
    };
    const fetchImpl = (async (url: string) => { const [status, body] = answers[url.split('/').at(-1)!]!; return Response.json(body, { status }); }) as never;
    expect(await readPulls([1, 1, 2, 3, 4], { fetchImpl })).toEqual({
      1: { state: 'merged', day: '2026-12-22' }, 2: { state: 'closed with no merge', day: '2026-12-20' }, 3: { state: 'open', openSince: '2026-12-19', draft: true, conflictsWithMain: true }
    });
    await expect(readPulls([5], { fetchImpl })).rejects.toThrow('GitHub answered 500');
  });
  it('are open when a warning asks for work on them, as pull request 1362 was not on 2026-12-26', () => {
    const wrong = w('stage:merge', { do: 'A developer opens pull requests 1399 and 1362, and merges the two by hand.' });
    expect(cleanWarnings([wrong], facts).warnings).toEqual([]);
    expect(faultsOf([wrong, w('stage:yes', { see: 'Pull request 77 waits.' })], [], facts)).toEqual([
      'warning 1 (stage:merge): "do" names pull request 1362, but it is merged since 2026-12-22', 'warning 2 (stage:yes): it names pull request 77, which is not in the facts']);
    expect(faultsOf([w('stage:merge', { see: 'Pull request 1362 merged.', do: 'A developer merges pull request 1399.' })], [], facts)).toEqual([]);
  });
});

describe('the advice of the looks before', () => {
  const first = 'An admin merges or closes these 18 fixes, the oldest first. Claude starts other issues again when 10 or fewer wait.';
  const again = first.replace('18', '21');
  const looks = [
    { at: '2026-12-24T12:00:00Z', warnings: [w('issue:LAN-1'), w('stage:yes', { see: '18 wait.', do: first })] },
    { at: '2026-12-25T12:00:00Z', warnings: [w('stage:yes', { see: '20 wait.', do: first }), { about: 'issue:LAN-1', result: 'no help', shows: 'It opened again.' }, { about: 'stage:yes', result: 'not done', shows: 'All still wait.' }] },
    { at: '2026-12-25T20:00:00Z', warnings: [w('stage:yes', { see: '21 wait.', do: again })] }
  ];
  it('is what the last look said, since the first day, and what did not help is kept apart', () => {
    const { now, dropped } = earlierAdvice(looks);
    expect(now).toEqual([expect.objectContaining({ on: 'stage:yes', firstDay: '2026-12-24', days: 2, sawFirst: '18 wait.', sawLast: '21 wait.', advice: again })]);
    expect(dropped).toEqual([{ on: 'issue:LAN-1', advice: 'A developer reads it.', day: '2026-12-25', shows: 'It opened again.' }]);
    expect(earlierAdvice([])).toEqual({ now: [], dropped: [] });
  });
  it('starts anew when other advice comes after advice that did not help', () => {
    const { now } = earlierAdvice([...looks, { at: '2026-12-26T12:00:00Z', warnings: [w('stage:yes', { do: 'Another way.' }), { about: 'stage:yes', result: 'no help', shows: 'The line grew.' }] }]);
    expect(now).toEqual([expect.objectContaining({ firstDay: '2026-12-26', days: 1, adviceFirst: 'Another way.' })]);
  });
  it('does not come again when it did not help, with other numbers either', () => {
    expect(sameAdvice(first, again)).toBe(true);
    expect(sameAdvice(first, 'A developer changes the stage: a small fix of a screen merges with no person.')).toBe(false);
    const known = { ...facts, earlier: earlierAdvice(looks) };
    expect(cleanWarnings([w('issue:LAN-1'), w('stage:yes', { do: again })], known).warnings.map((x: { on: string }) => x.on)).toEqual(['stage:yes']);
    const judged = cleanEarlier([{ on: 'stage:yes', result: 'no help', shows: 'The line grew from 18 to 21.' }], known);
    expect(judged).toEqual([{ about: 'stage:yes', result: 'no help', shows: 'The line grew from 18 to 21.' }]);
    expect(cleanWarnings([w('stage:yes', { do: again })], known, judged).warnings).toEqual([]);
    expect(cleanWarnings([w('stage:yes', { do: 'A small fix of a screen merges with no person.' })], known, judged).warnings).toHaveLength(1);
  });
  it('gets a judgment each time', () => {
    const known = { ...facts, earlier: earlierAdvice(looks) };
    expect(faultsOf([], [], known)).toEqual([expect.stringContaining('does not say what became of stage:yes')]);
    expect(faultsOf([], [{ on: 'stage:yes', result: 'better', shows: 'x' }], known)).toHaveLength(1);
    expect(faultsOf([], [{ on: 'stage:yes', result: 'not done', shows: 'All 21 still wait.' }], known)).toEqual([]);
  });
});

describe('what the advice is for', () => {
  it('is the same text for the look and for the chat on the map', () => {
    expect(ADVICE).toContain('A translation team loses no work and can always go on, with as little of a developer\'s time as possible.');
    expect(MAP_PROMPT).toContain(ADVICE);
    expect(readFileSync(new URL('../.github/workflows/stuck-look.yml', import.meta.url), 'utf8')).toContain('${{ steps.facts.outputs.advice }}');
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
    expect(yml).toContain('--allowedTools "Read,Glob,Grep,Write,Bash(node /home/runner/work/_temp/stuck/card-words.mjs:*),Bash(node /home/runner/work/_temp/stuck/stuck-look.mjs check:*)"');
    expect(yml).not.toContain('PROD_READ_RELAY');
  });
});

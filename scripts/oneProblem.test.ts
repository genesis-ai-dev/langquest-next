import { describe, expect, it } from 'vitest';
import { fileProblems } from './card-words.mjs';
import { checkFix, LIMITS } from './user-issues.mjs';
import { fileOthers, OTHERS, otherDescription, othersOf, othersSaid } from './user-issues-others.mjs';
import { agentFamily } from './user-issues-text.mjs';
import { FOUND_LABEL } from './watch-model.mjs';

/** One card, one problem (docs/decisions/2026-12-31-one-card-one-problem-repaired-everywhere.md). */

const sound = { title: 'A reviewer hears no sound after a phone call', problem: 'A reviewer takes a phone call while a recording plays. After the call, the recording plays with no sound.', seen: 'The player never asks the phone for the sound again. I read the code and ran the test of the player.' };
const issue = { identifier: 'LAN-9' };

function door(open: Record<string, string> = {}) {
  const made: Record<string, unknown>[] = [], tied: string[][] = [];
  return {
    made, tied,
    openByTitle: async (title: string) => (open[title] ? { identifier: open[title], url: '' } : null),
    create: async (input: Record<string, unknown>) => { made.push(input); return { identifier: `LAN-${100 + made.length}`, url: '' }; },
    relate: async (a: string, b: string) => { tied.push([a, b]); }
  };
}

describe('a different problem that Claude found on the way', () => {
  it('is kept with the fix when its words are a card\'s, at most two', () => {
    expect(othersOf([sound])).toEqual([sound]);
    expect(checkFix({ summary: 'S', others: [sound] }).others).toEqual([sound]);
    expect(othersOf([{ ...sound, title: 'Fix uploadBlob() in blobs.ts' }, { ...sound, problem: 'The code sends twice.' }, { ...sound, seen: 'Ask a@b.org' }, { ...sound, seen: '' }, null, 'x'])).toEqual([]);
    expect(othersOf([sound, { ...sound, title: 'A reviewer hears no sound after an alarm' }, { ...sound, title: 'A reviewer hears no sound after a video' }])).toHaveLength(OTHERS.max);
    expect(othersOf(undefined)).toEqual([]);
  });

  it('is told to Claude when its words break the standard, while Claude can still mend them', () => {
    const lines = fileProblems({ verdict: 'fix', others: [{ ...sound, seen: '' }, { title: 'Fix blobs.ts', problem: sound.problem, seen: 'x' }] });
    expect(lines).toContainEqual(expect.stringMatching(/^others\[0\]\.seen: Missing/));
    expect(lines).toContainEqual(expect.stringMatching(/^others\[1\]\.title: /));
    expect(new Set(lines).size).toBe(lines.length);
  });

  it('gets an issue of its own, which the watch gives to the fix team, tied to the first', async () => {
    const api = door();
    expect(await fileOthers(api, issue, [sound], 'https://run')).toEqual(['LAN-101']);
    expect(api.made).toEqual([{ teamId: 'LAN', labelIds: [FOUND_LABEL], title: sound.title, description: otherDescription(sound, 'LAN-9', 'https://run') }]);
    expect(agentFamily({ title: sound.title, labels: [FOUND_LABEL] })).toBe('found');
    expect(api.tied).toEqual([['LAN-9', 'LAN-101']]);
    expect(otherDescription(sound, 'LAN-9')).toContain('It is a different problem, so it has a card of its own.');
  });

  it('gets no second issue when the team has it, and a refusal never loses the fix', async () => {
    const api = door({ [sound.title]: 'LAN-55' });
    expect(await fileOthers(api, issue, [sound])).toEqual(['LAN-55']);
    expect([api.made, api.tied]).toEqual([[], []]);
    expect(await fileOthers(door({ [sound.title]: 'LAN-9' }), issue, [sound])).toEqual([]);
    expect(await fileOthers({ ...api, openByTitle: async () => { throw new Error('refused'); } }, issue, [sound])).toEqual([]);
  });

  it('is named on the first card', () => {
    expect(othersSaid([])).toBeNull();
    expect(othersSaid(['LAN-101'])).toBe('Claude also found a different problem. It has its own card: LAN-101.');
    expect(othersSaid(['LAN-101', 'LAN-102'])!.length).toBeLessThan(LIMITS.line);
  });
});

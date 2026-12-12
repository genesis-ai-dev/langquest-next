import { beforeEach, describe, expect, it, vi } from 'vitest';
import { choiceIncludes, NO_CHOICE, withChoice } from '@langquest-next/core';

const storage = vi.hoisted(() => new Map<string, string>());
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (k: string) => storage.get(k) ?? null, setItem: async (k: string, v: string) => { storage.set(k, v); } }
}));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined }));

import {
  askToFree, contentChoices, forgetChoiceFor, forgetContentChoices, hasChosen, freeIsAsked, keepChoiceFor, onContentChoice, readContentChoices, rememberChoice, takeFreeAsked, unitChoice
} from '../src/sync/contentChoice';

// What a person includes in a download, kept on the phone for each language (docs/offline-content-plan.md section 2).

const flush = () => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  storage.clear();
  forgetContentChoices();
});

describe('the choice this phone remembers', () => {
  it('starts with every type but videos, and says so before the phone has been read', async () => {
    expect(contentChoices('org', 'luk')).toBeNull();
    expect(choiceIncludes(unitChoice('org', 'luk', 'u1'), 'bible-audio')).toBe(true);
    expect(choiceIncludes(unitChoice('org', 'luk', 'u1'), 'videos')).toBe(false);
    await readContentChoices('org', 'luk');
    expect(contentChoices('org', 'luk')).toEqual({ choice: {}, kept: { sets: [], units: {} } });
  });

  it('keeps what a person set with the old videos switch', async () => {
    storage.set('videos-download:org/luk', '1');
    expect((await readContentChoices('org', 'luk')).choice).toEqual({ types: { videos: true } });
    forgetContentChoices();
    // A choice made in the list since then wins over the old switch.
    storage.set('content-choice:org/luk', JSON.stringify({ types: { videos: false } }));
    expect((await readContentChoices('org', 'luk')).choice).toEqual({ types: { videos: false } });
  });

  it('saves a choice, tells whoever follows it, and reads it again in a later visit', async () => {
    await readContentChoices('org', 'luk');
    let told = 0;
    const off = onContentChoice(() => { told++; });
    rememberChoice('org', 'luk', withChoice(NO_CHOICE, 'bible-audio', undefined, false));
    expect(told).toBe(1);
    off();
    await flush();
    forgetContentChoices();
    expect((await readContentChoices('org', 'luk')).choice).toEqual({ types: { 'bible-audio': false } });
    // Another language's choice is its own.
    expect((await readContentChoices('org', 'act')).choice).toEqual({});
  });
});

describe('the choice kept with each downloaded passage', () => {
  it('stays with the passage when the remembered choice changes, and goes when the passage is let go', async () => {
    await readContentChoices('org', 'luk');
    const noAudio = withChoice(NO_CHOICE, 'bible-audio', undefined, false);
    keepChoiceFor('org', 'luk', ['u1', 'u2'], noAudio);
    rememberChoice('org', 'luk', NO_CHOICE);
    expect(choiceIncludes(unitChoice('org', 'luk', 'u1'), 'bible-audio')).toBe(false);
    // A passage with no choice of its own follows the remembered one.
    expect(choiceIncludes(unitChoice('org', 'luk', 'u9'), 'bible-audio')).toBe(true);
    await flush();
    forgetContentChoices();
    expect((await readContentChoices('org', 'luk')).kept).toEqual({ sets: [noAudio], units: { u1: 0, u2: 0 } });
    forgetChoiceFor('org', 'luk', ['u1']);
    expect(contentChoices('org', 'luk')!.kept.units).toEqual({ u2: 0 });
  });

  it('a choice made while the phone was still being read is not lost to what was saved', async () => {
    storage.set('content-choice:org/luk', JSON.stringify({ types: { guides: false } }));
    const reading = readContentChoices('org', 'luk');
    rememberChoice('org', 'luk', withChoice(NO_CHOICE, 'videos', undefined, true));
    expect((await reading).choice).toEqual({ types: { videos: true } });
  });
});

describe('asking for what is no longer wanted to be freed', () => {
  it('is answered once, for the language asked', () => {
    let told = 0;
    const off = onContentChoice(() => { told++; });
    askToFree('org', 'luk');
    off();
    expect(told).toBe(1);
    expect(freeIsAsked('org', 'act')).toBe(false);
    expect(freeIsAsked('org', 'luk')).toBe(true);
    expect(takeFreeAsked('org', 'luk')).toBe(true);
    expect(takeFreeAsked('org', 'luk')).toBe(false);
  });
});

// docs/offline-content-plan.md section 7: until a newcomer chooses on their list, a join brings no Bible audio.
describe('whether a choice was made', () => {
  it('is no until a list is answered, and yes after, even when the answer is every type\'s start', async () => {
    await readContentChoices('org', 'luk');
    expect(hasChosen('org', 'luk')).toBe(false);
    // Keeping passages with a choice is no answer on a list for the language's own work.
    keepChoiceFor('org', 'luk', ['u1'], NO_CHOICE);
    expect(hasChosen('org', 'luk')).toBe(false);
    rememberChoice('org', 'luk', NO_CHOICE);
    expect(hasChosen('org', 'luk')).toBe(true);
    expect(hasChosen('org', 'act')).toBe(false);
    await flush();
    // Saved, so a later visit knows too.
    forgetContentChoices();
    expect(hasChosen('org', 'luk')).toBe(false);
    await readContentChoices('org', 'luk');
    expect(hasChosen('org', 'luk')).toBe(true);
  });
});

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { filmAnswer, filmsToAnswer, SETTING_DEFAULTS, settingsOf } from '../server/tutorialStages';
import { filmProblems, toAnswer } from './tutorial-review.mjs';

/**
 * Claude's look answers every failed or held film, as many at a time as the ops dashboard sets
 * (docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md): 100 of 130 such films had no suggestion.
 */

const AT = '2026-12-22T20:00:00Z', BEFORE = '2026-12-21T20:00:00Z', AFTER = '2026-12-22T21:00:00Z';
const film = { tutorial: 'record-a-passage', language: 'fr', at: AT };
const said = (o: Record<string, unknown> = {}) => ({ tutorial: 'record-a-passage', language: 'fr', madeAt: BEFORE, decision: null, ...o }) as Parameters<typeof filmAnswer>[1][number];

describe('which failed or held films have an answer', () => {
  it('counts a suggestion for that language or for every language, that waits or is on its way', () => {
    expect(filmAnswer(film, [])).toBeNull();
    expect(filmAnswer(film, [said()])).toBe('live');
    expect(filmAnswer(film, [said({ language: null })])).toBe('live');
    expect(filmAnswer(film, [said({ language: 'es' }), said({ tutorial: 'key-words' })])).toBeNull();
    for (const state of ['working', 'open', 'failed']) expect(filmAnswer(film, [said({ decision: 'accepted', fix: { state, at: BEFORE } })])).toBe('live');
  });

  it('does not count a change that was in before the film, or that needed nothing: the film failed all the same', () => {
    expect(filmAnswer(film, [said({ decision: 'accepted', fix: { state: 'merged', at: BEFORE } })])).toBeNull();
    expect(filmAnswer(film, [said({ decision: 'accepted', fix: { state: 'merged', at: AFTER } })])).toBe('live');
    expect(filmAnswer(film, [said({ decision: 'accepted', fix: { state: 'unneeded', at: AFTER } })])).toBeNull();
    expect(filmAnswer(film, [said({ decision: 'accepted', app: { filmedAt: BEFORE } })])).toBeNull();
    expect(filmAnswer(film, [said({ decision: 'accepted', app: {} })])).toBe('live');
  });

  it('a no after the film leaves it to a person; a no to an older one does not', () => {
    expect(filmAnswer(film, [said({ decision: 'rejected', madeAt: AFTER })])).toBe('rejected');
    expect(filmAnswer(film, [said({ decision: 'rejected' })])).toBeNull();
  });

  it('puts the video with the most such films first', () => {
    const v = (tutorial: string, tonight: string) => ({ tutorial, tonight });
    const files = [{ language: 'en', at: AT, videos: [v('a', 'held'), v('b', 'held'), v('c', 'same')] }, { language: 'fr', at: AT, videos: [v('a', 'filmed'), v('b', 'failed')] }];
    expect(filmsToAnswer(files, []).map((f) => `${f.tutorial} ${f.language} ${f.tonight}`)).toEqual(['b en held', 'b fr failed', 'a en held']);
    // One that nobody can watch in its language comes before them all, and says so.
    const first = filmsToAnswer(files, [], [{ tutorial: 'a', language: 'en' }, { tutorial: 'b', language: 'tl' }]);
    expect(first.map((f) => `${f.tutorial} ${f.language}`)).toEqual(['a en', 'b en', 'b fr']);
    expect(first.map((f) => f.notOnYouTube)).toEqual([true, undefined, undefined]);
  });
});

describe('the look and its films', () => {
  it('takes as many as the setting says, and names each one it left out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'films-'));
    try {
      mkdirSync(join(dir, 'fr'));
      writeFileSync(join(dir, 'status-fr.json'), JSON.stringify({ language: 'fr', at: AT, videos: Array.from({ length: 8 }, (_, n) => ({ tutorial: `video-${n}`, tonight: 'held', held: ['a cut word'] })) }));
      writeFileSync(join(dir, 'status-es.json'), 'not json');
      const got = await toAnswer({ suggestions: [said({ tutorial: 'video-0' })], settings: { lookFilms: 5 } }, dir);
      expect(got.waiting).toBe(7);
      expect(got.films.map((f) => f.tutorial)).toEqual(['video-1', 'video-2', 'video-3', 'video-4', 'video-5']);
      const notUp = await toAnswer({ suggestions: [], settings: { lookFilms: 5 }, notUp: [{ tutorial: 'video-7', language: 'fr' }] }, dir);
      expect(notUp.films.map((f) => f.tutorial)).toEqual(['video-7', 'video-0', 'video-1', 'video-2', 'video-3']);
      const left = filmProblems({ suggestions: [{ tutorial: 'video-1', language: 'fr' }, { tutorial: 'video-2' }, { tutorial: 'video-3', language: 'es' }] }, got.films);
      expect(left).toHaveLength(3);
      expect(left[0]).toContain('The fr film of video-3 was held and no suggestion is about it');
      expect((await toAnswer({ suggestions: [] }, join(dir, 'none'))).films).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });
});

describe('the settings', () => {
  it('are the defaults for anything missing or out of its limits', () => {
    expect(settingsOf(null)).toEqual(SETTING_DEFAULTS);
    expect(settingsOf({ lookFilms: 60, filmLanguages: 40, fixChanges: '2' })).toEqual({ ...SETTING_DEFAULTS, lookFilms: 60 });
  });
});

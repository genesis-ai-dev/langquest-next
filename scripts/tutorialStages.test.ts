import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { filmAnswer, filmAt, filmsToAnswer, mergesBeforeFilms, SETTING_DEFAULTS, settingsOf } from '../server/tutorialStages';
import { filmProblems, toAnswer } from './tutorial-review.mjs';

// The limits and the rules of a flow that stays as it is: the approved one changes with no code (testFlow.ts).
vi.mock('./flow.mjs', () => import('./testFlow'));
vi.mock('./flow.json', () => import('./testFlow.json'));

/**
 * Claude's look answers every failed or held film, as many at a time as the ops dashboard sets
 * (docs/decisions/2026-12-22-the-video-queues-as-a-map-and-a-calendar.md): 100 of 130 such films had no suggestion.
 */

const AT = '2026-12-22T20:00:00Z', BEFORE = '2026-12-21T20:00:00Z', AFTER = '2026-12-22T21:00:00Z';
const film = { tutorial: 'record-a-passage', language: 'fr', at: AT };
const NOW = Date.parse('2026-12-23T10:00:00Z');
/** What the suggestions say of the film, in one word. */
const how = (list: Parameters<typeof filmAnswer>[1], now = NOW) => filmAnswer(film, list, now)?.how ?? null;
const said = (o: Record<string, unknown> = {}) => ({ tutorial: 'record-a-passage', language: 'fr', madeAt: BEFORE, decision: null, ...o }) as Parameters<typeof filmAnswer>[1][number];

describe('which failed or held films have an answer', () => {
  it('counts a change for that language or for every language that is on its way', () => {
    const way = (o: Record<string, unknown> = {}) => said({ decision: 'accepted', kind: 'screen', ...o });
    expect(how([])).toBeNull();
    expect(how([way()])).toBe('live');
    expect(how([way({ language: null })])).toBe('live');
    expect(how([way({ language: 'es' }), way({ tutorial: 'key-words' })])).toBeNull();
    for (const state of ['working', 'open']) expect(how([way({ fix: { state, at: BEFORE } })])).toBe('live');
    // One Claude tries again by itself, or that a look started again, and not after its third try.
    const failed = (o: object) => how([way({ fix: { state: 'failed', at: BEFORE, tries: 1, note: null, ...o } })]);
    expect([failed({ note: 'why=filmHeld\nx' }), failed({ again: AFTER }), failed({ again: AFTER, tries: 3 }), failed({})]).toEqual(['live', 'live', 'again', 'again']);
  });

  it('reads a film again when only older questions are about it: a new fault may hide behind an old question', () => {
    expect(filmAnswer(film, [said({ id: 'a', language: null }), said({ id: 'b' }), said({ id: 'c', language: 'es' })], NOW)).toEqual({ how: 'again', ids: ['a', 'b'] });
    // Asked since that film, or judged since: the look saw the film, and a person has it.
    expect(how([said({ madeAt: AFTER })])).toBe('live');
    expect(how([said({ waits: { at: AFTER } })])).toBe('live');
    // A question about the video in every language, judged since, says nothing of this film; one seen in it does.
    expect(how([said({ language: null, waits: { at: AFTER } })])).toBe('again');
    expect(how([said({ language: null, seenIn: { fr: AFTER } })])).toBe('live');
    expect(how([said({ language: null, seenIn: { es: AFTER } })])).toBe('again');
    // Mended by another change that no film shows yet.
    expect(how([said({ language: null, mended: { at: AFTER } })])).toBe('live');
    expect(how([said({ language: null, mended: { at: BEFORE } })])).toBe('again');
    const { waiting } = filmsToAnswer([{ language: 'fr', at: AT, videos: [{ tutorial: film.tutorial, tonight: 'held' }] }], [said({ id: 'a' })], [], NOW)[0]!;
    expect(waiting).toEqual(['a']);
  });

  it('counts a change to a problem of every language in each, whichever language\'s film it was seen in', () => {
    const lead = said({ id: 'lead', language: null });
    const other = said({ id: 'es', kind: 'screen', language: 'es', problem: 'lead', decision: 'accepted' });
    expect(how([lead, other])).toBe('live');
    // The app's words mend one language alone; and a problem seen in one language says nothing of the others.
    expect(how([lead, { ...other, kind: 'code', clear: true }])).toBe('again');
    expect(how([said({ id: 'lead', language: 'sw' }), other])).toBeNull();
  });

  it('does not count a change that was in before the film, or that needed nothing: the film failed all the same', () => {
    expect(how([said({ decision: 'accepted', fix: { state: 'merged', at: BEFORE } })])).toBeNull();
    expect(how([said({ decision: 'accepted', fix: { state: 'merged', at: AFTER } })])).toBe('live');
    expect(how([said({ decision: 'accepted', fix: { state: 'unneeded', at: AFTER } })])).toBeNull();
    expect(how([said({ decision: 'accepted', app: { filmedAt: BEFORE } })])).toBeNull();
    // A fix in the app is on its way for a week; after that the look reads the film again.
    expect(how([said({ decision: 'accepted', app: { askedAt: BEFORE } })])).toBe('live');
    expect(how([said({ decision: 'accepted', app: { askedAt: '2026-12-01T00:00:00Z' } })])).toBe('again');
  });

  it('a no after the film leaves it to a person; a no to an older one does not', () => {
    expect(how([said({ decision: 'rejected', madeAt: AFTER })])).toBe('rejected');
    expect(how([said({ decision: 'rejected' })])).toBeNull();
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

  it('asks about a fix\'s test film that was held once it came in, though its merge was noted later', () => {
    // docs/decisions/2026-12-24-the-test-film-is-the-new-film.md: the film came in with the merge, after the run.
    const video = { tutorial: 'record-a-passage', tonight: 'held', at: AFTER, testFilm: { pr: 7 } };
    const files = [{ language: 'fr', at: AT, videos: [video, { tutorial: 'b', tonight: 'held' }] }];
    const noted = '2026-12-22T21:20:00Z';
    const list = [said({ decision: 'accepted', fix: { state: 'merged', pr: 7, at: noted } }), said({ decision: 'accepted', fix: { state: 'merged', pr: 8, at: noted } })];
    expect(files[0]!.videos.map((v) => filmAt(files[0]!, v))).toEqual([AFTER, AT]);
    expect(mergesBeforeFilms(list, files).map((s) => s.fix?.at)).toEqual([AFTER, noted]);
    expect(filmsToAnswer(files, [list[0]!], [], NOW).map((f) => `${f.tutorial} ${f.at}`)).toContain(`record-a-passage ${AFTER}`);
    // Another change to that video, merged and not in the film, still answers it: the next film shows it.
    expect(filmsToAnswer(files, list, [], NOW).map((f) => f.tutorial)).toEqual(['b']);
  });
});

describe('the look and its films', () => {
  it('takes as many as the setting says, and names each one it left out', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'films-'));
    try {
      mkdirSync(join(dir, 'fr'));
      writeFileSync(join(dir, 'status-fr.json'), JSON.stringify({ language: 'fr', at: AT, videos: Array.from({ length: 8 }, (_, n) => ({ tutorial: `video-${n}`, tonight: 'held', held: ['a cut word'] })) }));
      writeFileSync(join(dir, 'status-es.json'), 'not json');
      // A change is on its way for the first; an older question may be about the second, which then comes last.
      const got = await toAnswer({ suggestions: [said({ tutorial: 'video-0', kind: 'screen', decision: 'accepted' }), said({ id: 'q', tutorial: 'video-6' })], settings: { lookFilms: 5 } }, dir);
      expect(got.waiting).toBe(7);
      expect(got.films.map((f) => f.tutorial)).toEqual(['video-1', 'video-2', 'video-3', 'video-4', 'video-5']);
      const notUp = await toAnswer({ suggestions: [], settings: { lookFilms: 5 }, notUp: [{ tutorial: 'video-7', language: 'fr' }] }, dir);
      expect(notUp.films.map((f) => f.tutorial)).toEqual(['video-7', 'video-0', 'video-1', 'video-2', 'video-3']);
      const left = filmProblems({ suggestions: [{ tutorial: 'video-1', language: 'fr' }, { tutorial: 'video-2' }, { tutorial: 'video-3', language: 'es' }] }, got.films);
      expect(left).toHaveLength(3);
      expect(left[0]).toContain('The fr film of video-3 was held and no suggestion is about it');
      // One with an older question: the same fault again, by its id, or a new suggestion.
      const old = [{ ...got.films[0]!, tutorial: 'video-6', waiting: ['q'] }];
      expect(filmProblems({}, old)[0]).toContain('"sameFault"');
      expect(filmProblems({ sameFault: [{ tutorial: 'video-6', language: 'fr', suggestion: 'q' }] }, old)).toEqual([]);
      expect(filmProblems({ sameFault: [{ tutorial: 'video-6', language: 'fr', suggestion: 'x' }] }, old)).toHaveLength(1);
      expect(filmProblems({}, old, [{ tutorial: 'video-6', language: 'fr' }])).toEqual([]);
      expect(filmProblems({ sameFault: [{ tutorial: 'video-1', language: 'fr', suggestion: 'q' }] }, got.films.slice(0, 1))).toHaveLength(1);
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
    // What the database has before an admin sets a number: the approved flow's number holds.
    expect(settingsOf({ lookFilms: 60, setAt: null })).toEqual(SETTING_DEFAULTS);
    expect(settingsOf({ lookFilms: 60, setAt: '2026-12-24T20:00:00Z' }).lookFilms).toBe(60);
  });
});

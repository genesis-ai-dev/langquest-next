import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { gonePrompt, provenGone } from './tutorial-review-gone.mjs';
import { keptNow } from './tutorial-review-keep.mjs';
import { answerProblems } from './tutorial-review.mjs';
import { claudeDecides, isAbout, KEPT, newFilmOf, openItems, readOpenItems, type FilmFile } from '../server/tutorialRefilm';

vi.mock('./flow.mjs', () => import('./testFlow'));
vi.mock('./flow.json', () => import('./testFlow.json'));

/** Each filming answers the open problems of its videos (docs/decisions/2026-12-26-each-filming-answers-the-open-problems.md). */

const FOUND = '2027-01-02T10:00:00Z', FILMED = '2027-01-03T21:00:00Z', NOW = Date.parse('2027-01-04T10:00:00Z');
const problem = (o: Record<string, unknown> = {}) => ({
  id: 'a', kind: 'screen', tutorial: 'record-a-passage', language: 'fr' as string | null, title: 'Light the card', detail: 'A viewer sees half a card.\nFor the fix: step 9.', madeAt: FOUND,
  decision: null as null | 'accepted' | 'rejected', editedAt: null, inputs: [], fix: null, ...o
});
type V = FilmFile['videos'][number];
const film = (o: Partial<V> = {}, language = 'fr'): FilmFile => ({ language, at: FILMED, videos: [{ tutorial: 'record-a-passage', tonight: 'filmed', film: { filmedAt: FILMED }, ...o }] });
const shows = (state: 'there' | 'gone' | 'unseen', why = 'Still 9 lights the whole card.') => ({ open: { at: FILMED, answers: [{ id: 'a', state, why }] } });

describe('what a filming asks about', () => {
  it('is each waiting problem that a still can show, in the words for people', () => {
    const { items } = openItems([problem(), problem({ id: 'b', language: null, kind: 'code' }), problem({ id: 'c', kind: 'voice' }), problem({ id: 'd', decision: 'accepted' }), problem({ id: 'e', tutorial: null }),
      problem({ id: 'f', inputs: [{ kind: 'comment' }] }), problem({ id: 'g', detail: 'The calculator shows.' })], 3, NOW);
    expect(items.map((i) => i.id)).toEqual(['a', 'b']);
    expect(items[0]).toEqual({ id: 'a', tutorial: 'record-a-passage', language: 'fr', title: 'Light the card', detail: 'A viewer sees half a card.' });
    expect(readOpenItems(JSON.parse(JSON.stringify({ items, coming: [] })))).toEqual({ items, coming: [] });
    expect(items.map((i) => isAbout(i, 'record-a-passage', 'es'))).toEqual([false, true]);
    for (const bad of [null, 'x', {}, { items: [null, { id: 1 }], coming: 'x' }]) expect(readOpenItems(bad)).toEqual({ items: [], coming: [] });
  });

  it('names the videos Claude changes now: their test film is the new film', () => {
    const accepted = (o: object) => openItems([problem({ decision: 'accepted', decidedAt: '2027-01-04T09:00:00Z', ...o })], 3, NOW).coming.length;
    const at = (hours: number) => new Date(NOW - hours * 3600_000).toISOString();
    expect(accepted({})).toBe(1);
    for (const state of ['working', 'open']) expect(accepted({ fix: { state, at: at(2) } })).toBe(1);
    // One that takes more than a day, one that ended, one in the app, or one that waits holds up no filming.
    expect(accepted({ fix: { state: 'open', at: at(30) } })).toBe(0);
    for (const state of ['merged', 'unneeded', 'closed']) expect(accepted({ fix: { state, at: at(2) } })).toBe(0);
    expect(accepted({ fix: { state: 'failed', at: at(2), tries: 3 } })).toBe(0);
    expect(accepted({ app: {} })).toBe(0);
    expect(accepted({ decision: null })).toBe(0);
  });
});

describe('a new film', () => {
  it('is one that got to its end after the problem was found, and says what it shows of it', () => {
    expect(newFilmOf(problem(), [film(shows('there'))])).toEqual({ language: 'fr', at: new Date(FILMED).toISOString(), state: 'there', why: 'Still 9 lights the whole card.' });
    expect(newFilmOf(problem(), [film()])!.state).toBeNull();
    expect(newFilmOf(problem(), [film({ tonight: 'held', film: null })])).not.toBeNull();
    expect(newFilmOf(problem(), [film({ tonight: 'same', film: { filmedAt: '2026-12-01T00:00:00Z' } }), film({ tonight: 'failed' }), film({}, 'es')])).toBeNull();
    // Of the video in every language: the film that still shows it counts first.
    expect(newFilmOf(problem({ language: null }), [film(shows('gone')), film(shows('there'), 'es')])).toMatchObject({ language: 'es', state: 'there' });
  });

  it('takes a question about how the video shows it from a person, and no other', () => {
    const decides = (o: object) => { const s = problem(o); return claudeDecides(s, newFilmOf(s, [film()])); };
    expect([{}, { kind: 'script' }].map(decides)).toEqual([true, true]);
    expect([{ kind: 'voice' }, { kind: 'code' }, { editedAt: FOUND }, { inputs: [{ kind: 'comment' }] }, { decision: 'accepted' }, { madeAt: '2026-12-26T10:00:00Z' }].map(decides)).toEqual([false, false, false, false, false, false]);
    expect(claudeDecides(problem(), null)).toBe(false);
  });
});

describe('the look after a new film', () => {
  const why = 'Both ways show the player. The whole card is easier to see.';
  const agree = (keep: boolean) => async () => ({ questions: [{ n: 1, keep, why: 'x' }] });

  it('leaves no question to a person when the video was filmed again', async () => {
    const waits = [{ suggestion: 'a', why: 'Show the whole card, or only the button?' }];
    expect((await keptNow({ keep: [], waits }, [problem()], [film()])).problems.join()).toContain('no person answers it now');
    expect((await keptNow({ keep: [], waits }, [problem()], [])).problems).toEqual([]);
    expect((await keptNow({ keep: [], waits }, [problem({ kind: 'code' })], [film()])).problems).toEqual([]);
  });

  it('keeps the video as it is only when a second Claude agrees, and says so', async () => {
    const keep = [{ suggestion: 'a', why }];
    expect(await keptNow({ keep, waits: [] }, [problem()], [film()], { ask: agree(true) })).toEqual({ kept: [{ suggestion: 'a', why: `${KEPT}${why}` }], problems: [], unsaid: [] });
    const no = await keptNow({ keep, waits: [] }, [problem()], [film()], { ask: agree(false) });
    expect(no.kept).toEqual([]);
    expect(no.problems.join()).toContain('does not agree');
    expect(await keptNow({ keep, waits: [] }, [problem()], [film()], { ask: async () => null })).toMatchObject({ kept: [], problems: [], unsaid: [expect.stringContaining('next look')] });
    // A person's, or none that waits: never asked.
    const never = { ask: async () => { throw new Error('asked'); } };
    for (const [list, files] of [[[problem()], []], [[problem({ kind: 'code' })], [film()]], [[], [film()]]] as const) expect((await keptNow({ keep, waits: [] }, [...list], [...files], never)).problems).toHaveLength(1);
    expect((await keptNow({ keep: [{ suggestion: 'a', why: ' ' }], waits: [] }, [problem()], [film()], never)).problems).toHaveLength(1);
  });

  it('counts keep as the answer, once', () => {
    expect(answerProblems({ keep: [{ suggestion: 'a', why }] }, { suggestions: [problem()] })).toEqual([]);
    expect(answerProblems({ keep: [{ suggestion: 'a', why }], accept: [{ suggestion: 'a' }] }, { suggestions: [problem()] }).join()).toContain('more than one answer');
  });

  it('ends a problem that the new film was looked at for and no longer shows, when a second Claude agrees', async () => {
    const films = (o: Partial<V>) => { const dir = mkdtempSync(join(tmpdir(), 'films-')); writeFileSync(join(dir, 'status-fr.json'), JSON.stringify(film(o))); return dir; };
    const entry = { suggestion: 'a', why: 'The card is lit.' };
    let asked = '';
    const deps = { git: () => '', isAncestor: () => false, ask: async (prompt: string) => { asked = prompt; return { faults: [{ n: 1, gone: true, why: 'x' }] }; } };
    expect((await provenGone([entry], [problem()], films(shows('gone')), deps)).gone).toEqual([entry]);
    expect(asked).toContain('"filmCheck": "The fr film: Still 9 lights the whole card."');
    asked = '';
    expect(await provenGone([entry], [problem()], films(shows('there')), deps)).toMatchObject({ gone: [], problems: [expect.stringContaining('still shows it')] });
    expect(asked).toBe('');
    expect(gonePrompt([])).toContain('names the very place or line of the fault');
  });
});

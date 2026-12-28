import { describe, expect, it } from 'vitest';
import type { Film } from '../../server/tutorialIntakeModel';
import { linesAdded, sayIn, withKept } from './said';
import { asBefore, keepTaken, staysHeld, stopOf, unusable, withTestFilm, type Release, type StatusEntry } from './test-films';

/** A fix's test film becomes the video's new film once the fix is merged (docs/decisions/2026-12-24-the-test-film-is-the-new-film.md). */

const film = (o: Partial<Film> = {}): Film => ({ tutorial: 'a', sha256: 'new', bytes: 1, seconds: 1, title: 'A', description: '', playlist: 'Translators', position: 1, look: 'look', script: 'script', frame: 'wide',
  commit: 'branch', filmedAt: '2026-12-24T10:00:00Z', why: [{ kind: 'script', changes: [{ sha: 'branch', pr: null, subject: 'Tutorial video a' }] }] as unknown as { kind: string }[], ...o });
const entry = (o: Partial<StatusEntry> = {}): StatusEntry => ({ tutorial: 'a', title: 'A', tonight: 'filmed', film: null, why: [], slots: [], checked: [], ...o });
const held = entry({ tonight: 'held', held: ['0:12: A doubled word.'], heldFilm: { sha256: 'new', bytes: 1, stills: [] } });
const other: StatusEntry = entry({ tutorial: 'b', tonight: 'same' });
const release = (films: Film[], ...videos: StatusEntry[]): Release => ({ films, status: { language: 'fr', commit: 'old', at: '2026-12-23T20:00:00Z', videos } });
const from = { merge: { sha: 'merge', pr: 7, subject: 'Merge pull request #7' }, branch: 'branch', run: 99 };
const at = '2026-12-24T12:00:00Z';
const main = { script: 'script', frame: 'wide', touched: [] };

describe('why a film stopped, from its log', () => {
  it('is the last error, to where its stack begins', () => {
    const log = ['step 6', 'Error: an older one', '    at a (a.ts:1:1)', "    throw new Error(`step ${index + 1}`);", '',
      'Error: step 7 on reference_home could not finish: Error: Command failed: npx tsx scripts/publisher-import.ts step',
      'import 43ee Error: https://raw.githubusercontent.com/BibleAquifer/x.json: HTTP 503', '    at getJson (server/aquiferSource.ts:28:22)', '', 'Node.js v24.24.0'].join('\n');
    expect(stopOf(log)).toBe('Error: step 7 on reference_home could not finish: Error: Command failed: npx tsx scripts/publisher-import.ts step import 43ee Error: https://raw.githubusercontent.com/BibleAquifer/x.json: HTTP 503');
    expect(stopOf('step 1\nstep 2')).toBeNull();
  });
});

describe('whether a test film can stand for the video\'s film', () => {
  it('can when the video reads the same on main', () => {
    expect(unusable(entry(), film(), main)).toBeNull();
    expect(unusable(held, film(), main)).toBeNull();
  });

  it('cannot when another change touched its screens, its script or the frame, or there is no film anyone looked at', () => {
    expect(unusable(entry(), film(), { ...main, touched: [{ sha: 'abcdef012', pr: 8, subject: '' }] })).toContain('#8');
    expect(unusable(entry(), film(), { ...main, script: 'another' })).toContain('script');
    expect(unusable(entry(), film(), { ...main, frame: 'square' })).toContain('framed');
    expect(unusable(entry({ tonight: 'failed' }), film(), main)).toContain('no film');
    expect(unusable(entry(), undefined, main)).not.toBeNull();
    expect(unusable({ ...held, held: ['The stills could not be looked at: busy'] }, film(), main)).toContain('look at');
  });
});

describe('the release with a test film in it', () => {
  const older = film({ sha256: 'old' });

  it('has a film that passed as the video\'s film, made by the merge', () => {
    const r = withTestFilm(release([older, film({ tutorial: 'b', position: 2 })], entry(), other), entry(), film(), from, at);
    expect(r.up).toBe(true);
    expect(r.films.map((f) => f.sha256)).toEqual(['new', 'new']);
    expect(r.films[0]).toMatchObject({ checked: { commit: 'merge', at }, why: [{ changes: [{ sha: 'merge', pr: 7 }] }] });
    expect(r.status.videos).toMatchObject([{ tutorial: 'a', tonight: 'filmed', at, film: { sha256: 'new' }, testFilm: { pr: 7, merge: 'merge', run: 99, filmedAt: '2026-12-24T10:00:00Z' } }, other]);
    // The rest of the file is of its own run still.
    expect(r.status.at).toBe('2026-12-23T20:00:00Z');
  });

  it('keeps the older film when the check held the test film, and puts it up when there is no other', () => {
    const kept = withTestFilm(release([older], entry()), held, film(), from, at);
    expect(kept).toMatchObject({ up: false, films: [older], status: { videos: [{ tonight: 'held', held: held.held, film: { sha256: 'old' } }] } });
    const first = withTestFilm(release([], other), held, film(), from, at);
    expect(first).toMatchObject({ up: true, films: [{ sha256: 'new' }] });
    expect(first.status.videos.map((v) => v.tonight)).toEqual(['same', 'held']);
  });
});

describe('the next filming', () => {
  const now = { look: 'look', script: 'script', frame: 'wide' };
  const taken = withTestFilm(release([film({ sha256: 'old' })], entry()), held, film(), from, at).status.videos[0]!;
  const hours = (n: number) => Date.parse(at) + n * 3600_000;

  it('does not film a held test film again until the video reads differently, or three days passed', () => {
    expect(staysHeld(taken, now, hours(20), 14)).toBe(true);
    expect(staysHeld(taken, { ...now, look: 'another' }, hours(20), 14)).toBe(false);
    expect(staysHeld(taken, now, hours(14 * 24 + 1), 14)).toBe(false);
    expect(staysHeld({ ...held, at }, now, hours(1), 14)).toBe(false);
  });

  it('that began before the merge leaves the test film where it is', () => {
    const there = withTestFilm(release([film({ sha256: 'old' })], entry(), other), entry(), film(), from, at);
    const mine = release([film({ sha256: 'mine' })], entry({ tonight: 'filmed' }), other);
    const kept = keepTaken(mine, there, () => false);
    expect(kept.films.map((f) => f.sha256)).toEqual(['new']);
    expect(kept.status.videos[0]).toMatchObject({ testFilm: { pr: 7 } });
    // A filming with the fix in it: its own new film stands; a video it did not film keeps the test film.
    expect(keepTaken(mine, there, () => true)).toEqual(mine);
    const unfilmed = release([film({ sha256: 'old' })], entry({ tonight: 'failed' }), other);
    expect(keepTaken(unfilmed, there, () => true)).toMatchObject({ films: [{ sha256: 'new' }], status: { videos: [{ tonight: 'failed', film: { sha256: 'new' } }, other] } });
  });
});

describe('a filming of a few named videos', () => {
  it('leaves what the last filming said of the others, as of then', () => {
    const last = release([], { ...held, testFilm: { pr: 7 } as never, at }, other).status;
    expect(asBefore(last, 'a')).toMatchObject({ tonight: 'held', testFilm: { pr: 7 }, at });
    expect(asBefore(last, 'b')).toMatchObject({ tonight: 'same', at: '2026-12-23T20:00:00Z' });
    expect(asBefore(last, 'c')).toBeUndefined();
    expect(asBefore(null, 'a')).toBeUndefined();
  });
});

describe('lines translated on a runner', () => {
  it('are said the same way from then on, until the repository has the line', () => {
    const kept = { 'Tap Join.': 'I-tap ang Sumali.', Hello: 'Kumusta.' };
    expect(withKept({ Hello: 'Uy.' }, kept)).toEqual({ Hello: 'Uy.', 'Tap Join.': 'I-tap ang Sumali.' });
    expect(linesAdded(withKept({ Hello: 'Uy.' }, kept), { Hello: 'Uy.' })).toEqual({ 'Tap Join.': 'I-tap ang Sumali.' });
    const line = 'A line that no file of the repository has.';
    expect(sayIn('fr', { [line]: 'Une ligne.' })(line)).toBe('Une ligne.');
    expect(sayIn('fr')(line)).toBe(line);
    expect(sayIn('en', { [line]: 'x' })(line)).toBe(line);
  });
});

import { describe, expect, it } from 'vitest';
import { FIA_LANGUAGES, fiaLanguageChoices, importerLine, isOpen, latestRun, newsIn, sourceNews, type ImportRun } from '../src/imports/model';
import { bibleLine, dblEntries, picksOf, recordingsFor, sheetBibles, type DblBible } from '../src/imports/dblModel';

const run = (over: Partial<ImportRun>): ImportRun => ({
  id: 'r', importer: 'fia', source: 'BibleAquifer', options: { languages: ['eng', 'fra'] }, state: 'waiting', requestedAt: '2026-10-26T00:00:00Z',
  startedAt: null, done: 0, total: null, finishedAt: null, manifest: [], failure: null, acceptedAt: null, ...over
});
const importer = { importer: 'fia', source: 'BibleAquifer', granted_at: '2026-10-26T00:00:00Z' };

describe('imports on Reference Material (decisions.md 174)', () => {
  it('offers English first and every other FIA language once, by name', () => {
    const choices = fiaLanguageChoices();
    expect(choices[0]).toEqual({ code: 'eng', name: 'English' });
    expect(new Set(choices.map((c) => c.code))).toEqual(new Set(FIA_LANGUAGES));
    expect(choices.find((c) => c.code === 'zhs')?.name).toBe('Chinese (Simplified)');
    const rest = choices.slice(1).map((c) => c.name);
    expect(rest).toEqual([...rest].sort((a, b) => a.localeCompare(b)));
  });

  it('talks about the open run, else the latest', () => {
    const old = run({ id: 'old', state: 'published' });
    const open = run({ id: 'open', state: 'importing', done: 1, total: 2 });
    expect(latestRun([old, open], 'fia')?.id).toBe('open');
    expect(latestRun([old], 'fia')?.id).toBe('old');
    expect(latestRun([old], 'door43')).toBeNull();
    expect(isOpen(open)).toBe(true);
    expect(isOpen(old)).toBe(false);
  });

  it('says under the row where the run stands', () => {
    expect(importerLine(importer, null)).toBe('Your material, from BibleAquifer');
    expect(importerLine(importer, run({ state: 'waiting' }))).toBe('Waiting to start');
    expect(importerLine(importer, run({ state: 'importing', done: 1, total: 2 }))).toBe('Importing · 1 of 2 languages');
    expect(importerLine(importer, run({ state: 'ready', manifest: [{ itemId: 'fia.eng', kind: 'material', name: 'x', description: '', docHash: 'h', count: 1, language: 'eng' }] })))
      .toBe('Ready to publish · 1 item');
    expect(importerLine(importer, run({ state: 'failed' }))).toBe('The last import stopped');
  });

  it('counts what is new at the source, and says so under the row unless an import is under way', () => {
    const news = { ...importer, found: { eng: { added: 12, updated: 3 }, fra: { added: 0, updated: 1 }, spa: { added: 0, updated: 0 } } };
    expect(sourceNews(news)).toEqual({ count: 16, languages: ['eng', 'fra'] });
    expect(newsIn(news, 'eng')).toBe(15);
    expect(newsIn(news, 'hin')).toBe(0);
    expect(sourceNews(importer)).toEqual({ count: 0, languages: [] });
    expect(importerLine(news, null)).toBe('16 new or updated guides since your last import');
    expect(importerLine(news, run({ state: 'published' }))).toBe('16 new or updated guides since your last import');
    expect(importerLine(news, run({ state: 'importing', done: 0, total: 2 }))).toBe('Importing · 0 of 2 languages');
  });
});

// DBL recordings in the DBL sheet (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md, amended 2026-12-07).
describe('DBL recordings in the sheet', () => {
  const b = (uid: string, language: string, over: Partial<DblBible> = {}): DblBible => ({
    uid, name: uid, language, languageName: language, licensor: 'L', licensed: false, revision: 1, ...over
  });
  const texts = [b('tswh', 'swh', { licensed: true }), b('teng', 'eng')];
  const recordings = [b('aswh', 'swh'), b('aswh2', 'swh'), b('aluo', 'luo')];

  it('lists a recording alone only when its language has no text Bible, marked as audio', () => {
    expect(sheetBibles(texts, recordings).map((x) => [x.uid, !!x.audio])).toEqual([['tswh', false], ['teng', false], ['aluo', true]]);
    expect(bibleLine(sheetBibles(texts, recordings).at(-1)!)).toBe('Audio · luo · L · Open to all');
  });

  it('offers under a text Bible the recordings of its language, and none under a recording', () => {
    expect(recordingsFor(recordings, texts[0]!).map((r) => r.uid)).toEqual(['aswh', 'aswh2']);
    expect(recordingsFor(recordings, texts[1]!)).toEqual([]);
    expect(recordingsFor(recordings, b('aluo', 'luo', { audio: true }))).toEqual([]);
  });

  it('asks for each ticked Bible with its joined recording, and reads a run\'s parts back the same way', () => {
    const entries = dblEntries(['tswh', 'teng'], new Map([['tswh', 'aswh']]));
    expect(entries).toEqual(['tswh-aswh', 'teng']);
    expect(picksOf(entries)).toEqual({ picked: new Set(['tswh', 'teng']), joined: new Map([['tswh', 'aswh']]) });
  });
});

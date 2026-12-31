import { encodeHlc, foldLanguage, parseRef, type AnyEvent } from '@langquest-next/core';
import { bookNames, emptyRecordingRules, emptyRules, planRecordings, recordingsOutline, recordingSpecs, rulesError, withRecordingsChange, type PlanInput, type RecordingLanguage, type RecordingRules, type RecordingUnit, type StoredSound } from '../src/index';
import { isPattern, languageIn, readByPattern, readName } from '../src/recordings/names';

const names = bookNames([{ book: 'LUK', name: 'Lukasi' }]);
const unit = (ref: string, recorded = false): RecordingUnit => ({ unitId: `bible/${ref}`, title: ref, range: parseRef(ref), recorded });
const zulu: RecordingLanguage = { languageId: 'lang-zul-1', name: 'Zulu', code: 'zul', may: true, units: [unit('LUK 8:4-15'), unit('LUK 8:16-21', true), unit('LUK 10:25-37'), unit('RUT 1:1-22')] };
const yao: RecordingLanguage = { languageId: 'lang-yao-1', name: 'Yao', code: 'yao', may: true, units: [unit('LUK 8:1-56'), { unitId: 's3', title: 'Story 3', range: null, recorded: false }, { unitId: 's31', title: 'Story 31', range: null, recorded: false }] };
const shona: RecordingLanguage = { languageId: 'lang-sna-1', name: 'Shona', code: 'sna', may: false, units: [] };
const plan = (paths: string[], rules: Partial<RecordingRules> = {}, over: Partial<PlanInput> = {}) =>
  planRecordings({ files: paths.map((path) => ({ path, sound: /\.(mp3|wav|m4a|ogg)$/.test(path) })), languages: [zulu, yao, shona], books: [], ...over }, { ...emptyRecordingRules(), ...rules });

describe('what the name of a recording says', () => {
  it.each([
    ['Luke 8_4-15.mp3', 'LUK 8:4-15', undefined, undefined],
    ['Zulu/LUK_08_04-15 take 2.wav', 'LUK 8:4-15', 2, undefined],
    ['LUK/08/v04a.wav', 'LUK 8:4', undefined, 1],
    ['LUK/08/v04b.wav', 'LUK 8:4', undefined, 2],
    ['Zulu/Luke 8.4-15/3.m4a', 'LUK 8:4-15', undefined, 3],
    ['Lukasi 8.4-15 part 2.mp3', 'LUK 8:4-15', undefined, 2],
    ['old/Luke 8.4-15.mp3', 'LUK 8:4-15', 0, undefined],
    ['Luke 8.4-15 final.mp3', 'LUK 8:4-15', 9999, undefined],
    ['Luke 8.4-15 (1).mp3', 'LUK 8:4-15', 2, undefined],
    ['Luke 8.4-15_2.mp3', 'LUK 8:4-15', undefined, 2],
    ['B03___08_Luke________ZULABC.mp3', 'LUK 8:1-56', undefined, undefined],
    ['Ruth 1.mp3', 'RUT 1:1-22', undefined, undefined]
  ])('%s', (path, ref, version, part) => {
    const says = readName(path, names);
    expect([says.ref, says.version, says.part]).toEqual([ref, version, part]);
  });

  it('nothing when it names no passage', () => {
    expect(readName('AUD-20240312-WA0007.mp3', names).ref).toBeUndefined();
    expect(readName('Recording 14.m4a', names).ref).toBeUndefined();
  });

  it('what a pattern says it does, and nothing when it does not fit', () => {
    const says = readByPattern('{language}/{book}{chapter}-{verse}-{toVerse}_t{version}', 'Isizulu/lk008-004-015_t3.mp3', names);
    expect(says).toEqual({ language: 'Isizulu', ref: 'LUK 8:4-15', whole: false, version: 3 });
    expect(readByPattern('{book} {chapter}', 'notes.mp3', names)).toBeNull();
    expect(isPattern('{book} {chapter}')).toBe(true);
    expect(isPattern('{book} {book}')).toBe(false);
    expect(isPattern('{speaker}')).toBe(false);
    expect(isPattern('Luke')).toBe(false);
  });

  it('a language as whole words, the longest', () => {
    const known = [{ word: 'Yao', id: 'y' }, { word: 'Yao North', id: 'n' }];
    expect(languageIn('Yao north/Luke 1.mp3', known)).toBe('n');
    expect(languageIn('Yaounde/Luke 1.mp3', known)).toBeNull();
  });
});

describe('where each recording goes', () => {
  it('to the passage that holds its verses, with the verses when it is a part of it', () => {
    const p = plan(['Zulu/Luke 8/v04.mp3', 'Zulu/Luke 8/v05-15.mp3', 'zul/Luke 10_25-37.mp3', 'Yao/Luke 8.mp3', 'Yao/Story 3.mp3']);
    expect(p.files.map((f) => f.out)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(p.passages.map((x) => [x.languageId, x.title, x.versions.map((v) => v.parts.map((y) => [y.verses?.from, y.verses?.to, y.mark])), x.look])).toEqual([
      ['lang-yao-1', 'LUK 8:1-56', [[[undefined, undefined, null]]], []], ['lang-yao-1', 'Story 3', [[[undefined, undefined, null]]], []],
      ['lang-zul-1', 'LUK 8:4-15', [[['8:4', '8:4', 'set'], ['8:5', '8:15', 'set']]], []], ['lang-zul-1', 'LUK 10:25-37', [[[undefined, undefined, null]]], []]
    ]);
  });

  it('nowhere, with the reason, when it is not sure', () => {
    const p = plan(['Luke 8_4-15.mp3', 'Shona/Luke 8_4-15.mp3', 'Zulu/interview.mp3', 'Zulu/Mark 1.mp3', 'Zulu/Luke 8.mp3', 'Zulu/Luke 8_16-21.mp3', 'Zulu/list.xlsx']);
    expect(p.files.map((f) => f.out)).toEqual(['no_language', 'may_not', 'no_passage', 'not_in_language', 'many_passages', 'has_recording', 'not_sound']);
    expect([p.placed, p.out, p.leftOut]).toEqual([0, 6, 0]);
    expect(plan(['Zulu/Luke 8_16-21.mp3'], { existing: 'newest' }).placed).toBe(1);
  });

  it('a later version keeps the verses that were not recorded again', () => {
    const p = plan(['Zulu/Luke 8/v4-9.mp3', 'Zulu/Luke 8/v10-15.mp3', 'Zulu/Luke 8/v10-15 take 2.mp3']);
    expect(p.passages[0]!.versions.map((v) => v.parts.map((x) => x.path.split('/').at(-1)))).toEqual([['v4-9.mp3', 'v10-15.mp3'], ['v4-9.mp3', 'v10-15 take 2.mp3']]);
  });

  it('says what to look at first: the same verses twice, and verses in no file', () => {
    const p = plan(['Zulu/a/Luke 8 v4-9.mp3', 'Zulu/b/Luke 8 v4-9.mp3']);
    expect(p.passages[0]!.look).toEqual(['same_verses', 'missing_verses']);
    expect(p.passages[0]!.versions[0]!.parts.map((x) => x.mark)).toEqual(['set', 'join']);
  });

  it('by the rules: a folder that is one language, passage or version, and one file by hand', () => {
    const p = plan(['A/01.mp3', 'A/02.mp3', 'B/Lk 8 4-15.mp3', 'B/trash/x.mp3', 'c.mp3'], {
      rules: [{ files: 'B/trash/*', makes: 'none' }, { files: 'A/*', makes: 'recordings', language: 'lang-zul-1', passage: 'Luke 10:25-37' }, { files: 'B/*', makes: 'recordings', language: 'lang-zul-1', version: 3 }],
      places: { 'c.mp3': { language: 'lang-yao-1', passage: 'Story 3' } }
    });
    expect(p.files.map((f) => [f.unitId, f.version, f.part, f.out])).toEqual([['bible/LUK 10:25-37', 1, 1, undefined], ['bible/LUK 10:25-37', 1, 2, undefined], ['bible/LUK 8:4-15', 3, null, undefined], [null, 1, null, 'left_out'], ['s3', 1, null, undefined]]);
  });

  it('the only language there is needs no name', () => {
    expect(plan(['Luke 8_4-15.mp3'], {}, { languages: [zulu] }).placed).toBe(1);
  });
});

describe('the events of a passage', () => {
  const sound = (n: number): StoredSound => ({ hash: String(n).repeat(64), format: 'm4a', durationMs: n * 1000, source: `source-${n}-`.padEnd(64, '0') });
  it('make its versions, with the verses of each part, and are the same when made again', () => {
    const p = plan(['Zulu/Luke 8/v4-9.mp3', 'Zulu/Luke 8/v10-15.mp3', 'Zulu/Luke 8/v10-15 take 2.mp3']).passages[0]!;
    const sounds = new Map([['Zulu/Luke 8/v4-9.mp3', sound(1)], ['Zulu/Luke 8/v10-15.mp3', sound(2)], ['Zulu/Luke 8/v10-15 take 2.mp3', sound(3)]]);
    const specs = recordingSpecs(p, sounds, null, (k) => `id:${k}`);
    expect(specs).toEqual(recordingSpecs(p, sounds, null, (k) => `id:${k}`));
    expect(new Set(specs.map((s) => s.id)).size).toBe(specs.length);
    const state = foldLanguage(specs.map((s, i) => ({ ...s, orgId: 'o', streamId: 'lang-zul-1', actorId: 'a', deviceId: 'd', serverSeq: i + 1, hlc: encodeHlc(1_800_000_000_000, i, 'd') }) as unknown as AnyEvent));
    const takes = Object.values(state.takes);
    expect(takes.map((x) => x.cardHashes.map((h) => h[0]))).toEqual([['1', '2'], ['1', '3']]);
    expect(takes[1]!.parentTakeId).toBe(Object.keys(state.takes)[0]);
    expect(Object.keys(state.submissions)).toEqual(Object.keys(state.takes));
    expect(Object.keys(state.recordings).every((id) => id.startsWith('upload:'))).toBe(true);
  });
});

describe('the assistant of the recordings', () => {
  const paths = ['Isizulu/lk 8 4-15.mp3', 'Isizulu/xx1.mp3', 'read me.txt'];
  it('reads names, languages and the words beside them, never the long ids', () => {
    const p = plan(paths);
    const text = recordingsOutline(p, emptyRecordingRules(), [zulu, yao], [{ path: 'read me.txt', kind: 'document', bytes: 9, parts: [{ kind: 'text', id: 'x', text: 'xx1 is Ruth 1' }] }], { open: paths[1] });
    expect(text).toContain('L1: "Zulu" code zul');
    expect(text).toContain('xx1 is Ruth 1');
    expect(text).toContain('"Isizulu/xx1.mp3" -> NOT IN (no_language)');
    expect(text).not.toContain('lang-zul-1');
  });

  it('changes the rules, and what is not there is left', () => {
    const next = withRecordingsChange(emptyRecordingRules(), {
      rules: [{ files: 'Isizulu/*', makes: 'recordings', language: 'L1' }, { files: '*', makes: 'recordings', name: '{speaker}' }, { files: '*', makes: 'recordings', language: 'L9' }],
      languages: [{ word: 'Isizulu', language: 'L1' }], books: [{ word: 'xx', book: 'RUT' }, { word: 'y', book: 'nope' }],
      places: [{ id: paths[1]!, passage: 'Ruth 1' }, { id: 'none.mp3', passage: 'Ruth 1' }], leaveOut: ['gone.mp3'], bringBack: [], existing: 'leave_out'
    }, [zulu, yao], new Set(paths));
    expect(next.rules).toEqual([{ files: 'Isizulu/*', makes: 'recordings', language: 'lang-zul-1' }]);
    expect(next.books).toEqual({ xx: 'RUT' });
    expect([Object.keys(next.places), next.leaveOut]).toEqual([[paths[1]], []]);
    expect(rulesError({ ...emptyRules('eng'), recordings: next })).toBeNull();
    expect(rulesError({ ...emptyRules('eng'), recordings: { ...next, existing: 'x' } })).toMatch(/existing/);
    expect(planRecordings({ files: paths.map((path) => ({ path, sound: path.endsWith('mp3') })), languages: [zulu, yao], books: [] }, next).placed).toBe(2);
  });
});

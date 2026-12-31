import { emptyRecordingRules, planRecordings, rulesError, type RecordingLanguage } from '@langquest-next/own-content';
import { describe, expect, it } from 'vitest';
import { byLanguage, countOf, folderOf, kept, outGroups, setAllLanguage, setFile, setFolder, setLeftOut, shortPath, toRead, versesShown } from '../src/ownContent/recordingsModel';

const language = (languageId: string, name: string, recorded = false): RecordingLanguage => ({
  languageId, name, code: languageId, may: true,
  units: [{ unitId: 'a', title: 'Luke 8:4–15', range: { book: 'LUK', start: { chapter: 8, verse: 4 }, end: { chapter: 8, verse: 15 } }, recorded }]
});
const plan = (paths: string[], rules = emptyRecordingRules(), languages = [language('zul', 'Zulu'), language('sna', 'Shona')]) =>
  planRecordings({ files: paths.map((path) => ({ path, sound: !path.endsWith('.csv') })), languages, books: [] }, rules);

describe("a team's own recordings, changed by hand", () => {
  it('puts a folder in a language, and a deeper folder in its own', () => {
    let rules = setFolder(emptyRecordingRules(), 'Box', { language: 'zul' });
    rules = setFolder(rules, 'Box/Two', { language: 'sna' });
    const files = plan(['Box/Luke 8.4-15.mp3', 'Box/Two/Luke 8.4-15.mp3'], rules).files;
    expect(files.map((f) => f.languageId)).toEqual(['zul', 'sna']);
  });

  it('says "older" for a folder, which is less than any number, and the rules can be saved', () => {
    const rules = setFolder(setAllLanguage(emptyRecordingRules(), 'zul'), 'First', { version: 0, language: 'zul' });
    const p = plan(['First/Luke 8.4-15.mp3', 'Luke 8.4-15.mp3'], rules);
    expect(p.passages[0]!.versions.map((v) => v.parts[0]!.path)).toEqual(['First/Luke 8.4-15.mp3', 'Luke 8.4-15.mp3']);
    expect(rulesError(kept(rules))).toBeNull();
  });

  it('takes the language of the whole upload away again', () => {
    expect(setAllLanguage(setAllLanguage(emptyRecordingRules(), 'zul'), null)).toEqual(emptyRecordingRules());
  });

  it('places one file, leaves one out, and brings it back', () => {
    const placed = setFile(setAllLanguage(emptyRecordingRules(), 'zul'), 'voice 1.mp3', { passage: 'Luke 8:4-15' });
    expect(plan(['voice 1.mp3'], placed).placed).toBe(1);
    const out = setLeftOut(placed, ['voice 1.mp3'], true);
    expect(countOf(plan(['voice 1.mp3'], out))).toEqual({ in: 0, changed: 0, out: 0, left_out: 1 });
    expect(setLeftOut(out, ['voice 1.mp3'], false)).toEqual(placed);
  });

  it('counts sound files only, with a table that explains the names listed last', () => {
    const p = plan(['Zulu/Luke 8.4-15.mp3', 'Zulu/hello.mp3', 'names.csv']);
    expect(countOf(p)).toEqual({ in: 1, changed: 0, out: 1, left_out: 0 });
    expect(outGroups(p).map((g) => g.why)).toEqual(['no_passage', 'not_sound']);
    expect(byLanguage(p.passages)).toEqual([{ languageId: 'zul', passages: 1, files: 1 }]);
  });

  it('reads the passages of the languages that the names say, each once', () => {
    const p = plan(['Zulu/Luke 8.4-15.mp3', 'Shona/Luke 8.4-15.mp3', 'x.mp3']);
    expect(toRead(p, new Set(['zul']))).toEqual(['sna']);
  });

  it('shows verses and names shortly', () => {
    expect([versesShown({ from: '8:4', to: '8:6' }), versesShown({ from: '8:4', to: '9:2' }), versesShown({ from: '8:4', to: '8:4' })]).toEqual(['8:4–6', '8:4–9:2', '8:4']);
    expect([shortPath('a/b/c.mp3'), shortPath('c.mp3'), folderOf('c.mp3')]).toEqual(['b/c.mp3', 'c.mp3', '']);
  });
});

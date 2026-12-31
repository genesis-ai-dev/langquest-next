// What the assistant knows of LangQuest, and files given to the wrong upload (docs/own-content.md).
import { CONTENT_FORMATS, emptyOrgState, type OrgState } from '@langquest-next/core';
import { bookNames, buildContent, emptyRecordingRules, forContent, guessRules, looseSounds, otherFile, planRecordings, readGiven, recordingsOutline, whatOrgHas, type GivenFile } from '../src/index';
import { ABOUT_LANGQUEST, DOCUMENTS, IDEAS, IDEAS_USED } from '../src/about';
import { ENDINGS, SOUND_ENDINGS } from '../src/source';
import { given, p, word } from './files';

const what = async (g: GivenFile, sounds: string[] = []) => otherFile(g.path, (await readGiven(g)).files, sounds);

describe('what the assistant knows', () => {
  it('has a line for every idea of the data model, and every ending that can be read', () => {
    // The compiler holds that every part of the state has an idea; here each idea has its words.
    for (const idea of IDEAS_USED) if (idea !== 'own') expect(ABOUT_LANGQUEST).toContain(IDEAS[idea]);
    expect(Object.keys(DOCUMENTS).sort()).toEqual([...CONTENT_FORMATS].sort());
    for (const e of [...Object.values(ENDINGS).flat(), ...SOUND_ENDINGS]) expect(ABOUT_LANGQUEST).toMatch(new RegExp(`\\b${e.toUpperCase()}\\b`));
  });

  it('has what the organization has now, its own first, and nobody\'s name', () => {
    const at = { hlc: '1', eventId: 'e' };
    const item = (name: string, from?: string) => ({
      kind: { value: 'material', ...at }, name: { value: name, ...at }, description: { value: '', ...at }, versions: { ['a'.repeat(64)]: { docHash: 'a'.repeat(64), note: '', ...at } }, pinned: { value: null, ...at },
      copiedFrom: { value: null, ...at }, sharing: { value: { shared: false, subscribable: false }, ...at }, archived: { value: false, ...at },
      subscription: { value: from ? { sourceOrgId: 'x', sourceOrgName: from, sourceItemId: 'i', autoUpdate: true, active: true, docHash: 'a'.repeat(64) } : null, ...at }
    });
    const org = { ...emptyOrgState(), library: { a: item('FIA guides', 'FIA'), b: item('Our key words') } } as unknown as OrgState;
    expect(whatOrgHas(org).join('\n')).toContain('Our key words');
    expect(whatOrgHas(org).findIndex((l) => l.includes('Our key words'))).toBe(1);
    expect(whatOrgHas(null)).toEqual(['Nothing in its library yet.']);
  });
});

describe('files that are no recordings', () => {
  const sounds = ['Zulu/Story 1.mp3', 'Zulu/02.mp3'];
  it('are for the other upload, but not the table that says what the names mean', async () => {
    const usfm = '\\id LUK\n\\c 1\n\\p\n\\v 1 Many have tried.\n';
    const files = [
      await what(given('Luke.usfm', usfm), sounds), await what(given('42LUK.txt', usfm), sounds), await what(given('43JHN.PTX', usfm.replace('LUK', 'JHN')), sounds),
      await what(word('Neighbor.docx', [p('The good neighbor (Luke 10:25-37)', 'Title'), p('02 people asked.')]), sounds),
      await what(given('stories.csv', 'Story,Passage\nstory 1,Luke 13:22-30\n'), sounds), await what(given('notes.csv', 'Ref,Note\nLuke 1:1,Who wrote it?\n'), sounds),
      await what(given('list.zzz', 'nothing'), sounds), otherFile('map.png', null, sounds)
    ];
    expect(files.map((f) => [f.path, f.kind, forContent(f)])).toEqual([
      ['Luke.usfm', 'bible', true], ['42LUK.txt', 'bible', true], ['43JHN.PTX', 'bible', true], ['Neighbor.docx', 'document', true], ['stories.csv', 'table', false], ['notes.csv', 'table', true], ['list.zzz', 'other', false], ['map.png', 'picture', true]
    ]);
    const plan = planRecordings({ files: files.map((f) => ({ path: f.path, sound: false })), languages: [], books: [] }, emptyRecordingRules());
    const text = recordingsOutline(plan, emptyRecordingRules(), [], [], { others: files, has: ['key word list "Our key words"'] });
    expect(text).toContain('"43JHN.PTX": bible, the book JHN -> our code thinks it is for the other upload');
    expect(text).toContain('"stories.csv": table, columns ["Story","Passage"] -> says what the names mean');
    expect(text).toContain('# What the organization has in LangQuest now\nkey word list "Our key words"');
  });

  it('and the sound files that no guide has can be a team\'s own', async () => {
    const all = [word('Luke 10.docx', [p('The good neighbor (Luke 10:25-37)', 'Title'), p('Read it.')]), given('Luke 10 step 1.mp3', 'x'), given('Zulu/Ruth 1.mp3', 'y'), given('Zulu/PTT-01.opus', 'z')];
    const files = (await Promise.all(all.map((g) => readGiven(g)))).flatMap((r) => r.files);
    const rules = guessRules(files, bookNames(), 'eng');
    expect(looseSounds(files, buildContent(files, rules, bookNames()))).toEqual(['Zulu/Ruth 1.mp3', 'Zulu/PTT-01.opus']);
  });
});

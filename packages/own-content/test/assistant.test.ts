import { bookNames, buildContent, contentDocs, countContent, emptyRules, guessRules, outline, OUTLINE_CHARS, readGiven, rulesError, withChange, type ContentRules, type GivenFile, type RulesChange, type SourceFile } from '../src/index';
import { given, p, word } from './files';

const names = bookNames();
const readAll = async (list: GivenFile[]): Promise<SourceFile[]> => (await Promise.all(list.map((g) => readGiven(g)))).flatMap((r) => r.files);
function made(files: SourceFile[], rules: ContentRules) {
  const built = buildContent(files, rules, names);
  const docs = contentDocs(built, { language: 'eng', source: 'Hope', pattern: 'hope', versification: 'a'.repeat(64), media: (path) => ({ url: `https://files/${encodeURIComponent(path)}` }) });
  return { built, count: countContent(files, rules, built, docs, (r) => (r?.url ? decodeURIComponent(r.url.slice('https://files/'.length)) : undefined)) };
}
const upload = () => readAll([
  word('Luke 10.docx', [p('The good neighbor (Luke 10:25-37)', 'Title'), p('Task: Listen'), p('A lawyer asked.'), p('Who asked?', 'Q'), p('Task: Act'), p('Say it again.')]),
  word('Intro.docx', [p('How to use this', 'Title'), p('Read it.')]),
  given('words.csv', 'Term,Meaning\npriest,A man who serves\n'), given('film.mp4', 'v'), given('old.doc', 'x')
]);
const change = (over: Partial<RulesChange>): RulesChange => ({ documents: [], tables: [], wordMark: '', places: [], leaveOut: [], bringBack: [], ...over });

describe('what the assistant reads', () => {
  it('is what the files have, what became of each part, and what is not in the app', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    const text = outline(files, rules, made(files, rules));
    expect(text).toContain('starts "Task:": 2 times, as "Task: Listen"');
    expect(text).toContain('[style="Question Box"] -> step 1: Who asked?');
    expect(text).toContain('not in the app, no_passage: 2 text, as "How to use this"');
    expect(text).toContain('film.mp4 (NOT IN APP)');
    expect(text).toContain('columns ["Term","Meaning"]\nrow ["priest","A man who serves"]');
    expect(text).toContain('old.doc (old_office)');
  });

  it('shows the file in front of the admin first, with the ids of its parts', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    const text = outline(files, rules, made(files, rules), { file: 'Luke 10.docx', step: 0 });
    expect(text).toContain('# In front of the admin now: step 1');
    expect(text).toMatch(/id=Luke 10\.docx#t\w+: A lawyer asked\./);
  });

  it('is never longer than it may be, however much was given', async () => {
    const files = await readAll(Array.from({ length: 60 }, (_x, i) => word(`${'long name '.repeat(8)}${i}.docx`, [p(`Luke ${i}`, i % 2 ? 'Title' : 'H1'), ...Array.from({ length: 80 }, (_y, n) => p(`${n} ${'word '.repeat(40)}`, n % 3 ? 'Q' : 'H2'))])));
    const rules = guessRules(files, names, 'eng');
    expect(outline(files, rules, made(files, rules)).length).toBeLessThanOrEqual(OUTLINE_CHARS);
  }, 20_000);
});

describe('what the assistant changes', () => {
  it('the rules, and our code makes the content again by them', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    const next = withChange(rules, change({
      documents: [{ files: '*', makes: 'guides', steps: { at: 'starts', words: 'Task' }, paragraphs: [] }], tables: rules.tables,
      places: [{ id: 'Intro.docx', ref: 'Luke 1:1-4' }, { id: 'film.mp4', guide: 'Luke 10:25-37', step: 2 }], leaveOut: ['old.doc']
    }), files, names);
    expect(rulesError(next)).toBeNull();
    const { built, count } = made(files, next);
    expect(built.guides.map((g) => [g.ref, g.steps.length]).sort()).toEqual([['LUK 10:25-37', 2], ['LUK 1:1-4', 1]].sort());
    expect(count.by.out).toBe(0);
  });

  it('never puts something that was not given, or at a passage that is none; what the admin placed stays', () => {
    const file: SourceFile = { path: 'a.png', kind: 'picture', bytes: 1, parts: [] };
    const rules = { ...emptyRules('eng'), places: { 'b.png': { word: 'priest' } }, leaveOut: ['a.png', 'c.png'] };
    const next = withChange(rules, change({ places: [{ id: 'x.png', word: 'y' }, { id: 'a.png', guide: 'nowhere', step: 1 }], leaveOut: ['x.png'], bringBack: ['a.png'] }), [file], names);
    expect(next.places).toEqual({ 'b.png': { word: 'priest' } });
    expect(next.leaveOut).toEqual(['c.png']);
  });
});

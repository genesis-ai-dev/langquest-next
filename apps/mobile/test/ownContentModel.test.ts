import {
  bookNames, buildContent, contentDocs, countContent, countGroups, emptyRules, guessRules, readGiven, readUsfm, type ContentRules, type SourceFile
} from '@langquest-next/own-content';
import {
  addGiven, barShares, blockOfSection, bringBack, chapterLines, chaptersIn, fileParts, fixFor, givenBytes, guideAt, givenGroups, hereUrl, idsToLeaveOut, leaveOut, levelsIn, looksOf, pathOfUrl, problemsOf, setBible, setColumn, setLook, setPlace,
  setSteps, setTable, shortName, startOf, stepParts, stepRuleOf, takenGuides, toPlace
} from '../src/ownContent/ownContentModel';
import { given, p, picture, word } from '../../../packages/own-content/test/files';

const names = bookNames();
const options = { language: 'eng', source: 'Hope', pattern: 'preview', versification: '0'.repeat(64), media: (path: string) => ({ url: hereUrl(path) }) };
const upload = async (): Promise<SourceFile[]> => (await Promise.all([
  word('Luke 10.docx', [
    p('The good neighbor (Luke 10:25-37)', 'Title'), p('Listen', 'H1'), p('A lawyer asked.'), picture('r1', 'The road'), p('Question: Who?', 'Q'), p('Act', 'H1'), p('Say it again.')
  ], { pictures: { 'road.png': new Uint8Array([1, 2]) } }),
  word('Lost.docx', [p('Lost and found', 'Title'), p('A shepherd looked.'), p('He found it.')]),
  given('words.csv', 'Term,Meaning\npriest,A man who serves\n'),
  given('loose.jpg', 'x')
].map((g) => readGiven(g)))).flatMap((r) => r.files);
function make(files: SourceFile[], rules: ContentRules) {
  const built = buildContent(files, rules, names);
  const docs = contentDocs(built, options);
  return { built, docs, count: countContent(files, rules, built, docs, (r) => pathOfUrl(r?.url)) };
}

describe('the files given', () => {
  it('a file given again takes the place of the one before, in reading order', () => {
    const now = addGiven([given('Luke 10.docx', 'old'), given('Luke 2.docx', 'a')], [given('Luke 10.docx', 'newer'), given('b.mp3', 'b')]);
    expect(now.map((g) => g.path)).toEqual(['b.mp3', 'Luke 2.docx', 'Luke 10.docx']);
    expect(givenBytes(now)).toBe(7);
    expect(givenGroups(now).map((g) => [g.kind, g.files.length])).toEqual([['document', 2], ['recording', 1]]);
  });
  it('a file of the upload has an address of its own in the preview, and one on the web keeps its own', () => {
    expect(pathOfUrl(hereUrl('Luke 1/a b.png'))).toBe('Luke 1/a b.png');
    expect(hereUrl('https://a.org/x.png')).toBe('https://a.org/x.png');
    expect(pathOfUrl('https://a.org/x.png')).toBe('https://a.org/x.png');
    expect(pathOfUrl(undefined)).toBeUndefined();
  });
});

describe('the preview', () => {
  it('gives a part the same number in the file and in the app', async () => {
    const files = await upload();
    const { built, docs } = make(files, guessRules(files, names, 'eng'));
    const guide = built.guides[0]!;
    const parts = fileParts(files[0]!.parts, built, guide, 0);
    const step = stepParts(parts);
    expect(step.map((x) => x.block)).toEqual([undefined, 0, 1, 2]);
    const doc = docs.guides[0]!.doc;
    const text = 'steps' in doc ? (doc.steps[0] as { text: string }).text : '';
    expect([...blockOfSection(guide, 0, text).values()]).toEqual([0, 1, 2]);
    expect(parts.at(-1)).toMatchObject({ status: 'other_step' });
    expect(stepParts(fileParts(files[0]!.parts, built, guide, 9))).toEqual([]);
  });
  it('lists the looks of a file and shows one another way', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    const path = 'Luke 10.docx';
    const question = looksOf(files[0]!.parts, rules.documents[0]).find((l) => l.example.startsWith('Question:'))!;
    expect(question).toMatchObject({ count: 1, as: 'question' });
    expect(startOf('Question: Who?')).toBe('Question:');
    expect(startOf('Who: is it that asked and then went on?')).toBe('Who:');
    expect(startOf('No start here')).toBeNull();
    const changed = setLook(rules, path, { starts: 'Question:' }, 'text');
    expect(make(files, changed).built.guides[0]!.steps[0]!.blocks.at(-1)!.md).toBe('Question: Who?');
    expect(looksOf(files[0]!.parts, setLook(changed, path, { starts: 'Question:' }, null).documents[0]).some((l) => l.starts === 'Question:')).toBe(false);
  });
  it('changes where the steps start', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    expect(stepRuleOf(rules, 'Luke 10.docx')).toMatchObject({ at: 'heading' });
    expect(levelsIn(files[0]!.parts)).toEqual([1]);
    const one = setSteps(rules, 'Luke 10.docx', { at: 'none' });
    expect(make(files, one).built.guides[0]!.steps).toHaveLength(1);
    expect(stepRuleOf({ ...rules, documents: [] }, 'x.docx')).toEqual({ at: 'none' });
    expect(setSteps({ ...rules, documents: [] }, 'x.docx', { at: 'bold' }).documents).toEqual([{ files: 'x.docx', makes: 'guides', steps: { at: 'bold' }, paragraphs: [] }]);
  });
});

describe('what is not included', () => {
  it('asks once for a document\'s passage, and all its parts are in the app', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    const out = countGroups(make(files, rules).count, 'out');
    const group = out.find((g) => fixFor(g) === 'passage')!;
    expect(toPlace(group)).toEqual([{ id: 'Lost.docx', label: 'Lost.docx' }]);
    const placed = setPlace(rules, 'Lost.docx', { ref: 'LUK 15:1-10' });
    expect(make(files, placed).built.guides).toHaveLength(2);
    expect(countGroups(make(files, placed).count, 'out').some((g) => fixFor(g) === 'passage')).toBe(false);
    expect(setPlace(placed, 'Lost.docx', null).places).toEqual({});
  });
  it('puts a picture on a step, leaves it out, and brings it back', async () => {
    const files = await upload();
    const rules = guessRules(files, names, 'eng');
    const group = countGroups(make(files, rules).count, 'out').find((g) => fixFor(g) === 'place')!;
    expect(toPlace(group)).toEqual([{ id: 'loose.jpg', label: 'loose.jpg' }]);
    const on = setPlace(rules, 'loose.jpg', { guide: 'LUK 10:25-37', step: 2 });
    expect(make(files, on).count.kinds.picture.out).toBe(0);
    const left = leaveOut(rules, ['loose.jpg', 'loose.jpg']);
    expect(left.leaveOut).toEqual(['loose.jpg']);
    expect(make(files, left).count.by.left_out).toBe(1);
    expect(bringBack(left, ['loose.jpg']).leaveOut).toEqual([]);
    expect(setPlace(left, 'loose.jpg', { guide: 'LUK 10:25-37', step: 1 }).leaveOut).toEqual([]);
    const hidden = setPlace(rules, 'x', { as: 'leave_out' });
    expect(bringBack(hidden, ['x']).places).toEqual({});
  });
  it('a guide that the library refuses is not published, and its parts are not in the app', async () => {
    const files = await upload();
    const { docs } = make(files, guessRules(files, names, 'eng'));
    const bad = { ...docs, guides: docs.guides.map((g) => ({ ...g, doc: { ...g.doc, title: 7 } as unknown as typeof g.doc })) };
    expect(takenGuides(docs)).toMatchObject({ refused: [], docs: { guides: [{ ref: 'LUK 10:25-37' }] } });
    expect(takenGuides(bad).docs.guides).toEqual([]);
    expect(takenGuides(bad).refused).toHaveLength(1);
  });
  it('a color is wide enough to click however few parts it has', () => {
    const shares = barShares({ in: 2000, changed: 1, out: 1, left_out: 0 });
    expect(shares.map((s) => s.status)).toEqual(['in', 'changed', 'out']);
    expect(Math.min(...shares.map((s) => s.share))).toBeGreaterThan(0.04);
    expect(shares.reduce((n, s) => n + s.share, 0)).toBeCloseTo(1);
  });
});

it('a column holds one field, and a table with no rule gets one', async () => {
  const files = await upload();
  const table = files.find((f) => f.path === 'words.csv')!;
  const rules = guessRules(files, names, 'eng');
  expect(setColumn(rules, table, 'gloss', 'Term').tables[0]!.columns).toEqual({ gloss: 'Term' });
  expect(setColumn(rules, table, 'gloss', null).tables[0]!.columns).toEqual({ term: 'Term' });
  expect(setTable({ ...rules, tables: [] }, table, { makes: 'notes' }).tables).toEqual([{ files: 'words.csv', makes: 'notes', columns: {} }]);
});

it('the guide in front stays in front when a change adds one before it, and the nearest takes its place when it is gone', () => {
  const at = { tab: 'guides', guide: 0, ref: 'LUK 10:25-37', step: 0 } as const;
  expect(guideAt(at, [{ ref: 'LUK 1:1-4' }, { ref: 'LUK 10:25-37' }])).toBe(1);
  expect(guideAt({ ...at, guide: 3 }, [{ ref: 'LUK 1:1-4' }])).toBe(0);
  expect(guideAt(at, [])).toBe(0);
});

describe('a Bible', () => {
  const book = readUsfm('\\id LUK\n\\c 1\n\\s1 Start\n\\v 1 Many\\f + \\ft Or: some\\f* people\n\\q1 tried\n\\v 3 to tell\n\\v 3 it\n\\c 2\n\\p\n\\v 1 In those');
  it('shows a chapter in the lines of its file, a note in the line it stands in', () => {
    expect(chapterLines(book, 1).map((l) => [l.marker, ...l.pieces.map((x) => x.text)])).toEqual([['s1', 'Start'], ['p', 'Many', 'Or: some', 'people'], ['q1', 'tried'], ['q1', 'to tell'], ['q1', 'it']]);
    expect(chaptersIn(book)).toEqual([1, 2]);
  });
  it('lists what is surely wrong first', () => {
    expect(problemsOf(book).map((x) => x.code)).toEqual(['verse_twice', 'verse_missing']);
  });
  it('has a short name from the organization\'s, and keeps in the rules only what was said', () => {
    expect(shortName('Hope Bible Network')).toBe('HBN');
    expect(shortName('Hope')).toBe('HOPE');
    const rules = emptyRules('eng');
    expect(setBible(rules, { numbering: 'org' }).bible).toEqual({ numbering: 'org' });
    expect(setBible(setBible(rules, { short: 'HBN' }), { short: '' })).not.toHaveProperty('bible');
  });
  it('leaves out the file of a book that is there twice, not each of its verses', () => {
    const parts = [{ id: 'a.sfm#1:1', file: 'a.sfm' }, { id: 'a.sfm#1:2', file: 'a.sfm' }] as never;
    expect(idsToLeaveOut({ reason: 'same_book', parts })).toEqual(['a.sfm']);
    expect(idsToLeaveOut({ reason: 'outside_verse', parts })).toEqual(['a.sfm#1:1', 'a.sfm#1:2']);
  });
});

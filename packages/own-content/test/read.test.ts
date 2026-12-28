import { bookNames, emptyRules, namedByWords, readGiven, rulesFrom, unpack, type RowPart, type SourceFile, type TextPart } from '../src/index';
import { colorName } from '../src/readWord';
import { excel, given, p, picture, table, word, zip } from './files';

const texts = (f: SourceFile) => f.parts.filter((x): x is TextPart => x.kind === 'text');
const rows = (f: SourceFile) => f.parts.filter((x): x is RowPart => x.kind === 'row').map((r) => r.cells);
const read = async (g: Parameters<typeof readGiven>[0]) => (await readGiven(g)).files;

describe('a Word file', () => {
  it('is its paragraphs, headings, lists, tables and pictures, in order', async () => {
    const { files, media } = await readGiven(word('Luke 10.docx', [
      p('The good neighbor', 'Title'), p('Listen', 'H1'), p('A **hard** question.'), p('One', 'B'), p('First', undefined, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'),
      p('Second', undefined, '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="2"/></w:numPr>'), picture('r1', 'The road'), table([['Who', 'Did'], ['Priest', 'Walked past']]), p('Who was it?', 'Q'),
      p('In a green box', undefined, '<w:shd w:fill="C6EFCE"/>'), table([['A box of one cell']])
    ], { pictures: { 'image1.png': new Uint8Array([1, 2, 3]) }, header: 'Hope 2026' }));
    const [doc, image] = files as [SourceFile, SourceFile];
    expect(texts(doc).map((t) => [t.text, t.level ?? t.list ?? t.style ?? '', t.place ?? ''])).toEqual([
      ['The good neighbor', 1, ''], ['Listen', 1, ''], ['A **hard** question.', '', ''], ['One', 'bullet', ''], ['First', 'number', ''], ['Second', 'number', ''],
      ['**Who**: Did', 'bullet', 'table'], ['**Priest**: Walked past', 'bullet', 'table'], ['Who was it?', 'Question Box', ''], ['In a green box', 'box:green', ''], ['A box of one cell', 'box', ''], ['Hope 2026', '', 'page_edge']
    ]);
    expect(texts(doc).filter((t) => t.list === 'number').map((t) => t.n)).toEqual([1, 2]);
    expect(doc.parts.find((x) => x.kind === 'media')).toMatchObject({ file: 'Luke 10.docx › image1.png', label: 'The road' });
    expect(image).toMatchObject({ kind: 'picture', inside: 'Luke 10.docx', bytes: 3, hash: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect([...await media.get(image.path)!.read()]).toEqual([1, 2, 3]);
  });

  it('with headings that are only bigger words has headings by their size', async () => {
    const big = (t: string, size: number) => `<w:p><w:r><w:rPr><w:sz w:val="${size}"/></w:rPr><w:t>${t}</w:t></w:r></w:p>`;
    const [doc] = await read(word('a.docx', [big('Guide', 40), big('Step', 30), p('Words')])) as [SourceFile];
    expect(texts(doc).map((t) => t.level)).toEqual([1, 2, undefined]);
  });

  it('keeps a footnote after its paragraph and a link with its address', async () => {
    const [doc] = await read(word('a.docx', [
      '<w:p><w:r><w:t>He went up</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>', '<w:p><w:hyperlink r:id="web"><w:r><w:t>More</w:t></w:r></w:hyperlink></w:p>'
    ], { footnotes: `<w:footnote w:type="separator" w:id="0">${p('x')}</w:footnote><w:footnote w:id="2">${p('Jerusalem is higher.')}</w:footnote>` })) as [SourceFile];
    expect(texts(doc).map((t) => [t.text, t.place])).toEqual([['He went up', undefined], ['Jerusalem is higher.', 'footnote'], ['[More](https://example.org/more)', undefined]]);
  });

  it('names a box by its color', () => {
    expect(['FFFFFF', 'D9D9D9', 'FF0000', 'FFF2CC', 'DEEBF7', 'auto'].map(colorName)).toEqual([null, 'gray', 'red', 'orange', 'blue', null]);
  });
});

describe('a table', () => {
  it('is a sheet each, and a verse Excel took for a time of day is the verse', async () => {
    const files = await read(excel('n.xlsx', { Luke: [['Verse', 'Note'], ['time:3:16', 'A & B'], ['', ''], ['10:25', 'C']], Empty: [] }));
    expect(files[0]).toMatchObject({ path: 'n.xlsx › Luke', columns: ['Verse', 'Note'] });
    expect(rows(files[0]!)).toEqual([['3:16', 'A & B'], ['10:25', 'C']]);
  });

  it('is a CSV or TSV file with quotes', async () => {
    const [f] = await read(given('a.csv', '\ufeffRef,Text\r\n"Luke 1:1","He said, ""Go"".\nThen"\r\n')) as [SourceFile];
    expect([f.columns, rows(f)]).toEqual([['Ref', 'Text'], [['Luke 1:1', 'He said, "Go".\nThen']]]);
    const [t] = await read(given('a.tsv', 'Ref\tText\n1:1\tx\n')) as [SourceFile];
    expect(rows(t)).toEqual([['1:1', 'x']]);
  });

  it('is the records of a JSON answer, one inside another by both names', async () => {
    const [f] = await read(given('a.json', JSON.stringify({ total: 1, articles: [{ id: 7, title: 'Luke 1', body: { html: '<p>x</p>' }, tags: ['a', 'b'], sections: [{ title: 'One', text: 'A < B' }] }] }))) as [SourceFile];
    expect(f.columns).toEqual(['id', 'title', 'body.html', 'tags', 'sections']);
    expect(rows(f)[0]).toEqual(['7', 'Luke 1', '<p>x</p>', 'a, b', '<h2>One</h2>\n<p>A &lt; B</p>']);
    expect(await read(given('b.json', '"words"'))).toMatchObject([{ problem: 'empty' }]);
  });
});

describe('words in a file', () => {
  it('is Markdown, HTML or plain text', async () => {
    const [md] = await read(given('a.md', '# Title\n\nSome **bold** words\non two lines.\n\n- one\n- two\n\n![A map](map.png)\n')) as [SourceFile];
    expect(texts(md).map((t) => [t.text, t.level ?? t.list])).toEqual([['Title', 1], [expect.stringMatching(/^Some \*\*bold\*\* words\son two lines\.$/), undefined], ['one', 'bullet'], ['two', 'bullet']]);
    expect(md.parts.at(-1)).toMatchObject({ kind: 'media', file: 'map.png', label: 'A map' });
    const [html] = await read(given('a.html', '<html><head><style>p{}</style><script>x()</script></head><body><h1>T &amp; U</h1><p>One <b>two</b></p><ol><li>a</li></ol><img src="p.jpg" alt="P"></body></html>')) as [SourceFile];
    expect(texts(html).map((t) => t.text)).toEqual(['T & U', 'One **two**', 'a']);
    expect(html.parts.at(-1)).toMatchObject({ file: 'p.jpg', label: 'P' });
  });
});

describe('what cannot be read', () => {
  it('is a file with the reason, never an error', async () => {
    const all = await Promise.all([given('a.pdf', 'x'), given('a.doc', 'x'), given('a.xyz', 'x'), given('a.docx', 'not a zip'), given('a.md', ''), { path: 'b.mp4', bytes: 60e6, read: async () => new Uint8Array() }].map(read));
    expect(all.flat().map((f) => f.problem)).toEqual(['pdf', 'old_office', 'unknown_type', 'broken', 'empty', 'too_big']);
  });

  it('of a zip archive is opened, and what a computer adds by itself is passed over', async () => {
    const files = await unpack([given('Hope.zip', zip({ 'Luke/a.md': '# A', '__MACOSX/a.md': 'x', 'Luke/.DS_Store': 'x' })), given('broken.zip', 'x'), given('~$a.docx', 'x')]);
    expect(files.map((f) => f.path)).toEqual(['Hope/Luke/a.md', 'broken.zip']);
    expect(new TextDecoder().decode(await files[0]!.read())).toBe('# A');
  });
  it('a request\'s archive gives the paths the organization gave, whatever a browser added to its name', async () => {
    const files = await unpack(['content-1a2b3c4d.zip', 'content-1a2b3c4d-2 (1).zip'].map((name) => given(name, zip({ 'Luke/a.md': '# A' }))));
    expect(files.map((f) => f.path)).toEqual(['Luke/a.md', 'Luke/a.md']);
  });
  it('rules given as a file are rules; any other JSON is content', async () => {
    const rules = { ...emptyRules('spa'), leaveOut: ['old.pdf'] };
    expect(await rulesFrom(given('rules.json', JSON.stringify(rules)))).toEqual(rules);
    expect(await rulesFrom(given('rules.json', JSON.stringify({ ...rules, more: 1 })))).toBeNull();
    expect(await rulesFrom(given('words.json', '[{"term":"priest"}]'))).toBeNull();
    expect(await rulesFrom(given('rules.txt', JSON.stringify(rules)))).toBeNull();
  });
});

it('a part keeps its name when a paragraph is added above it', () => {
  const t = (text: string): TextPart => ({ kind: 'text', id: '', text });
  const was = namedByWords('a', [t('one'), t('same'), t('same')]).map((x) => x.id);
  const now = namedByWords('a', [t('new'), t('one'), t('same'), t('same')]).map((x) => x.id);
  expect(now.slice(1)).toEqual(was);
  expect(new Set(was).size).toBe(3);
});

describe('the passage a text names', () => {
  const names = bookNames([{ book: 'LUK', name: 'Lucas' }, { book: '1CO', name: '1 Coríntios' }]);
  it.each([
    ['Luke 10:25-37', 'LUK 10:25-37'], ['LUK_10_25-37', 'LUK 10:25-37'], ['Lucas 10.25–37', 'LUK 10:25-37'], ['1 Coríntios 13:4', '1CO 13:4'], ['1cor 13:4-5', '1CO 13:4-5'], ['Genesis 1:1-2:3', 'GEN 1:1-2:3'],
    ['The good neighbor (Lk 10:25-37)', 'LUK 10:25-37'], ['Luke 15', 'LUK 15:1-32'], ['Luk ١٥:١', 'LUK 15:1']
  ])('%s', (text, ref) => { expect(names.find(text)?.ref).toBe(ref); });
  it.each(['Step 2: Background', 'image1', 'Luke 99', 'Luke 10:250', '2026-12-28', ''])('is none in "%s"', (text) => { expect(names.find(text)).toBeNull(); });
  it('is a book alone in a file name', () => {
    expect([names.book('en_tn_42-LUK.tsv'), names.book('notes Lucas'), names.book('act on it'), names.name('LUK')]).toEqual(['LUK', 'LUK', null, 'Lucas']);
  });
});

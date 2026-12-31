import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bookNames, buildContent, contentDocs, countContent, guessRules, readGiven, type OpenPdf, type SourceFile } from '../src/index';
import { given } from './files';
import { openPdf, pdf, type Drawn, type Page } from './pdfFiles';

const read = async (data: Uint8Array | Page[], open: OpenPdf | undefined = openPdf()) =>
  readGiven(given('Luke 10.pdf', Array.isArray(data) ? pdf(data) : data), open ? { openPdf: open } : {});
/** A part in one line: "h1 The good neighbor", "3. Tell it", "table …", "picture 2". */
const say = (f: SourceFile) => f.parts.map((p) => (p.kind === 'media' ? `picture ${p.file.split(' › ')[1]}` : p.kind === 'text'
  ? [p.level ? `h${p.level}` : '', p.bold ? 'bold' : '', p.list === 'number' ? `${p.n}.` : p.list ? '-' : '', p.place ?? '', p.text].filter(Boolean).join(' ') : ''));
const lines = (x: number, y: number, ...texts: string[]): Drawn[] => texts.map((text, i) => ({ x, y: y - i * 14, text }));
const LONG = 'A priest was going down that road, and when he saw the man he passed by on the other side.';

const guide: Page[] = [{ draw: [
  { x: 50, y: 770, size: 9, text: 'Hope Bible Network' },
  { x: 50, y: 700, size: 24, text: 'The good neighbor (Luke 10:25-37)' },
  { x: 50, y: 660, size: 16, text: 'Hear and heart' },
  { x: 50, y: 630, text: 'Listen to the story' }, { x: 146, y: 630, bold: true, text: 'three times' }, { x: 206, y: 630, text: 'and talk about it with your team, all of you.' },
  { x: 60, y: 600, text: '• What did you like?' }, { x: 60, y: 582, text: '• What did you not understand?' },
  { x: 50, y: 440, w: 200, h: 120, color: 'ff0000' },
  { x: 60, y: 400, text: '1. Read it aloud.' }, { x: 60, y: 382, text: '2. Close your eyes.' }
] }, { draw: [
  { x: 50, y: 770, size: 9, text: 'Hope Bible Network' },
  { x: 50, y: 700, size: 16, text: 'Key words' },
  { x: 50, y: 670, text: 'priest' }, { x: 200, y: 670, text: 'A man who serves in the temple' },
  { x: 50, y: 652, text: 'Levite' }, { x: 200, y: 652, text: 'A man of the family of Levi, who helped' }, { x: 200, y: 638, text: 'the priests in the temple' },
  { x: 50, y: 620, text: 'oil' }, { x: 200, y: 620, text: 'What they put on a wound' },
  ...lines(50, 560, LONG, `${LONG} The`), ...lines(50, 60, '1')
] }, { draw: [
  { x: 50, y: 770, size: 9, text: 'Hope Bible Network' }, ...lines(50, 700, LONG)
] }];

describe('a PDF', () => {
  it('is read as the document it was made from: headings, bold words, lists, a table, pictures where they stand', async () => {
    const { files, media } = await read(guide);
    expect(say(files[0]!)).toEqual([
      'h1 The good neighbor (Luke 10:25-37)', 'h2 Hear and heart', 'Listen to the story **three times** and talk about it with your team, all of you.',
      '- What did you like?', '- What did you not understand?', 'picture image1.png', '1. Read it aloud.', '2. Close your eyes.',
      'h2 Key words', '- table **priest**: A man who serves in the temple', '- table **Levite**: A man of the family of Levi, who helped the priests in the temple',
      '- table **oil**: What they put on a wound', `${LONG} ${LONG} The ${LONG}`, 'page_edge Hope Bible Network', 'page_edge 1'
    ]);
    expect(files[1]).toMatchObject({ path: 'Luke 10.pdf › image1.png', kind: 'picture', inside: 'Luke 10.pdf' });
    expect([...(await media.get('Luke 10.pdf › image1.png')!.read())]).toEqual([255, 0, 0]);
  });

  it('becomes a study guide, and all of it is counted', async () => {
    const { files } = await read(guide);
    const rules = guessRules(files, bookNames([]), 'eng');
    const built = buildContent(files, rules, bookNames([]));
    expect(built.guides.map((g) => [g.title, g.steps.map((s) => s.title)])).toEqual([['The good neighbor (Luke 10:25-37)', ['Hear and heart', 'Key words']]]);
    const docs = contentDocs(built, { language: 'eng', source: 'Hope', pattern: 'x', versification: '0'.repeat(64), media: (path) => ({ url: `https://here/${encodeURIComponent(path)}` }) });
    const { by } = countContent(files, rules, built, docs, (r) => (r?.url ? decodeURIComponent(r.url.split('/').pop()!) : undefined));
    expect(by).toMatchObject({ out: 0, left_out: 2 });
  });

  it('is read by the tags its program wrote down, right to left too', async () => {
    const { files } = await read(new Uint8Array(fs.readFileSync(new URL('./fixtures/arabic-tagged.pdf', import.meta.url))));
    expect(say(files[0]!)).toEqual(['h1 تقرير الترجمة', 'أنهى الفريق ترجمة إنجيل **مرقس** هذا العام.', 'راجع القراء في القرية كل فصل مرتين.', '- بدأ العمل في الربيع.', '- انتهت المراجعة في الخريف.']);
  });

  it('keeps a page that is turned on its side, words set at an angle, and a picture it can not make a file of', async () => {
    // Shown a quarter turn to the right, so its lines run up the paper.
    const turned = await read([{ rotate: 90, draw: [{ x: 100, y: 50, turned: true, text: 'The words of a wide page.' }] }]);
    expect(say(turned.files[0]!)).toEqual(['The words of a wide page.']);
    const { files } = await read([{ draw: [...lines(50, 700, LONG), { x: 300, y: 300, turned: true, text: 'DRAFT' }, { x: 50, y: 400, w: 100, h: 100, color: '00ff00' }] }],
      async (b) => ({ ...(await openPdf()(b)), toFile: async () => null }));
    expect(say(files[0]!)).toEqual([LONG, 'page_edge DRAFT']);
    expect(files[1]).toMatchObject({ path: 'Luke 10.pdf › page 1', kind: 'picture', problem: 'pdf_pictures' });
  });

  it('that is a scan is refused; one with the words laid under it gives the words alone', async () => {
    const scan: Drawn = { x: 0, y: 0, w: 600, h: 800, color: 'eeeeee' };
    expect((await read([{ draw: [scan] }, { draw: [scan] }])).files).toMatchObject([{ problem: 'pdf_scanned', parts: [] }]);
    const under = await read([{ draw: [scan, { x: 50, y: 700, text: LONG, unseen: true }] }]);
    expect([under.files.length, say(under.files[0]!)]).toEqual([1, [LONG]]);
    // A page of a picture between pages of words is that picture.
    expect(say((await read([{ draw: [...lines(50, 700, LONG), { x: 50, y: 400, w: 120, h: 90, photo: true }] }, { draw: [scan] }])).files[0]!)).toEqual([LONG, 'picture image1.png', 'picture image2.png']);
  });

  it('says why it is not read: no words, a password, not a PDF, too slow, no reader', async () => {
    const problem = async (...a: Parameters<typeof read>) => (await read(...a)).files[0]!.problem;
    expect(await problem([{ draw: [] }])).toBe('empty');
    expect(await problem(new Uint8Array(fs.readFileSync(new URL('./fixtures/locked.pdf', import.meta.url))))).toBe('pdf_locked');
    expect(await problem(new Uint8Array([1, 2, 3]))).toBe('broken');
    expect(await problem(guide, openPdf(2))).toBe('pdf_slow');
    expect((await readGiven(given('a.pdf', pdf(guide)))).files[0]!.problem).toBe('pdf_reader');
    // Too slow while it draws: the words are kept, and the pages whose pictures are missing are named.
    const late = (await read(guide, openPdf(5))).files;
    expect(late[0]!.parts.length).toBeGreaterThan(10);
    expect(late.slice(1).map((f) => `${f.path} ${f.problem ?? ''}`)).toEqual(['Luke 10.pdf › image1.png ', 'Luke 10.pdf › page 2 pdf_pictures', 'Luke 10.pdf › page 3 pdf_pictures']);
  });
});

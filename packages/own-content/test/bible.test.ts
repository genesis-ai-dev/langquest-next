import type { SourceBookDoc } from '@langquest-next/core';
import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  bibleDoc, bibleNumbering, buildContent, bookNames, contentDocs, countContent, emptyRules, lastVersesOfDoc, looksLikeUsfm, NUMBERINGS, readGiven, readUsfm, rulesError, settleParatext,
  type ContentRules, type LastVerses, type Numbering, type SourceFile
} from '../src/index';
import { usxToUsfm } from '../src/usfm/usx';
import { given } from './files';

const verses = (usfm: string) => Object.fromEntries(readUsfm(usfm).chapters.flatMap((c) => (c.verses ?? []).map(([a, b, t]) => [`${c.chapter}:${a}${b > a ? `-${b}` : ''}`, t])));
const codes = (usfm: string) => readUsfm(usfm).problems.map((p) => `${p.code} ${p.chapter}:${p.verse}`);
const kinds = (usfm: string) => readUsfm(usfm).pieces.map((p) => `${p.kind} ${p.chapter}:${p.verse} ${p.text}`);

describe('the verses of a USFM file', () => {
  it('reads a plain book, with its names', () => {
    const b = readUsfm('\\id LUK Hope\r\n\\h Luke\r\n\\toc1 The Good News by Luke\r\n\\toc2 Luke\r\n\\toc3 Lk\r\n\\mt2 The Good News\r\n\\mt1 Luke\r\n\\c 1\r\n\\p\r\n\\v 1 Many people\r\n\\q1 have tried\r\n\\v 2 to tell.');
    expect(b).toMatchObject({ code: 'LUK', names: { h: 'Luke', toc1: 'The Good News by Luke', toc3: 'Lk', mt: 'Luke' }, problems: [] });
    expect(b.chapters).toEqual([{ chapter: 1, verses: [[1, 1, 'Many people have tried'], [2, 2, 'to tell.']] }]);
  });
  it('a verse right after a heading, a section number or a list\'s opening line, with no paragraph, is a verse', () => {
    expect(verses('\\id GEN\n\\c 1\n\\s1 The start\n\\v 1 In the beginning\n\\s5\n\\v 2 The earth')).toEqual({ '1:1': 'In the beginning', '1:2': 'The earth' });
    expect(verses('\\id NEH\n\\c 7\n\\v 43 \n\\lh The Levites:\n\\li1 of Jeshua: 74')).toEqual({ '7:43': 'The Levites: of Jeshua: 74' });
  });
  it('the cells of a table are words of the verse, the numbers at the right too', () => {
    expect(verses('\\id EZR\n\\c 2\n\\tr \\th1 Family \\thr2 People\n\\tr \\tc1 \\v 3 Parosh \\tcr2 2,172\n\\tr \\tc1 \\v 4 Shephatiah \\tcr2 372')).toEqual({ '2:3': 'Parosh 2,172', '2:4': 'Shephatiah 372' });
  });
  it('a letter\'s name between verses of Psalm 119 is a heading; a last line and a title with a verse number are Scripture', () => {
    expect(verses('\\id PSA\n\\c 119\n\\d ALEPH\n\\q1\n\\v 8 Do not leave me.\n\\d BETH\n\\q1\n\\v 9 How can')).toEqual({ '119:8': 'Do not leave me.', '119:9': 'How can' });
    expect(verses('\\id HAB\n\\c 3\n\\q1\n\\v 19 He is my strength.\n\\d For the choir director')).toEqual({ '3:19': 'He is my strength. For the choir director' });
    expect(verses('\\id HAB\n\\c 3\n\\q1\n\\v 19 He is my strength.\n\\d For the choir director\n\\p\n\\v 20 ')).toEqual({ '3:19': 'He is my strength. For the choir director' });
    expect(verses('\\id PSA\n\\c 3\n\\d\n\\v 1 A psalm of David.\n\\q1\n\\v 2 Lord')).toEqual({ '3:1': 'A psalm of David.', '3:2': 'Lord' });
  });
  it('joined verses are one row, a verse in parts is one verse, in any script and direction', () => {
    expect(verses('\\id LUK\n\\c 3\n\\p\n\\v 23-38 Jesus was thirty\n\\c 4\n\\p\n\\v 1a One\n\\s Between\n\\p\n\\v 1b two')).toEqual({ '3:23-38': 'Jesus was thirty', '4:1': 'One two' });
    expect(verses('\\id LUK\n\\c ٣\n\\p\n\\v ٢٣\u200f-\u200f٢٤ كان')).toEqual({ '3:23-24': 'كان' });
    expect(verses('\\id LUK\n\\c १\n\\p\n\\v २ बहुत')).toEqual({ '1:2': 'बहुत' });
  });
  it('word lists, sources and signs for a program are not read as text', () => {
    expect(verses('\\id TIT\n\\c 1\n\\p\n\\v 1 \\zaln-s |x-strong="G39720"\\*\\w Paul|lemma="Paul" strong="G3972"\\w*\\zaln-e\\*, \\nd a \\+w servant|x="y"\\+w*\\nd* \\vp 1b\\vp*of God//here')).toEqual({ '1:1': 'Paul, a servant of God here' });
  });
  it('notes, references and captions stand beside the verse, and a note left open ends at the next verse', () => {
    const usfm = '\\id MRK\n\\c 1\n\\p\n\\v 1 The good news\\f + \\fr 1:1 \\ft Some have less.\\f* of Jesus\\x - \\xo 1:1 \\xt Mt 1:1\\x*. \\fig A river|src="a.jpg"\\fig*\n\\v 2 As it\\f + \\ft open is written\n\\v 3 A voice';
    expect(verses(usfm)).toEqual({ '1:1': 'The good news of Jesus.', '1:2': 'As it', '1:3': 'A voice' });
    expect(kinds(usfm)).toEqual(expect.arrayContaining(['footnote 1:1 1:1 Some have less.', 'reference 1:1 1:1 Mt 1:1', 'caption 1:1 A river', 'footnote 1:2 open is written']));
    expect(codes(usfm)).toEqual(['marker_not_closed 1:2']);
  });
  it('a note opened as an endnote and closed as a footnote ends there', () => {
    expect(verses('\\id REV\n\\c 2\n\\p\n\\v 7 \\wj Who has \\wj*\\fe + \\fr 2:7 \\ft Or an ear.\\f*\\wj ears, listen.\\wj*\n\\v 8 And')).toEqual({ '2:7': 'Who has ears, listen.', '2:8': 'And' });
  });
  it('the space that ends a marker is not the text\'s, and a tilde is a no-break space', () => {
    expect(verses('\\id MAT\n\\c 20\n\\p\n\\v 3 “\\wj Nine\\wj* (\\+nd Lord\\+nd*) l\'\\add abîme\\add*, 5~000 a\\ts\\* b')).toEqual({ '20:3': '“Nine (Lord) l\'abîme, 5\u00a0000 a b' });
  });
  it('an introduction, a sidebar and words in no verse are not verses', () => {
    const usfm = '\\id MRK\n\\ip Mark wrote this.\n\\c 1\n\\p Loose words\n\\v 1 The start\n\\esb\n\\ms A river\n\\p It is long.\n\\esbe\n\\p\n\\v 2 As it is';
    expect(verses(usfm)).toEqual({ '1:1': 'The start', '1:2': 'As it is' });
    expect(kinds(usfm)).toEqual(expect.arrayContaining(['introduction 0:0 Mark wrote this.', 'loose 1:0 Loose words', 'introduction 1:1 It is long.']));
    expect(codes(usfm)).toEqual(['text_outside_verse 1:0']);
  });
  it('no word of a file is lost: each one is in a verse or beside one', () => {
    const word = fc.stringMatching(/^[a-zäöñ]{3,8}$/);
    const line = fc.tuple(fc.constantFrom('\\p', '\\q1', '\\s1', '\\m', '\\li2', '\\ip', '\\d', '\\tr \\tc1', '\\v 1', '\\v 2-3', '\\v 4a', '\\c 2', '\\r', '\\qa', '\\ms2', '\\b', '\\cl', '\\lh'), word, fc.constantFrom('', '\\f + \\ft ', '\\wj ', '\\add ', '\\x - \\xt ', '\\qs '), word);
    fc.assert(fc.property(fc.array(line, { maxLength: 25 }), (lines) => {
      const usfm = `\\id LUK\n\\c 1\n${lines.map(([m, a, c, b]) => `${m} ${a} ${c}${b}${c ? `\\${/[a-z]+/.exec(c)![0]}*` : ''}`).join('\n')}`;
      const got = readUsfm(usfm).pieces.map((p) => p.text).join(' ').split(/\s+/);
      for (const [, a, , b] of lines) for (const w of [a, b]) expect(got).toContain(w);
      // What the app shows is the verse pieces, no more and no less.
      const shown = readUsfm(usfm).chapters.flatMap((c) => c.verses!.map((v) => v[2])).join(' ').split(/\s+/).filter(Boolean).sort();
      expect(shown).toEqual(readUsfm(usfm).pieces.filter((p) => p.kind === 'verse').flatMap((p) => p.text.split(/\s+/)).filter(Boolean).sort());
    }), { numRuns: 300 });
  });
});

describe('a book in USX', () => {
  const usx = (body: string) => `<?xml version="1.0" encoding="utf-8"?>\n<usx version="3.0">\n  <book code="LUK" style="id">- Hope</book>\n${body}\n</usx>`;
  it('reads as its USFM does: verses, notes, tables, figures, and what stands beside them', () => {
    const b = readUsfm(usxToUsfm(usx(`  <para style="h">Luke</para>
  <para style="mt1">Luke</para>
  <chapter number="1" style="c" sid="LUK 1"/>
  <para style="s1">The start</para>
  <para style="p">
    <verse number="1" style="v" sid="LUK 1:1"/>“<char style="wj">Many</char> people<note caller="+" style="f"><char style="fr">1:1</char><char style="ft">Or: <char style="it">some</char> people</char></note> (the <char style="nd">Lord</char>)<verse eid="LUK 1:1"/>
    <verse number="2-3" style="v" sid="LUK 1:2-3"/>have <char style="add">all <char style="nd">tried</char></char>.<optbreak/><figure style="fig" file="a.jpg" ref="1:2">A road</figure>
  </para>
  <para style="q1" vid="LUK 1:2-3">to tell<verse eid="LUK 1:2-3"/></para>
  <chapter eid="LUK 1"/>
  <chapter number="2" style="c" sid="LUK 2"/>
  <table><row style="tr"><cell style="tc1"><verse number="1" style="v"/>Parosh</cell><cell style="tcr2">2,172</cell></row></table>`)));
    expect(b).toMatchObject({ code: 'LUK', names: { h: 'Luke', mt: 'Luke' }, problems: [] });
    expect(b.chapters).toEqual([{ chapter: 1, verses: [[1, 1, '“Many people (the Lord)'], [2, 3, 'have all tried. to tell']] }, { chapter: 2, verses: [[1, 1, 'Parosh 2,172']] }]);
    expect(b.pieces.filter((p) => p.kind !== 'verse').map((p) => `${p.kind} ${p.text}`)).toEqual(['heading Luke', 'heading The start', 'footnote 1:1 Or: some people', 'caption A road']);
  });
  it('is known by its root, also under another ending, and one with no book is empty', async () => {
    const book = usx('<chapter number="1" style="c"/><para style="p"><verse number="1" style="v"/>Many people</para>');
    for (const path of ['042LUK.usx', 'luke.xml']) {
      const [f] = (await readGiven(given(path, book))).files;
      expect(f).toMatchObject({ kind: 'bible', bible: { code: 'LUK', chapters: [{ chapter: 1, verses: [[1, 1, 'Many people']] }] } });
    }
    expect((await readGiven(given('mark.usx', '<usx/>'))).files[0]).toMatchObject({ problem: 'empty' });
  });
});

describe('what a check of the file finds', () => {
  const at = (body: string) => codes(`\\id LUK\n${body}`);
  it('chapters and verses twice, missing, out of order, or with no number', () => {
    expect(at('\\c 1\n\\p\n\\v 1 a\n\\v 1 b\n\\v 4 c\n\\v 2 d\n\\c 3\n\\p\n\\v 1 e\n\\c 3\n\\p\n\\v 1 f\n\\c 2\n\\p\n\\v 1 g')).toEqual([
      'verse_twice 1:1', 'verse_missing 1:2', 'verse_order 1:2', 'verse_missing 1:3', 'chapter_missing 2:0', 'chapter_order 2:0', 'chapter_twice 3:0'
    ]);
    expect(at('\\c x\n\\p\n\\v 1 a\n\\v b')).toEqual(['chapter_number 0:0', 'text_outside_verse 0:0', 'verse_before_chapter 1:1', 'verse_number 1:1']);
  });
  it('a verse in parts is not twice, and a verse with only a note that says why is as meant', () => {
    expect(at('\\c 1\n\\p\n\\v 1a a\n\\v 1b b\n\\v 2 \\f + \\ft Some copies have more.\\f*\n\\v 3\n\\v 4 d')).toEqual(['verse_empty 1:3']);
  });
  it('a chapter nobody has written in is one thing to look at, a file with no text none', () => {
    expect(at('\\c 1\n\\p\n\\v 1 a\n\\c 2\n\\p\n\\v 1\n\\v 2\n\\v 3')).toEqual(['chapter_empty 2:0']);
    expect(at('\\c 1\n\\p\n\\v 1\n\\v 2')).toEqual([]);
  });
  it('markers with no end or no start, unknown ones, and lost letters', () => {
    expect(at('\\c 1\n\\p\n\\v 1 \\wj a\n\\p\n\\v 2 b\\nd*\n\\v 3 \\qqq c \\zmine d\\zmine*\n\\v 4 caf\ufffd')).toEqual(['marker_not_closed 1:1', 'marker_not_opened 1:2', 'marker_unknown 1:3', 'letters_lost 1:4']);
  });
});

const settings = '<?xml version="1.0"?><ScriptureText><Name>HBN</Name><FullName>Hope &amp; Life Bible</FullName><LanguageIsoCode>swh:::</LanguageIsoCode><Versification>3</Versification><Copyright>&lt;p&gt;© 2026 Hope&amp;nbsp;Network&lt;/p&gt;</Copyright></ScriptureText>';
const upload = async () => {
  const files: SourceFile[] = [];
  for (const g of [
    given('hbn/43LUKHBN.SFM', '\\id LUK\n\\h Lk\n\\c 1\n\\s Luke starts\n\\p\n\\v 1 Many people\\f + \\ft Or: some\\f* have tried\n\\v 2 to tell.'),
    given('hbn/42MRKHBN.usfm', '\\id MRK\n\\h Mark\n\\c 1\n\\p Loose\n\\v 1 The good news'),
    given('hbn/02EXO.txt', '\\id EXO\n\\c 1\n\\p\n\\v 1'), given('hbn/A0FRT.SFM', '\\id FRT\n\\ip Welcome'), given('hbn/again.p.sfm', '\\id LUK\n\\c 1\n\\p\n\\v 1 Once more'),
    given('hbn/Settings.xml', settings), given('hbn/BookNames.xml', '<BookNames><book code="LUK" abbr="Lk" short="Luka" long="Injili ya Luka"/></BookNames>'), given('hbn/Notes_Ann.xml', '<CommentList/>'),
    given('other.xml', '<a/>')
  ]) files.push(...(await readGiven(g)).files);
  return settleParatext(files);
};

describe('a Paratext project', () => {
  it('names its books, its language and its numbering, and what Paratext keeps for itself is no content', async () => {
    const files = await upload();
    expect(files.find((f) => f.project)?.project).toEqual({ short: 'HBN', name: 'Hope & Life Bible', language: 'swh', numbering: 'vul', copyright: '© 2026 Hope Network' });
    expect(files.filter((f) => f.helper).map((f) => f.path)).toEqual(['hbn/Settings.xml', 'hbn/BookNames.xml', 'hbn/Notes_Ann.xml']);
    expect(files.filter((f) => f.problem).map((f) => [f.path, f.problem])).toEqual([['other.xml', 'unknown_type']]);
  });
  it('makes a Bible, counts all of it, and publishes it', async () => {
    const files = await upload();
    const names = bookNames(), rules: ContentRules = emptyRules('swh');
    const built = buildContent(files, rules, names);
    expect(built.bible.map((b) => [b.book, b.name, b.file])).toEqual([['MRK', 'Mark', 'hbn/42MRKHBN.usfm'], ['LUK', 'Luka', 'hbn/43LUKHBN.SFM']]);
    const docs = contentDocs(built, { language: 'swh', source: 'Hope', pattern: 'own-test', versification: 'v1', media: () => undefined });
    expect(docs.bible[1]!.doc).toMatchObject({ format: 'sourceBook@1', book: 'LUK', chapters: [{ chapter: 1, verses: [[1, 1, 'Many people have tried'], [2, 2, 'to tell.']] }] });
    const count = countContent(files, rules, built, docs, () => undefined);
    expect(count.kinds.verse).toMatchObject({ in: 3, out: 2 });
    expect(count.parts.filter((p) => p.status === 'out').map((p) => p.reason).sort()).toEqual(['outside_verse', 'same_book', 'unknown_type'].sort());
    expect(count.parts.filter((p) => p.reason === 'verses_only').map((p) => p.kind).sort()).toEqual(['bible_heading', 'bible_note', 'file']);
    expect(count.parts.filter((p) => p.reason === 'helper')).toHaveLength(3);
    // A verse the documents do not have is never counted as shown.
    expect(countContent(files, rules, built, { ...docs, bible: [] }, () => undefined).kinds.verse.in).toBe(0);
    const left = buildContent(files, { ...rules, leaveOut: ['hbn/43LUKHBN.SFM'] }, names);
    expect(left.bible.find((b) => b.book === 'LUK')!.file).toBe('hbn/again.p.sfm');
    const doc = bibleDoc({ title: 'Hope Bible', short: 'HBN', copyright: '© 2026', language: 'swh', versification: 'v1' }, [{ book: 'LUK', name: 'Luka', doc: 'b' }],
      { format: 'source@1', versification: 'v1', books: [{ book: 'LUK', name: 'Old', doc: 'x' }, { book: 'GEN', name: 'Mwanzo', doc: 'g' }], deps: [] } as never);
    expect(doc).toMatchObject({ abbreviation: 'HBN', copyright: { text: '© 2026' }, books: [{ book: 'GEN', doc: 'g' }, { book: 'LUK', doc: 'b' }] });
  });
  it('a file is known by its first line, and the rules keep what an admin said', () => {
    expect(looksLikeUsfm('\ufeff\\id GEN - Hope')).toBe(true);
    expect(looksLikeUsfm('\\idea')).toBe(false);
    expect(rulesError({ ...emptyRules('swh'), bible: { numbering: 'vul', short: 'HBN', copyright: '© 2026' } })).toBeNull();
    expect(rulesError({ ...emptyRules('swh'), bible: { numbering: 'kjv' } })).toContain('bible');
  });
});

describe('how the verses are numbered', () => {
  const systems = Object.fromEntries(NUMBERINGS.map((n) => [n, lastVersesOfDoc(JSON.parse(readFileSync(`library/versifications/${n}.json`, 'utf8')))])) as Record<Numbering, LastVerses>;
  const like = (n: Numbering, books: string[]): SourceBookDoc[] => books.map((book) => ({ format: 'sourceBook@1', book, deps: [], chapters: systems[n]![book]!.map((last, i) => ({ chapter: i + 1, verses: Array.from({ length: last }, (_x, v) => [v + 1, v + 1, 'a'] as [number, number, string]) })) }));
  it('is seen in the text, and is what the project says when the text fits it', () => {
    expect(bibleNumbering(like('org', ['PSA', 'JOL']), systems)).toBe('org');
    expect(bibleNumbering(like('eng', ['PSA', 'JOL']), systems)).toBe('eng');
    expect(bibleNumbering(like('eng', ['PHM']), systems, 'org')).toBe('org');
    expect(bibleNumbering(like('org', ['PSA', 'JOL']), systems, 'eng')).toBe('org');
    expect(bibleNumbering([], systems)).toBeNull();
    expect(bibleNumbering(like('eng', ['PHM']), {} as never)).toBeNull();
  });
});

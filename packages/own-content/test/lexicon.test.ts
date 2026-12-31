import { describe, expect, it } from 'vitest';
import { bookNames, buildContent, contentDocs, countContent, guessRules, readGiven, type SourceFile } from '../src/index';
import { given } from './files';

const form = (lang: string, w: string) => `<form lang="${lang}"><text>${w}</text></form>`;
/** As FLEx 9 writes it. */
const LIFT = `<?xml version="1.0" encoding="UTF-8" ?>
<lift producer="SIL.FLEx 9.1.19" version="0.13"><header><fields><field tag="tone">${form('en', 'The tone')}</field></fields></header>
<entry id="trang_g1" guid="g1"><lexical-unit>${form('pmy-fonipa', 'traŋ')}${form('pmy', 'trang-')}</lexical-unit><citation>${form('pmy', 'trang')}</citation>
  <variant>${form('pmy', 'terang')}</variant><pronunciation><media href="audio\\trang.mp3"></media></pronunciation>
  <sense id="s1"><grammatical-info value="Noun"/><gloss lang="en"><text>light</text></gloss><gloss lang="id"><text>cahaya</text></gloss>
    <definition>${form('en', 'what makes things &amp; people visible')}</definition><example>${form('pmy', 'Trang su datang')}<translation>${form('en', 'The light came')}</translation></example>
    <illustration href="pictures\\sun.jpg"/><trait name="semantic-domain-ddp4" value="8.3.3 Light"/></sense>
  <sense id="s2"><gloss lang="en"><text>bright</text></gloss></sense></entry>
<entry id="sinar_g2" guid="g2"><lexical-unit>${form('pmy', 'sinar')}</lexical-unit><sense id="s3"><gloss lang="en"><text>Light</text></gloss></sense></entry>
<entry id="gone_g3" guid="g3" dateDeleted="2026-01-01T00:00:00Z"><lexical-unit>${form('pmy', 'gone')}</lexical-unit></entry>
<entry id="glap_g4" guid="g4"><lexical-unit>${form('pmy', 'glap')}</lexical-unit></entry></lift>`;

const make = async (language: string, ...given_: [string, string][]) => {
  const files: SourceFile[] = [];
  for (const [path, text] of given_) files.push(...(await readGiven(given(path, text))).files);
  const names = bookNames(), rules = guessRules(files, names, language), built = buildContent(files, rules, names);
  const docs = contentDocs(built, { language, source: 'Hope', pattern: 'p', versification: 'v', media: (path) => ({ url: path }) });
  return { files, built, words: docs.words, count: countContent(files, rules, built, docs, (r) => r?.url) };
};

describe('a dictionary from FLEx (LIFT)', () => {
  const folder: [string, string][] = [['D/D.lift', LIFT], ['D/D.lift-ranges', '<lift-ranges/>'], ['D/WritingSystems/pmy.ldml', '<ldml/>'], ['D/audio/trang.mp3', 'a'], ['D/pictures/sun.jpg', 'b']];
  it('for readers of its own language, each word with its meanings, other forms, picture and recording', async () => {
    const { words, count } = await make('pmy', ...folder);
    expect(words).toEqual([
      { id: 's1', term: 'trang', gloss: 'light; bright', match: ['terang'], body: 'what makes things & people visible\n- Trang su datang = The light came', audio: { url: 'D/audio/trang.mp3' },
        media: [{ url: 'D/pictures/sun.jpg', kind: 'picture', title: 'trang' }] },
      { id: 's3', term: 'sinar', gloss: 'Light' }, { id: 'g4', term: 'glap', gloss: '' }
    ]);
    // Everything is in the app but the columns it has no place for, and FLEx's own files are no content.
    expect(count.by).toMatchObject({ out: 0, left_out: 2 });
    expect(count.parts.filter((p) => p.reason === 'columns').map((p) => p.detail)).toEqual(['Word (pmy-fonipa), Meaning (id), Part of speech, Subject', 'Word (pmy-fonipa)']);
    expect(count.kinds.recording.in + count.kinds.picture.in).toBe(2);
  });
  it('for readers of a language it explains in, that language\'s word opens the team\'s own words', async () => {
    const { words, count } = await make('eng', ...folder);
    expect(words.map((w) => [w.term, w.gloss])).toEqual([['light', 'trang; sinar'], ['bright', 'trang']]);
    expect(count.parts.filter((p) => p.status === 'out').map((p) => [p.label, p.reason])).toEqual([['glap', 'missing_words']]);
    expect((await make('ind', ...folder)).words.map((w) => w.term)).toEqual(['cahaya']);
  });
  it('is known by its root under another ending; an empty one says so', async () => {
    expect((await make('pmy', ['dictionary.xml', LIFT])).words).toHaveLength(3);
    expect((await readGiven(given('a.lift', '<lift version="0.13"/>'))).files[0]!.problem).toBe('empty');
    expect((await readGiven(given('a.lift', 'words'))).files[0]!.problem).toBe('broken');
  });
});

describe('a word list from a translation program (TBX)', () => {
  const v2 = `<?xml version="1.0"?><!DOCTYPE martif SYSTEM "TBXBasiccoreStructV02.dtd"><martif type="TBX-Basic" xml:lang="en"><text><body>
    <termEntry id="c1"><descrip type="subjectField">worship</descrip><note>See Leviticus.</note>
      <langSet xml:lang="en"><descripGrp><descrip type="definition">a man who serves in the temple</descrip></descripGrp>
        <ntig><termGrp><term>cleric</term><termNote type="administrativeStatus">deprecatedTerm-admn-sts</termNote></termGrp></ntig>
        <tig><term>priests</term></tig><tig><term>priest</term><termNote type="administrativeStatus">preferredTerm-admn-sts</termNote></tig></langSet>
      <langSet xml:lang="sw"><tig><term>kuhani</term></tig></langSet></termEntry></body></text></martif>`;
  const v3 = `<?xml version="1.0"?><tbx type="TBX-Basic" style="dct" xmlns="urn:iso:std:iso:30042:ed-2" xmlns:min="http://www.tbxinfo.net/ns/min" xmlns:basic="http://www.tbxinfo.net/ns/basic"><text><body>
    <conceptEntry id="c1"><basic:definition>a man who serves in the temple</basic:definition><langSec xml:lang="en"><termSec><term>priest</term><min:administrativeStatus>preferredTerm-admn-sts</min:administrativeStatus></termSec></langSec>
      <langSec xml:lang="sw"><termSec><term>kuhani</term></termSec></langSec></conceptEntry></body></text></tbx>`;
  it('gives each concept\'s best word, its other forms and its meaning, and shows what it has no place for', async () => {
    const { words, count } = await make('eng', ['words.tbx', v2]);
    expect(words).toEqual([{ id: 'c1', term: 'priest', gloss: 'a man who serves in the temple', match: ['priests'] }]);
    expect(count.parts.map((p) => p.detail)).toEqual(['Word (sw), Do not use (en), Subject, Notes']);
    expect((await make('swh', ['words.tbx', v2])).words).toEqual([{ id: 'c1', term: 'kuhani', gloss: 'priest' }]);
  });
  it('reads the newer form too', async () => {
    expect((await make('eng', ['words.xml', v3])).words).toEqual([{ id: 'c1', term: 'priest', gloss: 'a man who serves in the temple' }]);
  });
});

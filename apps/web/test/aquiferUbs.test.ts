import { validateDoc } from '@langquest-next/core';
import { describe, expect, it } from 'vitest';
import {
  pictureFormat, picturesOfBooks, withPictureFiles, ubsLexiconList, ubsPicture, ubsPictureBooks, ubsPictureBooksIn, ubsPicturesSet, ubsPictureTitles, ubsTerm, ubsTerms, ubsTitle, UBS_LEXICONS,
  pictureFileKey, ubsPictureCredits, withPictureCredits
} from '../../../server/aquiferUbs';
import type { AquiferArticle } from '../../../server/fiaAquifer';

const V11N = 'a'.repeat(64);

/** Articles as Aquifer's UBS lexicons have them (2026-12-03), cut short. */
const style = '<style>.thlex-language-sets { margin: 0 }</style>';
const set = (language: string, lemma: string, translit: string, refs: string) =>
  `<div class="thlex-language-set"><span class="thlex-language">${language}</span> <span class="thlex-lemma">${lemma}</span> <span class="thlex-translit">(${translit})</span>\n<div class="thlex-refs">${refs}</div></div>`;
const ref = (digits: string, usfm: string) => `<data class="bible-ref" data-start-ref="${digits}" data-end-ref="${digits}">${usfm}</data>`;
const entry = (id: string, title: string, sets: string, paragraphs: string[], passage: string[] = []): AquiferArticle => ({
  content_id: id, title, media_type: 'Text', index_reference: id.split(':')[1],
  content: `${style}<h1 class="thlex-title" id="${id}"><span class="thlex-key">${id.split(':')[1]}</span> ${title}</h1>`
    + `<div class="thlex-section"><h2 class="thlex-heading">References:</h2><div class="thlex-language-sets">${sets}</div></div>`
    + paragraphs.map((p, i) => `<div class="thlex-section"><h2 class="thlex-heading">${['Discussion', 'Translation'][i] ?? 'More'}:</h2><div class="thlex-paragraphs">${p}</div></div>`).join(''),
  associations: { passage: passage.map((p) => ({ start_ref: p, end_ref: p })) }
});
const bear = entry('FAUNA:2.6', 'Bear', set('Hebrew', 'דֹּב', 'dov', `${ref('09017034', '1SA 17:34')}, ${ref('09017036', '1SA 17:36')}`) + set('Greek', 'ἄρκος', 'arkos', `${ref('66013002', 'REV 13:2')}, WIS 11:17`), [
  '<p><figure class="thlex-image"><img class="thlex-img" src="images/bears.jpg" alt="Bears"><figcaption>Bears (Wikimedia)</figcaption></figure>The bear known in biblical times was the Syrian Brown Bear <em>Ursus arctos syriacus</em>. It ate fruit.</p>',
  '<p>Most versions (<abbr>RSV</abbr><abbr>NEB</abbr>) have “bear.” See <a class="thlex-xref" data-collection="UBSFaunaLexicon" data-key="FAUNA:2.12" href="#FAUNA:2.12">2.12 Dog</a> and <a class="thlex-xref" data-collection="UBSRealiaLexicon" data-key="REALIA:1.4.3" href="#REALIA:1.4.3">1.4.3 Cage</a>.</p>'
], ['09017034', '09017036', '66013002']);
const dog = entry('FAUNA:2.12', 'Dog', set('Hebrew', 'כֶּלֶב', 'kelev', ref('07007005', 'JDG 7:5')), ['<p>Dogs were scavengers. They were not pets.</p>'], ['07007005']);
const mammals: AquiferArticle = {
  content_id: 'FAUNA:2', title: 'Mammals', media_type: 'Text',
  content: `${style}<h1 class="thlex-title">Mammals</h1><nav class="thlex-index"><ul><li><a class="thlex-xref" data-collection="UBSFaunaLexicon" data-key="FAUNA:2.6" href="#FAUNA:2.6">2.6 Bear</a></li></ul></nav>`,
  associations: { passage: [] }
};

describe('the United Bible Societies\' lexicons', () => {
  it('names an entry by its title, a Chinese one without its label and its English', () => {
    expect(ubsTitle('Cattle, cow, ox, bull')).toBe('Cattle, cow, ox, bull');
    expect(ubsTitle('标题：熊（bear）')).toBe('熊');
    expect(ubsTitle('標題： 狗、犬（dog）')).toBe('狗、犬');
  });

  it('makes an entry a key word: its words in the original languages with their verses, what it is, and links to the lexicon\'s other entries', () => {
    const t = ubsTerm(bear, 'UBSFaunaLexicon')!;
    expect(t).toMatchObject({ id: 'FAUNA:2.6', term: 'Bear', gloss: 'The bear known in biblical times was the Syrian Brown Bear Ursus arctos syriacus.' });
    expect(t.links!.map((l) => ('ref' in l ? l.ref : null))).toEqual(['1SA 17:34', '1SA 17:36', 'REV 13:2']);
    expect(t.body).toBe([
      '## References',
      '**Hebrew** דֹּב (dov): 1SA 17:34, 1SA 17:36',
      '**Greek** ἄρκος (arkos): REV 13:2, WIS 11:17',
      '## Discussion',
      'The bear known in biblical times was the Syrian Brown Bear **Ursus arctos syriacus**. It ate fruit.',
      '## Translation',
      // Its section number goes from a link; a link to another lexicon reads as its words.
      'Most versions (RSV, NEB) have “bear.” See [Dog](#FAUNA:2.12) and Cage.'
    ].join('\n\n'));
    // A section's index is not an entry.
    expect(ubsTerm(mammals, 'UBSFaunaLexicon')).toBeNull();
  });

  it('finds an entry by each of its names, without a note in brackets', () => {
    const cattle = { ...dog, content_id: 'FAUNA:2.10', title: 'Cattle, cow, ox, bull' };
    expect(ubsTerm(cattle, 'UBSFaunaLexicon')!.match).toEqual(['Cattle', 'cow', 'ox', 'bull']);
    const clean = { ...dog, content_id: 'FAUNA:2.1', title: 'Clean animals (Deut 14:4–6)' };
    expect(ubsTerm(clean, 'UBSFaunaLexicon')!.match).toBeUndefined();
    expect(ubsTerm({ ...dog, title: '标题：骆驼、单峰驼（camel, dromedary）' }, 'UBSFaunaLexicon')).toMatchObject({ term: '骆驼、单峰驼', match: ['骆驼', '单峰驼'] });
  });

  it('reads human-made things\' links, which name their entry only in their words', () => {
    const fork = entry('REALIA:1.1.8.3', 'Winnowing fork', set('Hebrew', 'מִזְרֶה', 'mizreh', ref('23030024', 'ISA 30:24')), ['<p>A fork.</p>'], ['23030024']);
    const floor = entry('REALIA:1.1.8.1', 'Threshing floor', set('Hebrew', 'גֹּרֶן', 'goren', ref('08003002', 'RUT 3:2')), [
      '<p>It was in the breeze (see <a class="thlex-xref" data-bnType="lexiconLink" data-collection="" data-key="" href="#">1.1.8.3 Winnowing fork&lt;REALIA:1.1.8.3&gt;</a>).</p>'
    ], ['08003002']);
    expect(ubsLexiconList('realia', 'eng', V11N, ubsTerms('realia', [fork, floor]))!.doc.terms![1]!.body).toContain('It was in the breeze (see [Winnowing fork](#REALIA:1.1.8.3)).');
  });

  it('keeps an entry only in the deuterocanonical books, found by its name; a sentence ends at "。" in Chinese', () => {
    const glue = entry('REALIA:1.5.1.2', 'Glue', set('Greek', 'συγκολλάω', 'sugkollaō', 'SIR 22:9'), ['<p>Glue sticks one thing to another.</p>'], ['72022009']);
    const t = ubsTerm(glue, 'UBSRealiaLexicon')!;
    expect(t.term).toBe('Glue');
    expect(t.links).toBeUndefined();
    const zh = entry('FAUNA:2.6', '标题：熊（bear）', set('Hebrew', 'דֹּב', 'dov', ref('09017034', '1SA 17:34')), ['<p>圣经时代的熊是叙利亚棕熊。熊吃果子。</p>'], ['09017034']);
    expect(ubsTerm(zh, 'UBSFaunaLexicon')!.gloss).toBe('圣经时代的熊是叙利亚棕熊。');
  });

  it('makes each lexicon in a language a key-word list of its entries, with the licence', () => {
    // A lexicon is read a file at a time, as its entries.
    const list = ubsLexiconList('fauna', 'zhs', V11N, [...ubsTerms('fauna', [mammals, bear]), ...ubsTerms('fauna', [dog])])!;
    expect(list).toMatchObject({ itemId: 'ubs-fauna.zhs', name: 'Animals in the Bible (Chinese (Simplified))' });
    expect(list.description).toContain('CC BY-SA 4.0');
    expect(list.doc).toMatchObject({ format: 'material@1', kind: 'key_terms', language: 'zhs', pattern: 'UBS Animals', versification: V11N });
    expect(list.doc.source).toBe(`Animals in the Bible · Chinese (Simplified) · ${UBS_LEXICONS.fauna.credit}`);
    expect(list.doc.terms!.map((t) => t.id)).toEqual(['FAUNA:2.6', 'FAUNA:2.12']);
    expect(validateDoc(list.doc)).toBeNull();
    // A link to an entry the list does not have reads as its words.
    expect(ubsLexiconList('fauna', 'eng', V11N, ubsTerms('fauna', [bear]))!.doc.terms![0]!.body).toContain('See Dog and Cage.');
    // Each lexicon is a set of its own; nothing to list is no list.
    expect(new Set(Object.values(UBS_LEXICONS).map((l) => l.pattern)).size).toBe(3);
    expect(ubsLexiconList('flora', 'eng', V11N, ubsTerms('flora', [mammals]))).toBeNull();
  });
});

/** A picture's article as Aquifer's UBS Images have it (2026-12-03). */
const picture = (id: string, ref: number, title: string, file: string, verses: string[]): AquiferArticle => ({
  content_id: id, reference_id: ref, title, media_type: 'Image', index_reference: title.toLowerCase(),
  content: `<h3>Image Content</h3>\n<block><p><img src='https://cdn.aquifer.bible/aquifer-content/resources/Media/${file}' alt='Image' width='480' /></p><p><a href='https://cdn.aquifer.bible/aquifer-content/resources/Media/${file}'>link</a></p></block>`,
  associations: { passage: verses.map((v) => ({ start_ref: v, end_ref: v })) }
});
const URL = 'https://cdn.aquifer.bible/aquifer-content/resources/Media/';

describe('the United Bible Societies\' pictures', () => {
  it('reads a picture\'s address, title and verses, verses that follow on as one run; one with no verse is no picture', () => {
    expect(ubsPicture(picture('2344', 1512, 'Baboon', 'WEB-0048_baboon.jpg', ['11010022', '14009021', '14009022']))).toEqual({
      id: '1512', url: `${URL}WEB-0048_baboon.jpg`, title: 'Baboon', links: [{ ref: '1KI 10:22' }, { ref: '2CH 9:21-22' }]
    });
    expect(ubsPicture(picture('1357', 1204, 'Fisherman Casting a Net', 'A_Fisherman_at_work.jpg', []))).toBeNull();
    expect(ubsPicture({ ...picture('1', 1, 'Map', 'x.jpg', ['43001001']), media_type: 'Text' })).toBeNull();
  });

  it('puts each picture on its verses, a book at a time, in each book\'s order', () => {
    const books = ubsPictureBooks([
      ubsPicture(picture('2344', 1512, 'Baboon', 'baboon.jpg', ['11010022', '14009021']))!,
      ubsPicture(picture('2345', 1513, 'Vervet Monkeys on a Branch', 'vervet.jpg', ['01009002', '11010022', '11010024']))!
    ]);
    expect(books.map((b) => b.book)).toEqual(['GEN', '1KI', '2CH']);
    expect(books[1]!.rows).toEqual([
      { id: '1512@10:22', ref: '10:22', text: 'Baboon', picture: `${URL}baboon.jpg` },
      { id: '1513@10:22', ref: '10:22', text: 'Vervet Monkeys on a Branch', picture: `${URL}vervet.jpg` },
      { id: '1513@10:24', ref: '10:24', text: 'Vervet Monkeys on a Branch', picture: `${URL}vervet.jpg` }
    ]);
    books.forEach((b) => expect(validateDoc(b)).toBeNull());
  });

  it('gives another language the English pictures with its own titles, leaving out a picture it has no title for', () => {
    const english = ubsPictureBooks([
      ubsPicture(picture('2343', 1511, 'Waterbuck', 'waterbuck.jpg', ['05014005']))!,
      ubsPicture(picture('2400', 1600, 'Coriander Seeds', 'coriander.jpg', ['02016031']))!
    ]);
    const titles = ubsPictureTitles({ article_metadata: {
      '2343': { reference_id: 1511, localizations: { fra: { title: 'Cobe' }, zhs: { title: '水羚' } } },
      '2400': { reference_id: 1600, localizations: { zhs: { title: '芫荽子' } } }
    } }, 'fra');
    expect([...titles]).toEqual([['1511', 'Cobe']]);
    const fra = ubsPictureBooksIn(english, titles);
    expect(fra).toEqual([{ format: 'helpBook@1', book: 'DEU', rows: [{ id: '1511@14:5', ref: '14:5', text: 'Cobe', picture: `${URL}waterbuck.jpg` }], deps: [] }]);
  });

  // docs/offline-content-plan.md section 8: LangQuest keeps a copy of each picture, and every language's set names it.
  it('names LangQuest\'s copy on each row of a picture that has one, in any language, and leaves the rest at their address', () => {
    const english = ubsPictureBooks([
      ubsPicture(picture('2344', 1512, 'Baboon', 'baboon.jpg', ['11010022', '14009021']))!,
      ubsPicture(picture('2345', 1513, 'Vervet Monkeys on a Branch', 'vervet.JPEG', ['11010022']))!,
      ubsPicture(picture('2346', 1514, 'Ape', 'ape.tiff', ['11010022']))!
    ]);
    expect([...picturesOfBooks(english)]).toEqual([['1512', `${URL}baboon.jpg`], ['1513', `${URL}vervet.JPEG`], ['1514', `${URL}ape.tiff`]]);
    expect([`${URL}baboon.jpg`, `${URL}vervet.JPEG`, `${URL}x.png`, `${URL}ape.tiff`, `${URL}film.mp4`, 'not an address'].map(pictureFormat)).toEqual(['jpg', 'jpg', 'png', null, null, null]);
    const H = 'd'.repeat(64);
    const kept = withPictureFiles(english, { '1512': [H, 'jpg', 120_000], '1513': ['', '', 0] });
    expect(kept.find((b) => b.book === '1KI')!.rows).toEqual([
      { id: '1512@10:22', ref: '10:22', text: 'Baboon', picture: `${URL}baboon.jpg`, pictureFile: { hash: H, format: 'jpg', bytes: 120_000 } },
      { id: '1513@10:22', ref: '10:22', text: 'Vervet Monkeys on a Branch', picture: `${URL}vervet.JPEG` },
      { id: '1514@10:22', ref: '10:22', text: 'Ape', picture: `${URL}ape.tiff` }
    ]);
    expect(kept.find((b) => b.book === '2CH')!.rows[0]!.pictureFile).toEqual({ hash: H, format: 'jpg', bytes: 120_000 });
    kept.forEach((b) => expect(validateDoc(b)).toBeNull());
    // Another language's titles first, then the copies: the same copy under its own title.
    const fra = withPictureFiles(ubsPictureBooksIn(english, new Map([['1512', 'Babouin']])), { '1512': [H, 'jpg', 120_000] });
    expect(fra.flatMap((b) => b.rows).every((r) => r.text === 'Babouin' && r.pictureFile?.hash === H)).toBe(true);
    // None kept: the books as they were.
    expect(withPictureFiles(english, {})).toEqual(english);
  });

  // LAN-2: UBS gathered many pictures from the web, each under its own licence, which each picture keeps.
  it('gives each picture its own credit from UBS\'s list, in any language, and leaves a picture the list does not name to the set\'s credit', () => {
    const xml = `<?xml version="1.0"?><BibleImages>
  <BibleImage Id="WEB-0064_baboon" Type="IMG"><Collection>WEB</Collection><FileName>WEB-0064_Baboon.JPG</FileName><Copyright>© A. Person, CC BY-SA 3.0, via Example Commons</Copyright></BibleImage>
  <BibleImage Id="PTZ-0001_vervet" Type="IMG"><FileName>vervet.jpeg</FileName><Copyright>© Example &amp; Sons by Example Societies</Copyright></BibleImage>
  <BibleImage Id="x" Type="IMG"><FileName>empty.jpg</FileName><Copyright /></BibleImage>
</BibleImages>`;
    const credits = ubsPictureCredits(xml);
    expect([...credits]).toEqual([['web-0064_baboon', '© A. Person, CC BY-SA 3.0, via Example Commons'], ['vervet', '© Example & Sons by Example Societies']]);
    expect(pictureFileKey(`${URL}WEB-0064_baboon.jpg`)).toBe('web-0064_baboon');
    const english = withPictureCredits(ubsPictureBooks([
      ubsPicture(picture('2344', 1512, 'Baboon', 'WEB-0064_baboon.jpg', ['11010022']))!,
      ubsPicture(picture('2346', 1514, 'Ape', 'ape.jpg', ['11010022']))!
    ]), credits);
    expect(english[0]!.rows.map((r) => r.pictureCredit)).toEqual(['© A. Person, CC BY-SA 3.0, via Example Commons', undefined]);
    english.forEach((b) => expect(validateDoc(b)).toBeNull());
    // Another language takes the English rows, credits and all.
    expect(ubsPictureBooksIn(english, new Map([['1512', 'Babouin']]))[0]!.rows[0]!.pictureCredit).toBe('© A. Person, CC BY-SA 3.0, via Example Commons');
    expect(withPictureCredits(english, new Map())).toEqual(english);
  });

  it('makes each language\'s pictures a set of pictures on verses of its own, with the licence', () => {
    const set = ubsPicturesSet('fra', V11N, [{ book: 'LUK', doc: 'b'.repeat(64), rows: 3 }, { book: 'GEN', doc: 'c'.repeat(64), rows: 2 }], 4);
    expect(set).toMatchObject({ itemId: 'ubs-images.fra', name: 'UBS Images (French)' });
    expect(set.doc).toMatchObject({ format: 'helps@1', kind: 'pictures', language: 'fra', pattern: 'UBS Images', pictures: 4 });
    expect(set.doc.books.map((b) => b.book)).toEqual(['GEN', 'LUK']);
    expect(set.doc.source).toContain('United Bible Societies');
    expect(set.description).toContain('CC BY-SA 4.0');
    expect(validateDoc(set.doc)).toBeNull();
    // A picture is named by an https address.
    expect(validateDoc({ format: 'helpBook@1', book: 'GEN', rows: [{ id: '1@1:1', ref: '1:1', text: 'Sun', picture: 'javascript:alert(1)' }], deps: [] })).toMatch(/https/);
  });
});

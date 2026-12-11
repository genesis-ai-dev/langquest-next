import { helpPlace, parseRef, validateDoc } from '@langquest-next/core';
import { describe, expect, it } from 'vitest';
import { joinedLinks, uwCredit, uwNote, uwNotesBook, uwNotesSet, uwQuestion, uwQuestionsBook, uwQuestionsSet, uwWordsList, wordArticle, wordIds } from '../../../server/aquiferUw';
import type { AquiferArticle } from '../../../server/fiaAquifer';

const V11N = 'a'.repeat(64);

/** Articles as Aquifer's repositories have them (Jude, 2026-12-03), cut short. */
const article = (id: string, index: string, content: string, title = id): AquiferArticle => ({
  content_id: id, title, media_type: 'Text', index_reference: index, content,
  associations: { passage: [{ start_ref: index, end_ref: index }] }
});
const greek = (s: string) => `<p><strong><span style='direction: ltr;'>${s}</span></strong></p>`;
const jude = [
  // Aquifer's file has a verse's notes out of unfoldingWord's order.
  { ...article('260406', '65001001', `${greek('Ἰησοῦ Χριστοῦ δοῦλος')}<p><strong>&quot;a servant of Jesus Christ&quot;</strong></p><p>Jude describes himself as <strong>a servant of Jesus Christ</strong>.</p>`, 'Jude 1:1 (#3)'), reference_id: 166826 },
  { ...article('260405', '65001001', `${greek('Ἰούδας')}<p><strong>&quot;Jude&quot;</strong></p><p><strong>Jude</strong> is a man's name.</p><p>See: <data class="resource-ref" data-content-id="33391" data-resource-code="UWTranslationManual" data-language="eng">How to Translate Names</data></p>`, 'Jude 1:1 (#2)'), reference_id: 166825 },
  article('en_tn_JUD_xh5n', '65000000', '<h1>Introduction to Jude</h1><p>Jude wrote to warn the church.</p>'),
  article('260500', '65001000', '<h1>Jude 1 general notes</h1><p>Jude uses vivid images.</p>'),
  article('260510', '65001003', `${greek('ἀγαπητοί')}`),
  { ...article('260511', '65001004', '<p>Audio.</p>'), media_type: 'Audio' }
];

describe('unfoldingWord Translation Notes', () => {
  it('takes the words a note is about from its bold lines, the translation\'s first', () => {
    expect(uwNote(jude[1]!.content)).toEqual({
      quote: 'Jude', text: '**Jude** is a man\'s name.\n\nSee: How to Translate Names'
    });
    // French quotes with « »; Arabic splits its bold around the words.
    expect(uwNote(`${greek('Ἰούδας')}<p><strong>« Jude »</strong></p><p>Le nom d'un homme.</p>`)).toEqual({ quote: 'Jude', text: 'Le nom d\'un homme.' });
    expect(uwNote(`${greek('Ἰούδας')}<p><strong>&quot;</strong><span><strong>يَهوذا</strong></span><strong>&quot;</strong></p><p>اسم رجل.</p>`))
      .toEqual({ quote: 'يَهوذا', text: 'اسم رجل.' });
    // Only the original's words: they are the quote.
    expect(uwNote(`${greek('Ἰούδας')}<p>A name.</p>`)).toEqual({ quote: 'Ἰούδας', text: 'A name.' });
    // An introduction has no quote; a note with no words is none.
    expect(uwNote(jude[2]!.content)).toEqual({ text: '# Introduction to Jude\n\nJude wrote to warn the church.' });
    expect(uwNote(greek('ἀγαπητοί'))).toBeNull();
  });

  it('makes a book: its introduction, the chapter\'s, then each note where it starts', () => {
    const parts = uwNotesBook('JUD', jude);
    expect(parts).toHaveLength(1);
    expect(parts[0]!.chapters).toBeUndefined();
    const doc = parts[0]!.doc;
    expect(validateDoc(doc)).toBeNull();
    expect(doc.rows.map((r) => [r.id, r.ref, r.quote])).toEqual([
      ['en_tn_JUD_xh5n', 'front:intro', undefined], ['260500', '1:intro', undefined], ['260405', '1:1', 'Jude'], ['260406', '1:1', 'a servant of Jesus Christ']
    ]);
    for (const r of doc.rows) expect(helpPlace(r.ref)).not.toBeNull();
    // Another book's notes, notes without words and audio are left out; a book with none is empty.
    expect(uwNotesBook('JHN', jude)).toEqual([]);
  });

  it('puts the notes on a verse in unfoldingWord\'s order: its note numbers, else the titles\' "(#n)"', () => {
    const on = (id: string, title: string, referenceId: string | number) => ({ ...article(id, '19001001', `<p><strong>"${id}"</strong></p><p>Note ${id}.</p>`, title), reference_id: referenceId });
    const ids = (list: AquiferArticle[]) => uwNotesBook('PSA', list)[0]!.doc.rows.map((r) => r.id);
    // English Psalms: no numbers, so the titles.
    expect(ids([on('c', 'Psalms 1:1 (#3)', 'en_c'), on('a', 'Psalms 1:1 (#1)', 'en_a'), on('b', 'Psalms 1:1 (#2)', 'en_b')])).toEqual(['a', 'b', 'c']);
    // Hindi: two runs of titles, but every note has its number.
    expect(ids([on('y', 'यहूदा 1:1 (#1)', 166826), on('x', 'यहूदा 1:1 (#2)', 166825), on('w', 'यहूदा 1:1 (#1)', 166824)])).toEqual(['w', 'x', 'y']);
    // Neither for every note: as the file has them.
    expect(ids([on('q', 'Psalms 1:1', 'en_q'), on('p', 'Psalms 1:1 (#1)', 'en_p')])).toEqual(['q', 'p']);
  });

  it('cuts a big book into parts of whole chapters, the book\'s introduction in the first', () => {
    const long = (n: number) => `<p>${'word '.repeat(n)}</p>`;
    const psalms = [
      article('p0', '19000000', long(40)),
      ...[1, 2, 3, 4].flatMap((c) => [1, 2].map((v) => article(`p${c}.${v}`, `19${String(c).padStart(3, '0')}${String(v).padStart(3, '0')}`, `<p><strong>"verse ${v}"</strong></p>${long(40)}`)))
    ];
    const whole = uwNotesBook('PSA', psalms);
    expect(whole).toHaveLength(1);
    const parts = uwNotesBook('PSA', psalms, 1_000);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]!.doc.rows[0]!.ref).toBe('front:intro');
    // The parts hold every note once, in order, and each says its chapters, which follow on.
    expect(parts.flatMap((p) => p.doc.rows)).toEqual(whole[0]!.doc.rows);
    let next = 1;
    for (const p of parts) {
      expect(validateDoc(p.doc)).toBeNull();
      expect(p.chapters![0]).toBe(next);
      next = p.chapters![1] + 1;
      for (const r of p.doc.rows) {
        const chapter = r.ref.startsWith('front:') ? 1 : Number(r.ref.split(':')[0]);
        expect(chapter).toBeGreaterThanOrEqual(p.chapters![0]);
        expect(chapter).toBeLessThanOrEqual(p.chapters![1]);
      }
    }
    expect(next).toBe(5);
  });

  it('lists a language\'s books in Bible order, a book\'s parts by chapter, with the credit', () => {
    const credit = uwCredit('Translation Notes', 'eng', 'unfoldingWord');
    const set = uwNotesSet('eng', V11N, credit, [
      { book: 'PSA', doc: 'd'.repeat(64), rows: 9, chapters: [76, 150] },
      { book: 'JUD', doc: 'b'.repeat(64), rows: 6 },
      { book: 'PSA', doc: 'c'.repeat(64), rows: 9, chapters: [1, 75] }
    ]);
    expect(validateDoc(set.doc)).toBeNull();
    expect(set).toMatchObject({ itemId: 'uwtn.eng', name: 'unfoldingWord® Translation Notes (English)' });
    expect(set.doc).toMatchObject({ kind: 'notes', language: 'eng', pattern: 'UW', versification: V11N });
    expect(set.doc.books).toEqual([
      { book: 'PSA', doc: 'c'.repeat(64), rows: 9, chapters: [1, 75] },
      { book: 'PSA', doc: 'd'.repeat(64), rows: 9, chapters: [76, 150] },
      { book: 'JUD', doc: 'b'.repeat(64), rows: 6 }
    ]);
    expect(set.doc.source).toBe('unfoldingWord® Translation Notes · English · unfoldingWord® Translation Notes © 2022 unfoldingWord, CC BY-SA 4.0');
    expect(set.description).toContain('CC BY-SA 4.0');
  });

  it('credits unfoldingWord, and who adapted it into another language', () => {
    expect(uwCredit('Translation Words', 'eng', 'unfoldingWord')).toBe('unfoldingWord® Translation Words © 2022 unfoldingWord, CC BY-SA 4.0');
    expect(uwCredit('Translation Notes', 'fra', 'unfoldingWord')).toBe('unfoldingWord® Translation Notes © 2022 unfoldingWord, CC BY-SA 4.0, adapted into French by Mission Mutual');
    expect(uwCredit('Translation Notes', 'hin', null)).toContain('adapted into Hindi by Mission Mutual');
    expect(uwCredit('Translation Notes', 'fas', 'Transform Iran')).toContain('adapted into Persian by Transform Iran');
  });
});

describe('unfoldingWord Translation Questions', () => {
  it('takes a question from its bold first line and its answer from the rest', () => {
    expect(uwQuestion('<p><strong>Who was the brother of Jude?</strong></p><p>James was the brother of Jude.</p>'))
      .toEqual({ text: 'Who was the brother of Jude?', answer: 'James was the brother of Jude.' });
    expect(uwQuestion('<p><strong>यहूदा किसके दास थे?</strong></p><p>यहूदा यीशु मसीह के दास थे।</p><p>[1:1]</p>'))
      .toEqual({ text: 'यहूदा किसके दास थे?', answer: 'यहूदा यीशु मसीह के दास थे।\n\n[1:1]' });
    expect(uwQuestion('<p><strong>Why?</strong></p>')).toEqual({ text: 'Why?' });
    expect(uwQuestion('<p>No question in bold.</p>')).toBeNull();
    expect(uwQuestion('')).toBeNull();
  });

  it('makes a book and a set of questions as the notes are', () => {
    const asked = [
      { ...article('q2', '65001001', '<p><strong>Who was the brother of Jude?</strong></p><p>James.</p>', 'Jude 1:1 (#2)'), reference_id: 128550 },
      { ...article('q1', '65001001', '<p><strong>Of whom was Jude a servant?</strong></p><p>Jesus Christ.</p>', 'Jude 1:1 (#1)'), reference_id: 128549 }
    ];
    const [part] = uwQuestionsBook('JUD', asked);
    expect(validateDoc(part!.doc)).toBeNull();
    expect(part!.doc.rows.map((r) => r.id)).toEqual(['q1', 'q2']);
    const set = uwQuestionsSet('nep', V11N, uwCredit('Translation Questions', 'nep', 'unfoldingWord'), [{ book: 'JUD', doc: 'b'.repeat(64), rows: 2 }]);
    expect(validateDoc(set.doc)).toBeNull();
    expect(set).toMatchObject({ itemId: 'uwtq.nep', name: 'unfoldingWord® Translation Questions (Nepali)' });
    expect(set.doc).toMatchObject({ kind: 'questions', pattern: 'UW', language: 'nep' });
    expect(set.doc.source).toContain('adapted into Nepali by Mission Mutual');
  });
});

describe('unfoldingWord Translation Words', () => {
  const word = (id: string, title: string, index: string, content: string, refs: string[] = []): AquiferArticle => ({
    content_id: id, title, media_type: 'Text', index_reference: index, content,
    associations: { passage: refs.map((r) => ({ start_ref: r, end_ref: r })) }
  });
  const twRef = (id: string, words: string) => `<data class="resource-ref" data-content-id="${id}" data-resource-code="UWTranslationWords" data-language="eng">${words}</data>`;
  const aaron = word('26275', 'Aaron', 'aaron', [
    '<h1>Aaron</h1><h2>Definition:</h2><p>Aaron was Moses’ older brother. God chose Aaron to be the first high priest.</p>',
    `<p>(See also: ${twRef('26979', 'priest')}, ${twRef('99999', 'unknown')})</p>`,
    '<h2>Examples from the Bible stories:</h2><ul><li><strong>9:15</strong> God warned Moses and <strong>Aaron</strong>.</li><li><strong>13:9</strong> God chose Aaron.</li></ul>',
    '<h2>Word Data:</h2><ul><li>Strong’s: H0175</li></ul>'
  ].join(''), ['03016003', '03016001', '03016002', '02004010', '09012006', 'nonsense']);
  const priest = word('26979', 'priest, priesthood', 'priest priesthood', '<h2>Definition:</h2><p>A priest offered sacrifices.</p>', ['03001009']);
  const generation = word('27100', 'generation', 'generation', '<p>All the people born at about the same time.</p>');
  const generationKt = word('27101', 'generation', 'generation', '<p>A key term of the same name.</p>');
  const french = word('600001', '# Compagnon', 'compagnon', '<p>Un compagnon est un ami.</p>');

  it('names each word by its index name, a second word of the same name by its content id too', () => {
    const ids = wordIds([aaron, priest, generation, generationKt, word('5', 'X', 'Ἰούδας', '<p>x</p>')]);
    expect([...ids]).toEqual([['26275', 'aaron'], ['26979', 'priest-priesthood'], ['27100', 'generation'], ['27101', 'generation-27101'], ['5', '5']]);
  });

  it('keeps of a word\'s article only what the list takes from it', () => {
    const full = {
      ...aaron, content_id: 26275 as unknown as string, version: '1.0.4', language: 'eng',
      associations: {
        passage: [{ start_ref: '03016001', start_ref_usfm: 'LEV 16:1', end_ref: '03016003', end_ref_usfm: 'LEV 16:3' }, { start_ref_usfm: 'LEV 17:1' }],
        acai: [{ id: 1 }], resource: [{ content_id: 1 }]
      }
    } as unknown as AquiferArticle;
    expect(wordArticle(full)).toEqual({
      content_id: '26275', title: 'Aaron', media_type: 'Text', index_reference: 'aaron', content: aaron.content,
      associations: { passage: [{ start_ref: '03016001', end_ref: '03016003' }] }
    });
  });

  it('joins the verses that follow on in a chapter, in Bible order', () => {
    expect(joinedLinks([{ ref: 'LEV 16:3' }, { ref: 'EXO 4:10' }, { ref: 'LEV 16:1' }, { ref: 'LEV 16:2-4' }, { ref: 'LEV 16:9' }, { ref: 'LEV 17:1' }]))
      .toEqual([{ ref: 'EXO 4:10' }, { ref: 'LEV 16:1-4' }, { ref: 'LEV 16:9' }, { ref: 'LEV 17:1' }]);
  });

  it('makes a key-word list: each word found by its forms, linked to the words it names and its verses', () => {
    const list = uwWordsList('eng', V11N, uwCredit('Translation Words', 'eng', null), [priest, aaron, generation, generationKt])!;
    expect(validateDoc(list.doc)).toBeNull();
    expect(list).toMatchObject({ itemId: 'uwtw.eng', name: 'unfoldingWord® Translation Words (English)' });
    expect(list.doc).toMatchObject({ kind: 'key_terms', language: 'eng', pattern: 'UW', versification: V11N });
    const byId = new Map(list.doc.terms!.map((t) => [t.id, t]));
    expect(list.doc.terms!.map((t) => t.term)).toEqual(['Aaron', 'generation', 'generation', 'priest, priesthood']);
    const a = byId.get('aaron')!;
    expect(a.gloss).toBe('Aaron was Moses’ older brother.');
    // The article's title is the word, shown above it: not again at its top.
    expect(a.body?.startsWith('## Definition:')).toBe(true);
    // A word it names links to that word; one not in the list stays plain; the Bible stories go.
    expect(a.body).toContain('(See also: [priest](#priest-priesthood), unknown)');
    expect(a.body).not.toContain('Bible stories');
    expect(a.body).not.toContain('9:15');
    expect(a.body).toContain('Strong’s: H0175');
    expect(a.links).toEqual([{ ref: 'EXO 4:10' }, { ref: 'LEV 16:1-3' }, { ref: '1SA 12:6' }]);
    for (const l of a.links!) expect(parseRef((l as { ref: string }).ref)).not.toBeNull();
    expect(a.match).toBeUndefined();
    expect(byId.get('priest-priesthood')!.match).toEqual(['priest', 'priesthood']);
    expect(byId.get('generation-27101')!.body).toBe('A key term of the same name.');
  });

  it('takes a heading\'s marks off a title, and credits who adapted the words', () => {
    const list = uwWordsList('fra', V11N, uwCredit('Translation Words', 'fra', 'unfoldingWord'), [french])!;
    expect(list.name).toBe('unfoldingWord® Translation Words (French)');
    expect(list.doc.terms!.map((t) => [t.id, t.term])).toEqual([['compagnon', 'Compagnon']]);
    expect(list.doc.source).toContain('adapted into French by Mission Mutual');
    expect(uwWordsList('eng', V11N, 'x', [])).toBeNull();
  });
});

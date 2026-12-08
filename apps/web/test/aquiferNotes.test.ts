import { helpPlace, parseRef, validateDoc } from '@langquest-next/core';
import { describe, expect, it } from 'vitest';
import { AOSN_CREDIT, bookFile, firstSentence, notePlace, noteText, peopleList, studyNotesBook, studyNotesSet } from '../../../server/aquiferNotes';
import type { AquiferArticle } from '../../../server/fiaAquifer';

const V11N = 'a'.repeat(64);

/** Articles as Aquifer's repositories have them (John, 2026-11-30), cut short. */
const note = (id: string, title: string, start: string, end: string, content: string): AquiferArticle => ({
  content_id: id, title, media_type: 'Text', index_reference: start === end ? start : `${start}-${end}`, content,
  associations: { passage: [{ start_ref: start, end_ref: end }] }
});
const notes = [
  note('18805', 'John 1:3', '43001003', '43001003', '<p>The Word (<em>logos</em>) is God (<data class="bible-ref" data-start-ref="43001001" data-end-ref="43001002">1:1–2</data>).</p>'),
  note('18794', 'John 1:1', '43001001', '43001001', '<p><em>In the beginning</em>: the same phrase as <data class="bible-ref" data-start-ref="01001001" data-end-ref="01001001">Genesis 1:1</data>.</p>'),
  note('18784', 'John 1:1–18', '43001001', '43001018', '<p>The start might be a hymn.</p><ul><li><p>The light arrives.</p></li><li><p>The light is rejected.</p></li></ul>'),
  note('20001', 'John 1:51–2:1', '43001051', '43002001', '<p>Across a chapter break.</p>'),
  note('20002', 'Empty', '43003001', '43003001', '<p> </p>'),
  { ...note('20003', 'Audio', '43003002', '43003002', '<p>Not text.</p>'), media_type: 'Audio' }
];
const intro: AquiferArticle = {
  content_id: '27328', title: 'John', media_type: 'Text', index_reference: '43000000',
  associations: { passage: [{ start_ref: '43001001', end_ref: '43001001' }] },
  content: '<p>John wrote his gospel to inspire faith.</p><h1>Setting</h1><p>Ephesus, late in the first century.</p>'
};
const summary: AquiferArticle = { ...intro, content_id: '27400', content: '<h1>The Gospel of John</h1><h2>Purpose</h2><ol><li><p>To generate belief</p></li></ol>' };
const aaron: AquiferArticle = {
  content_id: '500468', title: 'Aaron', media_type: 'Text', index_reference: 'aaron',
  content: '<p>Aaron was the older brother of Moses (see <data class="bible-ref" data-start-ref="02006020" data-end-ref="02006020">Exodus 6:20</data>). He served as priest.</p>',
  associations: { passage: [
    { start_ref: '02004010', end_ref: '02004010' }, { start_ref: '03016001', end_ref: '03016034' }, { start_ref: '02004010', end_ref: '02004010' }
  ] }
};

describe('Aquifer Open Study Notes', () => {
  it('names a book\'s file by its number in the canon', () => {
    expect(bookFile('GEN')).toBe('json/01.content.json');
    expect(bookFile('JHN')).toBe('json/43.content.json');
    expect(bookFile('REV')).toBe('json/66.content.json');
    expect(bookFile('TOB')).toBeNull();
  });

  it('places a note on its verses in its book, and an introduction by its index', () => {
    expect(notePlace(notes[0]!)).toEqual({ book: 'JHN', ref: '1:3' });
    expect(notePlace(notes[2]!)).toEqual({ book: 'JHN', ref: '1:1-18' });
    expect(notePlace(notes[3]!)).toEqual({ book: 'JHN', ref: '1:51-2:1' });
    expect(notePlace(intro)).toEqual({ book: 'JHN', ref: 'front:intro' });
    expect(notePlace({ ...intro, index_reference: '43003000' })).toEqual({ book: 'JHN', ref: '3:intro' });
    // From the index when it has no passage; a range into the next book stays in its first.
    expect(notePlace({ ...notes[0]!, associations: undefined, index_reference: '19023001-19023006' })).toEqual({ book: 'PSA', ref: '23:1-6' });
    expect(notePlace({ ...notes[0]!, associations: { passage: [{ start_ref: '40028020', end_ref: '41001001' }] } })).toEqual({ book: 'MAT', ref: '28:20' });
    expect(notePlace({ ...notes[0]!, associations: undefined, index_reference: 'abba' })).toBeNull();
    for (const a of [...notes.slice(0, 4), intro]) expect(helpPlace(notePlace(a)!.ref)).not.toBeNull();
  });

  it('keeps headings, makes emphasis bold, and keeps a Bible reference\'s words', () => {
    expect(noteText(notes[1]!.content)).toBe('**In the beginning**: the same phrase as Genesis 1:1.');
    expect(noteText(intro.content)).toBe('John wrote his gospel to inspire faith.\n\n# Setting\n\nEphesus, late in the first century.');
    expect(noteText('<p><b>Strong <em>and</em> bold</b></p>')).toBe('**Strong and bold**');
    // A space at a bold run's edge stays outside its marks, once.
    expect(noteText('<p><strong>يهوذا </strong>هو اسم رجل</p>')).toBe('**يهوذا** هو اسم رجل');
    expect(noteText('<p>He is <strong> a servant </strong> of Christ.</p>')).toBe('He is **a servant** of Christ.');
  });

  it('makes a book of notes: summary and introduction first, then each note where it starts, the wider first', () => {
    const book = studyNotesBook('JHN', notes, [intro], [summary])!;
    expect(validateDoc(book)).toBeNull();
    expect(book.rows.map((r) => [r.id, r.ref])).toEqual([
      ['summary.27400', 'front:intro'], ['intro.27328', 'front:intro'], ['18784', '1:1-18'], ['18794', '1:1'], ['18805', '1:3'], ['20001', '1:51-2:1']
    ]);
    expect(book.rows[2]).toEqual({ id: '18784', ref: '1:1-18', title: 'John 1:1–18', text: 'The start might be a hymn.\n\n- The light arrives.\n- The light is rejected.' });
    expect(book.rows[0]!.title).toBeUndefined();
    // Another book's articles, empty ones and audio are left out; a book with none is null.
    expect(studyNotesBook('LUK', notes)).toBeNull();
  });

  it('lists a language\'s books in Bible order, with Aquifer\'s credit', () => {
    const set = studyNotesSet('eng', V11N, [{ book: 'JHN', doc: 'b'.repeat(64), rows: 6 }, { book: 'GEN', doc: 'c'.repeat(64), rows: 9 }]);
    expect(validateDoc(set.doc)).toBeNull();
    expect(set).toMatchObject({ itemId: 'aosn.eng', name: 'Aquifer Open Study Notes (English)' });
    expect(set.doc).toMatchObject({ kind: 'notes', language: 'eng', pattern: 'AOSN', versification: V11N });
    expect(set.doc.books.map((b) => b.book)).toEqual(['GEN', 'JHN']);
    expect(set.doc.source).toBe(`Aquifer Open Study Notes · English · ${AOSN_CREDIT}`);
    expect(set.doc.deps).toEqual(['b'.repeat(64), 'c'.repeat(64), V11N].sort());
  });

  it('makes the people a key-word list linked to the verses each profile cites', () => {
    const list = peopleList('eng', V11N, [aaron, { ...aaron, content_id: 'x' }])!;
    expect(validateDoc(list.doc)).toBeNull();
    expect(list).toMatchObject({ itemId: 'aosn-people.eng', name: 'Aquifer Open Study Notes: People (English)' });
    expect(list.doc).toMatchObject({ kind: 'key_terms', language: 'eng', pattern: 'AOSN', versification: V11N });
    expect(list.doc.terms).toEqual([{
      id: 'aaron', term: 'Aaron', gloss: 'Aaron was the older brother of Moses (see Exodus 6:20).',
      body: 'Aaron was the older brother of Moses (see Exodus 6:20). He served as priest.',
      links: [{ ref: 'EXO 4:10' }, { ref: 'LEV 16:1-34' }]
    }]);
    for (const l of list.doc.terms![0]!.links!) expect(parseRef((l as { ref: string }).ref)).not.toBeNull();
    expect(peopleList('eng', V11N, [])).toBeNull();
  });

  it('takes a word\'s short meaning from its first sentence, cut at a word when long', () => {
    expect(firstSentence('# Heading\n\nOne **two**. Three.')).toBe('One two.');
    expect(firstSentence('No end mark')).toBe('No end mark');
    expect(firstSentence('轭是一根木杆。另外也有人背的轭。')).toBe('轭是一根木杆。');
    const long = `${'word '.repeat(60)}end.`;
    expect(firstSentence(long).length).toBeLessThanOrEqual(200);
    expect(firstSentence(long).endsWith('…')).toBe(true);
  });
});

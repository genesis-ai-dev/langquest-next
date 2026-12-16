import { readFileSync } from 'node:fs';
import { validateDoc, type SourceBookDoc } from '@langquest-next/core';
import { describe, expect, it } from 'vitest';
import {
  bibleAbbreviation, bibleBook, bibleCredit, biblesIn, bibleSource, chapterAudio, chapterTimes, isOpenLicence, timingDoc, isPartial, lastVersesOfDoc, numberingOf, timingBook, verseText, NEAR_VERSES,
  NUMBERINGS, type BibleEdition, type Numbering
} from '../../../server/aquiferBibles';
import type { LastVerses } from '../../../server/bibleNumberings';
import { BOOKS } from '../../../server/fiaAquifer';

const systems = Object.fromEntries(NUMBERINGS.map((n) => [n, lastVersesOfDoc(JSON.parse(readFileSync(new URL(`../../../library/versifications/${n}.json`, import.meta.url), 'utf8')) as { maxVerses: Record<string, (string | number)[]> })])) as Record<Numbering, LastVerses>;

/** The 66 books in a numbering, as Aquifer's Bibles have them, each chapter's verses 1 to its last, one row each. */
const wholeBible = (n: LastVerses, change: (book: string, chapter: number, last: number) => number = (_b, _c, l) => l): SourceBookDoc[] =>
  Object.entries(n).filter(([book]) => BOOKS.includes(book)).map(([book, chapters]) => ({
    format: 'sourceBook@1', book, deps: [],
    chapters: chapters.map((last, i) => ({ chapter: i + 1, verses: Array.from({ length: change(book, i + 1, last) }, (_, v) => [v + 1, v + 1, 'w'] as [number, number, string]) }))
  }));

const HAS_66 = (books: SourceBookDoc[]) => books.filter((b) => ['GEN', 'MAL', 'MAT', 'REV'].includes(b.book)).length === 4;

describe('Aquifer\'s Bibles: which, and their words', () => {
  it('takes the open Bibles of a language that LangQuest does not offer yet', () => {
    const e = (code: string, licence: string, over: Partial<BibleEdition> = {}): BibleEdition => ({ resource_code: code, language: 'hin', aquifer_type: 'Bible', license_slug: licence, ...over });
    expect(biblesIn([
      e('IndianRevisedVersion', 'cc-by-sa-4.0'), e('GatewayLiteralTextHindi', 'cc-by-sa-4.0'), e('OpenHindiContemporaryVersion', 'cc-by-sa-4.0'),
      e('TokPisinBible2008', 'cc-by-nc-nd-4.0'), e('AquiferOpenStudyNotes', 'cc-by-sa-4.0', { aquifer_type: 'StudyNotes' }), e('ReinaValera1909', 'cc0-1.0', { language: 'spa' })
    ], 'hin').map((x) => x.resource_code)).toEqual(['GatewayLiteralTextHindi', 'IndianRevisedVersion']);
    expect([isOpenLicence('cc0-1.0'), isOpenLicence('cc-by-4.0'), isOpenLicence('cc-by-sa-4.0'), isOpenLicence('cc-by-nc-4.0'), isOpenLicence('cc-by-nd-4.0'), isOpenLicence(undefined)])
      .toEqual([true, true, true, false, false, false]);
  });

  it('reads a verse\'s words from its HTML', () => {
    expect(verseText('<p><sup>1</sup>&nbsp;In the beginning &amp; <i>then</i>&#8212;light.</p>')).toBe('In the beginning & then —light.');
    expect(verseText('<p><sup>16</sup>&nbsp;Car Dieu a tant aimé le monde</p>\n')).toBe('Car Dieu a tant aimé le monde');
  });

  it('makes a book of its verses by chapter, its name as the Bible writes it, a bridge as one row', () => {
    const a = (ref: string, title: string, content: string) => ({ content_id: ref, title, media_type: 'Text', index_reference: ref, content });
    const b = bibleBook([
      a('08001002', 'रूत 1:2', '<p><sup>2</sup>&nbsp;दो</p>'), a('08001001', 'रूत 1:1', '<p><sup>1</sup>&nbsp;एक</p>'),
      a('08002001', 'रूत 2:1', '<p><sup>1-2</sup>&nbsp;जुड़े हुए</p>'), a('08002003', 'रूत 2:3', '<p><sup>3</sup>&nbsp;</p>')
    ])!;
    expect(b.name).toBe('रूत');
    expect(b.doc).toEqual({ format: 'sourceBook@1', book: 'RUT', deps: [], chapters: [{ chapter: 1, verses: [[1, 1, 'एक'], [2, 2, 'दो']] }, { chapter: 2, verses: [[1, 2, 'जुड़े हुए']] }] });
    expect(validateDoc(b.doc as unknown as Record<string, unknown>)).toBeNull();
    expect(bibleBook([a('99001001', 'X 1:1', '<p>x</p>')])).toBeNull();
    expect(bibleBook([{ content_id: '1', title: 'Matthew 1:1', media_type: 'Text', index_reference: '40001001', content: '<p><sup>1</sup> The book</p>' }])!.name).toBe('Matthew');
  });

  it('finds each chapter\'s recording in a book\'s timing file, only on Aquifer\'s server', () => {
    const group = (url: string, ref: string, end: string) => ({ documents: [{ scheme: 'vtt-timecode', docid: url }, { scheme: 'u23003' }], records: [{ references: [[`000:00:00.000 --> ${end}`], [ref]] }] });
    const audio = chapterAudio({ groups: [
      group('https://cdn.aquifer.bible/a/HIN_IRV_08_001.mp3', 'RUT 1:1', '000:03:15.250'),
      group('https://example.org/HIN_IRV_08_002.mp3', 'RUT 2:1', '000:01:00.000'),
      group('https://cdn.aquifer.bible/a/HIN_IRV_08_003.mp3', 'RUT 3:1', '001:00:00.000')
    ] });
    expect([...audio]).toEqual([[1, { url: 'https://cdn.aquifer.bible/a/HIN_IRV_08_001.mp3', durationMs: 195250 }], [3, { url: 'https://cdn.aquifer.bible/a/HIN_IRV_08_003.mp3', durationMs: 3600000 }]]);
    expect(chapterAudio(null).size).toBe(0);
    expect([timingBook('audio/08RUTIRVHin.timing.json'), timingBook('audio/091SABSB.timing.json'), timingBook('audio/09RUT.timing.json'), timingBook('json/08.content.json')])
      .toEqual(['RUT', '1SA', null, null]);
  });
});

describe('Aquifer\'s Bibles: verse timings', () => {
  const url = 'https://cdn.aquifer.bible/a/HIN_IRV_008_RUT_001.mp3';
  const rec = (times: string, ref: string) => ({ references: [[times], [ref]] });

  it('reads where each verse starts and ends in each chapter\'s recording, a run of verses as one', () => {
    const t = chapterTimes({ groups: [
      { documents: [{ scheme: 'vtt-timecode', docid: url }], records: [
        rec('000:00:24.000 --> 000:00:41.000', 'RUT 1:2-3'), rec('000:00:08.000 --> 000:00:24.000', 'RUT 1:1'),
        rec('000:00:41.000 --> 000:00:40.000', 'RUT 1:4'), rec('000:00:41.000 --> 000:00:48.500', 'RUT 2:1'), rec('000:00:50.000 --> 000:00:55.000', 'GEN 1:1'), rec('nonsense', 'RUT 1:5')
      ] },
      { documents: [{ docid: 'https://example.org/x.mp3' }], records: [rec('000:00:01.000 --> 000:00:02.000', 'RUT 2:1')] }
    ] }, 'RUT');
    expect([...t]).toEqual([[1, { url, segments: [{ verseStart: 1, verseEnd: 1, startMs: 8000, endMs: 24000 }, { verseStart: 2, verseEnd: 3, startMs: 24000, endMs: 41000 }] }]]);
    expect(chapterTimes(null, 'RUT').size).toBe(0);
  });

  it('makes a library timing named by the recording and the numbering, marked by hand', () => {
    const v11n = 'a'.repeat(64);
    const doc = timingDoc('RUT', 1, v11n, { url, segments: [{ verseStart: 1, verseEnd: 1, startMs: 8000, endMs: 24000 }] }, { sha256: 'b'.repeat(64), durationMs: 268728, bytes: 1188260 });
    expect(doc).toEqual({
      format: 'timing@1', book: 'RUT', chapter: 1, versification: v11n,
      audio: { sha256: 'b'.repeat(64), durationMs: 268728, bytes: 1188260, codec: 'mp3', source: { url } },
      introEndMs: 8000, segments: [{ verseStart: 1, verseEnd: 1, startMs: 8000, endMs: 24000 }], source: 'manual', deps: [v11n]
    });
    expect(validateDoc(doc as unknown as Record<string, unknown>)).toBeNull();
  });
});

describe('Aquifer\'s Bibles: their numbering', () => {
  it('gives a whole Bible the library numbering its chapters fit', () => {
    for (const n of ['eng', 'org', 'rso'] as const) {
      const books = wholeBible(systems[n]);
      expect(HAS_66(books)).toBe(true);
      expect(isPartial(books, systems.eng)).toBe(n !== 'eng' && books.some((b) => b.chapters.length < (systems.eng[b.book]?.length ?? 0)));
      expect(numberingOf(books, systems)).toBe(n);
    }
  });

  it('calls a Bible English that parts from it only where 2 Corinthians 13 or Revelation 12 ends, as decision 198 does', () => {
    expect(numberingOf(wholeBible(systems.eng, (b, c, l) => ((b === '2CO' && c === 13) || (b === 'REV' && c === 12) ? l - 1 : l)), systems)).toBe('eng');
  });

  it('gives a Bible the numbering it parts from only at a few chapters\' ends, by a few verses, and none when it parts more', () => {
    // Bislama joins Genesis 1:31 to 2:1; the Van Dyck has a 1 Timothy 6:22; the World English Bible Updated moves Romans 16:25-27 to 14:24-26.
    const near = new Map([['GEN 1', -1], ['1TI 6', 1], ['ROM 14', NEAR_VERSES], ['ROM 16', -NEAR_VERSES]]);
    expect(numberingOf(wholeBible(systems.eng, (b, c, l) => l + (near.get(`${b} ${c}`) ?? 0)), systems)).toBe('eng');
    // Another count of verses at more chapters than one in a hundred (1,189 chapters: 11), or by more than NEAR_VERSES, is another numbering.
    const psalms = (upTo: number) => (b: string, c: number, l: number) => (b === 'PSA' && c >= 2 && c <= upTo ? l + 1 : l);
    expect(numberingOf(wholeBible(systems.eng, psalms(12)), systems)).toBe('eng');
    expect(numberingOf(wholeBible(systems.eng, psalms(13)), systems)).toBeNull();
    expect(numberingOf(wholeBible(systems.eng, (b, c, l) => (b === 'JOB' && c === 40 ? l + NEAR_VERSES + 1 : l)), systems)).toBeNull();
    // A Gospel of 16 chapters may part at two.
    const mark = wholeBible(systems.eng).filter((b) => b.book === 'MRK');
    const markPlus = (at: number[]) => mark.map((b) => ({ ...b, chapters: b.chapters.map((c) => (at.includes(c.chapter) && c.verses ? { ...c, verses: [...c.verses, [c.verses.length + 1, c.verses.length + 1, 'w'] as [number, number, string]] } : c)) }));
    expect(numberingOf(markPlus([9, 10]), systems)).toBe('eng');
    expect(numberingOf(markPlus([4, 9, 10]), systems)).toBeNull();
  });

  it('gives a Bible of passages the first numbering none of its verses lies past, and fits nothing to a numbering the library lacks', () => {
    const passage = (book: string, chapter: number, last: number): SourceBookDoc => ({ format: 'sourceBook@1', book, deps: [], chapters: [{ chapter, verses: Array.from({ length: last }, (_, v) => [v + 1, v + 1, 'w'] as [number, number, string]) }] });
    expect(numberingOf([passage('JHN', 3, 16)], systems)).toBe('eng');
    // Joel has three chapters in English and four in the Hebrew numbering.
    expect([systems.eng['JOL']?.length, systems.org['JOL']?.length]).toEqual([3, 4]);
    expect(numberingOf([passage('JOL', 4, 5)], systems)).toBe('org');
    expect(numberingOf(wholeBible(systems.eng), { ...systems, eng: {}, org: {}, vul: {}, rsc: {}, rso: {}, lxx: {} })).toBeNull();
  });
});

describe('Aquifer\'s Bibles: the source', () => {
  const irv: BibleEdition = { resource_code: 'IndianRevisedVersion', language: 'hin', aquifer_type: 'Bible', license_slug: 'cc-by-sa-4.0', license_label: 'CC BY-SA 4.0', publisher_name: 'Bridge Connectivity Solutions' };
  const meta = { title: 'Hindi Indian Revised Version', short_name: 'IRV', license_info: { copyright: { dates: '2019', holder: { name: 'Bridge Connectivity Solutions' } } } };
  const hash = (c: string) => c.repeat(64);

  it('credits each Bible as its licence asks, and names it shortly', () => {
    expect(bibleCredit(irv, meta)).toBe('© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0');
    expect(bibleCredit({ ...irv, license_label: undefined, publisher_name: 'Berean' }, { license_info: { licenses: [{ eng: { name: 'Public Domain CC0' } }] } })).toBe('Berean, Public Domain CC0');
    expect(bibleAbbreviation(irv, meta)).toBe('IRV');
    expect(bibleAbbreviation({ ...irv, resource_code: 'ChineseUnionVersionSimplified' }, {})).toBe('CUVS');
  });

  it('is a library source of its books in canon order, to keep offline, with the recording\'s credit only when it has one', () => {
    const s = bibleSource(irv, meta, hash('a'), [{ book: 'RUT', name: 'रूत', doc: hash('c') }, { book: 'GEN', name: 'उत्पत्ति', doc: hash('b') }], true);
    expect(s.itemId).toBe('aquifer-bible.hin.indianrevisedversion');
    expect(s.doc).toMatchObject({
      format: 'source@1', name: 'Hindi Indian Revised Version', abbreviation: 'IRV', language: 'hin', versification: hash('a'), provider: { kind: 'library' }, offline: 'allowed',
      copyright: { text: '© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0', audio: '© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0' }, license: 'CC BY-SA 4.0',
      books: [{ book: 'GEN', name: 'उत्पत्ति', doc: hash('b') }, { book: 'RUT', name: 'रूत', doc: hash('c') }]
    });
    expect(s.doc.deps).toEqual([hash('a'), hash('b'), hash('c')]);
    expect(validateDoc(s.doc as unknown as Record<string, unknown>)).toBeNull();
    expect(s.description).toBe('Hindi Indian Revised Version, from Bible Aquifer: its text and a recording of each chapter, which can be kept offline. © 2019 Bridge Connectivity Solutions, CC BY-SA 4.0.');
    expect(bibleSource(irv, meta, hash('a'), [], false).doc.copyright).toEqual({ text: '© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0' });
  });
});

// Bibles from eBible.org (docs/decisions/2026-12-08-ebible-bibles-come-in-with-their-licences.md):
// its list of Bibles, a Bible's licence from its copyright page, a book from
// USFM, the zip it comes in, its numbering, and a run that builds a language
// a part.
import { canonicalJson, validateDoc, type SourceBookDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { beforeEach, describe, expect, it } from 'vitest';
import { lastVersesOfDoc, NUMBERINGS, type Numbering } from '../../../server/aquiferBibles';
import { csvRows, ebibleCatalog, ebibleChunk, ebibleLicence, ebiblesIn, ebibleSource, numberingByOverruns, usfmBook, type EbibleRow } from '../../../server/ebibleBibles';
import { continueEbible, EBIBLE_AGAIN, ebibleCovered, EBIBLE_NEXT_MS, ebibleToReadAgain, forgetEbibleCatalog, type EbibleRun } from '../../../server/ebibleImport';
import { checkImports, importStep, publishStaffImports, type CheckJob, type ImportedItem, type OpenRun } from '../../../server/publisherImport';
import { zipEntries, zipFile } from '@langquest-next/own-content/zip';
import type { LastVerses } from '../../../server/bibleNumberings';
import { languoidTable, LANGUOIDS } from './fakeLanguoids';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const lib = (n: string) => readFileSync(new URL(`../../../library/versifications/${n}`, import.meta.url), 'utf8');
const systems = Object.fromEntries(NUMBERINGS.map((n) => [n, lastVersesOfDoc(JSON.parse(lib(`${n}.json`)) as { maxVerses: Record<string, (string | number)[]> })])) as Record<Numbering, LastVerses>;

/** A zip archive as eBible packs one: each file deflated, or stored when `stored` names it. */
function zip(files: Record<string, string>, stored: string[] = []): Uint8Array<ArrayBuffer> {
  const parts: Buffer[] = [];
  const dir: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, 'utf8');
    const keep = stored.includes(name);
    const data = keep ? raw : deflateRawSync(raw);
    const n = Buffer.from(name, 'utf8');
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(keep ? 0 : 8, 8);
    local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(keep ? 0 : 8, 10);
    central.writeUInt32LE(data.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(n.length, 28); central.writeUInt32LE(offset, 42);
    parts.push(local, n, data);
    dir.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const size = dir.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(dir.length / 2, 8); end.writeUInt16LE(dir.length / 2, 10);
  end.writeUInt32LE(size, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, ...dir, end]));
}

const RUTH = String.raw`\id RUT Test Bible
\ide UTF-8
\h Rutu
\toc1 Kitabu cha Rutu
\toc2 Rut
\mt1 Rutu
\ip Utangulizi, si maandiko.
\c 1
\s1 Elimeleki na jamaa yake
\p
\v 1 \w Siku|strong="H3117"\w* za waamuzi\f + \fr 1:1 \ft Maelezo\f* kulikuwa na njaa.\x - \xo 1:1 \xt Amu 2:16\x*
\v 2-3 Mstari wa \+wj pamoja\+wj*~hapa //na pale.
\q1
\v 4a Sehemu ya kwanza
\q2
\v 4b sehemu ya pili \va 5\va*
\v 5 \f + \ft Mstari huu uko katika maandishi mengine tu.\f*
\c 2
\v 1 Naomi alikuwa na \qs Sela\qs* jamaa.
`;

const MARK = String.raw`\id MRK
\h Marko
\c 1
\p
\v 1 Mwanzo wa Habari Njema.
`;

const NC_ND_PAGE = `<html><body><h1>Biblia</h1><h2>The New Testament in Test</h2>
<p>copyright © 2009 <a href="https://wycliffe.org/">Wycliffe Bible Translators, Inc.</a><br />
Language: <a href='http://www.ethnologue.org/language/aai'>Miniafia</a><br />
Contributor: SIL PNG<br />
</p>
<p>This translation is made available to you under the terms of the
<a href='http://creativecommons.org/licenses/by-nc-nd/4.0/'>Creative Commons Attribution-Noncommercial-No Derivatives license 4.0.</a></p>
<ul><li>You do not change any of the words or punctuation of the Scriptures.</li></ul></body></html>`;
const PD_PAGE = '<html><body><h1>The World English Bible</h1><p>The World English Bible is in the Public Domain. That means that it is not copyrighted.</p></body></html>';
const ALL_RIGHTS_PAGE = '<html><body><p>copyright © 2019 Wycliffe Bible Translators, Inc.<br/>Language: Pacoh<br/>Contributor: Wycliffe Bible Translators, Inc. All rights reserved.</p></body></html>';

describe('eBible\'s list of Bibles', () => {
  it('reads quoted fields with commas and doubled quotes, and drops a row with no usable id or code', () => {
    expect(csvRows('﻿"a","b, c"\r\n"say ""hi""",2\n\n')).toEqual([['a', 'b, c'], ['say "hi"', '2']]);
    const rows = ebibleCatalog([
      '"languageCode","translationId","title","shortTitle","description","downloadable","OTbooks","NTbooks","UpdateDate","sourceDate"',
      '"aai","aai","Tur, Gewasin","Minaifia NT","The NT","True","0","27","2026-03-09","2013-01-05"',
      '"eng","engbsb","Berean Standard Bible","BSB","","True","39","27","",""',
      '"x1","bad id!","No","","","True","0","1","",""'
    ].join('\n'));
    expect(rows).toEqual([
      { id: 'aai', language: 'aai', title: 'Tur, Gewasin', shortTitle: 'Minaifia NT', description: 'The NT', downloadable: true, books: 27, updated: '2026-03-09' },
      { id: 'engbsb', language: 'eng', title: 'Berean Standard Bible', shortTitle: 'BSB', description: '', downloadable: true, books: 66, updated: '' }
    ]);
    // LangQuest offers the Berean Standard Bible already.
    expect(ebiblesIn(rows, 'eng')).toEqual([]);
  });

  it('files a Bible eBible gives a wrong language code under the right one', () => {
    const rows = ebibleCatalog('"languageCode","translationId","title"\n"lng","lrg","Larrakia Christmas Story"\n"plj","plj","Zul"');
    expect(rows.map((r) => r.language)).toEqual(['lrg', 'zlu']);
  });
});

describe('a Bible\'s licence', () => {
  it('reads the Creative Commons licence the copyright page links to, with the credit to show', () => {
    expect(ebibleLicence(NC_ND_PAGE)).toEqual({
      slug: 'cc-by-nc-nd', label: 'CC BY-NC-ND 4.0',
      credit: 'copyright © 2009 Wycliffe Bible Translators, Inc.; Language: Miniafia; Contributor: SIL PNG'
    });
    expect(ebibleLicence(NC_ND_PAGE.replace('by-nc-nd/4.0', 'by-sa/3.0'))?.label).toBe('CC BY-SA 3.0');
    expect(ebibleLicence('<p>© 2020 X</p><a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0</a>')).toMatchObject({ slug: 'cc0', credit: '© 2020 X' });
  });

  it('takes the public domain, and leaves out a Bible whose page grants no licence', () => {
    expect(ebibleLicence(PD_PAGE)).toEqual({ slug: 'public-domain', label: 'Public domain', credit: 'Public domain' });
    expect(ebibleLicence(ALL_RIGHTS_PAGE)).toBeNull();
    expect(ebibleLicence('<p>Used by permission.</p>')).toBeNull();
  });
});

describe('a book from USFM', () => {
  it('keeps the words and punctuation, with no notes, cross references, headings, introduction or word attributes', () => {
    const b = usfmBook(RUTH)!;
    expect(b.name).toBe('Rutu');
    expect(b.doc.book).toBe('RUT');
    expect(b.doc.chapters.map((c) => c.verses)).toEqual([
      [[1, 1, 'Siku za waamuzi kulikuwa na njaa.'], [2, 3, 'Mstari wa pamoja hapa na pale.'], [4, 4, 'Sehemu ya kwanza sehemu ya pili']],
      [[1, 1, 'Naomi alikuwa na Sela jamaa.']]
    ]);
    expect(validateDoc(b.doc as unknown as Record<string, unknown>)).toBeNull();
  });

  it('reads what its first reader lost: a verse right after a heading, a table\'s numbers', () => {
    expect(usfmBook('\\id MRK\n\\c 1\n\\s1 John\n\\v 1 The start\n\\s1 Jesus\n\\v 2 The next')!.doc.chapters[0]!.verses).toEqual([[1, 1, 'The start'], [2, 2, 'The next']]);
    expect(usfmBook('\\id EZR\n\\c 2\n\\tr \\tc1 \\v 3 Parosh \\tcr2 2,172')!.doc.chapters[0]!.verses).toEqual([[3, 3, 'Parosh 2,172']]);
  });

  it('opens a paragraph for a verse that comes straight after its chapter, and leaves out a file of none of the 66 books', () => {
    expect(usfmBook(MARK)!.doc.chapters[0]!.verses).toEqual([[1, 1, 'Mwanzo wa Habari Njema.']]);
    expect(usfmBook(String.raw`\id FRT\n\p Front matter`)).toBeNull();
    expect(usfmBook(String.raw`\id GLO\n\c 1\n\p\n\v 1 Word`)).toBeNull();
  });
});

describe('a zip archive', () => {
  it('lists its files and gives each, deflated or stored', async () => {
    const z = zip({ '08-RUTtest.usfm': RUTH, 'copr.htm': PD_PAGE }, ['copr.htm']);
    const entries = zipEntries(z);
    expect(entries.map((e) => [e.name, e.method, e.size])).toEqual([['08-RUTtest.usfm', 8, Buffer.byteLength(RUTH)], ['copr.htm', 0, PD_PAGE.length]]);
    expect(new TextDecoder().decode(await zipFile(z, entries[0]!))).toBe(RUTH);
    expect(new TextDecoder().decode(await zipFile(z, entries[1]!))).toBe(PD_PAGE);
    expect(() => zipEntries(new TextEncoder().encode('not a zip'))).toThrow(/not a zip/);
  });
});

describe('a numbering when the library\'s own test finds none', () => {
  const book = (b: string, chapters: Record<number, number>): SourceBookDoc => ({
    format: 'sourceBook@1', book: b, deps: [],
    chapters: Object.entries(chapters).map(([c, last]) => ({ chapter: Number(c), verses: Array.from({ length: last }, (_, i) => [i + 1, i + 1, 'w'] as [number, number, string]) }))
  });
  const english = (b: string, skip: Record<number, number> = {}) => book(b, Object.fromEntries(systems.eng[b]!.map((last, i) => [i + 1, skip[i + 1] ?? last])));

  it('reads chapters that stop early as verses left out, and a few that run a little past as the same numbering', () => {
    // John 7:53 left out, 2 Corinthians 11:15-33 only a note, Romans 16:25-27 at the end of Romans 14.
    const books = [english('JHN', { 7: 52 }), english('2CO', { 11: 14 }), english('ROM', { 14: 26, 16: 24 })];
    expect(numberingByOverruns(books, systems)).toBe('eng');
  });

  it('finds none for a Bible that runs far past a chapter\'s end, or has a chapter the numbering lacks', () => {
    expect(numberingByOverruns([english('MAL', { 3: 30 })], systems)).toBeNull();
    expect(numberingByOverruns([book('JOL', { 1: 20, 2: 32, 3: 21, 4: 21, 5: 3 })], systems)).toBeNull();
  });
});

describe('a Bible\'s library source', () => {
  it('names eBible and the Bible\'s page, with its licence and credit, and may be kept offline', () => {
    const row = ebibleCatalog('"languageCode","translationId","title","shortTitle","downloadable","NTbooks"\n"aai","aai","Tur Gewasin","Minaifia NT","True","27"')[0]!;
    const s = ebibleSource(row, ebibleLicence(NC_ND_PAGE)!, sha('v11n'), [{ book: 'MRK', name: 'Mak', doc: sha('b2') }, { book: 'MAT', name: 'Mat', doc: sha('b1') }]);
    expect(s.itemId).toBe('ebible.aai.aai');
    expect(s.doc).toMatchObject({
      name: 'Tur Gewasin', abbreviation: 'aai', language: 'aai', offline: 'allowed', license: 'CC BY-NC-ND 4.0',
      copyright: { text: 'copyright © 2009 Wycliffe Bible Translators, Inc.; Language: Miniafia; Contributor: SIL PNG. CC BY-NC-ND 4.0. Source: https://ebible.org/aai/' }
    });
    expect(s.doc.books.map((b) => b.book)).toEqual(['MAT', 'MRK']);
    expect(s.description).toBe('Tur Gewasin (Minaifia NT), from eBible.org (https://ebible.org/aai/): its text, which can be kept offline. CC BY-NC-ND 4.0.');
    expect(validateDoc(s.doc as unknown as Record<string, unknown>)).toBeNull();
    // Another Bible of the language with the same title: the short title tells them apart.
    const twin = ebibleSource(row, ebibleLicence(NC_ND_PAGE)!, sha('v11n'), [], true);
    expect([twin.name, twin.doc.description]).toEqual(['Tur Gewasin (Minaifia NT)', 'Tur Gewasin (Minaifia NT), from eBible.org (https://ebible.org/aai/): its text, which can be kept offline.']);
  });
});

/** eBible as a run reads it: its list, three Bibles in Swahili (one with no licence), a duplicate of LangQuest's, and a page that is gone. */
function fakeEbible() {
  const asked: { url: string; agent: string | null }[] = [];
  const csv = [
    '"languageCode","translationId","title","shortTitle","description","downloadable","OTbooks","NTbooks","UpdateDate","sourceDate"',
    '"swh","swhulb","Biblia Takatifu","Swahili ULB","","True","1","1","2021-03-16",""',
    '"swh","swhNC","Biblia Takatifu","Swahili NC","","True","1","0","2024-01-01",""',
    '"swh","swhAR","Biblia AR","","","True","0","1","2020-01-01",""',
    '"swh","swhonen","Biblica Swahili","","","True","39","27","2024-01-01",""',
    '"eng","engbsb","Berean Standard Bible","","","True","39","27","2026-01-01",""',
    '"aai","aai","Gone","","","True","0","27","2026-01-01",""'
  ].join('\n');
  const files: Record<string, Uint8Array<ArrayBuffer> | string> = {
    'https://ebible.org/Scriptures/translations.csv': csv,
    'https://ebible.org/swhulb/copyright.htm': PD_PAGE,
    'https://ebible.org/Scriptures/swhulb_usfm.zip': zip({ '00-FRT.usfm': String.raw`\id FRT`, '08-RUT.usfm': RUTH, '42-MRK.usfm': MARK }),
    'https://ebible.org/swhNC/copyright.htm': NC_ND_PAGE,
    'https://ebible.org/Scriptures/swhNC_usfm.zip': zip({ '08-RUT.usfm': RUTH }),
    'https://ebible.org/swhAR/copyright.htm': ALL_RIGHTS_PAGE
  };
  const fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    asked.push({ url, agent: new Headers(init?.headers).get('user-agent') });
    const body = files[url];
    return body === undefined ? new Response('', { status: 404 }) : new Response(body);
  }) as typeof globalThis.fetch;
  return { fetch, asked, files };
}

/** The database as an eBible run sees it: the library's numberings, the run's documents and the world's language list. */
function fakeDb() {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const bodies = new Map<string, string>();
  const sb = {
    from: languoidTable([...LANGUOIDS, { code: 'swh', id: '00000000-0000-4000-8000-000000000501' }]).from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      switch (fn) {
        case 'library_docs_for_publisher': {
          const n = /^langquest\.versification\.(\w+)$/.exec(String(args['p_item']))?.[1];
          if (!n || !NUMBERINGS.includes(n as Numbering)) return { data: [], error: null };
          const body = canonicalJson(JSON.parse(lib(`${n}.json`)) as object);
          return { data: [{ hash: sha(body), body, is_current: true }], error: null };
        }
        case 'import_run_put_documents': return { data: (args['p_bodies'] as string[]).map((b) => { bodies.set(sha(b), b); return sha(b); }), error: null };
        default: return { data: true, error: null };
      }
    }
  } as unknown as SupabaseClient;
  return { sb, calls, bodies, last: (fn: string) => calls.filter((c) => c.fn === fn).at(-1)?.args };
}

const ebibleRun = (languages: string[]): OpenRun => ({ id: 'run-e', orgId: 'langquest', importer: 'ebible', source: 'ebible.org', options: { languages }, cursor: {}, done: 0, total: null });

describe('an eBible run', () => {
  beforeEach(() => forgetEbibleCatalog());

  it('builds a language a Bible a step, leaves out one with no licence and those LangQuest has, and remembers each release', async () => {
    const net = fakeEbible();
    const db = fakeDb();
    let r: OpenRun | null = ebibleRun(['swh', 'eng', 'aai']);
    let steps = 0;
    while (r) { r = await importStep(db.sb, { fetch: net.fetch }, r); steps++; }
    // Swahili's three Bibles take three steps; English has only a duplicate, "aai"'s page is gone, and the last step finishes.
    expect(steps).toBe(6);
    const manifest = db.last('import_run_finish')!['p_manifest'] as ImportedItem[];
    expect(manifest.map((i) => [i.itemId, i.name, i.count, i.language])).toEqual([
      ['ebible.swh.swhnc', 'Biblia Takatifu (Swahili NC)', 1, 'swh'], ['ebible.swh.swhulb', 'Biblia Takatifu (Swahili ULB)', 2, 'swh']
    ]);
    expect(db.calls.filter((c) => c.fn === 'import_run_put_part').map((c) => c.args)).toEqual([
      { p_run: 'run-e', p_part: 'swh', p_ids: ['swhar@2020-01-01', 'swhnc@2024-01-01', 'swhulb@2021-03-16'] }
    ]);
    const docs = [...db.bodies.values()].map((b) => JSON.parse(b) as Record<string, unknown>);
    const ulb = docs.find((d) => d['format'] === 'source@1' && d['abbreviation'] === 'swhulb')!;
    expect(ulb).toMatchObject({
      name: 'Biblia Takatifu (Swahili ULB)', language: 'swh', languoid: { id: '00000000-0000-4000-8000-000000000501', code: 'swh' },
      license: 'Public domain', offline: 'allowed', versification: sha(canonicalJson(JSON.parse(lib('eng.json')) as object))
    });
    expect(validateDoc(ulb)).toBeNull();
    const rut = JSON.parse(db.bodies.get((ulb['books'] as { doc: string }[])[0]!.doc)!) as SourceBookDoc;
    expect(rut.chapters[0]!.verses![0]).toEqual([1, 1, 'Siku za waamuzi kulikuwa na njaa.']);
    // The list is read once; every request names the importer; the all-rights Bible's zip is never asked for.
    expect(net.asked.filter((a) => a.url.endsWith('translations.csv'))).toHaveLength(1);
    expect(net.asked.every((a) => a.agent?.startsWith('LangQuest-Importer/'))).toBe(true);
    expect(net.asked.some((a) => a.url.includes('swhAR_usfm'))).toBe(false);
  });

  it('fails with a plain reason when no language has a Bible LangQuest can share', async () => {
    const db = fakeDb();
    let r: OpenRun | null = ebibleRun(['eng']);
    while (r) r = await importStep(db.sb, { fetch: fakeEbible().fetch }, r);
    expect(db.last('import_run_fail')!['p_failure']).toBe('eBible.org has no Bible LangQuest can share in eng.');
  });

  it('finds a Bible eBible added or changed since the published import', async () => {
    const net = fakeEbible();
    const db = fakeDb();
    const jobs: CheckJob[] = [{ orgId: 'langquest', importer: 'ebible', source: 'ebible.org', parts: { swh: ['swhulb@2021-03-16', 'swhnc@2023-01-01'], eng: [] } }];
    const answers: Record<string, unknown>[] = [];
    const sb = { rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'import_check_next') return { data: jobs.shift() ?? null, error: null };
      if (fn === 'import_check_save') { answers.push(args); return { data: true, error: null }; }
      return db.sb.rpc(fn, args);
    } } as unknown as SupabaseClient;
    await checkImports(sb, { fetch: net.fetch });
    expect(answers[0]!['p_found']).toEqual({ swh: { added: 1, updated: 1 } });
  });
});

describe('eBible\'s languages, a run at a time', () => {
  beforeEach(() => forgetEbibleCatalog());
  const row = (language: string, id: string): EbibleRow => ({ id, language, title: id, shortTitle: '', description: '', downloadable: true, books: 27, updated: '' });

  it('takes the next languages no run took, 40 at most and 120 Bibles between them, but always one', () => {
    const rows = [...Array.from({ length: 45 }, (_, i) => row(`a${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`, `b${i}`))];
    expect(ebibleChunk(rows, new Set())).toHaveLength(40);
    expect(ebibleChunk(rows, new Set(ebibleChunk(rows, new Set())))).toHaveLength(5);
    const english = Array.from({ length: 130 }, (_, i) => row('eng', `eng${i}`));
    expect(ebibleChunk([...english, row('fra', 'fra1')], new Set())).toEqual(['eng']);
    expect(ebibleChunk([...english, row('fra', 'fra1')], new Set(['eng']))).toEqual(['fra']);
    expect(ebibleChunk([row('aai', 'aai')], new Set(['aai']))).toEqual([]);
  });

  const run = (languages: string[], at: Partial<EbibleRun> = {}): EbibleRun =>
    ({ options: { languages }, requested_at: '2026-12-08T09:00:00Z', requested_by: 'staff: Caleb Koster', accepted_at: '2026-12-08T10:00:00Z', failed_at: null, withdrawn_at: null, ...at });

  it('counts the languages of published runs, not of failed or withdrawn ones, and none while a run is open', () => {
    expect(ebibleCovered([run(['aai']), run(['eng'], { accepted_at: null, failed_at: 'x' }), run(['fra'], { accepted_at: null, withdrawn_at: 'x' })])).toEqual(new Set(['aai']));
    expect(ebibleCovered([run(['aai']), run(['eng'], { accepted_at: null })])).toBeNull();
  });

  /** The database as the schedule reads LangQuest's eBible runs, and what it asked for. */
  function chainDb(runs: EbibleRun[]) {
    const asked: Record<string, unknown>[] = [];
    const q = { select: () => q, eq: () => q, order: () => Promise.resolve({ data: runs, error: null }) };
    const sb = {
      from: (table: string) => { if (table !== 'import_runs') throw new Error(table); return q; },
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === 'import_publish_staff_runs') return { data: 1, error: null };
        if (fn === 'import_request_staff') { asked.push(args); return { data: { ok: true }, error: null }; }
        return { data: null, error: null };
      }
    } as unknown as SupabaseClient;
    return { sb, asked };
  }
  const soon = () => Date.parse('2026-12-08T10:05:00Z');
  /** The run that read again every language that had to be. */
  const again = run([...EBIBLE_AGAIN], { requested_at: '2026-12-31T01:00:00Z' });

  it('asks for the next languages once a staff run is published, as the same person, and stops when every language is taken', async () => {
    const net = fakeEbible();
    const db = chainDb([again, run(['aai', 'eng'])]);
    expect(await publishStaffImports(db.sb, { fetch: net.fetch, now: soon })).toBe(1);
    expect(db.asked).toEqual([{ p_org: 'langquest', p_importer: 'ebible', p_options: { languages: ['swh'] }, p_by: 'Caleb Koster' }]);
    expect(await continueEbible(chainDb([again, run(['aai', 'eng', 'swh'])]).sb, { fetch: net.fetch, now: soon })).toEqual([]);
  });

  it('asks for nothing when no staff run started eBible, one is open, or the latest was published long ago', async () => {
    const net = fakeEbible();
    const later = () => Date.parse('2026-12-08T10:00:00Z') + EBIBLE_NEXT_MS + 1;
    for (const [runs, now] of [
      [[], soon], [[run(['aai'], { requested_by: 'an admin' })], soon], [[again, run(['eng'], { accepted_at: null })], soon], [[again, run(['aai'])], later],
      [[run(['aai'], { accepted_at: null, failed_at: 'x' })], soon], [[run(['aai']), run(['eng'], { accepted_at: null })], later]
    ] as const) {
      const db = chainDb([...runs]);
      expect(await continueEbible(db.sb, { fetch: net.fetch, now })).toEqual([]);
      expect(db.asked).toEqual([]);
    }
    expect(net.asked).toEqual([]);
  });

  it('reads again, once and before anything new, the languages whose Bibles the first reader got wrong', async () => {
    const later = () => Date.parse('2026-12-31T00:00:00Z');
    const list = (langs: readonly string[]) => (async () => new Response(['languageCode,translationId,title,downloadable,NTbooks', ...langs.map((l) => `${l},${l}x,T,True,27`)].join('\n'))) as typeof globalThis.fetch;
    const deps = { fetch: list([...EBIBLE_AGAIN, 'aai']), now: later };
    const first = chainDb([run(['aai', ...EBIBLE_AGAIN])]);
    const asked = await continueEbible(first.sb, deps);
    expect(asked).toHaveLength(40);
    expect(first.asked[0]).toMatchObject({ p_importer: 'ebible', p_by: 'Caleb Koster' });
    const second = run(asked, { requested_at: '2026-12-31T00:00:00Z', accepted_at: '2026-12-31T00:30:00Z' });
    const rest = await continueEbible(chainDb([run(['aai', ...EBIBLE_AGAIN]), second]).sb, deps);
    expect([...asked, ...rest].sort()).toEqual([...EBIBLE_AGAIN].sort());
    // One run at a time, and a failed one stops the chain, as every run of eBible's does.
    expect(ebibleToReadAgain([run(asked, { requested_at: '2026-12-31T00:00:00Z', accepted_at: null })])).toBeNull();
    expect(await continueEbible(chainDb([run(['aai']), run(asked, { requested_at: '2026-12-31T00:00:00Z', accepted_at: null, failed_at: 'x' })]).sb, deps)).toEqual([]);
    expect(ebibleToReadAgain([run([...EBIBLE_AGAIN], { requested_at: '2026-12-31T00:00:00Z' })])).toEqual(new Set());
  });
});

// Bibles from the Digital Bible Library with an organization's own key
// (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md):
// the key's signature, a book from USX 2 and 3, the numbering from a
// versification file, the Worker's door, and a run that builds two Bibles.
import { canonicalJson, validateDoc, type SourceBookDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash, createHmac } from 'node:crypto';
import { readBeside } from '../../../scripts/testFiles';
import { describe, expect, it } from 'vitest';
import { handleDbl, sheetList, type DblDoorDeps } from '../worker/dbl';
import { lastVersesOfDoc, NUMBERINGS, type Numbering } from '../../../server/aquiferBibles';
import { dblAuthorization, listEntries, type DblEntry, type DblKey } from '../../../server/dblApi';
import { audioChapterOf, audioFiles, dblLanguage, dblSource, numberingOfVrs, textFiles, usxBook, vrsLastVerses, withAudio } from '../../../server/dblBibles';
import { checkImports, importStep, type CheckJob, type ImportedItem, type KeptStream, type OpenRun } from '../../../server/publisherImport';
import type { LastVerses } from '../../../server/bibleNumberings';
import { languoidTable, LANGUOIDS } from './fakeLanguoids';

const KEY: DblKey = { token: 'A1B2C3D4E5F6A7B8', secret: 'SeCrEt0123456789' };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const lib = (n: string) => readBeside(`../../../library/versifications/${n}`, import.meta.url);
const systems = Object.fromEntries(NUMBERINGS.map((n) => [n, lastVersesOfDoc(JSON.parse(lib(`${n}.json`)) as { maxVerses: Record<string, (string | number)[]> })])) as Record<Numbering, LastVerses>;

const USX3 = `<?xml version="1.0" encoding="utf-8"?>
<usx version="3.0">
  <book code="RUT" style="id">- Test Bible</book>
  <para style="h">Rutu</para>
  <para style="toc2">Rut</para>
  <para style="mt1">Kitabu cha Rutu</para>
  <chapter number="1" style="c" sid="RUT 1"/>
  <para style="s1">Elimeleki na jamaa yake</para>
  <para style="p"><verse number="1" style="v" sid="RUT 1:1"/>Siku za &amp; waamuzi<note caller="+" style="f"><char style="fr">1.1 </char><char style="ft">Maelezo</char></note> kulikuwa na njaa.<verse eid="RUT 1:1"/>
    <verse number="2-3" style="v" sid="RUT 1:2-3"/>Mstari wa <char style="wj">pamoja</char> hapa.<verse eid="RUT 1:2-3"/></para>
  <para style="q1"><verse number="4a" style="v" sid="RUT 1:4a"/>Sehemu ya kwanza<verse eid="RUT 1:4a"/></para>
  <para style="q2"><verse number="4b" style="v" sid="RUT 1:4b"/>sehemu ya pili<char style="va">5</char><verse eid="RUT 1:4b"/></para>
  <chapter eid="RUT 1"/>
  <chapter number="2" style="c" sid="RUT 2"/>
  <para style="p"><verse number="1" style="v" sid="RUT 2:1"/>Naomi alikuwa na jamaa.<verse eid="RUT 2:1"/></para>
  <chapter eid="RUT 2"/>
</usx>`;

const USX2 = `<usx version="2.5">
<book code="RUT" style="id">Test</book>
<para style="h">Ruth</para>
<chapter number="1" style="c" />
<para style="p"><verse number="1" style="v" />In the days<note style="x" caller="-"><char style="xo">1:1</char><char style="xt">Judg 2</char></note> of the judges.
<verse number="2" style="v" />The man's name was Elimelech.</para>
<para style="b" />
<para style="q1">A line of a poem</para>
<figure style="fig" file="x.jpg">A picture</figure>
</usx>`;

describe('the key\'s signature', () => {
  it('signs the method, the path and the picked headers with the key, as DBL\'s steps say', async () => {
    const want = (signing: string) => createHmac('sha1', KEY.token).update(signing + KEY.secret.toLowerCase()).digest('hex');
    expect(await dblAuthorization(KEY, 'get', '/v1/content-entry-ids'))
      .toBe(`version=v1,token=${KEY.token},signature=${want('GET /v1/content-entry-ids\n\n\n')}`);
    // content-type, date and x-dbl-* headers in name order; others are not signed.
    expect(await dblAuthorization(KEY, 'GET', '/v1/x', { 'X-DBL-Zed': ' 2 ', Date: 'Thu, 03 Dec 2026 10:00:00 GMT', accept: 'json', 'x-dbl-alpha': '1' }))
      .toBe(`version=v1,token=${KEY.token},signature=${want('GET /v1/x\n\nThu, 03 Dec 2026 10:00:00 GMT\nx-dbl-alpha:1\nx-dbl-zed:2\n')}`);
  });
});

describe('a DBL Bible\'s books', () => {
  it('reads a USX 3 book: its name, bridges and verse parts as one row, no notes, headings or alternate numbers', () => {
    const b = usxBook(USX3)!;
    expect(b.name).toBe('Rutu');
    expect(b.doc.book).toBe('RUT');
    expect(b.doc.chapters.map((c) => c.verses)).toEqual([
      [[1, 1, 'Siku za & waamuzi kulikuwa na njaa.'], [2, 3, 'Mstari wa pamoja hapa.'], [4, 4, 'Sehemu ya kwanza sehemu ya pili']],
      [[1, 1, 'Naomi alikuwa na jamaa.']]
    ]);
    expect(validateDoc(b.doc as unknown as Record<string, unknown>)).toBeNull();
  });

  it('reads a USX 2 book, whose verses have no end marks, and a verse that runs on into a poem', () => {
    const b = usxBook(USX2)!;
    expect(b.name).toBe('Ruth');
    expect(b.doc.chapters[0]!.verses).toEqual([[1, 1, 'In the days of the judges.'], [2, 2, 'The man\'s name was Elimelech. A line of a poem']]);
  });

  it('leaves out a book that is none of the 66, and one with no verse', () => {
    expect(usxBook(USX3.replace('code="RUT"', 'code="TOB"'))).toBeNull();
    expect(usxBook('<usx version="3.0"><book code="GEN" style="id"/><para style="h">Genesis</para></usx>')).toBeNull();
  });

  it('takes the numbering a versification file gives: each of the library\'s own files names its own numbering, English first', () => {
    const books = ['GEN', 'PSA', 'MAL', 'MAT', 'ACT', 'REV'];
    const got = NUMBERINGS.map((n) => numberingOfVrs(vrsLastVerses(lib(`paratext/${n}.vrs`)), books, systems));
    expect(got).toEqual(NUMBERINGS);
    // A file whose Ruth has a fifth chapter is none of them.
    expect(numberingOfVrs(vrsLastVerses('RUT 1:22 2:23 3:18 4:22 5:3\nRUT 1:1 = RUT 1:2'), ['RUT'], systems)).toBeNull();
    expect(vrsLastVerses('# a note\nRUT 1:22 2:23\n&RUT 1:1 = RUT 1:2\n-GEN 1:3')).toEqual({ RUT: [22, 23] });
  });

  it('takes the publication with the most books in USX, with its versification and licence', () => {
    const f = (uri: string) => ({ fileURI: uri, presignedURL: `https://files.test/${uri}` });
    const picked = textFiles({
      p1: [f('release/USX_1/RUT.usx')],
      p2: [f('release/USX_2/MAT.usx'), f('release/USX_2/RUT.usx'), f('release/USX_2/TOB.usx'), f('release/versification.vrs'), f('license.xml'), f('metadata.xml')],
      audio: [f('release/audio/RUT_001.mp3')]
    })!;
    expect([picked.publication, picked.books.map((b) => b.book), picked.versification?.fileURI, picked.license?.fileURI])
      .toEqual(['p2', ['RUT', 'MAT'], 'release/versification.vrs', 'license.xml']);
    expect(textFiles({ audio: [f('release/audio/RUT_001.mp3')] })).toBeNull();
  });

  it('makes a library source with the copyright as DBL states it, kept offline, under the organization\'s item', () => {
    expect([dblLanguage('swh-Latn'), dblLanguage('SWH'), dblLanguage(undefined)]).toEqual(['swh', 'swh', '']);
    const s = dblSource({ uid: '0123456789ABCDEF', name: 'Swahili Union Version', nameAbbreviation: 'SUV', copyrightStatement: '<p>© 1952, Bible Society of Kenya.</p><p>All rights reserved.</p>', primaryLicensorOrg: { name: 'Bible Society of Kenya' } },
      'swh', 'v11n-hash', [{ book: 'MAT', name: 'Mathayo', doc: 'm' }, { book: 'RUT', name: 'Rutu', doc: 'r' }]);
    expect(s.itemId).toBe('dbl.swh.0123456789abcdef');
    expect(s.doc).toMatchObject({ abbreviation: 'SUV', offline: 'allowed', provider: { kind: 'library' }, copyright: { text: '© 1952, Bible Society of Kenya. All rights reserved.' } });
    expect(s.doc.books.map((b) => b.book)).toEqual(['RUT', 'MAT']);
  });
});

/** DBL as its API answers one organization's key: two Bibles, the files of each, and its list. */
function fakeDbl(opts: { refuse?: boolean; preparing?: boolean } = {}) {
  const asked: string[] = [];
  const RUTH = '0123456789abcdef', GOSPEL = 'fedcba9876543210', HEARD = 'abcdefabcdef0001', MARK = 'abcdefabcdef0002';
  const vrs = lib('paratext/eng.vrs');
  const details: Record<string, object> = {
    [RUTH]: { uid: RUTH, name: 'Biblia Takatifu', nameAbbreviation: 'BT', medium: 'text', revision: 3, language: { isoCode: 'swh', name: 'Swahili' }, copyrightStatement: '<p>© 2020 Test Society</p>' },
    [GOSPEL]: { uid: GOSPEL, name: 'Injili', medium: 'text', revision: 1, language: { isoCode: 'swh-Latn', name: 'Swahili' } },
    [HEARD]: { uid: HEARD, name: 'Biblia Takatifu Sauti', medium: 'audio', revision: 4, language: { isoCode: 'swh', name: 'Swahili' }, copyrightStatement: '<p>℗ 2021 Test Sound</p>' },
    [MARK]: { uid: MARK, name: 'Mark Heard', medium: 'audio', revision: 1, language: { isoCode: 'eng', name: 'English' } }
  };
  // A recording's chapters: Ruth's four in DBL's own names (and an introduction, which is no chapter); Mark's first two as FCBH names them.
  const audio: Record<string, string[]> = {
    [HEARD]: ['release/audio/RUT/RUT_000.mp3', 'release/audio/RUT/RUT_001.mp3', 'release/audio/RUT/RUT_002.mp3', 'release/audio/RUT/RUT_003.mp3', 'release/audio/RUT/RUT_004.mp3', 'metadata.xml'],
    [MARK]: ['release/audio/B02___01_Mark________ENGTSTN2DA.mp3', 'release/audio/B02___02_Mark________ENGTSTN2DA.mp3']
  };
  const files: Record<string, string> = {
    [`https://files.test/${RUTH}/RUT.usx`]: USX3, [`https://files.test/${RUTH}/versification.vrs`]: vrs, [`https://files.test/${GOSPEL}/RUT.usx`]: USX2
  };
  const entries: DblEntry[] = [
    { uid: RUTH.toUpperCase(), name: 'Biblia Takatifu', medium: 'text', language: { isoCode: 'swh', name: 'Swahili' }, latestRevision: 3, primaryLicensorOrg: { name: 'Test Society' } },
    { uid: GOSPEL, name: 'Injili', medium: 'text', language: { isoCode: 'swh', name: 'Swahili' }, latestRevision: 1 },
    { uid: 'aaaaaaaaaaaaaaaa', name: 'Old', medium: 'text', language: { isoCode: 'eng' }, isObsolete: true },
    { uid: 'bbbbbbbbbbbbbbbb', name: 'Audio', medium: 'audio', language: { isoCode: 'eng' } },
    { uid: 'cccccccccccccccc', name: 'Afrikaans', medium: 'text', language: { isoCode: 'afr', name: 'Afrikaans' } }
  ];
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    asked.push(url.toString());
    if (url.host === 'files.test') {
      if (url.pathname.startsWith('/audio/')) return new Response(`ID3 bytes of ${url.pathname}`, { headers: { 'content-type': 'audio/mpeg' } });
      return files[url.toString()] ? new Response(files[url.toString()]) : new Response('no', { status: 404 });
    }
    const auth = new Headers(init?.headers).get('x-dbl-authorization');
    if (opts.refuse || auth !== await dblAuthorization(KEY, 'GET', url.pathname)) return Response.json({ error: 'no' }, { status: 401 });
    const m = /^\/v1\/content-entries\/([0-9a-f]{16})(\/files)?$/.exec(url.pathname);
    if (m && !details[m[1]!]) return Response.json({}, { status: 404 });
    if (m?.[2]) {
      if (opts.preparing) return Response.json({}, { status: 202 });
      const uid = m[1]!;
      if (audio[uid]) {
        return Response.json({ latestRevisionNumber: (details[uid] as { revision: number }).revision, publications: {
          a1: { items: audio[uid].map((f) => ({ fileURI: f, presignedURL: `https://files.test/audio/${uid}/${f.split('/').pop()}?sig=1` })) }
        } });
      }
      return Response.json({ latestRevisionNumber: (details[uid] as { revision: number }).revision, publications: {
        p1: { items: [{ fileURI: 'release/USX_1/RUT.usx', presignedURL: `https://files.test/${uid}/RUT.usx` }, ...(uid === RUTH ? [{ fileURI: 'release/versification.vrs', presignedURL: `https://files.test/${uid}/versification.vrs` }] : [])] }
      } });
    }
    if (m) return Response.json(details[m[1]!]);
    if (url.pathname === '/v1/content-entry-ids') return Response.json({ ids: [RUTH] });
    if (url.pathname === '/v1/content-entries') {
      const licensed = url.searchParams.get('is_licensed_to_my_org') === 'true';
      const items = entries.filter((e) => e.medium === url.searchParams.get('medium') && (!licensed || e.uid.toLowerCase() === RUTH));
      return Response.json({ items, totalCount: items.length });
    }
    return Response.json({}, { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, asked, RUTH, GOSPEL, HEARD, MARK, details };
}

/** The database as a DBL run sees it: the organization's key, the library's numberings, the run's documents. */
function fakeDb(key: DblKey | null = KEY) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const bodies = new Map<string, string>();
  const sb = {
    from: languoidTable([...LANGUOIDS, { code: 'swh', id: '00000000-0000-4000-8000-000000000501' }]).from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      switch (fn) {
        case 'dbl_key_for': return { data: key, error: null };
        case 'library_docs_for_publisher': {
          const n = /^langquest\.versification\.(\w+)$/.exec(String(args['p_item']))?.[1];
          if (!n || !NUMBERINGS.includes(n as Numbering)) return { data: [], error: null };
          const body = canonicalJson(JSON.parse(lib(`${n}.json`)) as object);
          return { data: [{ hash: sha(body), body, is_current: true }], error: null };
        }
        case 'import_run_put_documents': return { data: (args['p_bodies'] as string[]).map((b) => { bodies.set(sha(b), b); return sha(b); }), error: null };
        case 'import_run_documents': return { data: (args['p_hashes'] as string[]).flatMap((h) => (bodies.has(h) ? [{ hash: h, body: bodies.get(h)! }] : [])), error: null };
        default: return { data: true, error: null };
      }
    }
  } as unknown as SupabaseClient;
  return { sb, calls, bodies, last: (fn: string) => calls.filter((c) => c.fn === fn).at(-1)?.args };
}

const dblRun = (entries: string[]): OpenRun => ({ id: 'run-d', orgId: 'org-bs', importer: 'dbl', source: 'CDEF', options: { entries }, cursor: {}, done: 0, total: null });

describe('a DBL run', () => {
  it('builds a Bible a step, numbered by its versification file or else by its text, and remembers each release', async () => {
    const net = fakeDbl();
    const db = fakeDb();
    let r: OpenRun | null = dblRun([net.RUTH.toUpperCase(), net.GOSPEL, '1111111111111111']);
    const steps: OpenRun[] = [];
    while (r) { r = await importStep(db.sb, { fetch: net.fetch, dblBase: 'https://dbl.test/v1' }, r); if (r) steps.push(r); }
    expect(steps.map((s) => s.cursor.parts ?? [])).toEqual([[net.RUTH], [net.RUTH, net.GOSPEL], [net.RUTH, net.GOSPEL]]);
    expect(steps[2]!.cursor.missing).toEqual(['1111111111111111']);
    const manifest = db.last('import_run_finish')!['p_manifest'] as ImportedItem[];
    expect(manifest.map((i) => [i.itemId, i.name, i.count, i.language])).toEqual([
      [`dbl.swh.${net.RUTH}`, 'Biblia Takatifu', 1, 'swh'], [`dbl.swh.${net.GOSPEL}`, 'Injili', 1, 'swh']
    ]);
    expect(db.calls.filter((c) => c.fn === 'import_run_put_part').map((c) => c.args)).toEqual([
      { p_run: 'run-d', p_part: net.RUTH, p_ids: ['rev.3'] }, { p_run: 'run-d', p_part: net.GOSPEL, p_ids: ['rev.1'] }
    ]);
    const docs = [...db.bodies.values()].map((b) => JSON.parse(b) as Record<string, unknown>);
    const english = sha(canonicalJson(JSON.parse(lib('eng.json')) as object));
    const bt = docs.find((d) => d['format'] === 'source@1' && d['abbreviation'] === 'BT')!;
    expect(bt).toMatchObject({
      name: 'Biblia Takatifu', language: 'swh', languoid: { id: '00000000-0000-4000-8000-000000000501', code: 'swh' }, versification: english, offline: 'allowed', copyright: { text: '© 2020 Test Society' }
    });
    expect(validateDoc(bt)).toBeNull();
    const rut = JSON.parse(db.bodies.get((bt['books'] as { doc: string }[])[0]!.doc)!) as SourceBookDoc;
    expect(rut.chapters[0]!.verses![0]).toEqual([1, 1, 'Siku za & waamuzi kulikuwa na njaa.']);
    // The key goes to DBL only, signed; the files come by their short-lived links.
    expect(net.asked.filter((u) => u.startsWith('https://files.test/'))).toHaveLength(3);
  });

  it('stops with a plain reason when DBL refuses the key or an admin removed it, and waits while DBL prepares the files', async () => {
    for (const [db, net, reason] of [
      [fakeDb(), fakeDbl({ refuse: true }), /refused your organization's key/],
      [fakeDb(null), fakeDbl(), /key was removed/]
    ] as const) {
      expect(await importStep(db.sb, { fetch: net.fetch, dblBase: 'https://dbl.test/v1' }, dblRun([net.RUTH]))).toBeNull();
      expect(String(db.last('import_run_fail')!['p_failure'])).toMatch(reason);
    }
    const db = fakeDb();
    const net = fakeDbl({ preparing: true });
    await expect(importStep(db.sb, { fetch: net.fetch, dblBase: 'https://dbl.test/v1' }, dblRun([net.RUTH]))).rejects.toThrow(/preparing/);
    expect(db.calls.some((c) => c.fn === 'import_run_fail')).toBe(false);
  });

  it('finds a Bible DBL has a newer release of than the one published', async () => {
    const net = fakeDbl();
    const db = fakeDb();
    const job: CheckJob = { orgId: 'org-bs', importer: 'dbl', source: 'CDEF', parts: { [net.RUTH]: ['rev.2'], [net.GOSPEL]: ['rev.1'] } };
    const jobs = [job];
    const answers: unknown[] = [];
    const sb = { rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'import_check_next') return { data: jobs.shift() ?? null, error: null };
      if (fn === 'import_check_save') { answers.push(args); return { data: true, error: null }; }
      return db.sb.rpc(fn, args);
    } } as unknown as SupabaseClient;
    await checkImports(sb, { fetch: net.fetch, dblBase: 'https://dbl.test/v1' });
    expect(JSON.stringify(answers)).toContain(`"${net.RUTH}":{"added":0,"updated":1}`);
    expect(JSON.stringify(answers)).not.toContain(net.GOSPEL);
  });
});

describe('a DBL recording', () => {
  it('finds the book and chapter of each file, in DBL\'s own names or FCBH\'s, and no file of no single chapter', () => {
    expect(audioChapterOf('release/audio/MAT/MAT_001.mp3')).toEqual({ book: 'MAT', chapter: 1, format: 'mp3' });
    expect(audioChapterOf('audio/1JN_5.m4a')).toEqual({ book: '1JN', chapter: 5, format: 'm4a' });
    expect(audioChapterOf('release/audio/PSA 119.wav')).toEqual({ book: 'PSA', chapter: 119, format: 'wav' });
    expect(audioChapterOf('B01___28_Matthew_____ENGESVN2DA.mp3')).toEqual({ book: 'MAT', chapter: 28, format: 'mp3' });
    expect(audioChapterOf('A08___04_Ruth________ENGESVO2DA.mp3')).toEqual({ book: 'RUT', chapter: 4, format: 'mp3' });
    expect(audioChapterOf('A40___01_Nothing.mp3')).toBeNull();
    expect(audioChapterOf('release/audio/MAT/MAT_000.mp3')).toBeNull();
    expect(audioChapterOf('release/audio/MAT/MAT.mp3')).toBeNull();
    expect(audioChapterOf('release/audio/XYZ_001.mp3')).toBeNull();
    expect(audioChapterOf('release/timing/MAT_001.txt')).toBeNull();
  });

  it('takes the publication with the most chapters, each once, in canon order', () => {
    const f = (fileURI: string) => ({ fileURI, presignedURL: `https://x.test/${fileURI}` });
    const picked = audioFiles({ small: [f('JON_001.mp3')], big: [f('RUT_002.mp3'), f('GEN_001.mp3'), f('RUT_001.mp3'), f('RUT_01.mp3')] });
    expect(picked?.publication).toBe('big');
    expect(picked?.chapters.map((c) => `${c.book} ${c.chapter}`)).toEqual(['GEN 1', 'RUT 1', 'RUT 2']);
    expect(audioFiles({ p: [f('metadata.xml')] })).toBeNull();
  });

  it('adds each chapter\'s recording to its book by hash, and a chapter the text lacks as one of its own', () => {
    const text: SourceBookDoc = { format: 'sourceBook@1', book: 'RUT', chapters: [{ chapter: 1, verses: [[1, 1, 'a']] }, { chapter: 2, verses: [[1, 1, 'b']] }], deps: [] };
    const h = (n: number) => String(n).repeat(64);
    const doc = withAudio('RUT', text, { 'RUT 1': [h(1), 'mp3'], 'RUT 3': [h(3), 'mp3'], 'JON 1': [h(4), 'mp3'] });
    expect(doc.chapters).toEqual([
      { chapter: 1, verses: [[1, 1, 'a']], audio: { hash: h(1), format: 'mp3' } }, { chapter: 2, verses: [[1, 1, 'b']] }, { chapter: 3, audio: { hash: h(3), format: 'mp3' } }
    ]);
    expect(validateDoc(doc)).toBeNull();
    expect(withAudio('JON', null, { 'JON 1': [h(4), 'mp3'] }).chapters).toEqual([{ chapter: 1, audio: { hash: h(4), format: 'mp3' } }]);
  });

  it('joins a recording to its text Bible over several steps, each chapter copied into the organization\'s files by hash', async () => {
    const net = fakeDbl();
    const db = fakeDb();
    const kept: { org: string; hash: string; format: string; bytes: number }[] = [];
    const deps = { fetch: net.fetch, dblBase: 'https://dbl.test/v1', keepFile: async (org: string, hash: string, bytes: Uint8Array | KeptStream, format: string) => {
      if (!(bytes instanceof Uint8Array)) throw new Error('a DBL file is kept as bytes here');
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(hash);
      kept.push({ org, hash, format, bytes: bytes.length });
    } };
    let r: OpenRun | null = dblRun([`${net.RUTH}-${net.HEARD}`]);
    const steps: OpenRun[] = [];
    while (r) { r = await importStep(db.sb, deps, r); if (r) steps.push(r); }
    // The text first, then the recordings, then the Bible is done.
    expect(steps[0]!.cursor.at?.audio).toEqual({});
    expect(steps.at(-1)!.cursor.parts).toEqual([`${net.RUTH}-${net.HEARD}`]);
    expect(kept.map((k) => k.org)).toEqual(['org-bs', 'org-bs', 'org-bs', 'org-bs']);
    expect(new Set(kept.map((k) => k.format))).toEqual(new Set(['mp3']));
    const manifest = db.last('import_run_finish')!['p_manifest'] as ImportedItem[];
    expect(manifest.map((i) => [i.itemId, i.name, i.count])).toEqual([[`dbl.swh.${net.RUTH}`, 'Biblia Takatifu', 1]]);
    expect(db.last('import_run_put_part')).toEqual({ p_run: 'run-d', p_part: `${net.RUTH}-${net.HEARD}`, p_ids: ['rev.3', 'audio.rev.4'] });
    // A part's name as import_run_parts allows it.
    expect(String(db.last('import_run_put_part')!['p_part'])).toMatch(/^[a-z0-9][a-z0-9._-]{0,40}$/);
    const source = JSON.parse(db.bodies.get(manifest[0]!.docHash)!) as { copyright: object; description: string; books: { doc: string }[] };
    expect(source.copyright).toEqual({ text: '© 2020 Test Society', audio: '℗ 2021 Test Sound' });
    expect(source.description).toMatch(/text and recordings/);
    const rut = JSON.parse(db.bodies.get(source.books[0]!.doc)!) as SourceBookDoc;
    // The text has Ruth 1 and 2; the recording adds 3 and 4.
    expect(rut.chapters.map((c) => [c.chapter, !!c.verses, c.audio?.hash === kept[c.chapter - 1]?.hash])).toEqual([[1, true, true], [2, true, true], [3, false, true], [4, false, true]]);
    expect(validateDoc(rut)).toBeNull();
    // The short-lived links are never kept.
    expect([...db.bodies.values()].join('')).not.toContain('sig=1');
  });

  it('brings in a recording alone, numbered as English is, with each book\'s English name', async () => {
    const net = fakeDbl();
    const db = fakeDb();
    const deps = { fetch: net.fetch, dblBase: 'https://dbl.test/v1', keepFile: async () => undefined };
    let r: OpenRun | null = dblRun([net.MARK]);
    while (r) r = await importStep(db.sb, deps, r);
    const manifest = db.last('import_run_finish')!['p_manifest'] as ImportedItem[];
    expect(manifest.map((i) => [i.itemId, i.language])).toEqual([[`dbl.eng.${net.MARK}`, 'eng']]);
    const source = JSON.parse(db.bodies.get(manifest[0]!.docHash)!) as { books: { book: string; name: string }[]; versification: string; description: string };
    expect(source.books).toMatchObject([{ book: 'MRK', name: 'Mark' }]);
    expect(source.versification).toBe(sha(canonicalJson(JSON.parse(lib('eng.json')) as object)));
    expect(source.description).toMatch(/its recordings/);
    expect(db.last('import_run_put_part')).toEqual({ p_run: 'run-d', p_part: net.MARK, p_ids: ['rev.1'] });
  });

  it('goes on where the last step stopped, copying only the chapters not yet kept', async () => {
    const net = fakeDbl();
    const db = fakeDb();
    const copied: string[] = [];
    const deps = { fetch: net.fetch, dblBase: 'https://dbl.test/v1', keepFile: async (_o: string, hash: string) => { copied.push(hash); } };
    const english = sha(canonicalJson(JSON.parse(lib('eng.json')) as object));
    const before = 'a'.repeat(64);
    const run: OpenRun = { ...dblRun([net.HEARD]), cursor: { at: { part: net.HEARD, books: {}, names: {}, v11n: english, ids: [], audio: { 'RUT 1': [before, 'mp3'], 'RUT 2': [before, 'mp3'] } } } };
    const next = await importStep(db.sb, deps, run);
    expect(copied).toHaveLength(2);
    expect(next?.cursor.parts).toEqual([net.HEARD]);
    expect(net.asked.filter((u) => u.includes('/audio/')).map((u) => u.split('/').pop())).toEqual(['RUT_003.mp3?sig=1', 'RUT_004.mp3?sig=1']);
  });

  it('finds a newer release of the text or of the recording joined to it', async () => {
    const net = fakeDbl();
    const db = fakeDb();
    const part = `${net.RUTH}-${net.HEARD}`;
    for (const [ids, news] of [[['rev.3', 'audio.rev.4'], false], [['rev.3', 'audio.rev.3'], true], [['rev.2', 'audio.rev.4'], true]] as const) {
      const jobs: CheckJob[] = [{ orgId: 'org-bs', importer: 'dbl', source: 'CDEF', parts: { [part]: [...ids] } }];
      const answers: unknown[] = [];
      const sb = { rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === 'import_check_next') return { data: jobs.shift() ?? null, error: null };
        if (fn === 'import_check_save') { answers.push(args); return { data: true, error: null }; }
        return db.sb.rpc(fn, args);
      } } as unknown as SupabaseClient;
      await checkImports(sb, { fetch: net.fetch, dblBase: 'https://dbl.test/v1' });
      expect(JSON.stringify(answers).includes(`"${part}":{"added":0,"updated":1}`)).toBe(news);
    }
  });
});

describe('the Worker\'s DBL door', () => {
  const door = (over: Partial<DblDoorDeps> = {}, net = fakeDbl()) => {
    const saved: { org: string; by: string; key: DblKey }[] = [];
    const deps: DblDoorDeps = {
      profileOf: async (t) => (t === 'good' ? 'p-admin' : t === 'member' ? 'p-member' : null),
      mayImport: async (org, p) => org === 'org-bs' && p === 'p-admin',
      keyOf: async () => KEY,
      saveKey: async (org, by, key) => { saved.push({ org, by, key }); return 'C3D4'; },
      dbl: { fetch: net.fetch, base: 'https://dbl.test/v1' },
      ...over
    };
    const call = (path: string, init: RequestInit & { token?: string } = {}) =>
      handleDbl(new Request(`https://next.test/api/orgs/${path}`, { ...init, headers: { authorization: `Bearer ${init.token ?? 'good'}`, 'content-type': 'application/json' } }), deps);
    return { call, saved };
  };

  it('checks a key with DBL before it keeps it, and never answers it back', async () => {
    const { call, saved } = door();
    const res = await call('org-bs/dbl/key', { method: 'POST', body: JSON.stringify({ token: ` ${KEY.token} `, secret: KEY.secret }) });
    expect(res.status).toBe(200);
    const body = await res.text();
    expect(JSON.parse(body)).toEqual({ keyEnd: 'C3D4' });
    expect(body).not.toContain(KEY.secret);
    expect(res.headers.get('cache-control')).toContain('no-store');
    expect(saved).toEqual([{ org: 'org-bs', by: 'p-admin', key: KEY }]);
  });

  it('keeps no key DBL refuses or that is not a key, and lets only an admin who manages reference material in', async () => {
    const refused = door({}, fakeDbl({ refuse: true }));
    expect(await (await refused.call('org-bs/dbl/key', { method: 'POST', body: JSON.stringify(KEY) })).json()).toEqual({ error: 'refused' });
    expect(refused.saved).toEqual([]);
    const { call, saved } = door();
    expect((await call('org-bs/dbl/key', { method: 'POST', body: JSON.stringify({ token: 'short', secret: 'x y' }) })).status).toBe(400);
    expect((await call('org-bs/dbl/key', { method: 'POST', body: JSON.stringify(KEY), token: 'member' })).status).toBe(403);
    expect((await call('org-other/dbl/key', { method: 'POST', body: JSON.stringify(KEY) })).status).toBe(403);
    expect((await call('org-bs/dbl/key', { method: 'POST', body: JSON.stringify(KEY), token: 'nobody' })).status).toBe(401);
    expect((await call('org-bs/dbl/key', { method: 'GET' })).status).toBe(405);
    expect(saved).toEqual([]);
  });

  it('lists the text Bibles the key opens, licensed ones first, without obsolete ones or audio', async () => {
    const { call } = door();
    const res = await call('org-bs/dbl/bibles');
    const { bibles } = (await res.json()) as { bibles: { uid: string; licensed: boolean; language: string }[] };
    expect(bibles.map((b) => [b.uid, b.licensed, b.language])).toEqual([
      ['0123456789abcdef', true, 'swh'], ['cccccccccccccccc', false, 'afr'], ['fedcba9876543210', false, 'swh']
    ]);
    expect((await door({ keyOf: async () => null }).call('org-bs/dbl/bibles')).status).toBe(409);
  });

  it('lists the recordings the key opens apart, for the sheet to join to a text Bible of their language', async () => {
    const { call } = door();
    const { recordings } = (await (await call('org-bs/dbl/bibles')).json()) as { recordings: { uid: string; language: string }[] };
    expect(recordings.map((r) => [r.uid, r.language])).toEqual([['bbbbbbbbbbbbbbbb', 'eng']]);
  });

  it('answers a list in pages, each Bible once', async () => {
    const net = fakeDbl();
    const { entries, licensed } = await listEntries({ fetch: net.fetch, base: 'https://dbl.test/v1' }, KEY, 'text');
    expect(entries.map((e) => e.name)).toEqual(['Biblia Takatifu', 'Injili', 'Afrikaans']);
    expect(sheetList(entries, licensed).map((b) => b.name)).toEqual(['Biblia Takatifu', 'Afrikaans', 'Injili']);
  });
});

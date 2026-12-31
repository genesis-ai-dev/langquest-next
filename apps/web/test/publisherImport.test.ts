import { canonicalJson, validateDoc, type SourceBookDoc, type TimingDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { buildWaiting } from '../../../scripts/publisher-import';
import { BOOKS } from '../../../server/fiaAquifer';
import { AQUIFER_CATALOG, BOOKS_PER_STEP, releaseChanges } from '../../../server/aquiferSource';
import { MAX_DOC_BYTES } from '../../../server/importDocs';
import { TIMING_CHAPTERS } from '../../../server/aquiferBiblesImport';
import {
  checkImports, importStep, IMPORT_BYTES, IMPORT_REQUESTS, MAX_TRIES, publishStaffImports, RATE_LIMIT_WAIT_SECONDS, runImports, type CheckJob, type ImportedItem, type OpenRun
} from '../../../server/publisherImport';

import { languoidTable, LANGUOIDS } from './fakeLanguoids';

const V11N = { format: 'versification@1', code: 'eng', name: 'English', maxVerses: { JHN: [51] } };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** The database as the import steps see it: one run, its documents and what it was told. */
function fakeDb(run: OpenRun | null, checks: CheckJob[] = [], versifications?: Record<string, object>) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const kept = new Set<string>();
  const bodies = new Map<string, string>();
  let taken = false;
  const languoids = languoidTable();
  const sb = {
    from: languoids.from,
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      switch (fn) {
        case 'import_run_next': { const r = taken ? null : run; taken = true; return { data: r, error: null }; }
        case 'library_docs_for_publisher': {
          // LangQuest's versifications by item (`langquest.versification.eng`), or English alone.
          const v = versifications ? versifications[String(args['p_item'])] : V11N;
          return { data: v ? [{ hash: sha(canonicalJson(v)), body: canonicalJson(v), is_current: true }] : [], error: null };
        }
        case 'import_run_put_documents': {
          const hashes = (args['p_bodies'] as string[]).map((b) => { kept.add(sha(b)); bodies.set(sha(b), b); return sha(b); });
          return { data: hashes, error: null };
        }
        case 'import_run_documents': return { data: (args['p_hashes'] as string[]).flatMap((h) => (bodies.has(h) ? [{ hash: h, body: bodies.get(h)! }] : [])), error: null };
        case 'import_run_save': return { data: true, error: null };
        case 'import_run_finish': {
          // As the database checks a manifest: an item id in lower case, a name, a document of the run.
          const bad = (args['p_manifest'] as ImportedItem[]).find((i) => !/^[a-z0-9][a-z0-9._-]{0,120}$/.test(i.itemId) || !i.name || !kept.has(i.docHash));
          return bad ? { data: null, error: { message: `every item needs an id, a name and a document of the run: ${bad.itemId}` } } : { data: true, error: null };
        }
        case 'import_check_next': return { data: checks.shift() ?? null, error: null };
        default: return { data: true, error: null };
      }
    }
  } as unknown as SupabaseClient;
  return { sb, calls, kept, bodies, languoids: languoids.asked, last: (fn: string) => calls.filter((c) => c.fn === fn).at(-1)?.args };
}

const article = (lang: string) => [
  { content_id: `${lang}-jhn-p1-v1`, title: 'John 1:1–5', media_type: 'Text', index_reference: '43001001-43001005',
    content: '<h2>Hear</h2><p>Listen to <data class="resource-ref" data-content-id="eng-t148-v1" data-resource-code="FIAKeyTerms">the Word</data>.</p>' },
  { content_id: `${lang}-jhn-p1-v1-audio`, title: 'John 1:1–5', media_type: 'Audio', index_reference: '43001001-43001005',
    content: "<ul><li><a href='https://s3.example/s1.mp3'>Hear</a></li></ul>" }
];

/** GitHub as Aquifer's repositories answer: English and French guides, English terms only. */
function fakeGitHub(opts: { fail?: boolean; status?: number } = {}) {
  const asked: string[] = [];
  const files: Record<string, unknown> = {
    'BibleAquifer/FIATranslationGuide/main/eng/metadata.json': {
      scripture_burrito: { languages: [{ name: { en: 'English' } }], ingredients: { 'json/43.content.json': {} } },
      article_metadata: { 'eng-jhn-p1-v1': {}, 'eng-jhn-p1-v1-audio': {} }
    },
    'BibleAquifer/FIATranslationGuide/main/eng/json/43.content.json': article('eng'),
    'BibleAquifer/FIAKeyTerms/main/eng/metadata.json': { scripture_burrito: { ingredients: { 'json/001.content.json': {} } } },
    'BibleAquifer/FIAKeyTerms/main/eng/json/001.content.json': [{ content_id: 'eng-t148-v1', title: 'Word', media_type: 'Text', content: '<p>The word of God.</p>' }]
  };
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (opts.fail || opts.status) return new Response('down', { status: opts.status ?? 503 });
    const body = files[url.replace('https://raw.githubusercontent.com/', '')];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('404: Not Found', { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

/** A source that fails for a moment is asked again with no time gone by. */
const noWait = () => Promise.resolve();

const run = (over: Partial<OpenRun> = {}): OpenRun => ({
  id: 'run-1', orgId: 'org-wc', importer: 'fia', source: 'BibleAquifer', options: { languages: ['eng', 'xyz'] }, cursor: {}, done: 0, total: null, ...over
});

describe('publisher import steps', () => {
  it('builds one language a step, then finishes with the items it made; a language Aquifer lacks is passed over', async () => {
    const db = fakeDb(null);
    const gh = fakeGitHub();
    const after1 = await importStep(db.sb, { fetch: gh.fetch }, run());
    const item = after1!.cursor.items![0]!;
    expect(item).toMatchObject({ itemId: 'fia.eng', kind: 'material', name: 'FIA study guides (English)', count: 1, language: 'eng' });
    // The versification, the guide and the collection, all kept for the run.
    expect(db.kept.size).toBe(3);
    expect(db.kept.has(item.docHash)).toBe(true);
    expect(db.last('import_run_save')).toMatchObject({ p_done: 1, p_total: 2, p_cursor: { tries: 0 } });
    // What the language took, for later looks at the source.
    expect(db.last('import_run_put_part')).toEqual({ p_run: 'run-1', p_part: 'eng', p_ids: ['eng-jhn-p1-v1'] });
    // The collection names English in the world's language list; its guides stay as they were.
    const collection = JSON.parse(db.bodies.get(item.docHash)!) as Record<string, unknown>;
    expect(collection['languoid']).toEqual({ id: LANGUOIDS.find((l) => l.code === 'eng')!.id, code: 'eng' });
    expect([...db.bodies.values()].filter((b) => b.includes('"languoid"'))).toHaveLength(1);

    const after2 = await importStep(db.sb, { fetch: gh.fetch }, after1!);
    expect(after2!.cursor.missing).toEqual(['xyz']);
    expect(await importStep(db.sb, { fetch: gh.fetch }, after2!)).toBeNull();
    expect((db.last('import_run_finish')!['p_manifest'] as ImportedItem[]).map((i) => i.itemId)).toEqual(['fia.eng']);
  });

  it('fails a run whose languages Aquifer has none of', async () => {
    const db = fakeDb(null);
    let r = await importStep(db.sb, { fetch: fakeGitHub().fetch }, run({ options: { languages: ['xyz'] } }));
    r = await importStep(db.sb, { fetch: fakeGitHub().fetch }, r!);
    expect(r).toBeNull();
    expect(db.last('import_run_fail')).toMatchObject({ p_failure: 'Bible Aquifer has no FIA in xyz.' });
  });

  it('counts a try before making it, leaves a failing part for later, and fails the run after three', async () => {
    const db = fakeDb(run());
    const out = await runImports(db.sb, { fetch: fakeGitHub({ fail: true }).fetch, wait: noWait }, 60_000);
    // The first failure itself, for the Worker's run to name (worker_cron).
    expect(out).toEqual({ steps: 1, errors: 1, firstError: expect.objectContaining({ message: expect.stringMatching(/HTTP 503/) }) });
    expect(db.last('import_run_save')).toMatchObject({ p_cursor: { tries: 1 } });
    expect(db.calls.some((c) => c.fn === 'import_run_fail')).toBe(false);
    expect(await importStep(db.sb, { fetch: fakeGitHub().fetch }, run({ cursor: { tries: MAX_TRIES } }))).toBeNull();
    expect(db.last('import_run_fail')).toMatchObject({ p_failure: `The import stopped at eng after ${MAX_TRIES} tries.` });
  });

  it('asks again when GitHub fails for a moment, and builds the language as if nothing happened', async () => {
    const gh = fakeGitHub();
    const waits: number[] = [];
    // Each file fails once: the first with HTTP 503, the next with a broken connection, and so on.
    const failed = new Set<string>();
    const fetch = (async (input: RequestInfo | URL) => {
      if (failed.has(String(input))) return gh.fetch(input);
      failed.add(String(input));
      if (failed.size % 2) return new Response('busy', { status: 503 });
      throw new TypeError('fetch failed');
    }) as typeof globalThis.fetch;
    const db = fakeDb(null);
    const after = await importStep(db.sb, { fetch, wait: async (ms) => { waits.push(ms); } }, run());
    expect(after!.cursor.items![0]).toMatchObject({ itemId: 'fia.eng', count: 1 });
    expect(waits).toEqual([...failed].map(() => 1000));
  });

  it('gives the try back and waits ten minutes when GitHub says too many requests', async () => {
    const db = fakeDb(run({ cursor: { tries: 2 } }));
    const out = await runImports(db.sb, { fetch: fakeGitHub({ status: 429 }).fetch }, 60_000);
    // The step's own error comes back with the count, so the run is named by it (a 429 here).
    expect(out).toEqual({ steps: 1, errors: 1, firstError: expect.objectContaining({ message: expect.stringMatching(/HTTP 429$/) }) });
    expect(db.last('import_run_save')).toMatchObject({ p_cursor: { tries: 2 }, p_lease_seconds: RATE_LIMIT_WAIT_SECONDS });
    expect(db.calls.some((c) => c.fn === 'import_run_fail')).toBe(false);
  });

  it('keeps a run going while time is left, and lets it go when time is up', async () => {
    const db = fakeDb(run());
    let t = 0;
    const out = await runImports(db.sb, { fetch: fakeGitHub().fetch, now: () => (t += 1000) }, 2500);
    expect(out.steps).toBe(2);
    expect(db.last('import_run_save')).toMatchObject({ p_lease_seconds: 60 });
  });

  it('builds a waiting import to its end on a local stack, though a step reads past a schedule\'s share (LAN-295)', async () => {
    // As English FIA: its one step takes the source past a Worker's share, and a local stack has no next schedule.
    const db = fakeDb(run());
    const out = await buildWaiting(db.sb, { fetch: fakeGitHub().fetch, meter: { bytes: IMPORT_BYTES - 1, requests: IMPORT_REQUESTS - 1 } });
    expect(out).toMatchObject({ steps: 3, errors: 0 });
    expect((db.last('import_run_finish')!['p_manifest'] as ImportedItem[]).map((i) => i.itemId)).toEqual(['fia.eng']);
    expect(db.calls.some((c) => c.fn === 'import_publish_staff_runs')).toBe(true);
  });

  it('looks at the source of each published import and saves what is new; a language the source dropped finds nothing', async () => {
    const job = (orgId: string, parts: Record<string, string[]>): CheckJob => ({ orgId, importer: 'fia', source: 'BibleAquifer', parts });
    const db = fakeDb(null, [job('org-wc', { eng: ['eng-jhn-p1-v0'], xyz: ['xyz-jhn-p1-v1'] }), job('org-b', { eng: ['eng-jhn-p1-v1'] }), job('org-wc', { eng: [] })]);
    const out = await checkImports(db.sb, { fetch: fakeGitHub().fetch });
    expect(out).toEqual({ checked: 2, errors: 0 });
    const saved = db.calls.filter((c) => c.fn === 'import_check_save').map((c) => c.args);
    expect(saved).toEqual([
      { p_org: 'org-wc', p_importer: 'fia', p_found: { eng: { added: 0, updated: 1 } } },
      { p_org: 'org-b', p_importer: 'fia', p_found: {} }
    ]);
  });

  it('counts a look that fails, and goes on to the next', async () => {
    const db = fakeDb(null, [{ orgId: 'org-wc', importer: 'fia', source: 'BibleAquifer', parts: { eng: [] } }]);
    expect(await checkImports(db.sb, { fetch: fakeGitHub({ fail: true }).fetch, wait: noWait })).toEqual({ checked: 0, errors: 1, firstError: expect.any(Error) });
    expect(db.calls.some((c) => c.fn === 'import_check_save')).toBe(false);
  });
});

/** Aquifer's notes as its repositories and catalog answer: English notes on Genesis and John, an introduction, a summary and a profile; nothing in xyz. */
function fakeAquifer(opts: { fail?: boolean; catalogDown?: boolean } = {}) {
  const asked: string[] = [];
  const n = (id: string, start: string, end: string, html: string) => ({
    content_id: id, title: id, media_type: 'Text', index_reference: start, content: html, associations: { passage: [{ start_ref: start, end_ref: end }] }
  });
  const edition = (code: string, tag: string, count: number) => ({ resource_code: code, language: 'eng', release_tag: tag, article_count: count });
  const files: Record<string, unknown> = {
    'BibleAquifer/AquiferOpenStudyNotes/main/eng/json/01.content.json': [n('1', '01001001', '01001002', '<p>In the beginning.</p>')],
    'BibleAquifer/AquiferOpenStudyNotes/main/eng/json/43.content.json': [n('2', '43001001', '43001018', '<p>The Word.</p>'), n('3', '43003016', '43003016', '<p><em>Loved</em>.</p>')],
    'BibleAquifer/AquiferOpenStudyNotesBookIntros/main/eng/json/43.content.json': [{ ...n('4', '43001001', '43001001', '<p>John wrote to inspire faith.</p>'), index_reference: '43000000' }],
    'BibleAquifer/AquiferOpenStudyNotesBookIntroSummaries/main/eng/json/43.content.json': [{ ...n('5', '43001001', '43001001', '<h1>John</h1>'), index_reference: '43000000' }],
    'BibleAquifer/AquiferOpenStudyNotesProfiles/main/eng/metadata.json': { scripture_burrito: { ingredients: { 'json/001.content.json': {} } } },
    'BibleAquifer/AquiferOpenStudyNotesProfiles/main/eng/json/001.content.json': [
      { ...n('6', '02004010', '02004010', '<p>Aaron was the brother of Moses.</p>'), title: 'Aaron', index_reference: 'aaron' }
    ],
    [AQUIFER_CATALOG]: { editions: [
      edition('AquiferOpenStudyNotes', 'v2026-11-30', 3), edition('AquiferOpenStudyNotesBookIntros', 'v2026-09-18', 1),
      edition('AquiferOpenStudyNotesBookIntroSummaries', 'v2026-09-18', 1), edition('AquiferOpenStudyNotesProfiles', 'v2026-10-23', 1),
      edition('AquiferOpenBibleDictionary', 'v2026-11-30', 900), { ...edition('AquiferOpenStudyNotesProfiles', 'v2026-10-23', 1), language: 'xyz' }
    ] }
  };
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (opts.fail || (opts.catalogDown && url === AQUIFER_CATALOG)) return new Response('down', { status: 503 });
    const body = files[url.replace('https://raw.githubusercontent.com/', '')];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('404: Not Found', { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

const notesRun = (over: Partial<OpenRun> = {}) => run({ importer: 'aquifer-notes', ...over });

describe('publisher import steps: Aquifer Open Study Notes', () => {
  it('builds a language a few books a step, then its set of notes and its people; a language Aquifer lacks is passed over in one look', async () => {
    const db = fakeDb(null);
    const aq = fakeAquifer();
    let r: OpenRun | null = notesRun();
    const steps: OpenRun[] = [];
    while (r && !r.cursor.items?.length) {
      r = await importStep(db.sb, { fetch: aq.fetch }, r);
      if (r) steps.push(r);
    }
    // 66 books, 12 a step: five steps that each save where they got to, then the step that ends the language.
    expect(steps.length).toBe(Math.ceil(66 / BOOKS_PER_STEP));
    expect(Object.keys(steps[0]!.cursor.at!.books)).toHaveLength(BOOKS_PER_STEP);
    expect(steps[0]).toMatchObject({ done: 0, total: 2, cursor: { tries: 0, at: { part: 'eng', books: { GEN: { rows: 1 }, EXO: null } } } });
    expect(steps.at(-1)!.cursor.at).toBeUndefined();
    expect(steps.at(-1)!.done).toBe(1);
    const items = steps.at(-1)!.cursor.items!;
    expect(items.map((i) => [i.itemId, i.name, i.count])).toEqual([
      ['aosn.eng', 'Aquifer Open Study Notes (English)', 5], ['aosn-people.eng', 'Aquifer Open Study Notes: People (English)', 1]
    ]);
    // The versification, Genesis, John, the set and the people, all kept for the run.
    expect(db.kept.size).toBe(5);
    for (const i of items) expect(db.kept.has(i.docHash)).toBe(true);
    // What the language took, from the catalog, for later looks at the source.
    expect(db.last('import_run_put_part')).toEqual({ p_run: 'run-1', p_part: 'eng', p_ids: [
      'AquiferOpenStudyNotes@v2026-11-30#3', 'AquiferOpenStudyNotesBookIntroSummaries@v2026-09-18#1',
      'AquiferOpenStudyNotesBookIntros@v2026-09-18#1', 'AquiferOpenStudyNotesProfiles@v2026-10-23#1'
    ] });

    // xyz has only profiles in the catalog: no notes, so it is passed over without asking for its books.
    const before = aq.asked.length;
    const after = await importStep(db.sb, { fetch: aq.fetch }, r!);
    expect(after!.cursor.missing).toEqual(['xyz']);
    expect(aq.asked.slice(before)).toEqual([AQUIFER_CATALOG]);
    expect(await importStep(db.sb, { fetch: aq.fetch }, after!)).toBeNull();
    expect((db.last('import_run_finish')!['p_manifest'] as ImportedItem[]).map((i) => i.itemId)).toEqual(['aosn.eng', 'aosn-people.eng']);
  });

  it('walks the books when the catalog does not answer, and fails a run with no notes in any of its languages', async () => {
    const db = fakeDb(null);
    const aq = fakeAquifer({ catalogDown: true });
    let r: OpenRun | null = notesRun({ options: { languages: ['xyz'] } });
    for (let i = 0; r && i < 10; i++) r = await importStep(db.sb, { fetch: aq.fetch }, r);
    expect(r).toBeNull();
    expect(db.last('import_run_fail')).toMatchObject({ p_failure: 'Bible Aquifer has no Aquifer Open Study Notes in xyz.' });
    expect(aq.asked.filter((u) => u.includes('/xyz/json/'))).toHaveLength(66 * 3);
  });

  it('a failed step counts a try and keeps the books already built', async () => {
    const db = fakeDb(null);
    const at = { part: 'eng', books: { GEN: { doc: 'a'.repeat(64), rows: 1 } } };
    await expect(importStep(db.sb, { fetch: fakeAquifer({ fail: true }).fetch, wait: noWait }, notesRun({ cursor: { at } }))).rejects.toThrow(/HTTP 503/);
    expect(db.last('import_run_save')).toMatchObject({ p_cursor: { tries: 1, at } });
  });

  it('publishes LangQuest\'s ready runs that staff asked for, and says how many', async () => {
    const answers = [2, null];
    const sb = { rpc: async (fn: string) => ({ data: fn === 'import_publish_staff_runs' ? answers.shift() : null, error: null }) } as unknown as SupabaseClient;
    expect(await publishStaffImports(sb)).toBe(2);
    expect(await publishStaffImports(sb)).toBe(0);
    const failing = { rpc: async () => ({ data: null, error: { message: 'event x: bad payload' } }) } as unknown as SupabaseClient;
    await expect(publishStaffImports(failing)).rejects.toThrow('import_publish_staff_runs: event x: bad payload');
  });

  it('stops taking steps once a schedule has read its share of the source', async () => {
    const db = fakeDb(notesRun());
    const out = await runImports(db.sb, { fetch: fakeAquifer().fetch }, 60_000, 1);
    expect(out).toEqual({ steps: 1, errors: 0 });
    expect(db.last('import_run_save')).toMatchObject({ p_lease_seconds: 60, p_cursor: { at: { part: 'eng' } } });
  });

  it('counts what is new at the source from the catalog: articles added and resources at a new release', async () => {
    expect(releaseChanges([], ['AquiferOpenStudyNotes@v2#10'])).toEqual({ added: 0, updated: 0 });
    expect(releaseChanges(['AquiferOpenStudyNotes@v1#8', 'AquiferOpenStudyNotesProfiles@v1#1'], ['AquiferOpenStudyNotes@v2#10', 'AquiferOpenStudyNotesProfiles@v1#1', 'AquiferOpenStudyNotesBookIntros@v1#4']))
      .toEqual({ added: 6, updated: 1 });
    const job = (parts: Record<string, string[]>): CheckJob => ({ orgId: 'langquest', importer: 'aquifer-notes', source: 'BibleAquifer', parts });
    const db = fakeDb(null, [job({ eng: ['AquiferOpenStudyNotes@v2026-09-18#2', 'AquiferOpenStudyNotesBookIntroSummaries@v2026-09-18#1', 'AquiferOpenStudyNotesBookIntros@v2026-09-18#1', 'AquiferOpenStudyNotesProfiles@v2026-10-23#1'] })]);
    expect(await checkImports(db.sb, { fetch: fakeAquifer().fetch })).toEqual({ checked: 1, errors: 0 });
    expect(db.last('import_check_save')).toEqual({ p_org: 'langquest', p_importer: 'aquifer-notes', p_found: { eng: { added: 1, updated: 1 } } });
    // A catalog that does not answer is a failed look, tried again another day.
    const down = fakeDb(null, [job({ eng: [] })]);
    expect(await checkImports(down.sb, { fetch: fakeAquifer({ catalogDown: true }).fetch, wait: noWait })).toEqual({ checked: 0, errors: 1, firstError: expect.any(Error) });
  });
});

/** unfoldingWord's works as Aquifer's repositories and catalog answer: English notes on Genesis and Jude, questions on Jude and words; Swahili words only. */
function fakeUw(opts: { catalogDown?: boolean; bigSwahili?: boolean } = {}) {
  const asked: string[] = [];
  const a = (id: string, index: string, html: string, title = id, referenceId?: number) => ({
    content_id: id, reference_id: referenceId ?? id, title, media_type: 'Text', index_reference: index, content: html,
    associations: { passage: [{ start_ref: index, end_ref: index }] }
  });
  const quoted = (words: string, text: string) => `<p><strong>"${words}"</strong></p><p>${text}</p>`;
  const edition = (code: string, language: string, count: number, publisher = 'unfoldingWord') =>
    ({ resource_code: code, language, release_tag: 'v1', article_count: count, publisher_name: publisher });
  const words = (lang: string, list: unknown[]) => ({
    [`BibleAquifer/UWTranslationWords/main/${lang}/metadata.json`]: { scripture_burrito: { ingredients: { 'json/001.content.json': {} } } },
    [`BibleAquifer/UWTranslationWords/main/${lang}/json/001.content.json`]: list
  });
  const files: Record<string, unknown> = {
    'BibleAquifer/UWTranslationNotes/main/eng/json/01.content.json': [a('g1', '01001001', quoted('In the beginning', 'This starts the story.'))],
    'BibleAquifer/UWTranslationNotes/main/eng/json/65.content.json': [
      a('j3', '65001001', quoted('a servant', 'Jude serves Christ.'), 'Jude 1:1 (#2)', 166826),
      a('j1', '65000000', '<h1>Introduction to Jude</h1><p>Jude warns the church.</p>'),
      a('j2', '65001001', quoted('Jude', 'A man\'s name.'), 'Jude 1:1 (#1)', 166825)
    ],
    ...words('eng', [
      a('26275', 'aaron', '<p>Aaron was Moses’ older brother. He was a <data class="resource-ref" data-content-id="26979" data-resource-code="UWTranslationWords">priest</data>.</p>', 'Aaron'),
      a('26979', 'priest priesthood', '<p>A priest offered sacrifices.</p>', 'priest, priesthood')
    ]),
    // Gujarati letters are 3 bytes each: 1.5 million of them are over the server's 4 MB, though fewer characters.
    ...words('swh', [a('9001', 'haruni', `<p>Haruni alikuwa kaka wa Musa.${opts.bigSwahili ? 'ગ'.repeat(1_500_000) : ''}</p>`, 'Haruni')]),
    'BibleAquifer/UWTranslationQuestions/main/eng/json/65.content.json': [
      a('q2', '65001001', '<p><strong>Who was the brother of Jude?</strong></p><p>James was the brother of Jude.</p>', 'Jude 1:1 (#2)', 128550),
      a('q1', '65001001', '<p><strong>Of whom was Jude a servant?</strong></p><p>Jude was a servant of Jesus Christ.</p>', 'Jude 1:1 (#1)', 128549)
    ],
    [AQUIFER_CATALOG]: { editions: [
      edition('UWTranslationNotes', 'eng', 4), edition('UWTranslationWords', 'eng', 2), edition('UWTranslationWords', 'swh', 1),
      edition('UWTranslationQuestions', 'eng', 2), edition('AquiferOpenStudyNotes', 'xyz', 3)
    ] }
  };
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    if (opts.catalogDown && url === AQUIFER_CATALOG) return new Response('down', { status: 503 });
    const body = files[url.replace('https://raw.githubusercontent.com/', '')];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('404: Not Found', { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

const uwRun = (over: Partial<OpenRun> = {}) => run({ importer: 'aquifer-uw', orgId: 'langquest', options: { languages: ['eng', 'swh', 'xyz'] }, ...over });

describe('publisher import steps: unfoldingWord Translation Notes, Words and Questions', () => {
  it('builds a language\'s notes and questions a few books a step, then its words in a step of their own; a language with words only takes one step', async () => {
    const db = fakeDb(null);
    const uw = fakeUw();
    let r: OpenRun | null = uwRun();
    const steps: OpenRun[] = [];
    while (r && !r.cursor.items?.length) {
      r = await importStep(db.sb, { fetch: uw.fetch }, r);
      if (r) steps.push(r);
    }
    // The books' steps, then the words'.
    expect(steps.length).toBe(Math.ceil(66 / BOOKS_PER_STEP) + 1);
    expect(Object.keys(steps.at(-2)!.cursor.at!.books)).toHaveLength(66);
    expect(steps.at(-1)!.cursor.at).toBeUndefined();
    const items = steps.at(-1)!.cursor.items!;
    expect(items.map((i) => [i.itemId, i.name, i.count])).toEqual([
      ['uwtn.eng', 'unfoldingWord® Translation Notes (English)', 4], ['uwtq.eng', 'unfoldingWord® Translation Questions (English)', 2],
      ['uwtw.eng', 'unfoldingWord® Translation Words (English)', 2]
    ]);
    const bodies = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]).map((b) => JSON.parse(b) as Record<string, unknown>);
    const set = bodies.find((d) => d['format'] === 'helps@1' && d['kind'] === 'notes')!;
    expect(set).toMatchObject({ kind: 'notes', pattern: 'UW', language: 'eng' });
    expect((set['books'] as { book: string }[]).map((b) => b.book)).toEqual(['GEN', 'JUD']);
    expect(set['source']).toBe('unfoldingWord® Translation Notes · English · unfoldingWord® Translation Notes © 2022 unfoldingWord, CC BY-SA 4.0');
    // Jude: its introduction, then its notes in unfoldingWord's order, each with the words it is about.
    const jude = bodies.find((d) => d['format'] === 'helpBook@1' && d['book'] === 'JUD')!;
    expect((jude['rows'] as { id: string; quote?: string }[]).map((row) => [row.id, row.quote])).toEqual([['j1', undefined], ['j2', 'Jude'], ['j3', 'a servant']]);
    // The questions: a set of their own, each with its answer, in unfoldingWord's order.
    const asked = bodies.find((d) => d['format'] === 'helps@1' && d['kind'] === 'questions')!;
    expect(asked).toMatchObject({ pattern: 'UW', language: 'eng', source: 'unfoldingWord® Translation Questions · English · unfoldingWord® Translation Questions © 2022 unfoldingWord, CC BY-SA 4.0' });
    const judeAsked = bodies.find((d) => d['format'] === 'helpBook@1' && d['book'] === 'JUD' && (d['rows'] as { id: string }[])[0]!.id === 'q1')!;
    expect(judeAsked['rows']).toEqual([
      { id: 'q1', ref: '1:1', text: 'Of whom was Jude a servant?', answer: 'Jude was a servant of Jesus Christ.' },
      { id: 'q2', ref: '1:1', text: 'Who was the brother of Jude?', answer: 'James was the brother of Jude.' }
    ]);
    const list = bodies.find((d) => d['format'] === 'material@1' && d['language'] === 'eng')!;
    expect((list['terms'] as { id: string; body: string }[]).map((t) => [t.id, t.body])).toEqual([
      ['aaron', 'Aaron was Moses’ older brother. He was a [priest](#priest-priesthood).'], ['priest-priesthood', 'A priest offered sacrifices.']
    ]);
    // What the language took, from the catalog.
    expect(db.last('import_run_put_part')).toEqual({ p_run: 'run-1', p_part: 'eng', p_ids: ['UWTranslationNotes@v1#4', 'UWTranslationQuestions@v1#2', 'UWTranslationWords@v1#2'] });

    // Swahili has words only: one step, no notes asked for.
    const before = uw.asked.length;
    const swh = await importStep(db.sb, { fetch: uw.fetch }, r!);
    expect(swh!.cursor.items!.map((i) => i.itemId)).toEqual(['uwtn.eng', 'uwtq.eng', 'uwtw.eng', 'uwtw.swh']);
    expect(uw.asked.slice(before).some((u) => u.includes('UWTranslationNotes'))).toBe(false);
    const swhList = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]).map((b) => JSON.parse(b) as Record<string, unknown>)
      .find((d) => d['format'] === 'material@1' && d['language'] === 'swh')!;
    expect(swhList['source']).toBe('unfoldingWord® Translation Words · Swahili · unfoldingWord® Translation Words © 2022 unfoldingWord, CC BY-SA 4.0, adapted into Swahili by Mission Mutual');

    // xyz has neither: passed over in one look at the catalog.
    const before2 = uw.asked.length;
    const xyz = await importStep(db.sb, { fetch: uw.fetch }, swh!);
    expect(xyz!.cursor.missing).toEqual(['xyz']);
    expect(uw.asked.slice(before2)).toEqual([AQUIFER_CATALOG]);
    expect(await importStep(db.sb, { fetch: uw.fetch }, xyz!)).toBeNull();
    expect((db.last('import_run_finish')!['p_manifest'] as ImportedItem[]).map((i) => i.itemId)).toEqual(['uwtn.eng', 'uwtq.eng', 'uwtw.eng', 'uwtw.swh']);
  });

  it('leaves out a words list larger than the server keeps, and goes on', async () => {
    const db = fakeDb(null);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = await importStep(db.sb, { fetch: fakeUw({ bigSwahili: true }).fetch }, uwRun({ options: { languages: ['swh', 'xyz'] } }));
    expect(r!.cursor.items ?? []).toEqual([]);
    expect(r!.cursor.tries ?? 0).toBe(0);
    const sizes = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]).map((b) => new TextEncoder().encode(b).length);
    expect(sizes.every((n) => n <= MAX_DOC_BYTES)).toBe(true);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('uwtw.swh'));
    expect(db.calls.some((c) => c.fn === 'import_run_fail')).toBe(false);
    warn.mockRestore();
  });

  it('takes up a run whose notes were built before questions came in: it reads only the questions', async () => {
    const db = fakeDb(null);
    const uw = fakeUw();
    const books = Object.fromEntries(BOOKS.map((b) => [b, null]));
    let r: OpenRun | null = uwRun({ options: { languages: ['eng'] }, cursor: { at: { part: 'eng', books } } });
    while (r && !('REV' in (r.cursor.at?.questions ?? {}))) r = await importStep(db.sb, { fetch: uw.fetch }, r);
    const asked = uw.asked.filter((u) => u.includes('/json/'));
    expect(asked.some((u) => u.includes('UWTranslationNotes/'))).toBe(false);
    expect(asked.filter((u) => u.includes('UWTranslationQuestions/main/eng/json/'))).toHaveLength(66);
    expect(r!.cursor.at!.questions).toMatchObject({ GEN: null, JUD: [{ rows: 2 }] });
  });

  it('tries a step again later when the catalog does not answer, since the credit comes from it', async () => {
    const db = fakeDb(null);
    await expect(importStep(db.sb, { fetch: fakeUw({ catalogDown: true }).fetch }, uwRun())).rejects.toThrow(/catalog did not answer/);
    expect(db.last('import_run_save')).toMatchObject({ p_cursor: { tries: 1 } });
    expect(db.calls.some((c) => c.fn === 'import_run_fail')).toBe(false);
  });

  it('counts what is new at the source from the catalog\'s notes, questions and words', async () => {
    const job: CheckJob = { orgId: 'langquest', importer: 'aquifer-uw', source: 'BibleAquifer', parts: { eng: ['UWTranslationNotes@v0#3', 'UWTranslationQuestions@v1#2', 'UWTranslationWords@v1#2'] } };
    const db = fakeDb(null, [job]);
    expect(await checkImports(db.sb, { fetch: fakeUw().fetch })).toEqual({ checked: 1, errors: 0 });
    expect(db.last('import_check_save')).toEqual({ p_org: 'langquest', p_importer: 'aquifer-uw', p_found: { eng: { added: 1, updated: 1 } } });
  });
});

function fakeUbs(opts: { pictures?: boolean; many?: number; manyFile?: (n: number) => string } = {}) {
  const asked: string[] = [];
  const picture = (id: string, ref: number, title: string, file: string, verses: string[]) => ({
    content_id: id, reference_id: ref, title, media_type: 'Image', index_reference: title.toLowerCase(),
    content: `<h3>Image Content</h3>\n<block><p><img src='https://cdn.aquifer.bible/aquifer-content/resources/Media/${file}' alt='Image' width='480' /></p></block>`,
    associations: { passage: verses.map((v) => ({ start_ref: v, end_ref: v })) }
  });
  const entry = (id: string, title: string, start: string, text: string) => ({
    content_id: id, title, media_type: 'Text', index_reference: id.split(':')[1],
    content: `<h1 class="thlex-title">${title}</h1><div class="thlex-language-sets"><div class="thlex-language-set"><span class="thlex-language">Hebrew</span> <span class="thlex-lemma">דֹּב</span><div class="thlex-refs">1SA 17:34</div></div></div><div class="thlex-paragraphs"><p>${text}</p></div>`,
    associations: { passage: [{ start_ref: start, end_ref: start }] }
  });
  const lexicon = (repo: string, lang: string, list: unknown[]) => ({
    [`BibleAquifer/${repo}/main/${lang}/metadata.json`]: { scripture_burrito: { ingredients: { 'json/01.content.json': {} } } },
    [`BibleAquifer/${repo}/main/${lang}/json/01.content.json`]: list
  });
  const edition = (code: string, language: string, count: number) => ({ resource_code: code, language, release_tag: 'v2026-11-20', article_count: count, publisher_name: 'United Bible Societies' });
  const files: Record<string, unknown> = {
    ...lexicon('UBSFaunaLexicon', 'eng', [entry('FAUNA:2.6', 'Bear', '09017034', 'A bear.'), { content_id: 'FAUNA:0.1', title: 'Introduction', media_type: 'Text', content: '<p>About.</p>' }]),
    ...lexicon('UBSFloraLexicon', 'eng', [entry('FLORA:1.1', 'Acacia', '02025010', 'A tree.')]),
    ...lexicon('UBSRealiaLexicon', 'eng', [entry('REALIA:1.1.1', 'Yoke', '05021003', 'A bar.'), entry('REALIA:1.1.2', 'Goad', '07003031', 'A stick.')]),
    ...lexicon('UBSFaunaLexicon', 'zhs', [entry('FAUNA:2.6', '标题：熊（bear）', '09017034', '熊。')]),
    // UBS's pictures: English's articles, one a file, and each picture's title in every language in English's metadata.
    'BibleAquifer/UBSImages/main/eng/metadata.json': {
      scripture_burrito: { ingredients: { 'json/001.content.json': {}, 'json/002.content.json': {}, 'json/003.content.json': {} } },
      article_metadata: {
        '1357': { reference_id: 1204, localizations: { fra: { title: 'Pêcheur jetant un filet' } } },
        '2343': { reference_id: 1511, localizations: { fra: { title: 'Cobe' } } },
        '2400': { reference_id: 1600, localizations: {} }
      }
    },
    'BibleAquifer/UBSImages/main/eng/json/001.content.json': [picture('1357', 1204, 'Fisherman Casting a Net', 'A_Fisherman_at_work.jpg', ['40004018', '41001016'])],
    'BibleAquifer/UBSImages/main/eng/json/002.content.json': [picture('2343', 1511, 'Waterbuck', 'WEB-0901_waterbuck.jpg', ['05014005'])],
    'BibleAquifer/UBSImages/main/eng/json/003.content.json': [picture('2400', 1600, 'Coriander Seeds', 'coriander.jpg', ['02016031'])],
    [AQUIFER_CATALOG]: { editions: [
      edition('UBSFaunaLexicon', 'eng', 2), edition('UBSFloraLexicon', 'eng', 1), edition('UBSRealiaLexicon', 'eng', 2),
      edition('UBSFaunaLexicon', 'zhs', 1), edition('UWTranslationWords', 'xyz', 3)
    ].concat(opts.pictures ? [edition('UBSImages', 'eng', 3), edition('UBSImages', 'fra', 2)] : []) }
  };
  if (opts.many) {
    // As many English pictures as a test asks for, `p<n>.jpg` (n from 1) unless it names another file, each on a verse of its own in Genesis, in their order.
    const n = opts.many;
    const ids = Array.from({ length: n }, (_, i) => i + 1);
    Object.assign(files, {
      'BibleAquifer/UBSImages/main/eng/metadata.json': {
        scripture_burrito: { ingredients: { 'json/001.content.json': {} } },
        article_metadata: Object.fromEntries(ids.map((i) => [`c${i}`, { reference_id: 5000 + i, localizations: {} }]))
      },
      'BibleAquifer/UBSImages/main/eng/json/001.content.json': ids.map((i) =>
        picture(`c${i}`, 5000 + i, `Picture ${i}`, opts.manyFile?.(i) ?? `p${i}.jpg`, [`01${String(1 + Math.floor((i - 1) / 20)).padStart(3, '0')}${String(1 + ((i - 1) % 20)).padStart(3, '0')}`]))
    });
    (files[AQUIFER_CATALOG] as { editions: unknown[] }).editions.push(edition('UBSImages', 'eng', n));
  }
  const fetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    asked.push(url);
    const body = files[url.replace('https://raw.githubusercontent.com/', '')];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('404: Not Found', { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

describe('publisher import steps: the United Bible Societies\' lexicons', () => {
  it('builds a language a lexicon a step, each a key-word list; a language with one lexicon takes one step, and one Aquifer lacks one look', async () => {
    const db = fakeDb(null);
    const ubs = fakeUbs();
    let r: OpenRun | null = run({ importer: 'aquifer-ubs', orgId: 'langquest', options: { languages: ['eng', 'zhs', 'xyz'] } });
    const steps: OpenRun[] = [];
    while (r) {
      r = await importStep(db.sb, { fetch: ubs.fetch }, r);
      if (r) steps.push(r);
    }
    // English: animals, plants, then human-made things, which finish it.
    expect(steps.slice(0, 3).map((s) => Object.keys(s.cursor.at?.lists ?? {}))).toEqual([['fauna'], ['fauna', 'flora'], []]);
    expect(steps[2]!.cursor.items!.map((i) => [i.itemId, i.name, i.count])).toEqual([
      ['ubs-fauna.eng', 'Animals in the Bible (English)', 1], ['ubs-flora.eng', 'Plants and Trees in the Bible (English)', 1],
      ['ubs-realia.eng', 'Human-made Things in the Bible (English)', 2]
    ]);
    expect(db.calls.find((c) => c.fn === 'import_run_put_part')!.args).toEqual({
      p_run: 'run-1', p_part: 'eng', p_ids: ['UBSFaunaLexicon@v2026-11-20#2', 'UBSFloraLexicon@v2026-11-20#1', 'UBSRealiaLexicon@v2026-11-20#2']
    });
    // Chinese has animals only: one step, and no look at the others.
    expect(steps[3]!.cursor.items!.at(-1)).toMatchObject({ itemId: 'ubs-fauna.zhs', count: 1, language: 'zhs' });
    expect(ubs.asked.some((u) => /UBS(Flora|Realia)Lexicon\/main\/zhs/.test(u))).toBe(false);
    expect(steps[4]!.cursor.missing).toEqual(['xyz']);
    const bodies = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]).map((b) => JSON.parse(b) as Record<string, unknown>);
    expect(bodies.find((d) => d['pattern'] === 'UBS Animals' && d['language'] === 'zhs')).toMatchObject({ kind: 'key_terms', title: 'Animals in the Bible (Chinese (Simplified))' });
    expect((db.last('import_run_finish')!['p_manifest'] as ImportedItem[]).map((i) => i.itemId)).toEqual(['ubs-fauna.eng', 'ubs-flora.eng', 'ubs-realia.eng', 'ubs-fauna.zhs']);
  });

  it('reads UBS\'s English pictures once, and builds each language\'s pictures from them with its own titles', async () => {
    const db = fakeDb(null);
    const ubs = fakeUbs({ pictures: true });
    let r: OpenRun | null = run({ importer: 'aquifer-ubs', orgId: 'langquest', options: { languages: ['fra', 'eng'] } });
    const steps: OpenRun[] = [];
    while (r) {
      r = await importStep(db.sb, { fetch: ubs.fetch }, r);
      if (r) steps.push(r);
    }
    const englishFiles = () => ubs.asked.filter((u) => /UBSImages\/main\/eng\/json\//.test(u)).length;
    // French first: its first step reads the English pictures, a file each, and the run keeps them.
    expect(steps[0]!.cursor.at).toMatchObject({ part: 'fra', lists: {} });
    expect(steps[0]!.cursor.pictures).toMatch(/^[0-9a-f]{64}$/);
    expect(englishFiles()).toBe(3);
    // Its second takes them with the French titles: a picture with no French title is left out.
    expect(steps[1]!.cursor.items).toEqual([expect.objectContaining({ itemId: 'ubs-images.fra', name: 'UBS Images (French)', count: 2, language: 'fra' })]);
    // English: its animals, then its pictures, which are the run's English pictures, read no more.
    expect(steps.at(-1)!.cursor.items!.map((i) => i.itemId)).toEqual(['ubs-images.fra', 'ubs-fauna.eng', 'ubs-flora.eng', 'ubs-realia.eng', 'ubs-images.eng']);
    expect(steps.at(-1)!.cursor.items!.at(-1)).toMatchObject({ docHash: steps[0]!.cursor.pictures, count: 3 });
    expect(englishFiles()).toBe(3);
    const bodies = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]).map((b) => JSON.parse(b) as Record<string, unknown>);
    const fra = bodies.find((d) => d['format'] === 'helps@1' && d['language'] === 'fra')!;
    expect(fra).toMatchObject({ kind: 'pictures', pattern: 'UBS Images', pictures: 2 });
    const mat = bodies.find((d) => d['format'] === 'helpBook@1' && d['book'] === 'MAT' && (d['rows'] as { text: string }[])[0]!.text === 'Pêcheur jetant un filet');
    expect(mat).toMatchObject({ rows: [{ id: '1204@4:18', ref: '4:18', picture: 'https://cdn.aquifer.bible/aquifer-content/resources/Media/A_Fisherman_at_work.jpg' }] });
    expect(bodies.some((d) => d['format'] === 'helpBook@1' && d['book'] === 'EXO' && (d['rows'] as { text: string }[]).some((x) => x.text !== 'Coriander Seeds'))).toBe(false);
    expect(db.calls.filter((c) => c.fn === 'import_run_put_part').map((c) => c.args['p_ids'])).toEqual([
      ['UBSImages@v2026-11-20#2'],
      ['UBSFaunaLexicon@v2026-11-20#2', 'UBSFloraLexicon@v2026-11-20#1', 'UBSImages@v2026-11-20#3', 'UBSRealiaLexicon@v2026-11-20#2']
    ]);
  });

  // docs/offline-content-plan.md section 8: with a file store, the run keeps a copy of each picture in LangQuest's
  // files before it builds a set, and every language's set, English too, names the copy beside the address.
  it('copies each picture into LangQuest\'s files once, a step of their own, and names the copy in every language\'s set', async () => {
    const db = fakeDb(null);
    const ubs = fakeUbs({ pictures: true });
    const MEDIA = 'https://cdn.aquifer.bible/aquifer-content/resources/Media/';
    const pictureAsks: string[] = [];
    const fetchAll = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.startsWith(MEDIA)) return ubs.fetch(input);
      pictureAsks.push(url);
      // Aquifer has lost one of the three.
      return url.endsWith('coriander.jpg') ? new Response('gone', { status: 404 }) : new Response(new TextEncoder().encode(`bytes of ${url}`), { status: 200 });
    }) as typeof globalThis.fetch;
    const keptFiles: { orgId: string; hash: string; format: string; bytes: number }[] = [];
    const deps = {
      fetch: fetchAll,
      keepFile: async (orgId: string, hash: string, bytes: Uint8Array | { length: number }, format: string) => { keptFiles.push({ orgId, hash, format, bytes: bytes.length }); }
    };
    let r: OpenRun | null = run({ importer: 'aquifer-ubs', orgId: 'langquest', options: { languages: ['fra', 'eng'] } });
    const steps: OpenRun[] = [];
    while (r) {
      r = await importStep(db.sb, deps, r);
      if (r) steps.push(r);
    }
    // French: the English pictures are read, then copied, then its set is built: three steps.
    expect(steps[0]!.cursor.pictures).toMatch(/^[0-9a-f]{64}$/);
    expect(steps[0]!.cursor.picturesCopied).toBeUndefined();
    expect(steps[1]!.cursor.picturesCopied).toBe(true);
    expect(steps[1]!.cursor.items).toEqual([]);
    const fisherman = sha(`bytes of ${MEDIA}A_Fisherman_at_work.jpg`);
    expect(steps[1]!.cursor.pictureFiles).toEqual({
      '1204': [fisherman, 'jpg', `bytes of ${MEDIA}A_Fisherman_at_work.jpg`.length],
      '1511': [sha(`bytes of ${MEDIA}WEB-0901_waterbuck.jpg`), 'jpg', `bytes of ${MEDIA}WEB-0901_waterbuck.jpg`.length],
      '1600': ['', '', 0]
    });
    // In the books' order: Deuteronomy's waterbuck, then Matthew's fisherman.
    expect(keptFiles.map((f) => [f.orgId, f.hash, f.format])).toEqual([['langquest', sha(`bytes of ${MEDIA}WEB-0901_waterbuck.jpg`), 'jpg'], ['langquest', fisherman, 'jpg']]);
    expect(steps[2]!.cursor.items).toEqual([expect.objectContaining({ itemId: 'ubs-images.fra', count: 2 })]);
    // English's pictures are built anew with the copies named, and no picture is asked for twice.
    expect(steps.at(-1)!.cursor.items!.map((i) => i.itemId)).toEqual(['ubs-images.fra', 'ubs-fauna.eng', 'ubs-flora.eng', 'ubs-realia.eng', 'ubs-images.eng']);
    expect(steps.at(-1)!.cursor.items!.at(-1)!.docHash).not.toBe(steps[0]!.cursor.pictures);
    expect(pictureAsks.length).toBe(3);
    const bodies = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]).map((b) => JSON.parse(b) as Record<string, unknown>);
    type Row = { text: string; picture: string; pictureFile?: { hash: string; format: string; bytes: number } };
    const rowsOf = (book: string, text: string) => bodies.filter((d) => d['format'] === 'helpBook@1' && d['book'] === book).flatMap((d) => d['rows'] as Row[]).filter((x) => x.text === text);
    expect(rowsOf('MAT', 'Pêcheur jetant un filet').map((x) => x.pictureFile?.hash)).toEqual([fisherman]);
    // English: one book with the copy named beside the address, and the first, address-only one the run built to read from.
    expect(rowsOf('MAT', 'Fisherman Casting a Net').map((x) => x.pictureFile?.hash).sort()).toEqual([fisherman, undefined].sort());
    expect(rowsOf('EXO', 'Coriander Seeds').every((x) => x.pictureFile === undefined && x.picture === `${MEDIA}coriander.jpg`)).toBe(true);
    const eng = db.bodies.get(steps.at(-1)!.cursor.items!.at(-1)!.docHash);
    expect(JSON.parse(eng!)).toMatchObject({ format: 'helps@1', kind: 'pictures', language: 'eng', pictures: 3 });
  });

  // LAN-504: production's set is 1,054 pictures, 40 a step, over a day of schedules that UBS's server makes wait.
  it('copies a set larger than a step over many steps, waits when the source is busy, and loses or repeats no picture', async () => {
    // 81: the last step of copies has one picture left, the edge where a count one off loses it.
    const N = 81, BUSY = 45, NOT_A_PICTURE = 10, TOO_LARGE = 20, EMPTY = 30, GONE = 50, LARGE_UNSAID = 70;
    const db = fakeDb(null);
    const ubs = fakeUbs({ many: N, manyFile: (i) => (i === NOT_A_PICTURE ? `p${i}.tif` : `p${i}.jpg`) });
    const MEDIA = 'https://cdn.aquifer.bible/aquifer-content/resources/Media/';
    const asks = new Map<number, number>();
    const pictureAsks: number[] = [];
    let busy = 0;
    const fetchAll = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (!url.startsWith(MEDIA)) return ubs.fetch(input);
      const i = Number(/p(\d+)\.\w+$/.exec(url)![1]);
      pictureAsks.push(i);
      asks.set(i, (asks.get(i) ?? 0) + 1);
      // UBS's server is busy once, at the 45th picture: the second step of copies stops after four.
      if (i === BUSY && busy++ === 0) return new Response('slow down', { status: 429 });
      if (i === GONE) return new Response('gone', { status: 404 });
      if (i === EMPTY) return new Response(new Uint8Array(0), { status: 200 });
      if (i === TOO_LARGE) return new Response(new TextEncoder().encode('big'), { status: 200, headers: { 'content-length': '12000001' } });
      if (i === LARGE_UNSAID) return new Response(new Uint8Array(12_000_001), { status: 200 });
      return new Response(new TextEncoder().encode(`bytes of picture ${i}`), { status: 200 });
    }) as typeof globalThis.fetch;
    const keptFiles: string[] = [];
    const deps = { fetch: fetchAll, keepFile: async (_org: string, hash: string) => { keptFiles.push(hash); } };
    let r: OpenRun | null = run({ importer: 'aquifer-ubs', orgId: 'langquest', options: { languages: ['eng'] } });
    const steps: OpenRun[] = [];
    let waits = 0;
    while (r) {
      const step: OpenRun = r;
      try {
        r = await importStep(db.sb, deps, step);
        if (r) steps.push(r);
      } catch (e) {
        // The run as the database keeps it, taken up again after its wait.
        expect(String(e)).toMatch(/HTTP 429/);
        const saved = db.last('import_run_save')!;
        expect(saved['p_lease_seconds']).toBe(RATE_LIMIT_WAIT_SECONDS);
        r = { ...step, cursor: saved['p_cursor'] as OpenRun['cursor'] };
        waits++;
      }
    }
    expect(waits).toBe(1);
    // The copies' steps: 40, then 40 again from where the busy step began, then the last one; then the set is built.
    const copying = steps.filter((s) => s.cursor.pictureFiles);
    expect(copying.map((s) => Object.keys(s.cursor.pictureFiles!).length)).toEqual([40, 80, N, N]);
    expect(copying.map((s) => !!s.cursor.picturesCopied)).toEqual([false, false, true, true]);
    // Each picture once in the run's list: a copy, or its address alone when it could not be copied.
    const files = copying.at(-1)!.cursor.pictureFiles!;
    const bad = new Set([NOT_A_PICTURE, TOO_LARGE, EMPTY, GONE, LARGE_UNSAID]);
    for (let i = 1; i <= N; i++) {
      const bytes = `bytes of picture ${i}`;
      expect(files[String(5000 + i)], `picture ${i}`).toEqual(bad.has(i) ? ['', '', 0] : [sha(bytes), 'jpg', bytes.length]);
    }
    // Only the four the busy step copied before the 429, and the 45th, are asked for twice; one not a picture never.
    expect([...asks].filter(([, n]) => n > 1).map(([i]) => i)).toEqual([41, 42, 43, 44, 45]);
    expect(asks.has(NOT_A_PICTURE)).toBe(false);
    expect(new Set(pictureAsks).size).toBe(N - 1);
    expect(keptFiles).toHaveLength(N - bad.size + 4);
    expect(new Set(keptFiles).size).toBe(N - bad.size);
    // English's set names each copy beside its address, and keeps the address of each picture it could not copy.
    const eng = steps.at(-1)!.cursor.items!.at(-1)!;
    expect(eng).toMatchObject({ itemId: 'ubs-images.eng', count: N });
    const set = JSON.parse(db.bodies.get(eng.docHash)!) as { books: { doc: string }[] };
    type Row = { id: string; picture: string; pictureFile?: { hash: string } };
    const rows = set.books.flatMap((b) => (JSON.parse(db.bodies.get(b.doc)!) as { rows: Row[] }).rows);
    expect(rows).toHaveLength(N);
    expect(rows.filter((x) => x.pictureFile).map((x) => x.pictureFile!.hash).sort()).toEqual([...new Set(keptFiles)].sort());
    expect(rows.filter((x) => !x.pictureFile).map((x) => Number(x.id.split('@')[0]) - 5000).sort((a, b) => a - b)).toEqual([...bad].sort((a, b) => a - b));
  });

  it('takes no more steps in a schedule once it has asked for its share of files', async () => {
    const db = fakeDb(run({ importer: 'aquifer-ubs', orgId: 'langquest', options: { languages: ['eng'] } }));
    expect(await runImports(db.sb, { fetch: fakeUbs({ pictures: true }).fetch, meter: { bytes: 0, requests: IMPORT_REQUESTS } }, 60_000)).toEqual({ steps: 0, errors: 0 });
  });

  it('counts what is new at the source from the catalog\'s lexicons', async () => {
    const job: CheckJob = { orgId: 'langquest', importer: 'aquifer-ubs', source: 'BibleAquifer', parts: { eng: ['UBSFaunaLexicon@v2026-11-20#1', 'UBSFloraLexicon@v2026-11-20#1', 'UBSRealiaLexicon@v2026-11-01#2'] } };
    const db = fakeDb(null, [job]);
    expect(await checkImports(db.sb, { fetch: fakeUbs().fetch })).toEqual({ checked: 1, errors: 0 });
    expect(db.last('import_check_save')).toEqual({ p_org: 'langquest', p_importer: 'aquifer-ubs', p_found: { eng: { added: 1, updated: 1 } } });
  });
});

describe('publisher import steps: open Bibles', () => {
  const RUTH = [22, 23, 18, 22];
  const versifications = {
    'langquest.versification.eng': { format: 'versification@1', code: 'eng', name: 'English', maxVerses: { RUT: RUTH } },
    'langquest.versification.vul': { format: 'versification@1', code: 'vul', name: 'Vulgate', maxVerses: { RUT: [22, 23, 18, 21] } }
  };
  const verse = (chapter: number, v: number, words: string) => ({
    content_id: `1008${String(chapter).padStart(3, '0')}${String(v).padStart(3, '0')}`, title: `रूत ${chapter}:${v}`, media_type: 'Text',
    index_reference: `08${String(chapter).padStart(3, '0')}${String(v).padStart(3, '0')}`, content: `<p><sup>${v}</sup>&nbsp;${words} ${chapter}:${v}</p>`
  });
  const ruth = (last: number[]) => last.flatMap((n, i) => Array.from({ length: n }, (_, v) => verse(i + 1, v + 1, 'वचन')));
  const bible = (code: string, articles: unknown[], extra: Record<string, unknown> = {}) => ({
    [`BibleAquifer/${code}/main/hin/metadata.json`]: {
      resource_metadata: { title: code === 'IndianRevisedVersion' ? 'Hindi Indian Revised Version' : code, short_name: code === 'IndianRevisedVersion' ? 'IRV' : undefined,
        license_info: { copyright: { dates: '2019', holder: { name: 'Bridge Connectivity Solutions' } } } },
      scripture_burrito: { ingredients: { 'json/08.content.json': {}, ...Object.fromEntries(Object.keys(extra).map((k) => [k, {}])) } }
    },
    [`BibleAquifer/${code}/main/hin/json/08.content.json`]: articles,
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [`BibleAquifer/${code}/main/hin/${k}`, v]))
  });
  const MP3_URL = 'https://cdn.aquifer.bible/aquifer-content/scripture/HIN/IRV/audio/mp3/HIN_IRV_08_001.mp3';
  // 200 frames of MPEG 1 layer 3 at 128 kbit/s and 44.1 kHz: 417 bytes and 1,152 samples each, 5,224 ms in all.
  const MP3 = (() => {
    const b = new Uint8Array(200 * 417);
    for (let i = 0; i < 200; i++) b.set([0xff, 0xfb, 0x90, 0x00], i * 417);
    return b;
  })();
  const timing = {
    format: 'alignment', type: 'audio-reference',
    groups: [{
      documents: [{ scheme: 'vtt-timecode', docid: 'https://cdn.aquifer.bible/aquifer-content/scripture/HIN/IRV/audio/mp3/HIN_IRV_08_001.mp3' }, { scheme: 'u23003' }],
      records: [{ references: [['000:00:03.200 --> 000:00:15.200'], ['RUT 1:1']] }, { references: [['000:00:15.200 --> 000:01:30.560'], ['RUT 1:22']] }]
    }]
  };
  const edition = (code: string, licence: string, audio = false) => ({
    resource_code: code, language: 'hin', aquifer_type: 'Bible', display_name: code, has_audio: audio, license_slug: licence,
    license_label: licence === 'cc-by-sa-4.0' ? 'CC BY-SA 4.0' : licence, release_tag: 'v2026-11-17', article_count: 85, publisher_name: 'Bridge Connectivity Solutions'
  });
  function fakeBibles(irvTiming: unknown = timing) {
    const asked: string[] = [];
    const files: Record<string, unknown> = {
      ...bible('IndianRevisedVersion', ruth(RUTH), { 'audio/08RUTIRVHin.timing.json': irvTiming }),
      ...bible('GatewayLiteralTextHindi', [verse(1, 1, 'कुछ'), verse(1, 2, 'कुछ'), verse(1, 3, 'कुछ')]),
      ...bible('CustomBibleHindi', ruth([22, 23, 18, 30])),
      [AQUIFER_CATALOG]: { editions: [
        edition('IndianRevisedVersion', 'cc-by-sa-4.0', true), edition('GatewayLiteralTextHindi', 'cc-by-sa-4.0'), edition('CustomBibleHindi', 'cc0-1.0'),
        edition('OpenHindiContemporaryVersion', 'cc-by-sa-4.0', true), edition('ClosedBibleHindi', 'cc-by-nc-nd-4.0'),
        { resource_code: 'AquiferOpenStudyNotes', language: 'hin', aquifer_type: 'StudyNotes', license_slug: 'cc-by-sa-4.0' }
      ] }
    };
    const fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      asked.push(url);
      if (url === MP3_URL || /HIN_IRV_08_\d+\.mp3$/.test(url)) return url.endsWith('_404.mp3') ? new Response('', { status: 404 }) : new Response(MP3, { status: 200 });
      const body = files[url.replace('https://raw.githubusercontent.com/', '')];
      return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('404: Not Found', { status: 404 });
    }) as typeof globalThis.fetch;
    return { fetch, asked };
  }

  it('builds a language a Bible a step, each a library source with its numbering, its recording where it has one, and its licence', async () => {
    const db = fakeDb(null, [], versifications);
    const net = fakeBibles();
    let r: OpenRun | null = run({ importer: 'aquifer-bibles', orgId: 'langquest', options: { languages: ['hin', 'xyz'] } });
    const steps: OpenRun[] = [];
    while (r) {
      r = await importStep(db.sb, { fetch: net.fetch }, r);
      if (r) steps.push(r);
    }
    // One Bible a step, in order of code; the one whose numbering is none of the library's is left out. A Bible with a
    // recording keeps its books, then times its chapters in a step of its own (the cursor says where it got to).
    expect(steps.slice(0, 4).map((s) => Object.keys(s.cursor.at?.lists ?? {}))).toEqual([['CustomBibleHindi'], ['CustomBibleHindi', 'GatewayLiteralTextHindi'], ['CustomBibleHindi', 'GatewayLiteralTextHindi'], []]);
    expect(steps[2]!.cursor.at!.bible).toMatchObject({ code: 'IndianRevisedVersion', files: ['audio/08RUTIRVHin.timing.json'], next: 0, withAudio: true });
    expect(net.asked.filter((u) => u === MP3_URL)).toHaveLength(1);
    expect(steps[3]!.cursor.items!.map((i) => [i.itemId, i.name, i.count, i.language])).toEqual([
      ['aquifer-bible.hin.gatewayliteraltexthindi', 'GatewayLiteralTextHindi', 1, 'hin'],
      ['aquifer-bible.hin.indianrevisedversion', 'Hindi Indian Revised Version', 1, 'hin']
    ]);
    // A Bible LangQuest offers already, and one under a licence that is not open, are not read.
    expect(net.asked.some((u) => /OpenHindiContemporaryVersion|ClosedBibleHindi|AquiferOpenStudyNotes/.test(u))).toBe(false);
    expect(db.last('import_run_put_part')).toEqual({
      p_run: 'run-1', p_part: 'hin', p_ids: ['CustomBibleHindi@v2026-11-17#85', 'GatewayLiteralTextHindi@v2026-11-17#85', 'IndianRevisedVersion@v2026-11-17#85']
    });
    expect(steps[4]!.cursor.missing).toEqual(['xyz']);
    const bodies = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]);
    const docs = bodies.map((b) => JSON.parse(b) as Record<string, unknown>);
    const english = sha(canonicalJson(versifications['langquest.versification.eng']));
    const irv = docs.find((d) => d['format'] === 'source@1' && d['abbreviation'] === 'IRV')!;
    expect(irv).toMatchObject({
      name: 'Hindi Indian Revised Version', language: 'hin', languoid: { id: LANGUOIDS.find((l) => l.code === 'hin')!.id, code: 'hin' },
      versification: english, provider: { kind: 'library' }, offline: 'allowed',
      copyright: { text: '© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0', audio: '© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0' }, license: 'CC BY-SA 4.0'
    });
    expect(validateDoc(irv)).toBeNull();
    const book = (irv['books'] as { book: string; name: string; doc: string }[])[0]!;
    expect([book.book, book.name]).toEqual(['RUT', 'रूत']);
    const rut = JSON.parse(bodies.find((b) => sha(b) === book.doc)!) as SourceBookDoc;
    expect(validateDoc(rut as unknown as Record<string, unknown>)).toBeNull();
    expect(rut.chapters.map((c) => c.verses!.length)).toEqual(RUTH);
    expect(rut.chapters[0]!.verses![0]).toEqual([1, 1, 'वचन 1:1']);
    // The recording by its address, with the SHA-256 and size the timing pass read: a phone that keeps the chapter can pass
    // it on, and a download says how large it is (docs/offline-content-plan.md section 8).
    expect(rut.chapters[0]!.audio).toEqual({ url: MP3_URL, format: 'mp3', durationMs: 90560, hash: createHash('sha256').update(MP3).digest('hex'), bytes: MP3.length });
    expect(rut.chapters[1]!.audio).toBeUndefined();
    // The chapter's verse timings, named by its recording's SHA-256 and how long it plays, as Aquifer marked them by hand.
    const timed = JSON.parse(bodies.find((b) => sha(b) === rut.chapters[0]!.timing)!) as TimingDoc;
    expect(timed).toEqual({
      format: 'timing@1', book: 'RUT', chapter: 1, versification: english,
      audio: { sha256: createHash('sha256').update(MP3).digest('hex'), durationMs: 5224, bytes: MP3.length, codec: 'mp3', source: { url: MP3_URL } },
      introEndMs: 3200, segments: [{ verseStart: 1, verseEnd: 1, startMs: 3200, endMs: 15200 }, { verseStart: 22, verseEnd: 22, startMs: 15200, endMs: 90560 }],
      source: 'manual', deps: [english]
    });
    expect(validateDoc(timed as unknown as Record<string, unknown>)).toBeNull();
    expect(rut.deps).toEqual([rut.chapters[0]!.timing]);
    expect(rut.chapters[1]!.timing).toBeUndefined();
    // A Bible of passages takes the first numbering none of its verses lies past (English), and says nothing of a recording.
    const gateway = docs.find((d) => d['format'] === 'source@1' && d['name'] === 'GatewayLiteralTextHindi')!;
    expect(gateway).toMatchObject({ versification: english, copyright: { text: '© 2019 Bridge Connectivity Solutions, CC BY-SA 4.0' } });
    expect((gateway['copyright'] as Record<string, unknown>)['audio']).toBeUndefined();
  });

  it('times a Bible\'s chapters over as many steps as its recordings take, and a recording that does not come is not timed', async () => {
    const group = (chapter: number, file = String(chapter).padStart(3, '0')) => ({
      documents: [{ scheme: 'vtt-timecode', docid: `https://cdn.aquifer.bible/aquifer-content/scripture/HIN/IRV/audio/mp3/HIN_IRV_08_${file}.mp3` }],
      records: [{ references: [['000:00:01.000 --> 000:00:04.000'], [`RUT ${chapter}:1`]] }]
    });
    // Chapter 3's recording is gone; chapters past Ruth's fourth are timed but name no chapter of the book.
    const many = { groups: [group(1), group(2), group(3, '404'), group(4), ...Array.from({ length: TIMING_CHAPTERS }, (_, k) => group(k + 5))] };
    const db = fakeDb(null, [], versifications);
    const net = fakeBibles(many);
    let r: OpenRun | null = run({ importer: 'aquifer-bibles', orgId: 'langquest', options: { languages: ['hin'] } });
    const steps: OpenRun[] = [];
    while (r) {
      r = await importStep(db.sb, { fetch: net.fetch }, r);
      if (r) steps.push(r);
    }
    const timingSteps = steps.filter((s) => s.cursor.at?.bible);
    // The books, then 40 recordings a step: the first step stops with the chapters made so far, the next ends the book.
    expect(timingSteps.map((s) => [s.cursor.at!.bible!.next, Object.keys(s.cursor.at!.bible!.times ?? {}).length])).toEqual([[0, 0], [0, TIMING_CHAPTERS + 1]]);
    expect(timingSteps[1]!.cursor.at!.bible!.times!['3']).toBe('');
    const bodies = db.calls.filter((c) => c.fn === 'import_run_put_documents').flatMap((c) => c.args['p_bodies'] as string[]);
    const irv = bodies.map((b) => JSON.parse(b) as Record<string, unknown>).find((d) => d['format'] === 'source@1' && d['abbreviation'] === 'IRV')!;
    const rut = JSON.parse(bodies.find((b) => sha(b) === (irv['books'] as { doc: string }[])[0]!.doc)!) as SourceBookDoc;
    expect(rut.chapters.map((c) => [c.chapter, !!c.audio, !!c.timing])).toEqual([[1, true, true], [2, true, true], [3, true, false], [4, true, true]]);
    // A recording that does not come is named by its address alone; the others by hash too, across the steps.
    expect(rut.chapters.map((c) => !!c.audio?.hash && c.audio.bytes === MP3.length)).toEqual([true, true, false, true]);
  });
});

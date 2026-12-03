import { canonicalJson } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  AQUIFER_CATALOG, BOOKS_PER_STEP, checkImports, importStep, MAX_TRIES, publishStaffImports, releaseChanges, runImports, type CheckJob, type ImportedItem, type OpenRun
} from '../../../server/publisherImport';

const V11N = { format: 'versification@1', code: 'eng', name: 'English', maxVerses: { JHN: [51] } };
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** The database as the import steps see it: one run, its documents and what it was told. */
function fakeDb(run: OpenRun | null, checks: CheckJob[] = []) {
  const calls: { fn: string; args: Record<string, unknown> }[] = [];
  const kept = new Set<string>();
  let taken = false;
  const sb = {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      calls.push({ fn, args });
      switch (fn) {
        case 'import_run_next': { const r = taken ? null : run; taken = true; return { data: r, error: null }; }
        case 'library_docs_for_publisher': return { data: [{ hash: sha(canonicalJson(V11N)), body: canonicalJson(V11N), is_current: true }], error: null };
        case 'import_run_put_documents': {
          const hashes = (args['p_bodies'] as string[]).map((b) => { kept.add(sha(b)); return sha(b); });
          return { data: hashes, error: null };
        }
        case 'import_run_save': return { data: true, error: null };
        case 'import_check_next': return { data: checks.shift() ?? null, error: null };
        default: return { data: true, error: null };
      }
    }
  } as unknown as SupabaseClient;
  return { sb, calls, kept, last: (fn: string) => calls.filter((c) => c.fn === fn).at(-1)?.args };
}

const article = (lang: string) => [
  { content_id: `${lang}-jhn-p1-v1`, title: 'John 1:1–5', media_type: 'Text', index_reference: '43001001-43001005',
    content: '<h2>Hear</h2><p>Listen to <data class="resource-ref" data-content-id="eng-t148-v1" data-resource-code="FIAKeyTerms">the Word</data>.</p>' },
  { content_id: `${lang}-jhn-p1-v1-audio`, title: 'John 1:1–5', media_type: 'Audio', index_reference: '43001001-43001005',
    content: "<ul><li><a href='https://s3.example/s1.mp3'>Hear</a></li></ul>" }
];

/** GitHub as Aquifer's repositories answer: English and French guides, English terms only. */
function fakeGitHub(opts: { fail?: boolean } = {}) {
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
    if (opts.fail) return new Response('down', { status: 503 });
    const body = files[url.replace('https://raw.githubusercontent.com/', '')];
    return body ? new Response(JSON.stringify(body), { status: 200 }) : new Response('404: Not Found', { status: 404 });
  }) as typeof globalThis.fetch;
  return { fetch, asked };
}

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
    const out = await runImports(db.sb, { fetch: fakeGitHub({ fail: true }).fetch }, 60_000);
    expect(out).toEqual({ steps: 1, errors: 1 });
    expect(db.last('import_run_save')).toMatchObject({ p_cursor: { tries: 1 } });
    expect(db.calls.some((c) => c.fn === 'import_run_fail')).toBe(false);
    expect(await importStep(db.sb, { fetch: fakeGitHub().fetch }, run({ cursor: { tries: MAX_TRIES } }))).toBeNull();
    expect(db.last('import_run_fail')).toMatchObject({ p_failure: `The import stopped at eng after ${MAX_TRIES} tries.` });
  });

  it('keeps a run going while time is left, and lets it go when time is up', async () => {
    const db = fakeDb(run());
    let t = 0;
    const out = await runImports(db.sb, { fetch: fakeGitHub().fetch, now: () => (t += 1000) }, 2500);
    expect(out.steps).toBe(2);
    expect(db.last('import_run_save')).toMatchObject({ p_lease_seconds: 60 });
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
    expect(await checkImports(db.sb, { fetch: fakeGitHub({ fail: true }).fetch })).toEqual({ checked: 0, errors: 1 });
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
    await expect(importStep(db.sb, { fetch: fakeAquifer({ fail: true }).fetch }, notesRun({ cursor: { at } }))).rejects.toThrow(/HTTP 503/);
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
    expect(await checkImports(down.sb, { fetch: fakeAquifer({ catalogDown: true }).fetch })).toEqual({ checked: 0, errors: 1 });
  });
});

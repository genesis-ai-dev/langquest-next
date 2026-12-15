import { canonicalJson, SIZES_VERSION, type DocumentSize } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { documentsLeft, fileKeys, LOOKUPS_AT_ONCE, RUN_LOOKUPS, sizeLibraryDocuments, sizeLibraryRun } from '../server/librarySizes';

// The pass that works out how much each library document brings with it
// (server/librarySizes.ts, docs/offline-content-plan.md section 5).

const h = (c: string) => c.repeat(64);

const guide = canonicalJson({
  format: 'study@2', title: 'Luke 1', language: 'eng', ref: 'LUK 1:1-4', versification: h('9'), source: 'test', about: '', deps: [h('9')], terms: [],
  steps: [
    { id: 's1', title: 'Hear', text: 'Listen.', audio: { hash: h('1'), format: 'mp3', bytes: 500_000 } },
    { id: 's2', title: 'Learn', text: 'Learn.', audio: { hash: h('2'), format: 'mp3', url: 'https://example.org/s2.mp3' } }
  ],
  resources: [{ kind: 'media', ref: 'm1', title: 'Map', media: [{ id: 'm1', kind: 'map', title: 'Map', caption: '', file: { hash: h('3'), lowHash: h('4') } }] }]
});

interface Put { hash: string; v: number; sizes: DocumentSize }

function fake(todo: { hash: string; body: string; bytes: number; orgs: string[] | null }[]) {
  const put: Put[] = [];
  const calls: string[] = [];
  const sb = {
    rpc: (fn: string, args: Record<string, unknown>) => {
      calls.push(fn);
      if (fn === 'library_documents_unsized') return Promise.resolve({ data: todo, error: null });
      if (fn === 'library_document_sizes_put') { put.push(...(args['p_rows'] as Put[])); return Promise.resolve({ data: put.length, error: null }); }
      return Promise.resolve({ data: null, error: { code: '42883', message: `no ${fn}` } });
    }
  } as unknown as SupabaseClient;
  return { sb, put, calls };
}

describe('the pass that sizes library documents', () => {
  it('keeps what core says of each document, and a document that does not read under no type', async () => {
    const { sb, put } = fake([
      { hash: h('a'), body: guide, bytes: guide.length, orgs: ['org1'] },
      { hash: h('b'), body: '{not json', bytes: 9, orgs: null },
      { hash: h('c'), body: '{"format":"maps@9"}', bytes: 19, orgs: [] }
    ]);
    const r = await sizeLibraryDocuments(sb);
    expect(r).toEqual({ sized: 3, unread: 2, left: 0, lookups: 0, found: 0 });
    expect(put[0]).toEqual({ hash: h('a'), v: SIZES_VERSION, sizes: { v: SIZES_VERSION, type: 'guides', text: guide.length, files: [{ type: 'guides', bytes: 500_000, files: 3, unsized: 2 }] } });
    expect(put[1]!.sizes).toEqual({ v: SIZES_VERSION, type: 'setup', text: 9, files: [] });
    expect(put[2]!.sizes.type).toBe('setup');
  });

  it('looks up a file that names no size where it may be kept: each organization that reads the document, then LangQuest', async () => {
    const { sb, put } = fake([{ hash: h('a'), body: guide, bytes: guide.length, orgs: ['org1', 'org2'] }]);
    const asked: string[] = [];
    const store: Record<string, number> = { [`org2/_org/${h('2')}.mp3`]: 700_000, [`langquest/_org/${h('4')}.jpg`]: 60_000 };
    const r = await sizeLibraryDocuments(sb, { head: (key) => { asked.push(key); return Promise.resolve(store[key]); } });
    expect(put[0]!.sizes.files).toEqual([{ type: 'guides', bytes: 1_260_000, files: 3, unsized: 0 }]);
    // The file that names its size is not looked up; the phone's copy of a picture is the file a phone keeps.
    // Each file's places are asked in order; the files themselves at the same time.
    expect(asked.filter((k) => k.includes(h('2')))).toEqual([`org1/_org/${h('2')}.mp3`, `org2/_org/${h('2')}.mp3`]);
    expect(asked.filter((k) => k.includes(h('4')))).toEqual([`org1/_org/${h('4')}.jpg`, `org2/_org/${h('4')}.jpg`, `langquest/_org/${h('4')}.jpg`]);
    expect(r).toMatchObject({ lookups: 5, found: 2 });
  });

  it('stops when a run is out of look-ups and leaves the rest for the next', async () => {
    const todo = ['a', 'b', 'c'].map((c) => ({ hash: h(c), body: guide, bytes: guide.length, orgs: ['org1'] }));
    const { sb, put } = fake(todo);
    const r = await sizeLibraryDocuments(sb, { head: () => Promise.resolve(undefined), maxLookups: 5 });
    expect(put.map((p) => p.hash)).toEqual([h('a')]);
    expect(r).toMatchObject({ sized: 1, left: 2 });
  });

  it('puts nothing when there is nothing to size, and fails with the database\'s words', async () => {
    const none = fake([]);
    expect(await sizeLibraryDocuments(none.sb)).toEqual({ sized: 0, unread: 0, left: 0, lookups: 0, found: 0 });
    expect(none.calls).toEqual(['library_documents_unsized']);
    const broken = { rpc: () => Promise.resolve({ data: null, error: { code: '57014', message: 'canceled' } }) } as unknown as SupabaseClient;
    await expect(sizeLibraryDocuments(broken)).rejects.toThrow('library_documents_unsized: canceled');
  });

  it('takes batches one after another in a run until one finds nothing, and no more than the run may take', async () => {
    // Each batch the database is asked for is the next three documents with no size.
    const all = Array.from({ length: 7 }, (_, i) => ({ hash: h(String(i)), body: guide, bytes: guide.length, orgs: ['org1'] }));
    const put: string[] = [];
    let asked = 0;
    const sb = {
      rpc: (fn: string, args: Record<string, unknown>) => {
        if (fn === 'library_documents_unsized') { asked++; return Promise.resolve({ data: all.filter((d) => !put.includes(d.hash)).slice(0, 3), error: null }); }
        put.push(...(args['p_rows'] as Put[]).map((p) => p.hash));
        return Promise.resolve({ data: 0, error: null });
      }
    } as unknown as SupabaseClient;
    expect(await sizeLibraryRun(sb, { batches: 2 })).toMatchObject({ sized: 6, batches: 2 });
    // The next run takes what is left, then asks once more and finds nothing.
    expect(await sizeLibraryRun(sb, { batches: 10 })).toMatchObject({ sized: 1, batches: 2 });
    expect(put).toEqual(all.map((d) => d.hash));
    expect(asked).toBe(4);
  });

  it("shares one run's look-ups among its batches: only the run's first document may go past them", async () => {
    const { sb, put } = fake(['a', 'b'].map((c) => ({ hash: h(c), body: guide, bytes: guide.length, orgs: ['org1'] })));
    // Each document wants two look-ups for each of its two files without a size; the run may make five.
    const r = await sizeLibraryRun(sb, { head: () => Promise.resolve(undefined), maxLookups: 5 });
    expect(put.map((p) => p.hash)).toEqual([h('a')]);
    expect(r).toMatchObject({ sized: 1, left: 1, batches: 1 });
    // A later batch's first document gets no such leave: with the run's look-ups spent, it waits for the next run.
    const later = fake([{ hash: h('c'), body: guide, bytes: guide.length, orgs: ['org1'] }]);
    expect(await sizeLibraryDocuments(later.sb, { head: () => Promise.resolve(undefined), maxLookups: 5, spent: 4 })).toMatchObject({ sized: 0, left: 1 });
    expect(later.put).toEqual([]);
  });

  it(`looks up a document's files ${LOOKUPS_AT_ONCE} at a time, and a run may make ${RUN_LOOKUPS} look-ups`, async () => {
    // A guide whose twenty pictures name no size, as recent guides do: each is in the publisher's folder.
    const many = canonicalJson({
      format: 'study@2', title: 'Luke 2', language: 'eng', ref: 'LUK 2:1-7', versification: h('9'), source: 'test', about: '', deps: [h('9')], terms: [],
      steps: [{ id: 's1', title: 'Hear', text: 'Listen.' }],
      resources: [{ kind: 'media', ref: 'm', title: 'Maps', media: Array.from({ length: 20 }, (_, i) => ({ id: `m${i}`, kind: 'map', title: 'Map', caption: '', file: { hash: (i + 10).toString(16).padStart(2, '0').repeat(32) } })) }]
    });
    const { sb, put } = fake(['a', 'b'].map((c) => ({ hash: h(c), body: many, bytes: many.length, orgs: ['org1'] })));
    let now = 0;
    let most = 0;
    const head = async () => {
      most = Math.max(most, ++now);
      await new Promise((resolve) => setTimeout(resolve, 1));
      now -= 1;
      return 1000;
    };
    const r = await sizeLibraryDocuments(sb, { head });
    expect(most).toBe(LOOKUPS_AT_ONCE);
    expect(r).toMatchObject({ sized: 2, lookups: 40, found: 40 });
    expect(put[0]!.sizes.files).toEqual([{ type: 'guides', bytes: 20_000, files: 20, unsized: 0 }]);
  });

  it('counts the documents left with core\'s version, and fails with the database\'s words', async () => {
    const asked: unknown[] = [];
    const sb = { rpc: (fn: string, args: unknown) => { asked.push([fn, args]); return Promise.resolve({ data: 1234, error: null }); } } as unknown as SupabaseClient;
    expect(await documentsLeft(sb)).toBe(1234);
    expect(asked).toEqual([['library_documents_unsized_count', { p_v: SIZES_VERSION }]]);
    const broken = { rpc: () => Promise.resolve({ data: null, error: { code: '42883', message: 'no such function' } }) } as unknown as SupabaseClient;
    await expect(documentsLeft(broken)).rejects.toThrow('library_documents_unsized_count: no such function');
  });

  it('names a file\'s keys only when it is kept by hash', () => {
    expect(fileKeys({ type: 'guides', role: 'audio', url: 'https://example.org/a.mp3' }, ['org1'])).toEqual([]);
    expect(fileKeys({ type: 'guides', role: 'audio', hash: h('1'), format: 'mp3' }, ['langquest', 'langquest'])).toEqual([`langquest/_org/${h('1')}.mp3`]);
  });
});

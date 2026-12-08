import { canonicalJson, dictionaryBookFor, entriesOnPassage, findWords, parseRef, partsOf, validateDoc, type DictionaryBookDoc, type DictionaryDoc, type DictionaryPartDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { dictEntry, dictionaryDocs, inParts } from '../../../server/aquiferDict';
import type { AquiferArticle } from '../../../server/fiaAquifer';
import { AQUIFER_CATALOG, importStep, type ImportedItem, type OpenRun } from '../../../server/publisherImport';
import { languoidTable, LANGUOIDS } from './fakeLanguoids';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const V11N = { format: 'versification@1', code: 'eng', name: 'English', maxVerses: { LUK: [80] } };

const article = (id: string, title: string, html: string, refs: [string, string][] = []): AquiferArticle => ({
  content_id: id, title, media_type: 'Text', content: html,
  associations: { passage: refs.map(([start_ref, end_ref]) => ({ start_ref, end_ref })) }
});

const synagogue = article('4120', 'Synagogue',
  '<h1>SYNAGOGUE</h1><p>A building where Jewish people gather (<data class="bible-ref" data-start-ref="42004016" data-end-ref="42004016">Luke 4:16</data>). See <data class="resource-ref" data-content-id="3263" data-resource-code="AquiferOpenBibleDictionary">Sabbath</data> and <data class="resource-ref" data-content-id="999" data-resource-code="AquiferOpenBibleDictionary">Elders</data>.</p><h2>Origins</h2><p>Not certain.</p>',
  [['42013010', '42013017'], ['40004023', '40004023']]);
const sabbath = article('3263', 'Sabbath', '<h1>SABBATH</h1><p>The seventh day.</p>', [['42013010', '42013017']]);
const theme = article('1015', '1015: God', '<style>p{}</style><p>The Creator and Redeemer of the world.</p>');

describe('Aquifer dictionaries: articles', () => {
  it('keeps an article as markdown: its headword, no repeated title, its headings, links and verses', () => {
    const e = dictEntry('aobd', synagogue)!;
    expect(e.headword).toBe('Synagogue');
    expect(e.body.startsWith('A building where Jewish people gather (Luke 4:16).')).toBe(true);
    expect(e.body).toContain('[Sabbath](#3263)');
    expect(e.body).toContain('## Origins');
    expect(e.refs).toEqual(['LUK 13:10-17', 'MAT 4:23']);
    expect(dictEntry('themes', theme)).toEqual({ id: '1015', headword: 'God', body: 'The Creator and Redeemer of the world.' });
    expect(dictEntry('aobd', article('1', ' ', '<p>x</p>'))).toBeNull();
  });

  it('builds a dictionary in order, in parts, with an index a book that finds a passage\'s articles', async () => {
    const entries = [synagogue, sabbath].map((a) => dictEntry('aobd', a)!);
    const docs = new Map<string, DictionaryPartDoc | DictionaryBookDoc>();
    const made = (await dictionaryDocs('aobd', 'eng', 'a'.repeat(64), entries, async (d) => { const h = sha(canonicalJson(d)); docs.set(h, structuredClone(d)); return h; }))!;
    expect(made.itemId).toBe('aobd.eng');
    expect(made.name).toBe('Aquifer Open Bible Dictionary (English)');
    expect(made.dict.source).toContain('CC BY-SA 4.0');
    expect(validateDoc(made.dict)).toBeNull();
    for (const d of docs.values()) expect(validateDoc(d)).toBeNull();
    expect(made.dict.words.map((w) => w.w)).toEqual(['Sabbath', 'Synagogue']);
    // A link to an article the dictionary does not have reads as its words.
    const part = docs.get(made.dict.parts[0]!.doc) as DictionaryPartDoc;
    expect(part.entries.find((e) => e.id === '4120')!.body).toContain('and Elders.');
    const luke = parseRef('LUK 13:10-17')!;
    const index = docs.get(dictionaryBookFor(made.dict, luke, null, null)!) as DictionaryBookDoc;
    const ids = entriesOnPassage(index, luke, null, null);
    expect(ids.sort()).toEqual(['3263', '4120']);
    expect(partsOf(made.dict, ids)).toEqual([made.dict.parts[0]!.doc]);
    expect(findWords(made.dict, 'syn').map((w) => w.id)).toEqual(['4120']);
  });

  it('splits articles into parts of about the size asked, an article bigger than that alone', () => {
    const e = (id: string, n: number) => ({ id, headword: id, body: 'x'.repeat(n) });
    expect(inParts([e('a', 40), e('b', 40), e('c', 300), e('d', 10)], 200).map((p) => p.map((x) => x.id))).toEqual([['a', 'b'], ['c'], ['d']]);
  });
});

describe('Aquifer dictionaries: the import', () => {
  it('builds a language a dictionary a step and finishes with each as an item', async () => {
    const files: Record<string, unknown> = {
      'BibleAquifer/AquiferOpenBibleDictionary/main/eng/metadata.json': { scripture_burrito: { ingredients: { 'json/001.content.json': {}, 'json/019.content.json': {} } } },
      'BibleAquifer/AquiferOpenBibleDictionary/main/eng/json/001.content.json': [synagogue],
      'BibleAquifer/AquiferOpenBibleDictionary/main/eng/json/019.content.json': [sabbath],
      'BibleAquifer/DictionaryBibleThemes/main/eng/metadata.json': { scripture_burrito: { ingredients: { 'json/1000.content.json': {} } } },
      'BibleAquifer/DictionaryBibleThemes/main/eng/json/1000.content.json': [theme]
    };
    const edition = (code: string, language: string, count: number) => ({ resource_code: code, language, release_tag: 'v2026-11-30', article_count: count });
    const catalog = { editions: [edition('AquiferOpenBibleDictionary', 'eng', 2), edition('DictionaryBibleThemes', 'eng', 1), edition('AquiferOpenStudyNotes', 'eng', 9)] };
    const fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === AQUIFER_CATALOG) return new Response(JSON.stringify(catalog));
      const body = files[url.replace('https://raw.githubusercontent.com/', '')];
      return body ? new Response(JSON.stringify(body)) : new Response('404', { status: 404 });
    }) as typeof globalThis.fetch;
    const calls: { fn: string; args: Record<string, unknown> }[] = [];
    const bodies = new Map<string, string>();
    const sb = {
      from: languoidTable().from,
      rpc: async (fn: string, args: Record<string, unknown>) => {
        calls.push({ fn, args });
        if (fn === 'library_docs_for_publisher') return { data: [{ hash: sha(canonicalJson(V11N)), body: canonicalJson(V11N), is_current: true }], error: null };
        if (fn === 'import_run_put_documents') return { data: (args['p_bodies'] as string[]).map((b) => { bodies.set(sha(b), b); return sha(b); }), error: null };
        return { data: true, error: null };
      }
    } as unknown as SupabaseClient;
    let r: OpenRun | null = { id: 'run-1', orgId: 'langquest', importer: 'aquifer-dict', source: 'BibleAquifer', options: { languages: ['eng', 'xyz'] }, cursor: {}, done: 0, total: null };
    const steps: OpenRun[] = [];
    while (r) { r = await importStep(sb, { fetch }, r); if (r) steps.push(r); }
    expect(Object.keys(steps[0]!.cursor.at!.lists!)).toEqual(['aobd']);
    expect(steps[1]!.cursor.items!.map((i) => [i.itemId, i.count])).toEqual([['aobd.eng', 2], ['dbt.eng', 1]]);
    expect(steps.at(-1)!.cursor.missing).toEqual(['xyz']);
    expect(calls.find((c) => c.fn === 'import_run_put_part')!.args['p_ids']).toEqual(['AquiferOpenBibleDictionary@v2026-11-30#2', 'DictionaryBibleThemes@v2026-11-30#1']);
    const manifest = calls.filter((c) => c.fn === 'import_run_finish').at(-1)!.args['p_manifest'] as ImportedItem[];
    const dict = JSON.parse(bodies.get(manifest[0]!.docHash)!) as DictionaryDoc;
    expect(dict.format).toBe('dictionary@1');
    // What a phone downloads for the whole dictionary: its parts, its indexes and itself (give or take its languoid, added after).
    const named = [...dict.parts.map((x) => x.doc), ...dict.books.map((x) => x.doc)].map((h) => Buffer.byteLength(bodies.get(h)!));
    const own = Buffer.byteLength(canonicalJson(dict));
    expect(dict.bytes).toBeGreaterThanOrEqual(named.reduce((a, b) => a + b, 0) + own - 100);
    expect(dict.bytes).toBeLessThanOrEqual(named.reduce((a, b) => a + b, 0) + own + 100);
    // Linked to English in the world's language list (decision 2026-12-07-imported-material-links-to-its-languoid).
    expect(dict.languoid).toEqual({ id: LANGUOIDS.find((l) => l.code === 'eng')!.id, code: 'eng' });
    expect(dict.books.map((b) => b.book)).toEqual(['LUK', 'MAT']);
    // Every document the dictionary names went to the server first.
    for (const h of dict.deps) if (h !== dict.versification) expect(bodies.has(h)).toBe(true);
  });
});

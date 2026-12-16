import { canonicalJson, dictionaryBookFor, entriesOnPassage, findWords, parseRef, partsOf, validateDoc, type DictionaryBookDoc, type DictionaryDoc, type DictionaryPartDoc } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { alignedRows, BIBLICA_KEY_TERMS_LEAST, biblicaKeyTerms, dictEntry, dictionaryDocs, inParts, lexiconEntry, lexiconVerses, shortId, videoCopiesOf, videoEntry, videoSource } from '../../../server/aquiferDict';
import type { AquiferArticle } from '../../../server/fiaAquifer';
import { VIDEOS_PER_STEP } from '../../../server/aquiferDictImport';
import { AQUIFER_CATALOG, jsonArrayItems } from '../../../server/aquiferSource';
import { importStep, type ImportedItem, type KeptStream, type OpenRun } from '../../../server/publisherImport';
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

// Biblica's key terms, as Aquifer writes them: a title and a paragraph, no verses.
const keyTerm = (n: number, title: string, text: string): AquiferArticle => ({ ...article(String(132000 + n), title, `<p>${text}</p>`), reference_id: 108000 + n });
const keyTerms = (count: number) => Array.from({ length: count }, (_, n) => keyTerm(n, n === 0 ? '40 days' : `Word ${String(n).padStart(3, '0')}`,
  n === 0 ? 'A way that writers of the Bible described when something spiritually important happened. It may or may not have lasted 40 days.' : `Meaning ${n}.`));

describe('Biblica Key Terms', () => {
  it('makes a key-word list of a language\'s terms: first sentence the short meaning, Biblica\'s ids, its credit', () => {
    const made = biblicaKeyTerms('eng', 'a'.repeat(64), keyTerms(BIBLICA_KEY_TERMS_LEAST))!;
    expect(made.itemId).toBe('bkt.eng');
    expect(made.name).toBe('Biblica Key Terms (English)');
    expect(validateDoc(made.doc)).toBeNull();
    expect(made.doc).toMatchObject({ kind: 'key_terms', pattern: 'Biblica', language: 'eng' });
    expect(made.doc.source).toContain('© 2023 Biblica, Inc., CC BY-SA 4.0');
    const forty = made.doc.terms!.find((t) => t.term === '40 days')!;
    expect(forty).toEqual({ id: '108000', term: '40 days', gloss: 'A way that writers of the Bible described when something spiritually important happened.',
      body: 'A way that writers of the Bible described when something spiritually important happened. It may or may not have lasted 40 days.' });
  });

  it('offers no list for a language Aquifer has only begun', () => {
    expect(biblicaKeyTerms('tpi', 'a'.repeat(64), keyTerms(2))).toBeNull();
  });

  it('comes in with the dictionaries, a step of its own', async () => {
    const files: Record<string, unknown> = {
      'BibleAquifer/AquiferOpenBibleDictionary/main/fra/metadata.json': { scripture_burrito: { ingredients: { 'json/001.content.json': {} } } },
      'BibleAquifer/AquiferOpenBibleDictionary/main/fra/json/001.content.json': [synagogue],
      'BibleAquifer/BiblicaStudyNotesKeyTerms/main/fra/metadata.json': { scripture_burrito: { ingredients: { 'json/001.content.json': {} } } },
      'BibleAquifer/BiblicaStudyNotesKeyTerms/main/fra/json/001.content.json': keyTerms(60)
    };
    const edition = (code: string, count: number) => ({ resource_code: code, language: 'fra', release_tag: 'v2026-11-02', article_count: count });
    const catalog = { editions: [edition('AquiferOpenBibleDictionary', 1), edition('BiblicaStudyNotesKeyTerms', 60)] };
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
    let r: OpenRun | null = { id: 'run-k', orgId: 'langquest', importer: 'aquifer-dict', source: 'BibleAquifer', options: { languages: ['fra'] }, cursor: {}, done: 0, total: null };
    const steps: OpenRun[] = [];
    while (r) { r = await importStep(sb, { fetch }, r); if (r) steps.push(r); }
    expect(Object.keys(steps[0]!.cursor.at!.lists!)).toEqual(['aobd']);
    expect(steps[1]!.cursor.items!.map((i) => [i.itemId, i.count])).toEqual([['aobd.fra', 1], ['bkt.fra', 60]]);
    expect(calls.find((c) => c.fn === 'import_run_put_part')!.args['p_ids']).toEqual(['AquiferOpenBibleDictionary@v2026-11-02#1', 'BiblicaStudyNotesKeyTerms@v2026-11-02#60']);
    const manifest = calls.filter((c) => c.fn === 'import_run_finish').at(-1)!.args['p_manifest'] as ImportedItem[];
    const list = JSON.parse(bodies.get(manifest.find((i) => i.itemId === 'bkt.fra')!.docHash)!) as { format: string; kind: string; languoid?: unknown };
    expect(list).toMatchObject({ format: 'material@1', kind: 'key_terms' });
    expect(list.languoid).toEqual({ id: LANGUOIDS.find((l) => l.code === 'fra')?.id, code: 'fra' });
  });
});

// A UBS lexicon's article, as Aquifer writes it (style block, heading, Strong's, meanings, footnote), and its alignments.
const xaino = article('003480000000000', 'ξαίνω',
  '<style>h1{}</style><h1 id="003480000000000" class="lex-lemma">ξαίνω</h1><p class="lex-entry-meta"><span class="lex-lemma-meta">ξαίνω</span> (<span class="lex-strong">G3581</span>)</p>'
  + '<div class="lex-base-form"><p class="lex-base-form-head">verb</p><div class="lex-meaning"><p class="lex-sense"><span class="lex-glosses"><span class="lex-gloss">to comb wool</span></span> <span class="lex-def">to comb wool as a first step<sup class="fn-ref" title="x">1</sup></span></p></div></div><p class="lex-footnotes"><span class="fn"><sup>1</sup> A note.</span></p>');
const kai = article('002290000000000', 'καί', '<h1 class="lex-lemma">καί</h1><p class="lex-sense"><span class="lex-gloss">and</span> joins words</p>');
const alignment = (records: [string, string[]][]) => ({ format: 'alignment', groups: [{ records: records.map(([w, ids]) => ({ references: [[w], ids] })) }] });
// Matthew 6:28: καί is its 1st and 9th word, ξαίνω its 7th; 6:29 has καί alone.
const matthew = alignment([['40006028009|καί', ['002290000000000']], ['40006028007|ξαίνουσιν', ['003480000000000']], ['40006028001|καί', ['002290000000000']], ['40006029002|καί', ['002290000000000']]]);

describe('Aquifer lexicons', () => {
  it('makes a lexicon\'s ids short and keeps others as they are', () => {
    expect(shortId('003480000000000')).toBe('3480');
    expect(shortId('000010000000000')).toBe('10');
    expect(shortId('ASL00006')).toBe('6');
    expect(shortId('BDB02375')).toBe('2375');
    expect(shortId('4120')).toBe('4120');
  });

  it('keeps an article\'s original word, Strong\'s number and first meaning, without the headword twice', () => {
    expect(lexiconEntry(xaino)).toEqual({
      id: '3480', headword: 'ξαίνω', strong: 'G3581', gloss: 'to comb wool',
      body: expect.stringMatching(/^ξαίνω \(G3581\)\n\nverb\n\n\*\*to comb wool\*\* to comb wool as a first step \[1\]/)
    });
    // Abbott-Smith's meaning is in italics.
    expect(lexiconEntry(article('ASL00010', 'ἀγαθοποιέω', '<p><b>ἀγαθοποιέω</b>, <i class="as-gloss">to do good</i>: Mk 3:4.</p>'))!.gloss).toBe('to do good');
  });

  it('finds each verse\'s words from the alignments, in the order of the words, and counts the verses of each', async () => {
    expect(alignedRows(matthew)).toEqual(new Map([['MAT', [{ ref: '6:28', ids: ['2290', '3480'] }, { ref: '6:29', ids: ['2290'] }]]]));
    const kept: DictionaryBookDoc[] = [];
    const verses = await lexiconVerses((async function* () { yield matthew; yield alignment([['42013007005|ἀμπελουργόν', ['003480000000000']]]); })(), async (d) => { kept.push(d); return sha(canonicalJson(d)); });
    expect(verses.books.map((b) => [b.book, b.entries])).toEqual([['LUK', 1], ['MAT', 2]]);
    expect(verses.counts).toEqual(new Map([['2290', 2], ['3480', 2]]));
    expect(verses.bytes).toBe(kept.reduce((n, d) => n + Buffer.byteLength(canonicalJson(d)), 0));
    for (const d of kept) expect(validateDoc(d)).toBeNull();
  });

  it('builds a lexicon whose words carry their meaning and count, so a passage shows its rarest words first', async () => {
    const docs = new Map<string, DictionaryPartDoc | DictionaryBookDoc>();
    const keep = async (d: DictionaryPartDoc | DictionaryBookDoc) => { const h = sha(canonicalJson(d)); docs.set(h, structuredClone(d)); return h; };
    const verses = await lexiconVerses((async function* () { yield matthew; })(), keep);
    const made = (await dictionaryDocs('ubsGreek', 'eng', 'a'.repeat(64), [kai, xaino].map((a) => lexiconEntry(a)!), keep, verses))!;
    expect(made.itemId).toBe('ubsdgnt.eng');
    expect(made.dict.kind).toBe('lexicon');
    expect(validateDoc(made.dict)).toBeNull();
    expect(made.dict.words).toEqual([
      { id: '2290', w: 'καί', p: 0, g: 'and', n: 2 },
      { id: '3480', w: 'ξαίνω', p: 0, s: 'G3581', g: 'to comb wool', n: 1 }
    ]);
    expect(made.dict.books).toEqual(verses.books);
    // Found by the meaning as a whole word, not inside another.
    expect(findWords(made.dict, 'wool').map((w) => w.id)).toEqual(['3480']);
    expect(findWords(made.dict, 'an').map((w) => w.id)).toEqual([]);
  });

  it('reads a JSON list an item at a time, however the bytes arrive', async () => {
    const list = [{ a: 'x,]}"\\y', b: [1, { c: 'ἀγάπη' }] }, { d: 2 }, 3, 'z', null];
    for (const size of [1, 3, 7, 4096]) {
      const bytes = new TextEncoder().encode(` ${JSON.stringify(list, null, 1)}\n`);
      const body = new ReadableStream<Uint8Array>({ start(c) { for (let i = 0; i < bytes.length; i += size) c.enqueue(bytes.slice(i, i + size)); c.close(); } });
      const items: unknown[] = [];
      for await (const x of jsonArrayItems({ fetch: (async () => new Response(body)) as typeof globalThis.fetch }, 'u')) items.push(x);
      expect(items).toEqual(list);
    }
    const none: unknown[] = [];
    for await (const x of jsonArrayItems({ fetch: (async () => new Response('', { status: 404 })) as typeof globalThis.fetch }, 'u')) none.push(x);
    expect(none).toEqual([]);
  });
});

describe('Aquifer lexicons: the import', () => {
  it('builds a lexicon from its articles and its alignments, numbered as the original text is', async () => {
    const base = 'BibleAquifer/UBSGreekNTDictionary/main/zhs';
    const files: Record<string, unknown> = {
      [`${base}/metadata.json`]: { scripture_burrito: { ingredients: { 'json/001.content.json': {}, 'alignments/json/40.alignment.json': {}, 'alignments/json/42.alignment.json': {} } } },
      [`${base}/json/001.content.json`]: [kai, xaino],
      [`${base}/alignments/json/40.alignment.json`]: matthew,
      [`${base}/alignments/json/42.alignment.json`]: alignment([['42013007005|x', ['003480000000000']]])
    };
    const catalog = { editions: [{ resource_code: 'UBSGreekNTDictionary', language: 'zhs', release_tag: 'v2026-11-20', article_count: 2 }] };
    const fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === AQUIFER_CATALOG) return new Response(JSON.stringify(catalog));
      const body = files[url.replace('https://raw.githubusercontent.com/', '')];
      return body ? new Response(JSON.stringify(body)) : new Response('404', { status: 404 });
    }) as typeof globalThis.fetch;
    const asked: string[] = [];
    const bodies = new Map<string, string>();
    const ORG = { ...V11N, code: 'org', name: 'Original' };
    const sb = {
      from: languoidTable().from,
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === 'library_docs_for_publisher') { asked.push(String(args['p_item'])); return { data: [{ hash: sha(canonicalJson(ORG)), body: canonicalJson(ORG), is_current: true }], error: null }; }
        if (fn === 'import_run_put_documents') return { data: (args['p_bodies'] as string[]).map((b) => { bodies.set(sha(b), b); return sha(b); }), error: null };
        return { data: true, error: null };
      }
    } as unknown as SupabaseClient;
    let r: OpenRun | null = { id: 'run-2', orgId: 'langquest', importer: 'aquifer-dict', source: 'BibleAquifer', options: { languages: ['zhs'] }, cursor: {}, done: 0, total: null };
    const steps: OpenRun[] = [];
    while (r) { r = await importStep(sb, { fetch }, r); if (r) steps.push(r); }
    expect(asked).toContain('langquest.versification.org');
    expect(steps.at(-1)!.cursor.items!.map((i) => [i.itemId, i.count])).toEqual([['ubsdgnt.zhs', 2]]);
    const item = steps.at(-1)!.cursor.items![0]!;
    const dict = JSON.parse(bodies.get(item.docHash)!) as DictionaryDoc;
    expect(dict.kind).toBe('lexicon');
    expect(dict.versification).toBe(sha(canonicalJson(ORG)));
    expect(dict.books.map((b) => b.book)).toEqual(['LUK', 'MAT']);
    expect(dict.words.map((w) => [w.w, w.n])).toEqual([['καί', 2], ['ξαίνω', 2]]);
    expect(dict.title).toBe('UBS Dictionary of the Greek New Testament (Chinese (Simplified))');
  });
});

// A video dictionary's article, as Aquifer writes it: the film's address, its picture in the folder, how long it is.
const goat = article('a183', 'Adult and Kid Goat',
  "<h3>Video Content</h3>\n<p><a href='https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4'><img src='thumbnails/a183_720p_thumbnail.jpg' /></a> (67 seconds)</p><p align='center'><a href='https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4'>link</a></p>",
  [['42013010', '42013017']]);
const wilderness = article('282080', 'Wilderness',
  "<p><a href='https://cdn.aquifer.bible/aquifer-content/resources/VideoBibleDictionary/ENG/Wilderness.mp4'><img src='https://cdn.aquifer.bible/aquifer-content/resources/VideoBibleDictionary/Thumbnails/Wilderness.jpg' /></a> (56 seconds)</p>");
const GOAT = 'https://s3.amazonaws.com/cbbt-er.public/media/videos/a183/720p.mp4';

describe('Aquifer video dictionary', () => {
  it('finds an article\'s film, its length and its picture, made a whole address when it is the folder\'s own', () => {
    expect(videoSource(goat, 'https://raw.githubusercontent.com/BibleAquifer/VideoBibleDictionary/main/eng/json'))
      .toEqual({ url: GOAT, seconds: 67, still: 'https://raw.githubusercontent.com/BibleAquifer/VideoBibleDictionary/main/eng/json/thumbnails/a183_720p_thumbnail.jpg' });
    expect(videoSource(wilderness)).toEqual({ url: 'https://cdn.aquifer.bible/aquifer-content/resources/VideoBibleDictionary/ENG/Wilderness.mp4', seconds: 56,
      still: 'https://cdn.aquifer.bible/aquifer-content/resources/VideoBibleDictionary/Thumbnails/Wilderness.jpg' });
    expect(videoSource(article('1', 'Nothing', '<p>No film.</p>'))).toBeNull();
  });

  it('keeps a film by its address, and by LangQuest\'s copy and still picture once there is one', () => {
    const plain = videoEntry(goat, 'https://example.org/eng/json')!;
    expect(plain).toEqual({ id: 'a183', headword: 'Adult and Kid Goat', body: '', refs: ['LUK 13:10-17'],
      video: { url: GOAT, format: 'mp4', seconds: 67, poster: 'https://example.org/eng/json/thumbnails/a183_720p_thumbnail.jpg' } });
    const copy = { mp4: { hash: 'a'.repeat(64), bytes: 3_720_604 }, jpg: { hash: 'b'.repeat(64), bytes: 21_000 }, seconds: 67.5 };
    expect(videoEntry(goat, 'https://example.org/eng/json', copy)!.video).toEqual({ url: GOAT, format: 'mp4', seconds: 67, lowHash: 'a'.repeat(64), lowBytes: 3_720_604, poster: 'b'.repeat(64) });
    const part = { format: 'dictionaryPart@1', entries: [videoEntry(goat, 'https://example.org/eng/json', copy)!], deps: [] };
    expect(validateDoc(part)).toBeNull();
  });

  it('reads the copies list, leaving out an entry that is not whole', () => {
    expect(videoCopiesOf({ format: 'other' })).toBeNull();
    expect(videoCopiesOf({ format: 'videoCopies@1', videos: { [GOAT]: { mp4: { hash: 'a'.repeat(64), bytes: 9 } }, 'http://x/a.mp4': { mp4: { hash: 'a'.repeat(64), bytes: 9 } }, [`${GOAT}?`]: { mp4: { hash: 'nope', bytes: 9 } } } }))
      .toEqual({ format: 'videoCopies@1', videos: { [GOAT]: { mp4: { hash: 'a'.repeat(64), bytes: 9 } } } });
  });
});

describe('Aquifer video dictionary: the import', () => {
  it('copies each film\'s copy into the file store once, over as many steps as it takes, then builds the dictionary', async () => {
    const films = Array.from({ length: VIDEOS_PER_STEP + 2 }, (_, i) => article(`a${i}`, `Film ${i}`,
      `<p><a href='https://s3.example/videos/a${i}/720p.mp4'><img src='thumbnails/a${i}.jpg' /></a> (${30 + i} seconds)</p>`, [['42013010', '42013017']]));
    const copies = { format: 'videoCopies@1', videos: Object.fromEntries(films.map((_, i) => [`https://s3.example/videos/a${i}/720p.mp4`,
      { mp4: { hash: sha(`mp4 ${i}`), bytes: 1000 + i }, jpg: { hash: sha(`jpg ${i}`), bytes: 10 } }])) };
    const files: Record<string, unknown> = {
      'BibleAquifer/VideoBibleDictionary/main/eng/metadata.json': { scripture_burrito: { ingredients: { 'json/001.content.json': {} } } },
      'BibleAquifer/VideoBibleDictionary/main/eng/json/001.content.json': films
    };
    const catalog = { editions: [{ resource_code: 'VideoBibleDictionary', language: 'eng', release_tag: 'v2026-11-19', article_count: films.length }] };
    const fetched: string[] = [];
    const fetch = (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === AQUIFER_CATALOG) return new Response(JSON.stringify(catalog));
      if (url === 'https://copies.example/manifest.json') return new Response(JSON.stringify(copies));
      if (url.startsWith('https://copies.example/')) { fetched.push(url.slice('https://copies.example/'.length)); return new Response('bytes'); }
      const body = files[url.replace('https://raw.githubusercontent.com/', '')];
      return body ? new Response(JSON.stringify(body)) : new Response('404', { status: 404 });
    }) as typeof globalThis.fetch;
    const kept = new Set<string>();
    const deps = {
      fetch, videoCopies: 'https://copies.example',
      hasFile: async (orgId: string, hash: string, format: string) => kept.has(`${orgId}/${hash}.${format}`),
      keepFile: async (orgId: string, hash: string, bytes: Uint8Array | KeptStream, format: string) => {
        expect(bytes instanceof Uint8Array ? bytes.length : bytes.length).toBeGreaterThan(0);
        if (!(bytes instanceof Uint8Array)) await bytes.body.cancel();
        kept.add(`${orgId}/${hash}.${format}`);
      }
    };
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
    let r: OpenRun | null = { id: 'run-v', orgId: 'langquest', importer: 'aquifer-dict', source: 'BibleAquifer', options: { languages: ['eng'] }, cursor: {}, done: 0, total: null };
    const steps: OpenRun[] = [];
    while (r) { r = await importStep(sb, deps, r); if (r) steps.push(r); }
    // A step copies VIDEOS_PER_STEP films and their pictures; the next the rest, then builds.
    expect(fetched).toHaveLength(films.length * 2);
    expect(new Set(fetched).size).toBe(films.length * 2);
    expect(kept.has(`langquest/${sha('mp4 0')}.mp4`)).toBe(true);
    expect(steps[0]!.cursor.at?.part).toBe('eng');
    const manifest = calls.filter((c) => c.fn === 'import_run_finish').at(-1)!.args['p_manifest'] as ImportedItem[];
    expect(manifest.map((i) => [i.itemId, i.count])).toEqual([['vbd.eng', films.length]]);
    const dict = JSON.parse(bodies.get(manifest[0]!.docHash)!) as DictionaryDoc;
    expect(dict.kind).toBe('videos');
    const part = JSON.parse(bodies.get(dict.parts[0]!.doc)!) as DictionaryPartDoc;
    expect(part.entries.find((e) => e.id === 'a0')!.video).toEqual({ url: 'https://s3.example/videos/a0/720p.mp4', format: 'mp4', seconds: 30, lowHash: sha('mp4 0'), lowBytes: 1000, poster: sha('jpg 0') });
    // A second language's import finds the films kept already and copies none.
    fetched.length = 0;
    r = { id: 'run-w', orgId: 'langquest', importer: 'aquifer-dict', source: 'BibleAquifer', options: { languages: ['eng'] }, cursor: {}, done: 0, total: null };
    while (r) r = await importStep(sb, deps, r);
    expect(fetched).toEqual([]);
  });
});

import { createHash } from 'node:crypto';
import {
  canonicalJson, FIA_PERICOPES, foldOrg, libraryItemView, referencedDocs, templateUnits, validateEvent,
  type CollectionDoc, type FlowDoc, type LabelsDoc, type MaterialDoc, type StudyDoc, type StudyDoc2, type TemplateDoc, type VersificationDoc
} from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { buildLibrary, fiaInputsMissing, keepFromVersions, onlyItems, publishedDoc, publishedGuidesToKeep, seedEvents, SEED_ORG } from './library-seed';

const build = buildLibrary();
const doc = (hash: string) => build.documents.find((d) => d.hash === hash)!.body;
const item = (itemId: string) => build.items.find((i) => i.itemId === itemId)!;

// Building the whole library twice is CPU-bound: a few seconds alone, past the default 5 s on a busy
// machine (the pre-push run timed out so, 2026-10-14).
describe('LangQuest library seed', { timeout: 60_000 }, () => {
  it('names every document by the SHA-256 of its canonical text, and every one validates', () => {
    for (const d of build.documents) {
      expect(createHash('sha256').update(canonicalJson(d.body)).digest('hex')).toBe(d.hash);
    }
    // buildLibrary validates as it goes; a failure would have thrown above.
    expect(build.documents.length).toBeGreaterThan(30);
  });

  it('lists exactly the documents each one refers to, each before the documents that need it', () => {
    const seen = new Set<string>();
    for (const d of build.documents) {
      if (d.body.format !== 'versification@1') expect([...d.body.deps].sort()).toEqual(referencedDocs(d.body));
      for (const dep of 'deps' in d.body ? d.body.deps : []) expect(seen.has(dep)).toBe(true);
      seen.add(d.hash);
    }
    expect(build.items.every((i) => seen.has(i.docHash))).toBe(true);
  });

  it('builds the same hashes twice', () => {
    const again = buildLibrary();
    expect(again.documents.map((d) => d.hash)).toEqual(build.documents.map((d) => d.hash));
    expect(again.items).toEqual(build.items);
  });

  it('has the starters, under ids units and steps can be built from', () => {
    expect(build.items.map((i) => i.itemId)).toEqual(expect.arrayContaining([
      'langquest.versification.eng', 'langquest.versification.org', 'langquest.versification.lxx',
      'langquest.versification.vul', 'langquest.versification.rso', 'langquest.versification.rsc',
      'langquest.template.bible-chapters-eng', 'langquest.template.bible-chapters-rsc', 'langquest.template.bible-books-eng',
      'langquest.template.nt-chapters-eng', 'langquest.template.fia-passages-eng',
      'langquest.flow.standard_bible', 'langquest.flow.spoken_oral', 'langquest.flow.collect_only',
      'langquest.fia.eng', 'langquest.fia.fra'
    ]));
    // LangQuest's checks come with no questions (LAN-85).
    expect(build.items.some((i) => i.itemId.startsWith('langquest.questions.'))).toBe(false);
    expect(new Set(build.items.map((i) => i.itemId)).size).toBe(build.items.length);
    expect(build.items.every((i) => /^langquest\.[a-z0-9._-]+$/.test(i.itemId))).toBe(true);
  });

  it('names its templates, numberings, flows and book names in each of the app\'s other languages (decision 195)', () => {
    const sets = build.items.filter((i) => i.kind === 'labels');
    expect(sets.map((i) => i.itemId)).toEqual(['spa', 'por', 'fra', 'arb', 'swa', 'hau', 'amh', 'hin', 'ben', 'npi', 'ind', 'cmn', 'tha', 'mya', 'tgl'].map((c) => `langquest.labels.${c}`));
    const hindi = new Map((doc(item('langquest.labels.hin').docHash) as LabelsDoc).items.map((i) => [i.itemId, i]));
    expect(hindi.get('langquest.bible.chapters')?.name).toBe('अध्याय के अनुसार');
    expect(hindi.get('langquest.bible.chapters.org-66')?.name).toBe('अध्याय के अनुसार');
    expect(hindi.get('langquest.numbering.eng-66')?.name).toBe('अधिकतर अंग्रेज़ी बाइबलों जैसी · 66 पुस्तकें');
    expect(hindi.get('langquest.flow.quick_check')).toEqual({ itemId: 'langquest.flow.quick_check', name: 'त्वरित जाँच', description: 'एक साथी सुनता है, फिर समन्वयक अंतिम मंज़ूरी देता है।' });
    expect(hindi.get('langquest.names.npi')?.name).toBe('बाइबल की पुस्तकों के नाम (नेपाली)');
    // Reference material keeps its own name: the app names it in the language showing.
    expect(hindi.has('langquest.fia.hin')).toBe(false);
    for (const set of sets) {
      const d = doc(set.docHash) as LabelsDoc;
      const ids = new Set(d.items.map((i) => i.itemId));
      expect(build.items.filter((i) => ['template', 'versification', 'flow', 'names'].includes(i.kind) && !ids.has(i.itemId)).map((i) => i.itemId)).toEqual([]);
      expect(d.items.every((i) => build.items.some((b) => b.itemId === i.itemId))).toBe(true);
    }
  });

  it('converts versification counts to numbers', () => {
    const eng = doc(item('langquest.versification.eng').docHash) as VersificationDoc;
    expect(eng.maxVerses['GEN']!.slice(0, 3)).toEqual([31, 25, 24]);
    expect(eng.name).toBe('English');
  });

  it('turns the FIA passages template into FIA\'s passages, in its order', () => {
    const t = doc(item('langquest.template.fia-passages-eng').docHash) as TemplateDoc;
    const eng = doc(t.bible!.versification) as VersificationDoc;
    expect(eng.code).toBe('eng');
    const units = templateUnits(t, 'langquest.template.fia-passages-eng', eng);
    const p = (node: string) => `langquest.template.fia-passages-eng/${node}`;
    expect(units.slice(0, 4)).toEqual([
      { unitId: p('GEN'), parentUnitId: null, kind: 'book', label: 'Genesis', order: 'b0000' },
      { unitId: p('GEN.1.1-2.3'), parentUnitId: p('GEN'), kind: 'passage', label: 'Genesis 1:1–2:3', order: 'b0000p00000' },
      { unitId: p('GEN.2.4-25'), parentUnitId: p('GEN'), kind: 'passage', label: 'Genesis 2:4–25', order: 'b0000p00001' },
      { unitId: p('GEN.3.1-24'), parentUnitId: p('GEN'), kind: 'passage', label: 'Genesis 3:1–24', order: 'b0000p00002' }
    ]);
    const passages = units.filter((u) => u.kind === 'passage');
    expect(passages).toHaveLength(FIA_PERICOPES.length);
    expect(new Set(units.map((u) => u.unitId)).size).toBe(units.length);
  });

  it('divides the Bible into chapters by each versification', () => {
    const t = doc(item('langquest.template.bible-chapters-eng').docHash) as TemplateDoc;
    const units = templateUnits(t, 'x', doc(t.bible!.versification) as VersificationDoc);
    expect(units.filter((u) => u.parentUnitId === 'x/GEN')).toHaveLength(50);
    expect(units.find((u) => u.unitId === 'x/TOB')?.label).toBe('Tobit');
    expect(new Set(units.map((u) => u.order)).size).toBe(units.length);
    const nt = doc(item('langquest.template.nt-chapters-eng').docHash) as TemplateDoc;
    expect(nt.bible!.books.map((b) => b.book)).toHaveLength(27);
    const books = doc(item('langquest.template.bible-books-eng').docHash) as TemplateDoc;
    expect(books.bible!.divide).toBe('books');
    expect(books.bible!.books).toHaveLength(66);
  });

  it('carries each flow\'s kinds', () => {
    const f = doc(item('langquest.flow.standard_bible').docHash) as FlowDoc;
    expect(f.kinds.map((k) => k.id)).toEqual(['peer', 'bt', 'community', 'consultant', 'final']);
    expect(f.steps[2]).toEqual({ stepId: 's3', kindIds: ['consultant'], checkpoint: true });
  });

  it('puts peer review before the community check in the Spoken Oral Method', () => {
    const f = doc(item('langquest.flow.spoken_oral').docHash) as FlowDoc;
    expect(f.steps.map((s) => s.kindIds)).toEqual([['peer'], ['community'], ['bt'], ['consultant'], ['local']]);
    expect(f.steps.filter((s) => s.checkpoint).map((s) => s.kindIds)).toEqual([['consultant']]);
  });

  it('publishes only the items asked for, with the documents they need', () => {
    const one = onlyItems(build, ['langquest.flow.spoken_oral']);
    expect(one.items.map((i) => i.itemId)).toEqual(['langquest.flow.spoken_oral']);
    expect(one.documents.map((d) => d.hash)).toEqual([item('langquest.flow.spoken_oral').docHash]);
    // A collection needs its guides, and they need their numbering, each before the documents that need it.
    const fia = onlyItems(build, ['langquest.fia.eng']);
    const seen = new Set<string>();
    for (const d of fia.documents) {
      for (const dep of 'deps' in d.body ? d.body.deps : []) expect(seen.has(dep)).toBe(true);
      seen.add(d.hash);
    }
    expect(seen.has(item('langquest.fia.eng').docHash)).toBe(true);
    expect(fia.documents.length).toBeLessThan(build.documents.length);
    expect(() => onlyItems(build, ['langquest.flow.nope'])).toThrow(/langquest\.flow\.nope/);
  });

  it('collects the FIA guides per language, and keeps the demo\'s own guides apart from FIA\'s', () => {
    const eng = doc(item('langquest.fia.eng').docHash) as CollectionDoc;
    expect(item('langquest.fia.eng').name).toBe('FIA study guides (English)');
    expect(eng.entries.map((e) => e.ref)).toEqual(['GEN 2:4-25']);
    const examples = doc(item('langquest.examples.eng').docHash) as CollectionDoc;
    expect(examples.entries.map((e) => e.ref)).toEqual(['LUK 15:11-32', 'JHN 3:1-21']);
    // A hosted seed leaves them out unless asked for.
    expect(buildLibrary({ examples: false }).items.some((i) => i.itemId === 'langquest.examples.eng')).toBe(false);
    expect(eng.entries.every((e) => doc(e.doc).format === 'study@1')).toBe(true);
    const fra = doc(item('langquest.fia.fra').docHash) as CollectionDoc;
    expect(fra.entries.map((e) => e.ref)).toEqual(['GEN 2:4-25']);
  });

  it("publishes FIA's key words as one list per language, placed on FIA's passages (decision 172)", () => {
    const eng = doc(item('langquest.fia-words.eng').docHash) as MaterialDoc;
    expect(item('langquest.fia-words.eng').name).toBe('FIA key words (English)');
    expect(eng).toMatchObject({ format: 'material@1', kind: 'key_terms', language: 'eng', pattern: 'FIA', versification: item('langquest.versification.eng').docHash });
    expect(eng.terms!.map((w) => w.term)).toEqual(['evil', 'generations', 'heaven', 'Yahweh']);
    // Each word is linked to the FIA passages it comes up in, as FIA's passage list numbers them.
    expect(eng.terms!.every((w) => w.links?.some((l) => 'ref' in l && l.ref === 'GEN 2:4-25'))).toBe(true);
    // Russian has word names but no meanings yet, so there is no Russian list.
    expect(build.items.some((i) => i.itemId === 'langquest.fia-words.rus')).toBe(false);
  });

  it("will not publish FIA's guides or key words to a hosted project from the one-passage sample", () => {
    const both = fiaInputsMissing(build.items, { fiaDirs: [] });
    expect(both).toMatch(/^langquest\.fia\.eng and \d+ more would be built from library\/fia alone .*give --fia-dir/);
    expect(both).toMatch(/langquest\.fia-words\.\w+ (and \d+ more )?would be built from library\/fia\/terms\.sample\.json/);
    expect(both).toContain('--only');
    const words = fiaInputsMissing(build.items, { fiaDirs: ['../fia/output/pericopes-2026-12'] });
    expect(words).not.toContain('--fia-dir');
    expect(words).toContain('--fia-terms');
    expect(fiaInputsMissing(onlyItems(build, ['langquest.fia.eng']).items, { fiaDirs: [] })).toMatch(/^langquest\.fia\.eng would be built/);
    const full = { fiaDirs: ['../fia/output/pericopes-2026-12'], fiaTerms: 'terms.json' };
    expect(fiaInputsMissing(build.items, { ...full, fiaFiles: '../fia/output/files' })).toBeNull();
    // Publishing other items leaves FIA's alone, with nothing to give.
    expect(fiaInputsMissing(onlyItems(build, ['langquest.flow.spoken_oral', 'langquest.versification.eng']).items, { fiaDirs: [] })).toBeNull();
  });

  // FIA deletes a step's recording when it publishes a newer version of it (Luke, 2026-12-02).
  it("will not publish FIA's guides or key words to a hosted project without LangQuest's copies of their files", () => {
    const full = { fiaDirs: ['../fia/output/pericopes-2026-12'], fiaTerms: 'terms.json' };
    expect(fiaInputsMissing(build.items, full)).toMatch(/^langquest\.fia\.eng and \d+ more would name FIA's addresses alone.*give --fia-files/);
    expect(fiaInputsMissing(build.items, full)).not.toContain('one passage');
    expect(fiaInputsMissing(onlyItems(build, ['langquest.fia-words.eng']).items, full)).toMatch(/^langquest\.fia-words\.eng would name FIA's addresses alone/);
  });

  it("names each file of FIA's guides and key words by hash when LangQuest keeps it", () => {
    const hashed = (url: string) => ({ hash: createHash('sha256').update(url).digest('hex'), format: url.endsWith('.mp3') ? 'mp3' : 'jpg' });
    const kept = buildLibrary({ fiaFiles: hashed });
    const keptDoc = (hash: string) => kept.documents.find((d) => d.hash === hash)!.body;
    const guides = keptDoc(kept.items.find((i) => i.itemId === 'langquest.fia.eng')!.docHash) as CollectionDoc;
    const guide = keptDoc(guides.entries[0]!.doc) as StudyDoc2;
    expect(guide).toMatchObject({ format: 'study@2', license: 'CC-BY-SA-4.0' });
    expect(guide.steps[0]!.audio).toMatchObject({ url: expect.stringMatching(/vbr6\.mp3$/), ...hashed(guide.steps[0]!.audio!.url!) });
    const words = keptDoc(kept.items.find((i) => i.itemId === 'langquest.fia-words.eng')!.docHash) as MaterialDoc;
    expect(words.terms!.every((w) => !w.audio || w.audio.hash === hashed(w.audio.url!).hash)).toBe(true);
    // The demo's example guides are not FIA's, and stay as they were.
    const examples = keptDoc(kept.items.find((i) => i.itemId === 'langquest.examples.eng')!.docHash) as CollectionDoc;
    expect(examples.entries.every((e) => keptDoc(e.doc).format === 'study@1')).toBe(true);
    // Everything else is the same document.
    const others = (b: typeof build) => b.items.filter((i) => !/^langquest\.(fia|fia-words)\./.test(i.itemId)).map((i) => i.docHash);
    expect(others(kept)).toEqual(others(build));
  });

  it("keeps a published guide whose verses FIA's material no longer covers, with LangQuest's copies of its files", () => {
    // FIA's API errors on Numbers 5:5-10, 5:11-31 and 20:1-13 in every language (December 2026): the guides published before stay.
    const hashed = (url: string) => ({ hash: createHash('sha256').update(url).digest('hex'), format: url.endsWith('.mp3') ? 'mp3' : 'jpg' });
    const gen = doc((doc(item('langquest.fia.eng').docHash) as CollectionDoc).entries[0]!.doc) as StudyDoc;
    const numbers: StudyDoc = { ...gen, ref: 'NUM 5:5-10', title: 'Numbers 5:5–10', versification: 'f'.repeat(64), deps: ['f'.repeat(64)] };
    // One FIA's material covers again is left to FIA's own passage.
    const covered: StudyDoc = { ...gen, ref: 'GEN 2:1-25', title: 'Genesis 2:1–25' };
    const kept = buildLibrary({ fiaFiles: hashed, keep: new Map([['eng', [numbers, covered]]]) });
    const keptDoc = (hash: string) => kept.documents.find((d) => d.hash === hash)!.body;
    const guides = keptDoc(kept.items.find((i) => i.itemId === 'langquest.fia.eng')!.docHash) as CollectionDoc;
    expect(guides.entries.map((e) => [e.ref, e.title])).toEqual([['GEN 2:4-25', 'Genesis 2:4–25'], ['NUM 5:5-10', 'Numbers 5:5–10']]);
    const guide = keptDoc(guides.entries[1]!.doc) as StudyDoc2;
    // Numbered in English as the rest, and its files kept by hash beside FIA's address.
    expect(guide).toMatchObject({ format: 'study@2', ref: 'NUM 5:5-10', versification: item('langquest.versification.eng').docHash, license: 'CC-BY-SA-4.0' });
    expect(guide.steps[0]!.audio).toMatchObject({ url: gen.steps[0]!.audio!.url, ...hashed(gen.steps[0]!.audio!.url!) });
    // Other languages keep only their own.
    expect(keptDoc(kept.items.find((i) => i.itemId === 'langquest.fia.fra')!.docHash)).toMatchObject({ entries: [{ ref: 'GEN 2:4-25' }] });
  });

  it('reads the version published now, however many documents it depends on', async () => {
    // The API stops an answer at 1,000 rows (`max_rows`), and English's FIA collection names more guides than that (2026-12-03).
    const current = { hash: 'c'.repeat(64), body: JSON.stringify({ format: 'collection@1', title: 'FIA study guides (English)' }), is_current: true };
    const rows = [...Array.from({ length: 1626 }, (_, i) => ({ hash: String(i).padStart(64, '0'), body: '{}', is_current: false })), current];
    type Row = (typeof rows)[number];
    const answer = (keep: (r: Row) => boolean) => ({
      eq: (column: 'is_current', value: boolean) => answer((r) => keep(r) && r[column] === value),
      then: (done: (a: { data: Row[]; error: null }) => unknown) => done({ data: rows.filter(keep).slice(0, 1000), error: null })
    });
    const db = { rpc: () => answer(() => true) } as unknown as SupabaseClient;
    expect(await publishedDoc(db, 'langquest.fia.eng')).toMatchObject({ format: 'collection@1', title: 'FIA study guides (English)' });
  });

  it('keeps the guides of an earlier version named with --keep-from, once a version without them is published', async () => {
    // English was published on 2026-12-03 by a seed from before keeping, without Numbers 5:5-10: the
    // version published now no longer has the guide, the one before it does.
    const eng = onlyItems(build, ['langquest.fia.eng']);
    const gen = (doc(item('langquest.fia.eng').docHash) as CollectionDoc).entries[0]!;
    const numbers: StudyDoc = { ...(doc(gen.doc) as StudyDoc), ref: 'NUM 5:5-10', title: 'Numbers 5:5–10' };
    const numbersHash = 'b'.repeat(64);
    const collection = (entries: CollectionDoc['entries']): CollectionDoc => ({ ...(doc(item('langquest.fia.eng').docHash) as CollectionDoc), entries });
    const [before, now, french] = ['1', '2', '3'].map((c) => c.repeat(64)) as [string, string, string];
    const bodies = new Map<string, unknown>([
      [before, collection([gen, { ref: 'NUM 5:5-10', title: 'Numbers 5:5–10', doc: numbersHash }])], [now, collection([gen])], [numbersHash, numbers], [gen.doc, doc(gen.doc)]
    ]);
    type Row = Record<string, unknown>;
    const query = (rows: Row[]) => ({
      select: () => query(rows),
      eq: (column: string, value: unknown) => query(rows.filter((r) => r[column] === value)),
      in: (column: string, values: unknown[]) => query(rows.filter((r) => values.includes(r[column]))),
      then: (done: (a: { data: Row[]; error: null }) => unknown) => done({ data: rows, error: null })
    });
    const tables: Record<string, Row[]> = {
      library_documents: [...bodies].map(([hash, body]) => ({ hash, body: JSON.stringify(body) })),
      library_versions: [
        { org_id: SEED_ORG.id, item_id: 'langquest.fia.eng', doc_hash: before }, { org_id: SEED_ORG.id, item_id: 'langquest.fia.eng', doc_hash: now },
        { org_id: SEED_ORG.id, item_id: 'langquest.fia.fra', doc_hash: french }
      ]
    };
    const db = {
      from: (table: string) => query(tables[table] ?? []),
      rpc: (_fn: string, args: { p_item: string }) => query(args.p_item === 'langquest.fia.eng' ? [{ hash: now, body: JSON.stringify(bodies.get(now)), is_current: true }] : [])
    } as unknown as SupabaseClient;

    // The version published now gives nothing to keep.
    expect((await publishedGuidesToKeep(db, eng)).get('eng') ?? []).toEqual([]);
    // The version named does.
    const from = await keepFromVersions(db, [before], eng);
    expect([...from]).toEqual([['langquest.fia.eng', before]]);
    expect((await publishedGuidesToKeep(db, eng, from)).get('eng')).toEqual([numbers]);
    // A hash that is no version of a collection this run builds stops the run.
    await expect(keepFromVersions(db, ['f'.repeat(64)], eng)).rejects.toThrow(/not a published version/);
    await expect(keepFromVersions(db, [french], eng)).rejects.toThrow(/not a published version/);
  });

  it('publishes through valid events whose ids do not depend on when it runs', () => {
    const a = seedEvents(build, 1_700_000_000_000);
    const b = seedEvents(buildLibrary(), 1_800_000_000_000);
    expect(b.map((e) => e.id)).toEqual(a.map((e) => e.id));
    expect(new Set(a.map((e) => e.id)).size).toBe(a.length);
    expect(a.map((e) => validateEvent(e)).filter(Boolean)).toEqual([]);
    expect(a.every((e) => e.orgId === SEED_ORG.id && e.streamId === '_org')).toBe(true);
    expect(a.map((e) => e.hlc)).toEqual([...a.map((e) => e.hlc)].sort());

    const org = foldOrg(a);
    expect(org.org?.value).toEqual({ name: 'LangQuest' });
    for (const it of build.items) {
      expect(libraryItemView(org.library, it.itemId)).toMatchObject({
        kind: it.kind, name: it.name, source: 'own', shared: true, subscribable: true, current: it.docHash
      });
    }
  });
});

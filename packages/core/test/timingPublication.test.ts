import { createHash } from 'node:crypto';
import { canonicalJson, withDeps, type LibraryDoc, type SourceBookDoc, type SourceDoc, type TimingDoc } from '../src/libraryDocs';
import { timingPublication, type TimingResultRow } from '../src/timingPublication';

// Publishing a timing job's results (docs/reference-material.md, "Timing jobs"). The Worker's
// test (apps/web/test/timings.test.ts) drives the publisher end to end; these hold the rules
// themselves in core, where the function lives: what passes, what is listed and why, and that
// a chapter already timed keeps its timing.

const hashOf = async (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
const ENG = 'e'.repeat(64);
const AUDIO = 'a'.repeat(64);

const SOURCE: SourceDoc = withDeps({
  format: 'source@1', name: 'Test Bible', abbreviation: 'TB', language: 'eng', versification: ENG,
  provider: { kind: 'library' }, offline: 'allowed', copyright: {},
  books: [{ book: 'MAT', name: 'Matthew' }, { book: 'MRK', name: 'Mark' }], deps: []
});

function timing(over: Partial<TimingDoc> & Record<string, unknown> = {}): TimingDoc {
  return {
    format: 'timing@1', book: 'MAT', chapter: 1, versification: 'eng', audio: { sha256: AUDIO, durationMs: 60000 }, introEndMs: 1000,
    segments: [{ verseStart: 1, verseEnd: 1, startMs: 1000, endMs: 30000 }, { verseStart: 2, verseEnd: 2, startMs: 30000, endMs: 60000 }],
    source: 'ctc', check: { ok: true }, deps: [], ...over
  } as TimingDoc;
}

const row = (body: unknown, over: Partial<TimingResultRow> = {}): TimingResultRow => ({ book: 'MAT', chapter: 1, ok: true, body, ...over });

async function publish(rows: TimingResultRow[], opts: { source?: SourceDoc; docs?: Record<string, LibraryDoc> } = {}) {
  const source = opts.source ?? SOURCE;
  return timingPublication({
    source, sourceHash: await hashOf(canonicalJson(source)), rows,
    get: (h) => (h ? opts.docs?.[h] ?? null : null),
    versifications: [{ code: 'eng', hash: ENG }]
  }, hashOf);
}

describe('timingPublication', () => {
  it('publishes a passing chapter as its timing, its book\'s next version and the source\'s, in that order', async () => {
    const out = await publish([row(timing())]);
    expect(out.docs.map((d) => d.doc.format)).toEqual(['timing@1', 'sourceBook@1', 'source@1']);
    const [t, book, source] = out.docs;
    expect(t!.doc).toMatchObject({ book: 'MAT', chapter: 1, versification: ENG });
    expect(book!.doc).toMatchObject({ format: 'sourceBook@1', book: 'MAT', chapters: [{ chapter: 1, timing: t!.hash }] });
    expect((source!.doc as SourceDoc).books).toEqual([{ book: 'MAT', name: 'Matthew', doc: book!.hash }, { book: 'MRK', name: 'Mark' }]);
    expect(out.source).toEqual({ doc: source!.doc, hash: source!.hash });
    for (const d of out.docs) expect(d.hash).toBe(await hashOf(d.text));
    expect(out).toMatchObject({ placed: [{ book: 'MAT', chapter: 1 }], failed: [], kept: [], skipped: [] });
  });

  it('publishes nothing new when run again on what it published', async () => {
    const first = await publish([row(timing())]);
    const docs = Object.fromEntries(first.docs.map((d) => [d.hash, d.doc]));
    const again = await publish([row(timing())], { source: first.source!.doc, docs });
    expect(again).toEqual({ docs: [], source: null, placed: [], failed: [], kept: [], skipped: [] });
  });

  it('lists each chapter that does not pass, with why, in book and chapter order, and publishes none of them', async () => {
    const out = await publish([
      // A flag that is not an object is left out, so the first real flag is named and counted from.
      row({ check: { ok: false, flags: ['junk', { verseStart: 7, reason: 'too short' }, { verseStart: 9, reason: 'gap' }, { verseStart: 12, reason: 'gap' }] } }, { ok: false, chapter: 4 }),
      row({ check: { ok: false, flags: [{ reason: 'odd' }] } }, { ok: false, chapter: 3 }),
      row({ check: { ok: false, flags: [{}] } }, { ok: false, chapter: 2 }),
      row({ check: { ok: false, maxDeviation: 812.6 } }, { ok: false, book: 'MRK', chapter: 1 }),
      row(null, { ok: false, book: 'MRK', chapter: 2 }),
      row({ check: { ok: false } }, { ok: false, book: 'MRK', chapter: 4 }),
      row({ format: 'other@1' }, { book: 'MRK', chapter: 3 }),
      row(timing({ book: 'LUK' }), { book: 'LUK' }),
      row(timing({ versification: 'kjv' }), { chapter: 5 }),
      row(timing({ chapter: 7 }), { chapter: 6 }),
      row(timing({ book: 'MRK', chapter: 9 }), { chapter: 9 }),
      row(timing({ chapter: 8, introEndMs: 'soon' as unknown as number }), { chapter: 8 })
    ]);
    expect(out.failed).toEqual([
      { book: 'LUK', chapter: 1, reason: 'This Bible does not have that book' },
      { book: 'MAT', chapter: 2, reason: 'Verse ?: flagged' },
      { book: 'MAT', chapter: 3, reason: 'Verse ?: odd' },
      { book: 'MAT', chapter: 4, reason: 'Verse 7: too short (and 2 more)' },
      { book: 'MAT', chapter: 5, reason: 'Numbered in a versification this organization does not have (kjv)' },
      { book: 'MAT', chapter: 6, reason: 'The result names another chapter' },
      { book: 'MAT', chapter: 8, reason: 'Not a valid timing: introEndMs must be a number' },
      { book: 'MAT', chapter: 9, reason: 'The result names another chapter' },
      { book: 'MRK', chapter: 1, reason: 'Did not pass the check (off by up to 813 ms)' },
      { book: 'MRK', chapter: 2, reason: 'Did not pass the check' },
      { book: 'MRK', chapter: 3, reason: 'Not a timing document' },
      { book: 'MRK', chapter: 4, reason: 'Did not pass the check' }
    ]);
    expect(out).toMatchObject({ docs: [], source: null, placed: [] });
  });

  it('takes a versification named by its hash as it is', async () => {
    const out = await publish([row(timing({ versification: 'f'.repeat(64) }))]);
    expect(out.docs[0]!.doc).toMatchObject({ versification: 'f'.repeat(64) });
  });

  it('skips FCBH\'s timings for audio it has no hash for: the reader asks FCBH live', async () => {
    const out = await publish([row(timing({ audio: { durationMs: 60000 } as TimingDoc['audio'] })), row(timing({ chapter: 2, audio: 'x' as unknown as TimingDoc['audio'] }), { chapter: 2 })]);
    expect(out).toMatchObject({ docs: [], source: null, skipped: [{ book: 'MAT', chapter: 1 }, { book: 'MAT', chapter: 2 }], failed: [] });
  });

  it('drops the null score fia-align writes for FCBH\'s own timings', async () => {
    const segments = [{ verseStart: 1, verseEnd: 1, startMs: 1000, endMs: 30000, score: null }, { verseStart: 2, verseEnd: 2, startMs: 30000, endMs: 60000, score: 0.9 }];
    const out = await publish([row(timing({ segments } as unknown as Partial<TimingDoc>))]);
    expect((out.docs[0]!.doc as TimingDoc).segments).toEqual([
      { verseStart: 1, verseEnd: 1, startMs: 1000, endMs: 30000 },
      { verseStart: 2, verseEnd: 2, startMs: 30000, endMs: 60000, score: 0.9 }
    ]);
  });

  it('adds to a book already loaded, keeping its chapters in order, and fills a chapter that had no timing', async () => {
    const prior: SourceBookDoc = withDeps({
      format: 'sourceBook@1', book: 'MAT', deps: [],
      chapters: [{ chapter: 3, verses: [[1, 1, 'In those days']] }, { chapter: 1, verses: [[1, 1, 'The book']] }]
    });
    const priorHash = await hashOf(canonicalJson(prior));
    const source = withDeps<SourceDoc>({ ...SOURCE, books: [{ book: 'MAT', name: 'Matthew', doc: priorHash }, { book: 'MRK', name: 'Mark' }], deps: [] });
    const out = await publish([row(timing()), row(timing({ chapter: 2 }), { chapter: 2 })], { source, docs: { [priorHash]: prior } });
    const book = out.docs.find((d) => d.doc.format === 'sourceBook@1')!.doc as SourceBookDoc;
    const timings = out.docs.filter((d) => d.doc.format === 'timing@1').map((d) => d.hash);
    expect(book.chapters).toEqual([
      { chapter: 1, verses: [[1, 1, 'The book']], timing: timings[0] },
      { chapter: 2, timing: timings[1] },
      { chapter: 3, verses: [[1, 1, 'In those days']] }
    ]);
    expect(out.placed).toEqual([{ book: 'MAT', chapter: 1 }, { book: 'MAT', chapter: 2 }]);
  });

  it('keeps a chapter\'s timing when it already has another: jobs never undo a correction', async () => {
    const other = 'c'.repeat(64);
    const prior: SourceBookDoc = withDeps({ format: 'sourceBook@1', book: 'MAT', deps: [], chapters: [{ chapter: 1, timing: other }] });
    const priorHash = await hashOf(canonicalJson(prior));
    const source = withDeps<SourceDoc>({ ...SOURCE, books: [{ book: 'MAT', name: 'Matthew', doc: priorHash }], deps: [] });
    const out = await publish([row(timing())], { source, docs: { [priorHash]: prior } });
    expect(out).toEqual({ docs: [], source: null, placed: [], failed: [], kept: [{ book: 'MAT', chapter: 1 }], skipped: [] });
  });

  it('gives a new version only to the books that changed', async () => {
    const prior: SourceBookDoc = withDeps({ format: 'sourceBook@1', book: 'MAT', deps: [], chapters: [{ chapter: 1, timing: 'c'.repeat(64) }] });
    const priorHash = await hashOf(canonicalJson(prior));
    const source = withDeps<SourceDoc>({ ...SOURCE, books: [{ book: 'MAT', name: 'Matthew', doc: priorHash }, { book: 'MRK', name: 'Mark' }], deps: [] });
    const out = await publish([row(timing()), row(timing({ book: 'MRK' }), { book: 'MRK' })], { source, docs: { [priorHash]: prior } });
    expect(out.docs.map((d) => [d.doc.format, (d.doc as { book?: string }).book ?? null])).toEqual([['timing@1', 'MRK'], ['sourceBook@1', 'MRK'], ['source@1', null]]);
    expect(out).toMatchObject({ placed: [{ book: 'MRK', chapter: 1 }], kept: [{ book: 'MAT', chapter: 1 }] });
    expect((out.source!.doc as SourceDoc).books[0]).toEqual({ book: 'MAT', name: 'Matthew', doc: priorHash });
  });

  it('does not change a book whose document this phone has not loaded, which would drop its text', async () => {
    const source = withDeps<SourceDoc>({ ...SOURCE, books: [{ book: 'MAT', name: 'Matthew', doc: 'd'.repeat(64) }], deps: [] });
    const out = await publish([row(timing()), row(timing({ chapter: 2 }), { chapter: 2 })], { source });
    expect(out.failed).toEqual([1, 2].map((chapter) => ({ book: 'MAT', chapter, reason: "This Bible's book is not loaded yet. Try again when connected." })));
    expect(out).toMatchObject({ docs: [], source: null, placed: [] });
  });
});

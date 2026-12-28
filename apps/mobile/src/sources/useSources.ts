// The sources a passage gets, and one source's text and audio for it
// (docs/reference-material.md). Three levels decide what is offered: what
// the language recommends (core `recommendedFor`: the organization's
// recommendations, narrowed or added to by the language), what an admin
// placed on this passage, and what the translator chose for themselves on
// this phone (My Bibles). When the language recommends nothing at all, the
// shared sources in the language's source language stand in (as shared
// study guides do), and when nothing at all has this passage's text, the
// text the app carries is the last resort, labelled as built in.
import { listedMedia, subscribedMedia } from '../reference/openMediaModel';
import {
  bookIdOf, libraryItemView, ORG_STREAM, linkedTo, passageLink, recommendedFor, sourceAudioUrl, SOURCE_BIBLES, followerItemId, versesInChapter,
  type LibraryDoc, type SourceBookDoc, type SourceDoc, type TemplateDoc, type TimingDoc, type VerseRange, type VersificationDoc
} from '@langquest-next/core';
import { useEffect, useMemo, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { inLanguages, teamLanguages } from '../reference/languages';
import { t } from '../i18n';
import { useLibraryDocs, useSharedItems } from '../library/useLibrary';
import { carriedBible, readingsForRange } from '../passage/scripture';
import { BibleError, bibleErrorText, type BibleDetail } from './bibleBrain';
import {
  bibleNotOnDevice, bookOffers, catalogVerses, chaptersOf, chipMarks, filesetsFor, inSourceNumbering, isOfferedSourceId, offersFor, offlineAllowed, orderOptions, passageRows, playPlan,
  refText, resolveTiming, unitCoordinates, type PlayPlan, type SourceFrom, type SourceOption, type Timing, type TimingSource, type VerseRow
} from './model';
import { audioFormatOf, audioHash, bbKey, ensureIndex, keptAudio, libAudioKey, onSourceFiles, playableUri } from './offline';
import { useFilesHere } from '../audio/useFilesHere';
import { PlayError } from './player';
import { BUILTIN_AUDIO_ID, bibleBrainFacts, builtinCopyright, builtinFacts, libraryFacts } from './passageSourceModel';
import { bibleBrain, textKept } from './store';
import { useKeptRevision, useMyBibles } from './useMyBibles';

type Get = <T extends LibraryDoc = LibraryDoc>(hash: string | null | undefined) => T | null;

export interface PassageSources {
  /** The passage in its template's numbering; null when the unit names no verses. */
  range: VerseRange | null;
  /** "GEN 1:1-2:3" for the record. */
  ref: string;
  /** The template's versification, to map into each source's own. */
  versification: VersificationDoc | null;
  options: SourceOption[];
  /** Still gathering documents or the person's own picks. */
  loading: boolean;
  /**
   * A Bible was offered, but its document is not on this device, and nothing
   * else can be shown. Offline, that is not "no Bible" (STUDY-036).
   */
  notOnDevice: boolean;
  get: Get;
}

/** Bible Brain Bibles chosen on this phone, by id: the detail the Worker last gave. */
function useBibleDetails(ids: string[]): Record<string, BibleDetail> {
  const [details, setDetails] = useState<Record<string, BibleDetail>>({});
  const key = ids.join(',');
  useEffect(() => {
    if (!bibleBrain || !key) return;
    let live = true;
    for (const id of key.split(',')) {
      void (async () => {
        const kept = await bibleBrain!.keptBible(id);
        if (kept && live) setDetails((d) => ({ ...d, [id]: kept }));
        try {
          const fresh = await bibleBrain!.bible(id);
          if (live) setDetails((d) => ({ ...d, [id]: fresh }));
        } catch { /* offline or not set up: the kept detail stands */ }
      })();
    }
    return () => { live = false; };
  }, [key]);
  return details;
}

/** The sources for one passage of one language, recommended first. */
export function useSources(ctx: Ctx, unitId: string | null | undefined, languageId: string | null | undefined, opts: {
  /** Read a whole book rather than a passage, with LangQuest's Bibles standing in when the team has none (decision 107). */
  wholeBook?: boolean;
} = {}): PassageSources {
  const state = ctx.language.state;
  const orgId = ctx.language.orgId;
  const library = ctx.org.state?.library;
  const mine = useMyBibles(ctx.session.actorId, orgId, languageId);

  const recs = useMemo(() => {
    const out = new Map<string, SourceFrom>();
    if (!state || !languageId) return out;
    for (const [id, from] of recommendedFor(ctx.org.state?.recommendations, state)) out.set(id, from);
    if (unitId) {
      for (const id of linkedTo(state, unitId)) if (!out.has(id)) out.set(id, 'passage');
      for (const id of [...out.keys()]) if (passageLink(state, unitId, id) === false) out.delete(id);
    }
    // Open Bible Media has "Bible" in its name, but none of these
    // subscriptions can supply Scripture text or block a shared Bible.
    for (const id of out.keys()) {
      if (subscribedMedia(libraryItemView(library ?? {}, id)?.subscription)) out.delete(id);
    }
    return out;
  }, [state, languageId, unitId, ctx.org.state, library]);

  // Nothing recommended: other organizations' shared sources stand in (LangQuest's, once seeded).
  // A whole book (the own-way editor) asks for them whenever the team has no Bible of its own, guides or not.
  const wholeBook = !!opts.wholeBook;
  const shared = useSharedItems('material', orgId, (!!unitId && recs.size === 0) || wholeBook);
  const template = state?.template?.value.docHash;
  const itemHashes = useMemo(() => {
    const ids = [...recs.keys(), ...mine.list.filter((m) => m.kind === 'library').map((m) => m.itemId)];
    return ids.map((id) => libraryItemView(library ?? {}, id)?.current);
  }, [recs, mine.list, library]);
  const sharedHashes = recs.size === 0 || wholeBook ? shared.rows.filter(r => !listedMedia(r)).map((r) => r.latest_hash) : [];
  // Sources alone, not every book they list: only the book being read is fetched (usePassageSource).
  const { get, error } = useLibraryDocs(orgId, [...itemHashes, ...sharedHashes], { deps: false });
  useLibraryDocs(orgId, [template]);
  const templateDoc = get<TemplateDoc>(template);
  const versification = templateDoc?.bible ? get<VersificationDoc>(templateDoc.bible.versification) : null;
  const bibleIds = useMemo(() => mine.list.filter((m) => m.kind === 'biblebrain' && m.bibleId).map((m) => m.bibleId!).sort(), [mine.list]);
  const details = useBibleDetails(bibleIds);

  const range = useMemo(() => {
    if (!unitId) return null;
    return unitCoordinates(unitId, versification ? (b, c) => versesInChapter(versification, b, c) ?? catalogVerses(b, c) : catalogVerses);
  }, [unitId, versification]);

  const openLanguage = ctx.language.languageId;
  const openState = ctx.language.state;
  const options = useMemo(() => {
    const out: SourceOption[] = [];
    const sourceLanguages = teamLanguages(ctx.org.state, languageId === openLanguage ? openState : null, languageId);
    const fromLibrary = (itemId: string, from: SourceFrom) => {
      const hash = libraryItemView(library ?? {}, itemId)?.current;
      const doc = get<SourceDoc>(hash);
      if (!hash || !doc || doc.format !== 'source@1') return;
      const bible = doc.provider.kind === 'biblebrain' ? details[doc.provider.bibleId] : undefined;
      out.push({ itemId, kind: 'library', from, name: doc.name, abbreviation: doc.abbreviation, language: doc.language, doc, docHash: hash, ...(bible ? { bible } : {}) });
    };
    for (const [id, from] of recs) fromLibrary(id, from);
    for (const m of mine.list) {
      if (m.kind === 'library') fromLibrary(m.itemId, 'mine');
      else {
        const bible = m.bibleId ? details[m.bibleId] : undefined;
        out.push({ itemId: m.itemId, kind: 'biblebrain', from: 'mine', name: m.name, abbreviation: m.abbreviation, language: m.language, ...(bible ? { bible } : {}) });
      }
    }
    if (recs.size === 0 || (wholeBook && out.length === 0)) {
      for (const r of shared.rows) {
        const doc = get<SourceDoc>(r.latest_hash);
        if (!doc || doc.format !== 'source@1' || !doc.language || !inLanguages(doc.language, sourceLanguages)) continue;
        out.push({ itemId: followerItemId(ctx.org.state?.library ?? {}, r.org_id, r.item_id), kind: 'library', from: 'shared', name: doc.name, abbreviation: doc.abbreviation, language: doc.language, doc, docHash: r.latest_hash, sharedBy: r.org_name });
      }
    }
    // The last resort: when nothing offered has this passage's text, the text the app carries.
    // A passage the bundle does not include is still that Bible (STUDY-036): Luke 13 is
    // not in the bundled chapters, and calling it "no Bible" pretends none was offered.
    if (range && !out.some((o) => offersFor(o, range.book).text)) {
      const readings = builtinReadings(range);
      const carried = readings.length ? readings : [carriedBible()];
      for (const r of carried) {
        out.push({ itemId: `builtin.${r.code}`, kind: 'builtin', from: 'builtin', name: r.translation, abbreviation: r.code, language: 'eng' });
      }
    }
    return orderOptions(out);
  }, [recs, mine.list, shared.rows, get, details, library, range, ctx.org.state, languageId, openLanguage, openState, wholeBook]);

  // A recommended source whose body is not in this snapshot is not "no Bible"
  // (STUDY-036). The library view can omit the option entirely (no pin, no
  // document), and the item id still says a source was offered.
  const sourceMissing = [...recs.keys()].some((id) => {
    const item = library?.[id];
    const view = libraryItemView(library ?? {}, id);
    const name = view?.name ?? item?.subscription.value?.name ?? item?.name.value ?? '';
    if (!isOfferedSourceId(id) && !/\bbible\b/i.test(name)) return false;
    const hash = view?.current ?? item?.pinned.value ?? null;
    return !(hash && get(hash));
  });
  const unresolved = itemHashes.some((h) => !!h && !get(h));
  // Offline, stop waiting for a document that is not on the phone. A hung
  // fetch must not leave the pane on "no Bible" or on a spinner.
  const offline = ctx.language.online === false;
  const loading = !mine.loaded || (unresolved && !error && !offline);
  const notOnDevice = bibleNotOnDevice({ loading, documentMissing: unresolved || sourceMissing, options: options.length });
  return { range, ref: range ? refText(range) : '', versification, options, loading, notOnDevice, get };
}

/** The bundled readings for a range (scripture.ts), keyed by the app's older book ids. */
function builtinReadings(range: VerseRange) {
  return readingsForRange({ book: bookIdOf(range.book), start: range.start, end: range.end });
}

// ---- one source for one passage ---------------------------------------------------------------------

interface AudioChapter {
  chapter: number;
  timing: Timing | null;
  timingSource: TimingSource;
  /** The file is on this phone. */
  local: boolean;
  /** Where to play it from: the kept file, or a link to stream (asked for at play time). */
  resolve: () => Promise<string>;
}

interface PassageSource {
  loading: boolean;
  /** The passage in the source's own numbering. */
  range: VerseRange;
  rows: VerseRow[] | null;
  /** Why there is no text, when there is none. */
  textProblem: string | null;
  /** Null when this source has no audio for the passage. */
  plan: PlayPlan | null;
  /**
   * The passage's book never reached this device, so there is nothing to
   * play. That is the audio not being here, not a Bible with no audio.
   */
  audioNotHere: boolean;
  chapters: AudioChapter[];
  /** Bible Brain filesets read, for the record. */
  filesets: string[];
  copyright: { text?: string; audio?: string };
  /** Bible Brain's terms apply (DBP). */
  bibleBrain: boolean;
}

const audioLinks = new Map<string, { url: string; expires: number }>();

/** A Bible Brain chapter's audio: the kept file, or a fresh link (links are reused until they expire). */
async function bibleBrainAudio(store: ReturnType<typeof storeOf>, fileset: string, book: string, chapter: number): Promise<string> {
  const kept = keptAudio(store, bbKey(fileset, book, chapter));
  if (kept && store) {
    const uri = await playableUri(store, kept);
    if (uri) return uri;
  }
  if (!bibleBrain) throw new PlayError(t('sources.text.noBibleBrain'), 'unavailable');
  const key = `${fileset}:${book}:${chapter}`;
  const held = audioLinks.get(key);
  if (held && held.expires > Date.now() + 60_000) return held.url;
  try {
    const link = await bibleBrain.audio(fileset, book, chapter);
    audioLinks.set(key, { url: link.url, expires: Date.parse(link.expiresAt) || Date.now() + 10 * 60_000 });
    return link.url;
  } catch (e) {
    throw new PlayError(bibleErrorText(e), e instanceof BibleError ? e.kind : 'failed');
  }
}

const storeOf = (ctx: Ctx) => ctx.language.blobs.store;

/** A source's text, audio and timings for a passage, loaded as it is chosen. */
export function usePassageSource(ctx: Ctx, option: SourceOption | undefined, passage: PassageSources): PassageSource | null {
  const { get } = passage;
  const store = storeOf(ctx);
  useLibraryDocs(ctx.language.orgId, [option?.doc?.versification], { deps: false });
  const sourceV11n = option?.doc ? get<VersificationDoc>(option.doc.versification) : null;
  const range = useMemo(() => (passage.range ? inSourceNumbering(passage.range, passage.versification, sourceV11n) : null), [passage.range, passage.versification, sourceV11n]);
  const bookHash = option?.doc && range ? option.doc.books.find((b) => b.book === range.book)?.doc : undefined;
  const books = useLibraryDocs(ctx.language.orgId, [bookHash], { deps: false });
  const book = books.get<SourceBookDoc>(bookHash);
  // Only the passage's chapters' timings, not the whole book's.
  const timingHashes = useMemo(() => (book && range ? chaptersOf(range).map((c) => book.chapters.find((x) => x.chapter === c)?.timing) : []), [book, range]);
  const timings = useLibraryDocs(ctx.language.orgId, timingHashes, { deps: false });
  const getTiming = timings.get;
  const online = ctx.language.online;
  const [bb, setBb] = useState<{ key: string; verses: Map<number, [number, number, string][]>; stamps: Map<number, { verse: number; seconds: number }[] | null>; problem: string | null; done: boolean } | null>(null);
  const [files, setFiles] = useState(0);
  const keptTick = useKeptRevision();
  useEffect(() => { void ensureIndex().then(() => setFiles((n) => n + 1)); return onSourceFiles(() => setFiles((n) => n + 1)); }, []);

  const filesets = useMemo(() => (option && range ? filesetsFor(option, range.book) : { text: null, audio: null }), [option, range]);
  // The files of this passage's audio, so that one of them arriving is seen, and no other redraws it.
  const audioHashes = useMemo(() => {
    if (!option || !range) return [];
    const found = chaptersOf(range).map((c) => {
      const a = option.doc?.provider.kind === 'library' ? book?.chapters.find((x) => x.chapter === c)?.audio : undefined;
      return a ? a.hash ?? audioHash(libAudioKey(a)) : filesets.audio ? audioHash(bbKey(filesets.audio, range.book, c)) : undefined;
    });
    return found.filter((h): h is string => !!h);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- files is the index's news, which audioHash reads
  }, [option, range, book, filesets, files]);
  const here = useFilesHere(store, audioHashes);
  const bbKeyNow = option && range && (filesets.text || filesets.audio) ? `${option.itemId}:${refText(range)}:${filesets.text}:${filesets.audio}` : '';

  // Bible Brain text and FCBH timestamps, chapter by chapter (kept on the phone once seen).
  useEffect(() => {
    if (!bbKeyNow || !range) return;
    let live = true;
    const verses = new Map<number, [number, number, string][]>();
    const stamps = new Map<number, { verse: number; seconds: number }[] | null>();
    setBb({ key: bbKeyNow, verses, stamps, problem: null, done: false });
    void (async () => {
      let problem: string | null = null;
      if (!bibleBrain) problem = t('sources.text.noBibleBrain');
      else {
        for (const c of chaptersOf(range)) {
          if (filesets.text) {
            try { verses.set(c, await bibleBrain.text(filesets.text, range.book, c)); } catch (e) { problem ??= bibleErrorText(e); }
          }
          // FCBH's timings only matter when the source book has none of its own.
          const own = book?.chapters.find((x) => x.chapter === c)?.timing;
          if (filesets.audio && !own) {
            try { stamps.set(c, await bibleBrain.timestamps(filesets.audio, range.book, c)); } catch { stamps.set(c, null); }
          }
          if (!live) return;
          setBb({ key: bbKeyNow, verses: new Map(verses), stamps: new Map(stamps), problem, done: false });
        }
      }
      if (live) setBb({ key: bbKeyNow, verses: new Map(verses), stamps: new Map(stamps), problem, done: true });
    })();
    return () => { live = false; };
    // `book` only decides whether FCBH is asked; its arrival re-runs through bbKeyNow's inputs.
  }, [bbKeyNow, book]); // eslint-disable-line react-hooks/exhaustive-deps -- bbKeyNow is the key: it is made of the option, the range and its filesets

  return useMemo(() => {
    if (!option || !range) return null;
    const chapters = chaptersOf(range);
    const copyright = { ...(option.doc?.copyright ?? option.bible?.copyright ?? {}) };
    if (option.kind === 'builtin') {
      const reading = builtinReadings(range).find((r) => `builtin.${r.code}` === option.itemId);
      const rows = reading ? passageRows(range, new Map(chapters.map((c) => [c, reading.verses.filter((v) => v.chapter === c).map((v) => [v.verse, v.verse, v.text] as [number, number, string])]))) : null;
      const audio: AudioChapter[] = option.itemId === BUILTIN_AUDIO_ID
        ? chapters.map((c) => ({ chapter: c, timing: null, timingSource: 'none' as const, local: false, resolve: async () => sourceAudioUrl(SOURCE_BIBLES[0], { book: bookIdOf(range.book), chapter: c, label: '' }) }))
        : [];
      // Bundled verses are on the device.
      const linkDown = online === false || (typeof navigator !== 'undefined' && navigator.onLine === false);
      const { textProblem, audioNotHere } = builtinFacts({ rows, hasReading: !!reading, audioChapters: audio.length, linkDown });
      return {
        loading: false, range, rows, textProblem, audioNotHere,
        plan: audio.length ? playPlan(range, audio) : null, chapters: audio,
        filesets: [], copyright: builtinCopyright(option.itemId), bibleBrain: false
      };
    }
    // Library text and audio from the source's book document.
    if (option.doc?.provider.kind === 'library') {
      const rows = book ? passageRows(range, new Map(chapters.map((c) => [c, book.chapters.find((x) => x.chapter === c)?.verses ?? []]))) : null;
      const audio: AudioChapter[] = [];
      for (const c of chapters) {
        const ch = book?.chapters.find((x) => x.chapter === c);
        const a = ch?.audio;
        if (!a) continue;
        const { timing, source } = resolveTiming({ bookTiming: getTiming<TimingDoc>(ch.timing), audioHash: a.hash ?? null, durationMs: a.durationMs ?? null });
        // By hash when the document gives one; a file downloaded from its link is found through the index.
        const ref = a.hash ? { hash: a.hash, format: audioFormatOf(a.format) } : keptAudio(store, libAudioKey(a));
        const local = !!ref && !!store?.has(ref.hash);
        audio.push({
          chapter: c, timing, timingSource: source, local,
          resolve: async () => {
            if (ref && store?.has(ref.hash)) { const uri = await playableUri(store, ref); if (uri) return uri; }
            if (a.url) return a.url;
            // Named only by its hash: the organization's own file (a DBL Bible's recording), played from the server while connected.
            if (ref && a.hash) {
              try {
                const { streamUrl } = await import('../server/blobTransport');
                return await streamUrl(ctx.language.orgId, ORG_STREAM, ref);
              } catch { /* said below */ }
            }
            throw new PlayError(t('sources.text.recordingNotHere'), 'not_here');
          }
        });
      }
      const { loading, audioNotHere, textProblem } = libraryFacts({ bookHash, hasBook: !!book, booksFailed: !!books.error, rows });
      return {
        loading, range, rows, audioNotHere, textProblem,
        plan: audio.length ? playPlan(range, audio) : null, chapters: audio, filesets: [], copyright, bibleBrain: false
      };
    }
    // Bible Brain, as a library source or one explored outside the library.
    const ready = bb && bb.key === bbKeyNow ? bb : null;
    const rows = ready && filesets.text ? passageRows(range, ready.verses) : null;
    const audio: AudioChapter[] = filesets.audio ? chapters.map((c) => {
      const ownTiming = getTiming<TimingDoc>(book?.chapters.find((x) => x.chapter === c)?.timing);
      const { timing, source } = resolveTiming({ bookTiming: ownTiming, fcbhRows: ready?.stamps.get(c) ?? null });
      return {
        chapter: c, timing, timingSource: source, local: !!keptAudio(store, bbKey(filesets.audio!, range.book, c)),
        resolve: () => bibleBrainAudio(store, filesets.audio!, range.book, c)
      };
    }) : [];
    const { loading, textProblem } = bibleBrainFacts({ keyed: !!bbKeyNow, done: !!ready?.done, hasText: !!filesets.text, rows, problem: ready?.problem });
    return {
      loading, range, rows, audioNotHere: false, textProblem,
      plan: audio.length ? playPlan(range, audio) : null, chapters: audio,
      filesets: [filesets.text, filesets.audio].filter((x): x is string => !!x), copyright, bibleBrain: true
    };
    // `files` and `here` re-run this through the store and index reads.
  }, [option, range, book, bookHash, books.error, bb, bbKeyNow, filesets, get, getTiming, online, store, keptTick, files, here]); // eslint-disable-line react-hooks/exhaustive-deps -- get, keptTick, files and here change when documents arrive or a file is kept on this device, which changes what is ready
}

/** The marks on each version for this passage, as the Bible sheet's rows show them. */
export function useChipMarks(ctx: Ctx, passage: PassageSources): Record<string, string[]> {
  const store = storeOf(ctx);
  const tick = useKeptRevision();
  const [files, setFiles] = useState(0);
  useEffect(() => { void ensureIndex().then(() => setFiles((n) => n + 1)); return onSourceFiles(() => setFiles((n) => n + 1)); }, []);
  // Book documents of library sources, to tell text and audio apart per chapter.
  const bookHashes = useMemo(() => passage.range
    ? passage.options.map((o) => o.doc?.provider.kind === 'library' ? o.doc.books.find((b) => b.book === passage.range!.book)?.doc : undefined)
    : [], [passage.options, passage.range]);
  const books = useLibraryDocs(ctx.language.orgId, bookHashes);
  const getBook = books.get;
  return useMemo(() => {
    const out: Record<string, string[]> = {};
    const range = passage.range;
    if (!range) return out;
    const chapters = chaptersOf(range);
    for (const o of passage.options) {
      const offers = offersFor(o, range.book, o.kind === 'builtin');
      if (o.kind === 'builtin') {
        out[o.itemId] = [...chipMarks({ text: true, audio: offers.audio, offlineAllowed: false, textOnPhone: true, audioOnPhone: false }), t('sources.chip.builtIn')];
        continue;
      }
      if (o.doc?.provider.kind === 'library') {
        const hash = o.doc.books.find((b) => b.book === range.book)?.doc;
        const book = getBook<SourceBookDoc>(hash);
        const exact = book ? bookOffers(book, chapters) : offers;
        const audioOnPhone = !!book && chapters.every((c) => {
          const a = book.chapters.find((x) => x.chapter === c)?.audio;
          return !!a && (a.hash ? !!store?.has(a.hash) : !!keptAudio(store, libAudioKey(a)));
        });
        out[o.itemId] = chipMarks({ text: exact.text, audio: exact.audio, offlineAllowed: offlineAllowed(o), textOnPhone: !!book, audioOnPhone });
        continue;
      }
      const f = filesetsFor(o, range.book);
      out[o.itemId] = chipMarks({
        text: !!f.text, audio: !!f.audio, offlineAllowed: offlineAllowed(o),
        textOnPhone: !!f.text && chapters.every((c) => textKept(f.text!, range.book, c)),
        audioOnPhone: !!f.audio && chapters.every((c) => !!keptAudio(store, bbKey(f.audio!, range.book, c)))
      });
    }
    return out;
    // tick and files: kept text and files changed.
  }, [passage.options, passage.range, getBook, store, tick, files]); // eslint-disable-line react-hooks/exhaustive-deps -- tick and files change when a book is kept or dropped on this device, which changes what is ready
}

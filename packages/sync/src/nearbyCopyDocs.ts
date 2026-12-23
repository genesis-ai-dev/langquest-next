import { canonicalJson, contentTypeOfFormat, docHeadOf, documentSizeOf, isDocumentSize, isHash, SHARED_RECORDING_FORMATS, sharedRecordings, validateDoc, type ContentFile, type ContentTypeId, type DocumentSize, type SizePart, type DocHead, type LanguageState, type LibraryDoc, type LibraryFile, type OrgState } from '@langquest-next/core';
import { bytesToHex, docsChoiceLeavesOut, docsThisLanguageSetsUp, isItemHeadFormat, docsThisLanguageUses, formatMayGoInStartingCopy, labelKeysOf, mayGoInStartingCopy, olderVersionsOf, utf8Encode, type Sha256 } from '@langquest-next/core/nearby';
import { labelsText, type NearbyLabels } from './nearbyCopyLabels';
import { askText, CopyRefused, isNo, partOf, type CopyAsk, type CopyAsker, type CopyNo, type CopyNoReason, type CopyPart } from './nearbyCopyPaging';
import { sharedHashesOf, sharedText, type NearbyShared } from './nearbyCopyShared';
import { OfflineError } from './types';

/**
 * The library documents a language uses, between two phones (2026-11-24): the sender's answers from its own library,
 * across versions, and the asks of a phone that lacks some, with what it keeps of each.
 */

/**
 * The most library documents a newcomer keeps from one copy, by count and by characters
 * (2026-11-24). Every guide the language uses goes now, so a collection may name thousands; FIA's
 * English is about 1,500 documents and 65 MB. A hostile sender's forged collection naming more
 * stops here, and what is left is asked of the next teammate or at first contact.
 */
export const COPY_DOCS_MAX_COUNT = 5_000;
export const COPY_DOCS_MAX_CHARS = 128 * 1024 * 1024;
/** The most a `held` answer may be: 30,000 hashes, six times the documents a copy keeps. */
export const COPY_HELD_MAX_CHARS = 2 * 1024 * 1024;
/**
 * The most one document's text may be, as the server's own limit (`library_put_document`, 4 MB):
 * a teammate's longer text is refused once that much has come (security review, 2026-11-24).
 */
export const COPY_DOC_MAX_CHARS = 4 * 1024 * 1024;
/** A sender keeps at most this many texts it is part-way through sending, so a peer that asks only first parts pins little. */
export const TEXTS_HELD = 4;
/**
 * Over the Bluetooth pipe, past this many lacking documents a phone asks a teammate which it holds (`held`, up to
 * `COPY_HELD_MAX_CHARS`); at this many or fewer it asks each, which costs a short `no` for each the teammate lacks
 * (review P4).
 */
export const HELD_WORTH_ASKING = 16;
/** Documents asked at once over a link that moves files (review P5): fewer than a sender holds texts (`TEXTS_HELD`). */
export const DOCS_AT_ONCE = 3;

/** The app's library documents, over `docStore.ts` (sync has no file store). */
export interface NearbyDocs {
  /** What the walk needs of a document held here (`docHeadOf`), or null. Never the whole document, which a walk over every guide would hold in memory. */
  head(hash: string): Promise<DocHead | null>;
  text(hash: string): Promise<string | null>;
  /** Keep a teammate's text as a fetched document: no outbox row, because this phone did not make it. Called only once it hashes to its name, validates and the allowlist takes it. */
  keep(hash: string, text: string): Promise<boolean>;
  /**
   * The documents this build cannot read (2026-11-24, review item 28): each came from a teammate
   * whole, its text hashing to its name and in canonical form, but in a format this build does not
   * know or does not take. Remembered until the app updates, so no session asks for them again.
   */
  unreadable?(): Promise<ReadonlySet<string>>;
  noteUnreadable?(hash: string): Promise<void>;
  /** A text's SHA-256 in hex by the phone's own native hash, faster than JavaScript's for a long document (review P6). Absent, `sha256` is used. */
  hashText?(text: string): Promise<string>;
}

/**
 * A language's state with the links its passages keep on disk laid under those in memory, so the
 * sender and the newcomer work out the same list: a language kept on disk moves `passageLinks` to
 * rows (decisions.md 143), and a material linked to a passage would otherwise be on neither.
 */
export function withKeptLinks(state: LanguageState, kept: LanguageState['passageLinks'] | undefined): LanguageState {
  if (!kept || Object.keys(kept).length === 0) return state;
  return { ...state, passageLinks: { ...kept, ...(state.passageLinks ?? {}) } };
}

/**
 * Any teammate's phone, for the library documents its language uses (`copy-library`): it serves
 * those it holds, and asks a teammate for those it lacks. Its own state as it stands, unconfirmed
 * work and all: documents are named by their hash, so only the list of what may go depends on it.
 */
export interface NearbyLibrary {
  /** The organization's state on this phone, or null before it has one. */
  org(): (Pick<OrgState, 'library' | 'recommendations'> & Pick<Partial<OrgState>, 'sharedKeyTerms'>) | null;
  language(): LanguageState;
  /** As `CopyStream.keptPassageLinks`, for a language kept on disk. */
  keptPassageLinks?(): Promise<LanguageState['passageLinks']>;
  docs: NearbyDocs;
  /** The phone wears a cover (decision 171): it takes only the documents its language itself names, never the rest of the library's guides. */
  worn?(): boolean;
  /** The names its library items go by in the app's language (`copy-labels`, review item 13): served to a teammate and asked of one. */
  labels?: NearbyLabels;
  /** The Bibles other organizations share that the team reads (`copy-shared`, review item 9): on the list, served and asked of a teammate. */
  shared?: NearbyShared;
  /**
   * What this phone's person includes in a download (docs/offline-content-plan.md section 6): whether a type of
   * reference material, for one item, is offered by the admins and included by the choice this phone remembers or by
   * that of any passage it keeps. A document below an item that is not is not asked of a teammate
   * (`docsChoiceLeavesOut`); its head still is. Absent, or answering null, every document is asked for, as before.
   */
  includes?(): Promise<ContentIncludes | null>;
  /** Sizes between phones (`doc-sizes`): served to a teammate and asked of one. Absent, neither. */
  sizes?: NearbySizes;
  /**
   * Whether this phone lacks text its person's choice includes that this teammate, by install key, is known or asked to
   * bring (Carl, 2026-12-22): worth the link that moves files, as Bluetooth takes `NEARBY_TOP_UP_PIPE_CHARS` a session and a
   * publisher's guides are tens of MB. Absent, text alone never brings that link up.
   */
  wantsText?(installKey: string): Promise<boolean>;
}

/**
 * What one document brings, as a teammate's phone says it (`copy-ask` `sizes`): its size by type, and of the files it
 * names those the teammate holds, by type and chapter as a size's own files are.
 */
export interface DocOffer {
  hash: string;
  size: DocumentSize;
  here: SizePart[];
}

/**
 * Sizes between phones (`doc-sizes`, docs/offline-content-plan.md section 6). A phone that serves them says whether it
 * holds a file a document names; one that asks keeps a teammate's answer for the download's list.
 */
export interface NearbySizes {
  /** Is this file a document names on this phone: by hash in its file store, or by address in its study folder? */
  holds(file: ContentFile): boolean;
  /**
   * Of these items' heads, each with documents below it that this phone lacks, those whose sizes it would ask this
   * teammate for now: none it asked the same teammate about a short while ago. Absent, this phone asks for none.
   */
  wanted?(installKey: string, heads: readonly string[]): Promise<readonly string[]>;
  /** Keep a teammate's answer for one item, in place of its answer before. */
  note?(installKey: string, head: string, docs: readonly DocOffer[]): Promise<void>;
}

/** The most documents one `sizes` answer names, and the most characters it may be: FIA's English guides are about 1,500. */
export const COPY_SIZES_MAX_COUNT = 5_000;
export const COPY_SIZES_MAX_CHARS = 4 * 1024 * 1024;

/**
 * One item's `sizes` answer: every document below `head` that this phone holds and may serve, each with its size
 * (`documentSizeOf`, its text counted in bytes) and what this phone holds of the files it names. Documents are read one
 * at a time; one that cannot be read is left out.
 */
export async function docSizesText(docs: NearbyDocs, head: string, holds: (file: ContentFile) => boolean, servable: (hash: string) => boolean): Promise<string> {
  const top = await docs.head(head);
  const out: [string, DocumentSize, SizePart[]][] = [];
  const seen = new Set<string>([head]);
  const queue = (top?.refs ?? []).filter(isHash);
  while (queue.length > 0 && out.length < COPY_SIZES_MAX_COUNT) {
    const hash = queue.pop()!;
    if (seen.has(hash)) continue;
    seen.add(hash);
    if (!servable(hash)) continue;
    const at = await docs.head(hash).catch(() => null);
    if (!at) continue;
    for (const r of at.refs ?? []) if (isHash(r) && !seen.has(r)) queue.push(r);
    // What the language is set up with (a numbering) always comes, and is not a download's to count.
    const type = contentTypeOfFormat(at.format);
    if (type === null || type === 'setup') continue;
    const text = await docs.text(hash).catch(() => null);
    if (text === null) continue;
    let doc: LibraryDoc;
    try { doc = JSON.parse(text) as LibraryDoc; } catch { continue; }
    if (validateDoc(doc) !== null) continue;
    out.push([hash, documentSizeOf(doc, utf8Encode(text).length), documentSizeOf(doc, 0, undefined, (file) => !holds(file)).files]);
  }
  return JSON.stringify(out.sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

const isSizePart = (p: unknown): p is SizePart => isDocumentSize({ v: 1, type: 'setup', text: 0, files: [p] });

/** A teammate's `sizes` answer as offers: null unless it is a list of documents, each a hash with a size this build reads, no more than the bound. */
export function parseDocSizes(text: string): DocOffer[] | null {
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(raw) || raw.length > COPY_SIZES_MAX_COUNT) return null;
  const out: DocOffer[] = [];
  const seen = new Set<string>();
  for (const row of raw) {
    if (!Array.isArray(row) || row.length !== 3) return null;
    const [hash, size, here] = row as unknown[];
    if (!isHash(hash) || seen.has(hash) || !isDocumentSize(size) || !Array.isArray(here) || !here.every(isSizePart)) return null;
    seen.add(hash);
    out.push({ hash, size, here: here as SizePart[] });
  }
  return out;
}

/**
 * The sizes a phone lacks for its download's list, asked of one teammate that names `doc-sizes`
 * (docs/offline-content-plan.md section 6): for each item's head on this phone's list with a document below it that
 * is not here, left out by the person's choice or not held by anyone met yet, one `sizes` ask, kept as it comes
 * (`NearbySizes.note`). A teammate that will not answer one costs that item, never the session; a dropped link throws.
 * How many items were answered.
 */
export async function takeDocSizes(asker: CopyAsker, library: NearbyLibrary, installKey: string, local: <T>(work: () => Promise<T>) => Promise<T> = (work) => work()): Promise<number> {
  const sizes = library.sizes;
  if (!sizes?.wanted || !sizes.note) return 0;
  const heads = await local(async () => {
    const walk = await docsWalkOf(library);
    const lackingBelow = walk.list.filter((h) => {
      const head = walk.heads.get(h);
      return !!head && isItemHeadFormat(head.format) && (head.refs ?? []).some((r) => isHash(r) && !walk.heads.get(r));
    });
    return lackingBelow.length > 0 ? [...(await sizes.wanted!(installKey, lackingBelow))].filter((h) => lackingBelow.includes(h)) : [];
  });
  let answered = 0;
  for (const head of heads) {
    let text: string;
    try {
      text = await askText(asker, { part: 'sizes', hash: head }, COPY_SIZES_MAX_CHARS);
    } catch (err) {
      if (err instanceof OfflineError) throw err;
      // Past its bound: this teammate is asked nothing more. Any other refusal costs this item only.
      if (err instanceof CopyRefused && err.reason === 'malformed') break;
      continue;
    }
    const docs = parseDocSizes(text);
    if (!docs) break;
    await local(async () => { await sizes.note!(installKey, head, docs).catch(() => undefined); });
    answered += 1;
  }
  return answered;
}

/** Does a person's choice include this type of reference material for this item (none: a Bible that is no item here)? */
export type ContentIncludes = (type: ContentTypeId, itemId: string | undefined) => boolean;

/**
 * The documents a language's list once named on this phone (`NearbyKeep.listedDocs`, 2026-11-24, review item 17): a
 * sender serves them as well as its list, so a teammate whose organization data is behind still gets the version of
 * a guide its own data names, which this phone's newer data no longer lists.
 */
export interface NearbyListedDocs {
  before(): Promise<readonly string[]>;
  note(list: readonly string[]): Promise<void>;
}

/**
 * The documents this language uses, by `docsThisLanguageUses` with what `docs.head` answers, until
 * the list stops growing, and the heads read on the way: null for a hash not held here.
 */
async function walkWithHeads(
  org: Pick<OrgState, 'library' | 'recommendations'>, state: LanguageState, docs: NearbyDocs, shared: readonly string[] = []
): Promise<{ list: string[]; heads: Map<string, DocHead | null> }> {
  const heads = new Map<string, DocHead | null>();
  for (;;) {
    const list = docsThisLanguageUses(org, state, (h) => heads.get(h) ?? null, { shared });
    const fresh = list.filter((h) => !heads.has(h));
    if (fresh.length === 0) return { list, heads };
    for (const h of fresh) heads.set(h, await docs.head(h).catch(() => null));
  }
}

/**
 * The `held` and `doc` parts for one session, from one scope: the starting copy's states, or a
 * teammate's own (`NearbyLibrary`). It works out the list once. A document's text is dropped once
 * its last part has gone, so a session that sends every guide holds one at a time.
 */
export class LibraryDocsSender {
  private listed: Promise<{ list: Set<string>; servable: Set<string>; held: string[]; org: Pick<OrgState, 'library'> | null }> | null = null;
  private readonly texts = new Map<string, Promise<string | CopyNoReason>>();

  constructor(
    private readonly docs: NearbyDocs | undefined,
    private readonly scope: () => Promise<{ org: Pick<OrgState, 'library' | 'recommendations'>; state: LanguageState } | null>,
    private readonly labels?: NearbyLabels,
    private readonly before?: NearbyListedDocs,
    private readonly shared?: NearbyShared,
    private readonly sizes?: NearbySizes
  ) {}

  /** A teammate's own library: its state as it stands. */
  static of(library: NearbyLibrary, before?: NearbyListedDocs): LibraryDocsSender {
    return new LibraryDocsSender(library.docs, async () => {
      const org = library.org();
      return org ? { org, state: withKeptLinks(library.language(), await library.keptPassageLinks?.()) } : null;
    }, library.labels, before, library.shared, library.sizes);
  }

  /**
   * The list, and what may be served: the list, with the older versions of its items (`olderVersionsOf`) and what this
   * language's earlier lists named here (`NearbyListedDocs`), so a teammate whose organization data is behind gets the
   * version its own data names (2026-11-24, review item 17). Never another language's: both are this language's own.
   */
  private list(): Promise<{ list: Set<string>; servable: Set<string>; held: string[]; org: Pick<OrgState, 'library'> | null }> {
    return (this.listed ??= (async () => {
      const scope = await this.scope();
      if (!scope) return { list: new Set<string>(), servable: new Set<string>(), held: [], org: null };
      // With no documents here the list is what the language names, nothing walked: the names its items go by still go.
      const shared = await sharedHashesOf(this.shared);
      if (!this.docs) {
        const named = new Set(docsThisLanguageUses(scope.org, scope.state, () => null, { shared }));
        return { list: named, servable: named, held: [], org: scope.org };
      }
      const docs = this.docs;
      const { list, heads } = await walkWithHeads(scope.org, scope.state, docs, shared);
      const before = await this.before?.before().catch(() => []) ?? [];
      await this.before?.note(list).catch(() => undefined);
      const on = new Set(list);
      const older = [...new Set([...olderVersionsOf(scope.org, list), ...before])].filter((h) => !on.has(h));
      for (const h of older) if (!heads.has(h)) heads.set(h, await docs.head(h).catch(() => null));
      // An older version this build cannot read through stays out, as it would off the list.
      const olderHeld = older.filter((h) => { const head = heads.get(h); return !!head && formatMayGoInStartingCopy(head.format); });
      const servable = new Set([...list, ...olderHeld]);
      return { list: on, servable, held: [...servable].filter((h) => heads.get(h)).sort(), org: scope.org };
    })());
  }

  /** The documents on the list that this phone holds: what a newcomer with none asks for, one by one (Let someone in's bar). */
  async listedHeld(): Promise<ReadonlySet<string>> {
    const { list, held } = await this.list();
    const here = new Set(held);
    return new Set([...list].filter((h) => here.has(h)));
  }

  async answer(ask: CopyAsk): Promise<Omit<CopyPart, 't'> | CopyNoReason> {
    const docs = this.docs;
    if (ask.part === 'shared') {
      const shared = this.shared;
      if (!shared) return 'not-allowed';
      const key = 'shared';
      let text = this.texts.get(key);
      if (!text) {
        // Only the rows of Bibles this team reads (`NearbyShared.rows`), within bounds.
        text = shared.rows().then(sharedText).catch((): CopyNoReason => 'not-here');
        this.texts.set(key, text);
      }
      const got = await text;
      if (isNo(got)) {
        this.texts.delete(key);
        return got;
      }
      const part = partOf(got, ask.after);
      if (!part) return 'not-allowed';
      if (part.next === null) this.texts.delete(key);
      return { part: 'shared', ...part };
    }
    if (ask.part === 'labels') {
      const labels = this.labels;
      const lang = ask.lang;
      if (!labels || !lang) return 'not-allowed';
      const key = `labels:${lang}`;
      let text = this.texts.get(key);
      if (!text) {
        // One language's names at a time (the review of item 13's fix): a teammate naming many languages in turn holds
        // no more, and each is read again if asked again, as a document's text is.
        for (const k of [...this.texts.keys()]) if (k.startsWith('labels:')) this.texts.delete(k);
        // Only the names of items this language uses (`labelKeysOf`): what the phone keeps for its other languages stays here.
        text = this.list().then(async (l): Promise<string | CopyNoReason> => {
          if (!l.org) return 'not-here';
          return labelsText(await labels.kept(lang), labelKeysOf(l.org, l.list));
        }).catch((): CopyNoReason => 'not-here');
        this.texts.set(key, text);
      }
      const got = await text;
      if (isNo(got)) {
        this.texts.delete(key);
        return got;
      }
      const part = partOf(got, ask.after);
      if (!part) return 'not-allowed';
      if (part.next === null) this.texts.delete(key);
      return { part: 'labels', ...part };
    }
    if (ask.part === 'held') {
      const key = 'held';
      let text = this.texts.get(key);
      if (!text) {
        text = this.list().then((l) => JSON.stringify(l.held)).catch((): CopyNoReason => 'not-here');
        this.texts.set(key, text);
      }
      const got = await text;
      if (isNo(got)) return got;
      const part = partOf(got, ask.after);
      return part ? { part: 'held', ...part } : 'not-allowed';
    }
    if (ask.part === 'sizes') {
      const sizes = this.sizes;
      const head = ask.hash;
      if (!sizes || !docs || !head) return 'not-allowed';
      const key = `sizes:${head}`;
      let text = this.texts.get(key);
      if (!text) {
        // One item's sizes at a time, as one language's names are: each is worked out again if asked again.
        for (const k of [...this.texts.keys()]) if (k.startsWith('sizes:')) this.texts.delete(k);
        text = this.list().then((l): Promise<string | CopyNoReason> => (
          l.servable.has(head) ? docSizesText(docs, head, (file) => sizes.holds(file), (h) => l.servable.has(h)) : Promise.resolve<CopyNoReason>('not-allowed')
        )).catch((): CopyNoReason => 'not-here');
        this.texts.set(key, text);
      }
      const got = await text;
      if (isNo(got)) {
        this.texts.delete(key);
        return got;
      }
      const part = partOf(got, ask.after);
      if (!part) return 'not-allowed';
      if (part.next === null) this.texts.delete(key);
      return { part: 'sizes', ...part };
    }
    if (ask.part !== 'doc') return 'not-allowed';
    const hash = ask.hash;
    if (!hash || !docs || !(await this.list()).servable.has(hash)) return 'not-allowed';
    const key = `doc:${hash}`;
    let text = this.texts.get(key);
    if (!text) {
      // A peer that asks only first parts must not pin every long text: the oldest goes, and is read again if asked.
      const docKeys = [...this.texts.keys()].filter((k) => k.startsWith('doc:'));
      for (const k of docKeys.slice(0, Math.max(0, docKeys.length - TEXTS_HELD + 1))) this.texts.delete(k);
      text = (async (): Promise<string | CopyNoReason> => {
        const head = await docs.head(hash);
        if (!head) return 'not-here';
        if (!formatMayGoInStartingCopy(head.format)) return 'not-allowed';
        return (await docs.text(hash)) ?? 'not-here';
      })().catch((): CopyNoReason => 'not-here');
      this.texts.set(key, text);
    }
    const got = await text;
    if (isNo(got)) {
      this.texts.delete(key);
      return got;
    }
    const part = partOf(got, ask.after);
    if (!part) return 'not-allowed';
    if (part.next === null) this.texts.delete(key);
    return { part: 'doc', ...part };
  }
}

/**
 * The documents a phone's own language uses, as `takeLibraryDocs` works them out (`docsThisLanguageUses`, with the
 * guides the app offers unless the phone wears a cover): a hash not held here stays on the list, with nothing walked.
 */
export async function docsListOf(library: NearbyLibrary): Promise<string[]> {
  return (await docsWalkOf(library)).list;
}

async function docsWalkOf(library: NearbyLibrary): Promise<{ list: string[]; heads: Map<string, DocHead | null> }> {
  const org = library.org();
  const heads = new Map<string, DocHead | null>();
  if (!org) return { list: [], heads };
  const state = withKeptLinks(library.language(), await library.keptPassageLinks?.());
  const shared = await sharedHashesOf(library.shared);
  for (;;) {
    const list = docsThisLanguageUses(org, state, (h) => heads.get(h) ?? null, { offered: library.worn?.() !== true, shared });
    const fresh = list.filter((h) => !heads.has(h));
    if (fresh.length === 0) return { list, heads };
    for (const h of fresh) heads.set(h, await library.docs.head(h).catch(() => null));
  }
}

/**
 * The documents a phone's own language uses that it does not hold, less those this build cannot read: what a session
 * works out again once its events are in, since they may name a template, flow or material no ask before them covered
 * (2026-11-24, review item 15).
 */
export async function docsLackingOf(library: NearbyLibrary): Promise<string[]> {
  return (await docsLackingSince(library, null)).lacking;
}

/**
 * The same, with those of them a change of choice asked for (`added`, Carl, 2026-12-22): what the choice before it
 * (`was`, null where none was read) left out and the choice now includes. Someone who switched a type on with a
 * teammate near is waiting for that text, and not for text no teammate may have, which was lacking before.
 */
export async function docsLackingSince(library: NearbyLibrary, was: ContentIncludes | null): Promise<{ lacking: string[]; added: string[] }> {
  const { list, heads } = await docsWalkOf(library);
  const unreadable = await library.docs.unreadable?.().catch(() => null) ?? new Set<string>();
  const leftOut = await docsLeftOutOf(library, list, heads);
  const lacking = list.filter((h) => heads.get(h) === null && !unreadable.has(h) && !leftOut.has(h));
  const org = library.org();
  if (!was || !org || lacking.length === 0) return { lacking, added: [] };
  const state = withKeptLinks(library.language(), await library.keptPassageLinks?.());
  const before = docsChoiceLeavesOut(org, state, list, (h) => heads.get(h) ?? null, was);
  return { lacking, added: lacking.filter((h) => before.has(h)) };
}

/** Of a phone's list, the documents its person's choice leaves out (`NearbyLibrary.includes`): none where it has no say. */
export async function docsLeftOutOf(library: NearbyLibrary, list: readonly string[], heads: ReadonlyMap<string, DocHead | null>): Promise<ReadonlySet<string>> {
  const org = library.org();
  const includes = org ? (await library.includes?.().catch(() => null)) ?? null : null;
  if (!org || !includes) return new Set();
  const state = withKeptLinks(library.language(), await library.keptPassageLinks?.());
  return docsChoiceLeavesOut(org, state, list, (h) => heads.get(h) ?? null, includes);
}

/**
 * The library files this phone's language names, from the documents of its list that it holds
 * (`libraryFilesOf`, in each head) and the organization's shared key words' recordings, by hash: what a phone may serve and ask for as reference
 * files in step 7 (docs/nearby-sync-plan.md 5.12, 2026-11-24). Whether one is here, and is not a
 * recording, is the file store's to say.
 */
export async function libraryFilesNamed(library: NearbyLibrary): Promise<{ files: Map<string, LibraryFile>; links: string[] }> {
  const files = new Map<string, LibraryFile>();
  const links = new Set<string>();
  const org = library.org();
  if (!org) return { files, links: [] };
  const { list, heads } = await walkWithHeads(org, withKeptLinks(library.language(), await library.keptPassageLinks?.()), library.docs, await sharedHashesOf(library.shared));
  for (const h of list) {
    const head = heads.get(h);
    for (const f of head?.files ?? []) if (!files.has(f.hash)) files.set(f.hash, f);
    for (const url of head?.links ?? []) links.add(url);
  }
  // The organization's shared key words' recordings, as this phone's copy of the organization names them (2026-12-11,
  // docs/offline-content-plan.md section 8): no document names them, and each phone asks only for those its own copy
  // names. As a key-word list's audio: within the spare room, unless the app says a kept passage's download wants it.
  for (const r of sharedRecordings(org.sharedKeyTerms)) {
    if (isHash(r.blobHash) && SHARED_RECORDING_FORMATS.includes(r.format) && !files.has(r.blobHash)) files.set(r.blobHash, { hash: r.blobHash, format: r.format, kind: 'words' });
  }
  return { files, links: [...links].sort() };
}

/**
 * What a phone took of the documents its language uses from one teammate. `missing`: asked or
 * not held there, and not here after. `capped`: it stopped at a bound (`COPY_DOCS_MAX_COUNT`,
 * `COPY_DOCS_MAX_CHARS`, or a session's `budgetChars`), and the rest comes from the next session or
 * at first contact.
 */
export interface LibraryDocsTaken {
  kept: number; refused: number; missing: number; capped: boolean;
  /**
   * Documents that came whole but this build cannot read (2026-11-24, review item 28): skipped and
   * remembered until the app updates, never counted as refused. Absent when none.
   */
  unreadable?: number;
  /**
   * A starting copy only: the link went while names or documents came, after the copy was whole
   * (2026-11-24, review item 3). The copy stands; what did not come is asked of the next teammate.
   */
  cut?: true;
  /** Names of library items in the app's language kept from the teammate (`takeLabels`, review item 13); absent when none. */
  labels?: number;
  /** Rows of the Bibles other organizations share kept from the teammate (`takeShared`, review item 9); absent when none. */
  shared?: number;
}

/** How a phone asks one teammate for documents. */
export interface LibraryDocsAsk {
  /** The teammate answers `held` (`copy-library`): ask only for what it holds. Else each hash is asked, as an older phone needs. */
  held: boolean;
  /** Characters of documents this session takes at most, past which the rest waits for the next: the Bluetooth pipe's share. */
  budgetChars?: number;
  /** Runs this phone's own reading, which says nothing on the link (the session's stall clock waits). */
  local?<T>(work: () => Promise<T>): Promise<T>;
  /** A dropped link ends the documents with `cut`, keeping the count of what came, rather than throwing (after a whole copy, review item 3). */
  cutOnDrop?: boolean;
  /** The teammate serves the names library items go by (`copy-labels`, review item 13): ask them as well. */
  labels?: boolean;
  /** The teammate serves the rows of the Bibles other organizations share (`copy-shared`, review item 9): ask them first. */
  shared?: boolean;
  /**
   * Every hash the walk found on the language's list, held here or not, added as it is found: what a session compares
   * against once its events are in, to tell whether they named a document no ask covered (2026-11-24, review item 15).
   */
  seen?: Set<string>;
  /**
   * Which of the list a session asks for now (2026-12-07): `setup`, only the few the language is set up with
   * (`docsThisLanguageSetsUp`), right after the events; `rest`, every one it lacks, those first, after the files. Left
   * out, every one in the list's order, as before.
   */
  part?: 'setup' | 'rest';
  /** Each document kept, as it is: a session's progress line counts them, since most come at its end (2026-12-07). */
  onKept?: () => void;
}

/**
 * The documents this language uses that this phone lacks, asked of one teammate and each kept as
 * it comes, what the language names first (`docsThisLanguageUses`' order). A document is kept only
 * if its text hashes to its name, is canonical, validates and its format may go
 * (`admitDoc`). Nothing is asked when nothing is lacking. A teammate that cannot answer one
 * document costs that document, never the session; a dropped link (`OfflineError`) throws. Every
 * character that comes counts against the bounds, kept or not, each text is at most
 * `COPY_DOC_MAX_CHARS`, and a teammate whose text does not check, or runs past its bound, is asked
 * nothing more this time (security review, 2026-11-24). A text that does check, hashing to its
 * name and in canonical form, but that this build cannot read (a format a newer build added) is
 * no forgery: it is skipped, remembered until the app updates (`NearbyDocs.unreadable`), and the
 * rest are still taken (2026-11-24, review item 28).
 */
export async function takeLibraryDocs(
  asker: CopyAsker, library: NearbyLibrary, keep: { sha256: Sha256; limits?: { count: number; chars: number } }, how: LibraryDocsAsk
): Promise<LibraryDocsTaken> {
  const docs: LibraryDocsTaken = { kept: 0, refused: 0, missing: 0, capped: false };
  const org = library.org();
  if (!org) return docs;
  const limits = keep.limits ?? { count: COPY_DOCS_MAX_COUNT, chars: COPY_DOCS_MAX_CHARS };
  const local = how.local ?? (<T>(work: () => Promise<T>) => work());
  const here = new Map<string, DocHead | null>();
  const asked = new Set<string>();
  const skipped = new Set<string>();
  // Documents this build cannot read: never asked for again until the app updates.
  const unreadable = new Set(await local(async () => [...(await library.docs.unreadable?.().catch(() => null) ?? [])]));
  let gotUnreadable = 0;
  let there: Set<string> | null = null;
  let came = 0;
  /** The first parts of documents asked ahead of their turn (review P5). */
  const ahead = new Map<string, Promise<CopyPart | CopyNo>>();
  const offered = library.worn?.() !== true;
  const links = await library.keptPassageLinks?.();
  const shared = await local(() => sharedHashesOf(library.shared));
  // What the person's choice leaves out is not asked for (docs/offline-content-plan.md section 6).
  const includes = await local(async () => (await library.includes?.().catch(() => null)) ?? null);
  // The list and what this phone holds of it, read until the list stops growing.
  const lacking = () => local(async () => {
    for (;;) {
      const state = withKeptLinks(library.language(), links);
      const get = (h: string) => here.get(h) ?? null;
      const list = docsThisLanguageUses(org, state, get, { offered, shared });
      for (const h of list) how.seen?.add(h);
      const fresh = list.filter((h) => !here.has(h));
      if (fresh.length > 0) {
        for (const h of fresh) here.set(h, await library.docs.head(h).catch(() => null));
        continue;
      }
      const leftOut = includes ? docsChoiceLeavesOut(org, state, list, get, includes) : null;
      const wanted = list.filter((h) => here.get(h) === null && !asked.has(h) && !skipped.has(h) && !unreadable.has(h) && !leftOut?.has(h));
      if (!how.part) return wanted;
      // What the language is set up with first (2026-12-07): alone right after the events, ahead of the rest after the files.
      const setsUp = new Set(docsThisLanguageSetsUp(org, state, get));
      const first = wanted.filter((h) => setsUp.has(h));
      return how.part === 'setup' ? first : [...first, ...wanted.filter((h) => !setsUp.has(h))];
    }
  });
  try {
    walk: for (;;) {
      const wanted = await lacking();
      if (wanted.length === 0) break;
      // What the teammate holds. Over the Bluetooth pipe (`budgetChars`) only when this phone lacks enough for the list to be
      // worth it: a few are asked one by one, so a phone that lacks a handful no teammate holds is not sent the whole list
      // every session (review P4).
      if (how.held && there === null && (how.budgetChars === undefined || wanted.length > HELD_WORTH_ASKING)) {
        there = new Set();
        try {
          const heldText = await askText(asker, { part: 'held' }, COPY_HELD_MAX_CHARS);
          // The list counts against what the session may take, as the documents do (review P4).
          came += heldText.length;
          const raw = JSON.parse(heldText) as unknown;
          if (Array.isArray(raw)) for (const h of raw) if (isHash(h)) there.add(h);
        } catch (err) {
          if (err instanceof OfflineError) throw err;
          // A teammate that will not say what it holds gives nothing this time.
        }
      }
      const asking = wanted.filter((h) => there === null || there.has(h));
      for (const hash of wanted) {
        if (there !== null && !there.has(hash)) {
          skipped.add(hash);
          continue;
        }
        const room = Math.min(limits.chars, how.budgetChars ?? Infinity) - came;
        if (docs.kept >= limits.count || room <= 0) {
          docs.capped = true;
          break walk;
        }
        asked.add(hash);
        let text: string;
        // At most one text's bound, and never past what the session may still take. Over the pipe, after the session's
        // first document only what is left of its share (review P4): every session still takes one, so a large one comes
        // in time, and now that documents follow the events it holds none of them up.
        const share = how.budgetChars === undefined || docs.kept + docs.refused + gotUnreadable === 0 ? Infinity : how.budgetChars - came;
        const early = ahead.get(hash);
        ahead.delete(hash);
        const max = Math.min(COPY_DOC_MAX_CHARS, limits.chars - came, share);
        // This one first, so asks go out in the list's order.
        const coming = askText(asker, { part: 'doc', hash }, max, early);
        coming.catch(() => undefined);
        // Over a link that moves files, the first parts of the next few are asked now too (review P5): FIA's 1,525 English
        // guides were as many round trips one after another. The rest of each is asked only in its turn, so a teammate
        // whose text does not check is asked no more than those first parts besides.
        if (how.budgetChars === undefined) {
          const at = asking.indexOf(hash);
          for (const next of asking.slice(at + 1, at + DOCS_AT_ONCE)) {
            if (ahead.has(next) || asked.has(next) || docs.kept + ahead.size + 1 >= limits.count) continue;
            const promise = asker({ part: 'doc', hash: next });
            promise.catch(() => undefined);
            ahead.set(next, promise);
          }
        }
        try {
          text = await coming;
        } catch (err) {
          if (err instanceof OfflineError) throw err;
          // Larger than what is left of the pipe's share: it waits for the next session, where it may come first.
          if (err instanceof CopyRefused && err.reason === 'malformed' && max === share && share < COPY_DOC_MAX_CHARS) {
            came += max;
            docs.capped = true;
            break walk;
          }
          // Past its bound, or out of order: counted as refused, and nothing more is asked of this teammate.
          if (err instanceof CopyRefused && err.reason === 'malformed') {
            came += max;
            docs.refused += 1;
            break walk;
          }
          continue;
        }
        came += text.length;
        const doc = await admitDoc(hash, text, keep.sha256, library.docs.hashText?.bind(library.docs));
        if (doc === 'unreadable') {
          // Whole and genuine, in a format this build cannot read: skipped, remembered until the app updates, and the rest go on.
          unreadable.add(hash);
          gotUnreadable += 1;
          await local(async () => { await library.docs.noteUnreadable?.(hash).catch(() => undefined); });
          continue;
        }
        if (!doc || !(await library.docs.keep(hash, text))) {
          // A text that does not check: this teammate is asked nothing more this time.
          docs.refused += 1;
          break walk;
        }
        here.set(hash, docHeadOf(doc));
        docs.kept += 1;
        how.onKept?.();
      }
    }
  } catch (err) {
    // After a whole copy, a drop ends the documents with what came (review item 3).
    if (!(err instanceof OfflineError) || !how.cutOnDrop) throw err;
    docs.cut = true;
  } finally {
    // Nothing asked ahead is still coming when the session reads the link for its next step; what it brings is not kept.
    await Promise.allSettled([...ahead.values()]);
  }
  docs.missing = [...asked, ...skipped].filter((h) => !here.get(h) && !unreadable.has(h)).length - docs.refused;
  if (gotUnreadable > 0) docs.unreadable = gotUnreadable;
  return docs;
}

/**
 * A teammate's text as a document, only if it hashes to its name, is the canonical text, validates
 * and may go in a copy. Null for a forgery: a wrong hash, or a text that is not JSON in canonical
 * form, which no document named by its hash can be. `unreadable` for a text that hashes to its
 * name and is in canonical form, but that this build cannot read or take (2026-11-24, review item
 * 28): a format a newer build added, as labels@1 was. That is the document the name says, so it is
 * no forgery, only not for this build.
 */
export async function admitDoc(hash: string, text: string, sha256: Sha256, hashText?: (text: string) => Promise<string>): Promise<LibraryDoc | 'unreadable' | null> {
  if (!isHash(hash)) return null;
  const got = hashText ? (await hashText(text)).toLowerCase() : bytesToHex(await sha256(utf8Encode(text)));
  if (got !== hash) return null;
  let doc: unknown;
  try { doc = JSON.parse(text); } catch { return null; }
  let canonical: string;
  try { canonical = canonicalJson(doc); } catch { return null; }
  if (canonical !== text) return null;
  if (validateDoc(doc) !== null) return 'unreadable';
  return mayGoInStartingCopy(doc as LibraryDoc) ? (doc as LibraryDoc) : 'unreadable';
}

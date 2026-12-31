import type { ContentTypeId } from './contentTypes';
import { libraryItems, libraryItemView, type LibraryItemView } from './library';
import { docHeadOf, isHash, mediaFileOf, type DocHead, type LibraryDoc, type LibraryFile } from './libraryDocs';
import type { OrgState } from './org';
import { recommendedFor } from './references';
import type { LanguageState } from './state';

/**
 * The library documents a language uses (docs/nearby-sync-plan.md 5.12, "Documents a language
 * uses"; Carl's answers 6 and 19): what a language's own events name and what is chosen for it,
 * not what it could reach. A starting copy carries these and no other, so a phone that holds a
 * chain cannot read another language's template through it. Since 2026-11-24 that is every
 * document of every format the language uses, publishers' included (FIA's guides and key words,
 * sources), since Carl confirmed the terms: a phone that joined offline does what its inviter's
 * does (docs/decisions/2026-11-24-a-starting-copy-carries-every-library-document-a-language-uses.md).
 */

/**
 * The formats a starting copy may carry: each one this build reads, decided one by one. A table
 * over `LibraryDoc`'s formats, so a format added to the union does not compile until someone
 * decides on it here, and any other string is refused at run time: it still fails closed.
 */
const STARTING_COPY_FORMAT_TABLE: Record<LibraryDoc['format'], true> = {
  'template@1': true, 'template@2': true, 'flow@1': true, 'material@1': true, 'versification@1': true, 'names@1': true,
  'study@1': true, 'study@2': true, 'collection@1': true, 'source@1': true, 'sourceBook@1': true, 'timing@1': true, 'labels@1': true,
  'helps@1': true, 'helpBook@1': true, 'dictionary@1': true, 'dictionaryPart@1': true, 'dictionaryBook@1': true
};

export const STARTING_COPY_FORMATS = Object.keys(STARTING_COPY_FORMAT_TABLE) as readonly LibraryDoc['format'][];

/** May a document of this format go in a starting copy? One this build reads (`STARTING_COPY_FORMAT_TABLE`). */
export function formatMayGoInStartingCopy(format: unknown): boolean {
  return typeof format === 'string' && Object.prototype.hasOwnProperty.call(STARTING_COPY_FORMAT_TABLE, format);
}

/** May this document go in a starting copy? Its format is one this build reads (`STARTING_COPY_FORMAT_TABLE`). */
export function mayGoInStartingCopy(doc: LibraryDoc | null | undefined): boolean {
  return typeof doc === 'object' && doc !== null && formatMayGoInStartingCopy(doc.format);
}

/**
 * The formats a library file may take between teammates' phones: audio and pictures, and never a
 * name that is not media, so a carried build's file can never be one (Carl, 2026-11-24). A film
 * was never one either until 2026-12-11; since then a film's phone copy goes as an MP4, named only
 * where a document names a film (`kind: 'film'` below), never as one of these.
 */
const LIBRARY_FILE_FORMATS: ReadonlySet<string> = new Set(['m4a', 'mp3', 'ogg', 'aac', 'wav', 'jpg', 'png', 'webp', 'gif']);
/**
 * Formats a library file may take only where a document names audio: the web guide editor keeps
 * recorded step audio as webm, which phones play. A webm elsewhere may be a film, so it never moves
 * as a picture (2026-11-24).
 */
const LIBRARY_AUDIO_ONLY_FORMATS: ReadonlySet<string> = new Set(['webm']);

/**
 * The files a library document names by hash that a phone reads as the app does, and that may go
 * between teammates' phones (docs/nearby-sync-plan.md 5.12, 2026-11-24): a team's guide's step and
 * word audio (webm too, as the web editor records it) and the phone's copy of each picture, map and
 * illustration (`study@2`), and a
 * key-word list's audio that has no address (`material@1`, as `useKeyWordAudio` reads it), and a
 * source book's chapter audio (`sourceBook@1`, `kind: 'source'`), which moves only for chapters a
 * phone's kept passages want. Since 2026-12-11 (docs/offline-content-plan.md section 8) also a
 * key-word list's audio that has an address beside its hash, and a film's phone copy with its
 * still picture (`kind: 'film'`: a guide's, a dictionary article's), which only a phone whose kept
 * passages' downloads include videos takes. Since 2026-12-18 also the phone's copy of a key-word
 * list's word's picture (`kind: 'words'`, as its audio) and its videos as films. Never a film that has no phone copy, and not a file
 * named only by its address (`libraryLinksOf`). Sorted by hash, with no repeats.
 */
export function libraryFilesOf(doc: LibraryDoc): LibraryFile[] {
  const out = new Map<string, LibraryFile>();
  const add = (f: LibraryFile | undefined, audio = false) => {
    if (f && isHash(f.hash) && (LIBRARY_FILE_FORMATS.has(f.format) || (audio && LIBRARY_AUDIO_ONLY_FORMATS.has(f.format)))) out.set(f.hash, f);
  };
  // A film as a phone keeps it (the app's `guideFilmsOf`, `videoFilesOf`): its phone copy, an MP4, and its still
  // picture when that is kept by hash. A film with no phone copy is never kept whole, so it is not here. A file
  // something else already named keeps that kind.
  const film = (v: { lowHash?: string | undefined; poster?: string | undefined } | undefined) => {
    if (!v || !isHash(v.lowHash)) return;
    if (!out.has(v.lowHash)) out.set(v.lowHash, { hash: v.lowHash, format: 'mp4', kind: 'film' });
    if (isHash(v.poster) && !out.has(v.poster)) out.set(v.poster, { hash: v.poster, format: 'jpg', kind: 'film' });
  };
  switch (doc.format) {
    case 'study@2':
      for (const s of doc.steps ?? []) add(mediaFileOf(s.audio, 'audio', true), true);
      for (const r of doc.resources ?? []) for (const m of r.media ?? []) if (m.kind !== 'video') add(mediaFileOf(m.file, 'image', true));
      for (const t of doc.terms ?? []) add(mediaFileOf(t.audio, 'audio', true), true);
      for (const r of doc.resources ?? []) for (const m of r.media ?? []) if (m.kind === 'video') film(m.file);
      break;
    case 'material@1':
      // With or without an address beside it: LangQuest's copy by hash is what phones keep and pass on (2026-12-11).
      for (const w of doc.terms ?? []) { const f = mediaFileOf(w.audio, 'audio', false); add(f ? { ...f, kind: 'words' } : undefined, true); }
      // Its words' pictures, as a phone keeps them (the phone's copy), as its audio; its videos as a guide's films (2026-12-18).
      for (const w of doc.terms ?? []) {
        for (const m of w.media ?? []) {
          if (m.kind === 'video') { film(m); continue; }
          const f = mediaFileOf(m, 'image', true);
          if (f && !out.has(f.hash)) add({ ...f, kind: 'words' });
        }
      }
      break;
    case 'dictionaryPart@1':
      for (const e of doc.entries ?? []) {
        film(e.video);
        if (e.audio) add({ hash: e.audio.hash, format: e.audio.format, kind: 'words' }, true);
      }
      break;
    case 'helpBook@1':
      // A picture on verses (UBS's) that LangQuest keeps a copy of (2026-12-11): as a key-word list's audio, it comes
      // within the spare room or as a kept passage's file.
      for (const r of doc.rows ?? []) if (r.pictureFile) add({ hash: r.pictureFile.hash, format: r.pictureFile.format === 'jpeg' ? 'jpg' : r.pictureFile.format, kind: 'words' });
      for (const r of doc.rows ?? []) if (r.audio) add({ hash: r.audio.hash, format: r.audio.format, kind: 'words' }, true);
      break;
    case 'sourceBook@1':
      // As the app keeps a chapter it downloads (sources/offlineModel.ts `audioFormatOf`): MP3 unless the document says m4a or wav.
      for (const c of doc.chapters ?? []) {
        const a = c.audio;
        if (a?.hash) add({ hash: a.hash, format: a.format === 'm4a' || a.format === 'wav' ? a.format : 'mp3', kind: 'source' });
      }
      break;
    default:
      break;
  }
  return [...out.values()].sort((a, b) => (a.hash < b.hash ? -1 : a.hash > b.hash ? 1 : 0));
}

/** A web address's file extension, as the app names a kept study file (study/studyFiles.ts `hashedName`). */
const LINK_EXT = /\.([a-z0-9]{2,4})(?:[?#]|$)/i;

/** The format a file kept by address takes, from its address, when it may go between phones: an https address of audio or a picture. */
export function libraryLinkFormat(url: string): string | null {
  if (!/^https:\/\/[^/\s]+\/\S*$/.test(url) || url.length > 2048) return null;
  const ext = LINK_EXT.exec(url)?.[1]?.toLowerCase().replace(/^jpeg$/, 'jpg') ?? '';
  return LIBRARY_FILE_FORMATS.has(ext) ? ext : null;
}

/**
 * The web addresses of files a guide names that a phone keeps by address in its study folder
 * (2026-11-24): what the app takes along for a passage kept offline (`studyUrls`), each step's
 * audio, each picture, map and illustration, and each word's audio, never a film. FIA's guides
 * (`study@1`) name nothing else, and a team's or FIA's (`study@2`) may name an address beside a
 * file: such an address is here only when the file is not one `libraryFilesOf` names, since a file
 * named by hash goes by hash and is checked (2026-12-11). Only https addresses of audio and
 * pictures (`libraryLinkFormat`). A key-word list's audio goes by its hash, never by address, so
 * it is not here. Sorted, with no repeats.
 */
export function libraryLinksOf(doc: LibraryDoc): string[] {
  const out = new Set<string>();
  const add = (url: string | undefined) => {
    if (typeof url === 'string' && libraryLinkFormat(url)) out.add(url);
  };
  switch (doc.format) {
    case 'study@1':
      for (const s of doc.steps ?? []) add(s.audio?.url);
      for (const r of doc.resources ?? []) for (const m of r.media ?? []) if (m.kind !== 'video') add(m.url);
      for (const t of doc.terms ?? []) add(t.audioUrl);
      break;
    case 'study@2': {
      // An address beside a file `libraryFilesOf` names is not passed by address (2026-12-11, docs/offline-content-plan.md
      // section 8): the file goes by the hash of LangQuest's copy, which the receiving phone checks, not on the
      // teammate's word.
      const byHash = (ref: Parameters<typeof mediaFileOf>[0], kind: 'audio' | 'image') => {
        const f = mediaFileOf(ref, kind, true);
        return !!f && isHash(f.hash) && (LIBRARY_FILE_FORMATS.has(f.format) || (kind === 'audio' && LIBRARY_AUDIO_ONLY_FORMATS.has(f.format)));
      };
      for (const s of doc.steps ?? []) if (!byHash(s.audio, 'audio')) add(s.audio?.url);
      for (const r of doc.resources ?? []) for (const m of r.media ?? []) if (m.kind !== 'video' && !byHash(m.file, 'image')) add(m.file?.url);
      for (const t of doc.terms ?? []) if (!byHash(t.audio, 'audio')) add(t.audio?.url);
      break;
    }
    default:
      break;
  }
  return [...out].sort();
}

/**
 * A document's head with the files it names (`libraryFilesOf`, `libraryLinksOf`), as a phone's
 * walk reads it: the web, which passes nothing between phones, never carries this.
 */
/**
 * The shape of `nearbyDocHeadOf`'s heads, which a phone keeps on disk (review P6): raised whenever
 * what it or `docHeadOf` puts in a head changes, so heads kept by an older build are read again.
 * 2: a guide set's `set` (review P13). 3: a key-word list's audio says `kind: 'words'` (2026-12-09).
 * 4: `always`, what comes whatever a person leaves out of a download (2026-12-11). 5: films' phone copies and still
 * pictures, a key-word list's audio that has an address beside its hash and a picture on verses' copy are files too,
 * and an address beside a file named by hash is no longer a link (2026-12-11).
 * 6: a recorded note or article also brings its audio.
 */
export const NEARBY_HEAD_VERSION = 6;

export function nearbyDocHeadOf(doc: LibraryDoc): DocHead {
  let files: LibraryFile[];
  let links: string[];
  try {
    files = libraryFilesOf(doc);
  } catch {
    files = [];
  }
  try {
    links = libraryLinksOf(doc);
  } catch {
    links = [];
  }
  return { ...docHeadOf(doc), files, links };
}

type OrgLibrary = Pick<OrgState, 'library' | 'recommendations'>;

const own = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/** The view of an item a language chose: the organization's own, a copy of a publisher's, or one it follows (2026-11-24). */
function chosen(org: OrgLibrary, itemId: string): LibraryItemView | null {
  if (!own(org.library, itemId)) return null;
  return libraryItemView(org.library, itemId);
}

/**
 * What a language's own state names, sorted, with no repeats, and only hashes: its template and
 * every template it has used, its flow, its book names; each item recommended to it and not
 * hidden, or linked to a passage, at its current version unless archived; and each item helping
 * on a check, at its current version, archived or not, as the screens that read them do.
 */
export function docsThisLanguageNames(org: OrgLibrary, state: LanguageState): string[] {
  const out = new Set<string>();
  const add = (h: unknown) => { if (isHash(h)) out.add(h); };
  add(state.template?.value.docHash);
  for (const h of Object.keys(state.templateHistory ?? {})) add(h);
  add(state.flow?.value.docHash);
  add(state.bookNamesFrom?.value.docHash);
  const picked = new Set(recommendedFor(org.recommendations, state).keys());
  for (const links of Object.values(state.passageLinks ?? {})) for (const [itemId, r] of Object.entries(links)) if (r.value === true) picked.add(itemId);
  for (const itemId of picked) {
    const view = chosen(org, itemId);
    if (view && !view.archived) add(view.current);
  }
  for (const helps of Object.values(state.checkHelps ?? {})) {
    for (const [key, r] of Object.entries(helps)) {
      if (r.value !== true || !key.startsWith('item:')) continue;
      add(chosen(org, key.slice(5))?.current);
    }
  }
  return [...out].sort();
}

/** The formats a study guide comes in: what the app shows from the rest of the organization's library. */
const GUIDE_FORMATS: readonly LibraryDoc['format'][] = ['study@1', 'study@2', 'collection@1'];

/**
 * What the app offers a passage's study guide from beyond what the language chose
 * (apps/mobile/src/reference/offered.ts `guideOffer`): the current version of every material in
 * the organization's library, its own, copied or followed, not archived and not hidden by the
 * language. Only its guides count (`GUIDE_FORMATS`), since the app shows nothing else of these
 * (Carl, 2026-11-24: a phone that joined offline shows what its inviter's does). Sorted hashes,
 * less what `docsThisLanguageNames` already names.
 */
export function guidesThisLanguageOffers(org: OrgLibrary, state: LanguageState): string[] {
  const named = new Set(docsThisLanguageNames(org, state));
  const hidden = (itemId: string) => state.languageReferences?.[itemId]?.value === 'hidden';
  const out = new Set<string>();
  for (const view of libraryItems(org.library, 'material')) {
    if (view.archived || !isHash(view.current) || hidden(view.itemId) || named.has(view.current!)) continue;
    out.add(view.current!);
  }
  return [...out].sort();
}

const GUIDES: ReadonlySet<string> = new Set(GUIDE_FORMATS);
/** What a shared Bible's walk follows below it: its books, its numbering and its books' timings. */
const SHARED_BELOW: ReadonlySet<string> = new Set(['sourceBook@1', 'versification@1', 'timing@1']);
/**
 * The most documents the shared Bibles put on a language's list, whatever their rows name: a few Bibles of 66 to 81
 * books each, with their numbering and timings, fit (security review, 2026-11-24).
 */
export const SHARED_DOCS_MAX = 2_000;

/**
 * The documents a starting copy for this language may carry: walked from
 * `docsThisLanguageNames`, then from `guidesThisLanguageOffers`, of which only guides are kept and
 * walked (a document of another format leaves the list, and is not walked). A hash `get` cannot
 * answer stays on the list, with nothing to walk, so a newcomer knows to ask for it. A document
 * `mayGoInStartingCopy` refuses, or one this build cannot read through, leaves the list and is not
 * walked. Any other stays, and what it refers to (a template's or a material's numbering, a
 * collection's guides) goes by the same rule. What the language names and what that refers to
 * come first, sorted, then other organizations' shared Bibles the team reads (`opts.shared`, only
 * a `source@1` and its books; 2026-11-24 review, item 9), then the offered guides and theirs,
 * sorted: a phone that can take only some this time takes what the language chose first. The
 * sender and the newcomer work out the same list.
 */
export function docsThisLanguageUses(
  org: OrgLibrary, state: LanguageState, get: (hash: string) => DocHead | null | undefined, opts: { offered?: boolean; shared?: readonly string[] } = {}
): string[] {
  const seen = new Set<string>();
  const walk = (
    roots: readonly string[], keep: (head: DocHead, hash: string) => boolean, o: { below?: ReadonlySet<string>; max?: number } = {}
  ): string[] => {
    const out = new Set<string>();
    const root = new Set(roots);
    const queue = [...roots];
    while (queue.length > 0 && out.size < (o.max ?? Infinity)) {
      const hash = queue.pop()!;
      if (seen.has(hash)) continue;
      seen.add(hash);
      const head = get(hash);
      if (head === null || head === undefined) {
        out.add(hash);
        continue;
      }
      // A document this build cannot read through is left out, as a format it does not know is; below a root, only the
      // formats `below` names when it says.
      if (!formatMayGoInStartingCopy(head.format) || head.refs === null || (root.has(hash) && !keep(head, hash))) continue;
      if (!root.has(hash) && o.below && !o.below.has(head.format)) continue;
      out.add(hash);
      for (const r of head.refs) if (isHash(r) && !seen.has(r)) queue.push(r);
    }
    return [...out].sort();
  };
  // What the language chose, and what that refers to, first: a document it names counts whatever else offers it.
  const named = walk(docsThisLanguageNames(org, state), () => true);
  // Then the guides the app offers from the rest of the library: a guide counts, nothing else does, and what a guide refers to as ever.
  // `offered: false` (a phone under a cover taking documents) leaves them out: only what the language itself names.
  if (opts.offered === false) return named;
  // Other organizations' shared Bibles the team reads (`shared`, the app's list of them; 2026-11-24 review, item 9), and their books:
  // a source counts, nothing else does. Before the guides: a team with no Bible of its own reads these.
  // Named by a teammate's rows until the server's list replaces them (security review, 2026-11-24): a source's own books,
  // numbering and timings only, and no more than `SHARED_DOCS_MAX` in all.
  const shared = walk([...(opts.shared ?? [])].filter(isHash).sort(), (head) => head.format === 'source@1', { below: SHARED_BELOW, max: SHARED_DOCS_MAX });
  // A guide set's languages the team did not choose stay out, as the app leaves them out (`chosenOnly`, review P13): once a
  // language recommends one member of a set from a publisher, the set's other members from that publisher are not offered.
  const views = libraryItems(org.library, 'material');
  const originOf = new Map(views.flatMap((v) => (v.current ? [[v.current, v.subscription?.sourceOrgId ?? v.copiedFrom?.orgId ?? '']] as const : [])));
  const chosenSets = new Set<string>();
  for (const itemId of recommendedFor(org.recommendations, state).keys()) {
    const current = chosen(org, itemId)?.current;
    const head = current ? get(current) : null;
    if (current && head?.set) chosenSets.add(`${originOf.get(current) ?? ''}|${head.set}`);
  }
  const offered = (head: DocHead, hash: string) => GUIDES.has(head.format) && !(head.set && chosenSets.has(`${originOf.get(hash) ?? ''}|${head.set}`));
  return [...named, ...shared, ...walk(guidesThisLanguageOffers(org, state), offered)];
}

/**
 * The documents whose references a screen reads one passage or one book at a time, as the app fetches them online
 * (apps/mobile/src/library/docStore.ts `loadDocs`): a guide collection's guides, a Bible's books and timings, a set of
 * study notes' books, a dictionary's parts. What lies below them is most of a language's list: FIA's English guides
 * alone are over 1,500 documents.
 */
const READ_A_PASSAGE_AT_A_TIME: ReadonlySet<string> = new Set(['collection@1', 'source@1', 'helps@1', 'dictionary@1']);

/**
 * The few documents a language is set up with (2026-12-07): what it names (`docsThisLanguageNames`: its templates,
 * flow and book names, and the items it chose) and what those refer to, such as a template's numbering, but nothing
 * below a guide collection, a Bible, study notes or a dictionary (`READ_A_PASSAGE_AT_A_TIME`). Every one is on
 * `docsThisLanguageUses`' list. A session asks for these right after the events, which may name a new one, and for the
 * rest of the list after the files. A hash `get` cannot answer stays, with nothing to walk. Sorted, with no repeats.
 */
export function docsThisLanguageSetsUp(org: OrgLibrary, state: LanguageState, get: (hash: string) => DocHead | null | undefined): string[] {
  const out = new Set<string>();
  const seen = new Set<string>();
  const queue = [...docsThisLanguageNames(org, state)];
  while (queue.length > 0) {
    const hash = queue.pop()!;
    if (seen.has(hash)) continue;
    seen.add(hash);
    const head = get(hash);
    if (head === null || head === undefined) {
      out.add(hash);
      continue;
    }
    // As `docsThisLanguageUses` walks: a format this build cannot read through is left out, with what only it names.
    if (!formatMayGoInStartingCopy(head.format) || head.refs === null) continue;
    out.add(hash);
    if (READ_A_PASSAGE_AT_A_TIME.has(head.format)) continue;
    for (const r of head.refs) if (isHash(r) && !seen.has(r)) queue.push(r);
  }
  return [...out].sort();
}

/**
 * The types that need what lies below a head read a passage at a time: what a person's choice is asked about. Any one
 * of them brings the text: a Bible's book names its recordings and a guide its films, so a person who takes only those
 * needs the documents too, as the app reads them online (`bookHashesFor`, StudyPrefetch.tsx).
 */
const BELOW_TYPES: Readonly<Record<string, readonly ContentTypeId[]>> = {
  'collection@1': ['guides', 'videos'], 'source@1': ['bible-text', 'bible-audio'], 'helps@1': ['helps'], 'dictionary@1': ['helps']
};

/** Is this the format of an item's head, with its documents below it read a passage at a time (a Bible, a guide collection, study notes, a dictionary)? */
export function isItemHeadFormat(format: unknown): boolean {
  return typeof format === 'string' && Object.prototype.hasOwnProperty.call(BELOW_TYPES, format);
}

/**
 * The documents of a language's list (`docsThisLanguageUses`) that a person's choice leaves out
 * (docs/offline-content-plan.md section 6): what lies below a guide collection, a Bible, study
 * notes or a dictionary (`READ_A_PASSAGE_AT_A_TIME`) whose item the choice does not include for
 * any type that needs it (`BELOW_TYPES`). A phone does not ask a teammate for these. The head itself always comes, so the
 * download's list can name the item, with its numbering and a dictionary's indexes
 * (`DocHead.always`), so the list can say which of its documents some passages need; and so
 * does an item that is one document (a single guide, a list of key words). A document the language is set up with (`docsThisLanguageSetsUp`: its
 * template's numbering, say), or one an included item also names, stays. `includes` is asked
 * with the item's id, or none for a Bible another organization shares that is no item here.
 */
export function docsChoiceLeavesOut(
  org: OrgLibrary, state: LanguageState, list: readonly string[], get: (hash: string) => DocHead | null | undefined,
  includes: (type: ContentTypeId, itemId: string | undefined) => boolean
): Set<string> {
  const itemOf = new Map<string, string>();
  for (const view of libraryItems(org.library)) if (view.current && !itemOf.has(view.current)) itemOf.set(view.current, view.itemId);
  const out = new Set<string>();
  const kept = new Set<string>();
  for (const root of list) {
    const head = get(root);
    const types = head ? BELOW_TYPES[head.format] : undefined;
    if (!head || !types || !head.refs) continue;
    const to = types.some((type) => includes(type, itemOf.get(root))) ? kept : out;
    // Everything below it: a Bible's books and their timings, a collection's guides.
    const seen = new Set<string>([root, ...(head.always ?? [])]);
    const queue = head.refs.filter((r) => isHash(r) && !seen.has(r));
    while (queue.length > 0) {
      const hash = queue.pop()!;
      if (seen.has(hash)) continue;
      seen.add(hash);
      to.add(hash);
      for (const r of get(hash)?.refs ?? []) if (isHash(r) && !seen.has(r)) queue.push(r);
    }
  }
  if (out.size === 0) return out;
  for (const hash of docsThisLanguageSetsUp(org, state, get)) out.delete(hash);
  for (const hash of kept) out.delete(hash);
  return out;
}

/**
 * What a `labels@1` set names of this language's library (decision 195; 2026-11-24, review item
 * 13): each item of the organization's library that follows another organization's item and
 * whose current version, or any version it recorded, is among `used` (`docsThisLanguageUses`'
 * list), as `${sourceOrgId}/${sourceItemId}`, the key a set's names go by. With no `used`, every
 * item the organization follows. A phone passes a teammate only these of the names it keeps, so
 * nothing says what another language chose. Sorted, with no repeats.
 */
export function labelKeysOf(org: Pick<OrgState, 'library'>, used?: Iterable<string>): string[] {
  const hashes = used === undefined ? null : new Set(used);
  const out = new Set<string>();
  for (const itemId of Object.keys(org.library)) {
    const view = libraryItemView(org.library, itemId);
    const sub = view?.subscription;
    if (!view || !sub) continue;
    if (hashes === null || (view.current !== null && hashes.has(view.current)) || view.versions.some((v) => hashes.has(v.docHash))) out.add(`${sub.sourceOrgId}/${sub.sourceItemId}`);
  }
  return [...out].sort();
}

/** The older versions of one item a phone serves a teammate at most: a few, since a teammate behind is behind by one or two (review item 17). */
const OLDER_VERSIONS_SERVED = 4;

/**
 * The older versions of the items on a language's list (`docsThisLanguageUses`), as the
 * organization's library records them, newest first and at most `perItem` an item: what a phone
 * also serves a teammate whose organization data is behind, which asks for the version its own
 * data names (2026-11-24, review item 17). An item this organization follows records only its
 * newest pin, so its older versions come from what the phone noted of its earlier lists instead.
 * Never one already on the list. Sorted, with no repeats.
 */
export function olderVersionsOf(org: Pick<OrgState, 'library'>, list: Iterable<string>, perItem = OLDER_VERSIONS_SERVED): string[] {
  const on = new Set(list);
  const out = new Set<string>();
  for (const itemId of Object.keys(org.library)) {
    const view = libraryItemView(org.library, itemId);
    if (!view || !((view.current !== null && on.has(view.current)) || view.versions.some((v) => on.has(v.docHash)))) continue;
    let n = 0;
    for (const v of [...view.versions].reverse()) {
      if (n >= perItem) break;
      if (on.has(v.docHash) || !isHash(v.docHash)) continue;
      out.add(v.docHash);
      n += 1;
    }
  }
  return [...out].sort();
}

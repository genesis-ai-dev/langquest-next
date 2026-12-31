import { isHash, mediaFileOf, type LibraryDoc } from './libraryDocs';

/**
 * The types of reference material a person includes in a download or leaves out
 * (docs/offline-content-plan.md section 3,
 * docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md):
 * by what the material is for, so that any material added later fits one.
 *
 * This table is the only place a type is named. The download's sheet, the admins' switches,
 * the size table and the offer between phones read it, and a type's id is a plain word in
 * events, saved choices and messages. Adding a type is an entry here, a line in the server's
 * check and its name in the catalogs; no event changes shape.
 */
export interface ContentType {
  /** A plain word, kept for good once shipped: events and saved choices hold it. */
  id: string;
  /** The catalog key of its name. */
  nameKey: string;
  /** Whether a person's switch for it is on in their first list. */
  startsOn: boolean;
  /** Whether a language offers it until its admin chooses. An organization offers every type until its admin chooses. */
  languageStartsOn: boolean;
  /**
   * The type it was split from: until an admin or a person chooses for this one, it takes
   * what they chose for that one, so a split resets nobody's settings.
   */
  from?: string;
}

/** In the order a list shows them. */
export const CONTENT_TYPES = [
  // The Bible, to read: sources' text, and the timings that join a text to a recording.
  { id: 'bible-text', nameKey: 'contentTypes.name.bibleText', startsOn: true, languageStartsOn: true },
  // The Bible, to hear or watch. The largest material by far, and Bible Brain's may not be passed on.
  { id: 'bible-audio', nameKey: 'contentTypes.name.bibleAudio', startsOn: true, languageStartsOn: true },
  // What leads someone through a passage step by step, with its pictures and step recordings.
  { id: 'guides', nameKey: 'contentTypes.name.guides', startsOn: true, languageStartsOn: true },
  // What explains a verse, a word or a place: notes, question sets, dictionaries, lexicons, key-word lists, pictures.
  { id: 'helps', nameKey: 'contentTypes.name.helps', startsOn: true, languageStartsOn: true },
  // A film any of the above shows. Off until a language's admin turns it on (Caleb, 2026-12-09), and until a person does.
  { id: 'videos', nameKey: 'contentTypes.name.videos', startsOn: false, languageStartsOn: false }
] as const satisfies readonly ContentType[];

export type ContentTypeId = (typeof CONTENT_TYPES)[number]['id'];

const BY_ID: ReadonlyMap<string, ContentType> = new Map(CONTENT_TYPES.map((t) => [t.id, t]));

/** The type with this id, or null for one this build does not know: a newer app's, which this one shows no row for. */
export function contentType(id: unknown): ContentType | null {
  return typeof id === 'string' ? BY_ID.get(id) ?? null : null;
}

/** Is this a type's id as this build knows them? */
export function isContentTypeId(id: unknown): id is ContentTypeId {
  return contentType(id) !== null;
}

/**
 * A type's id as an event or a message may carry it, from this build or a later one: a short
 * lowercase word with hyphens. Looser than `isContentTypeId` on purpose, so an older app keeps
 * a setting for a type it does not know and a newer one finds it there.
 */
export function contentTypeIdReads(id: unknown): id is string {
  return typeof id === 'string' && /^[a-z][a-z0-9-]{0,31}$/.test(id);
}

/**
 * The type a document's own text belongs to, or `setup` for what a language is set up with
 * (its template, flow, numbering, book names and labels), which is not reference material:
 * it is a few small documents and always comes. A table over `LibraryDoc`'s formats, so a
 * format added to the union does not compile until someone gives it a type here.
 */
const FORMAT_TYPE: Record<LibraryDoc['format'], ContentTypeId | 'setup'> = {
  'template@1': 'setup', 'template@2': 'setup', 'flow@1': 'setup', 'versification@1': 'setup', 'names@1': 'setup', 'labels@1': 'setup',
  'source@1': 'bible-text', 'sourceBook@1': 'bible-text', 'timing@1': 'bible-text',
  'study@1': 'guides', 'study@2': 'guides', 'collection@1': 'guides',
  'material@1': 'helps', 'helps@1': 'helps', 'helpBook@1': 'helps',
  'dictionary@1': 'helps', 'dictionaryPart@1': 'helps', 'dictionaryBook@1': 'helps'
};

/** Every document format this build gives a type, for the test that holds the table whole. */
export const CONTENT_FORMATS = Object.keys(FORMAT_TYPE) as readonly LibraryDoc['format'][];

/** The type of a document's text by its format; null for a format this build does not read. */
export function contentTypeOfFormat(format: unknown): ContentTypeId | 'setup' | null {
  return typeof format === 'string' && Object.prototype.hasOwnProperty.call(FORMAT_TYPE, format) ? FORMAT_TYPE[format as LibraryDoc['format']] : null;
}

/** What a file is in the document that names it. */
export type ContentFileRole = 'audio' | 'picture' | 'film' | 'poster';

/**
 * A file a document names, with the type it downloads under. Named by `hash` where LangQuest's
 * file store holds it, else by `url`; one that has both says both, and the hash is what a phone
 * keeps and passes on. `bytes` where the document says the size.
 */
export interface ContentFile {
  type: ContentTypeId;
  role: ContentFileRole;
  hash?: string;
  url?: string;
  /** The file's format as the store names it (`mp3`, `jpg`, `mp4`), where it is named by hash. */
  format?: string;
  bytes?: number;
  /** A source book's chapter, so a size can be said a chapter at a time. */
  chapter?: number;
}

const HTTPS = /^https:\/\/[^/\s]+\/\S*$/;
const web = (url: unknown): string | undefined => (typeof url === 'string' && url.length <= 2048 && HTTPS.test(url) ? url : undefined);
const size = (n: unknown): number | undefined => (typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined);

/** One film's phone copy and its still picture: a phone never keeps a film whole, so one with no phone copy is an address only. */
function film(out: ContentFile[], v: { url?: string | undefined; lowHash?: string | undefined; lowBytes?: number | undefined; poster?: string | undefined } | undefined): void {
  if (!v) return;
  const url = web(v.url);
  const bytes = size(v.lowBytes);
  if (isHash(v.lowHash)) out.push({ type: 'videos', role: 'film', hash: v.lowHash, format: 'mp4', ...(url ? { url } : {}), ...(bytes ? { bytes } : {}) });
  else if (url) out.push({ type: 'videos', role: 'film', url });
  if (isHash(v.poster)) out.push({ type: 'videos', role: 'poster', hash: v.poster, format: 'jpg' });
  else if (web(v.poster)) out.push({ type: 'videos', role: 'poster', url: v.poster! });
}

/**
 * Every file a document names, each with its type and each once: what a download of that type
 * fetches beside the document's own text (`contentTypeOfFormat`). Wider than `libraryFilesOf`
 * and `libraryLinksOf` (libraryInUse.ts), which say what may pass between phones today: this
 * names films, files named only by address, and pictures of a set too, since each is someone's
 * to include or leave out. Never throws on a document that passed `validateDoc`.
 */
export function contentFilesOf(doc: LibraryDoc): ContentFile[] {
  const out: ContentFile[] = [];
  const media = (type: ContentTypeId, role: 'audio' | 'picture', ref: { url?: string | undefined; hash?: string; lowHash?: string; format?: string; bytes?: number } | undefined) => {
    if (!ref) return;
    const bytes = size(ref.bytes);
    const more = bytes ? { bytes } : {};
    const stored = mediaFileOf({ ...(ref.hash ? { hash: ref.hash } : {}), ...(ref.lowHash ? { lowHash: ref.lowHash } : {}), ...(ref.format ? { format: ref.format } : {}) }, role === 'audio' ? 'audio' : 'image', true);
    const url = web(ref.url);
    if (stored && isHash(stored.hash)) out.push({ type, role, hash: stored.hash, format: stored.format, ...(url ? { url } : {}), ...more });
    else if (url) out.push({ type, role, url, ...more });
  };
  switch (doc.format) {
    case 'sourceBook@1':
      for (const c of doc.chapters ?? []) {
        const a = c.audio;
        if (!a) continue;
        // As the app keeps a chapter it downloads (sources/offlineModel.ts `audioFormatOf`): MP3 unless the document says m4a or wav.
        const format = a.format === 'm4a' || a.format === 'wav' ? a.format : 'mp3';
        const url = web(a.url);
        const bytes = size(a.bytes);
        const more = { ...(bytes ? { bytes } : {}), chapter: c.chapter };
        if (isHash(a.hash)) out.push({ type: 'bible-audio', role: 'audio', hash: a.hash, format, ...(url ? { url } : {}), ...more });
        else if (url) out.push({ type: 'bible-audio', role: 'audio', url, ...more });
      }
      break;
    case 'study@1':
      for (const s of doc.steps ?? []) media('guides', 'audio', s.audio);
      for (const r of doc.resources ?? []) {
        for (const m of r.media ?? []) {
          if (m.kind === 'video') film(out, { url: m.url });
          else media('guides', 'picture', { url: m.url });
        }
      }
      for (const t of doc.terms ?? []) media('guides', 'audio', t.audioUrl ? { url: t.audioUrl } : undefined);
      break;
    case 'study@2':
      for (const s of doc.steps ?? []) media('guides', 'audio', s.audio);
      for (const r of doc.resources ?? []) {
        for (const m of r.media ?? []) {
          if (m.kind === 'video') film(out, m.file);
          else media('guides', 'picture', m.file);
        }
      }
      for (const t of doc.terms ?? []) media('guides', 'audio', t.audio);
      break;
    case 'material@1':
      for (const w of doc.terms ?? []) {
        media('helps', 'audio', w.audio);
        for (const m of w.media ?? []) {
          if (m.kind === 'picture') media('helps', 'picture', m);
        }
      }
      break;
    case 'helpBook@1':
      // LangQuest's copy when the row names one: as it is, not a phone's smaller copy, since the importer keeps one file.
      for (const r of doc.rows ?? []) media('helps', 'picture', r.picture ? { url: r.picture, ...(r.pictureFile ?? {}) } : undefined);
      for (const r of doc.rows ?? []) media('helps', 'audio', r.audio);
      break;
    case 'dictionaryPart@1':
      for (const e of doc.entries ?? []) {
        film(out, e.video);
        media('helps', 'audio', e.audio);
      }
      break;
    default:
      break;
  }
  const seen = new Set<string>();
  return out.filter((f) => {
    const key = f.hash ?? f.url ?? '';
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * What a licence lets a phone do with an item's material: `keep` it for offline, and `pass` it
 * to a teammate's phone. Only a licence takes either away (Carl, 2026-12-11).
 */
export interface ContentRights {
  keep: boolean;
  pass: boolean;
  /** May it reach people outside the organization that holds it (another organization's teams)? */
  leaveOrganization: boolean;
}

const OPEN: ContentRights = { keep: true, pass: true, leaveOrganization: true };

/**
 * An item's rights, from its id and, for a source, its document:
 *
 * - Bible Brain (a `source@1` whose provider is `biblebrain`): kept only where FCBH's
 *   `/download` allows (`offline: 'allowed'`), inside the app, and never passed on
 *   (docs/reference-material.md, Bible Brain).
 * - A DBL Bible (an item id that starts `dbl.`): kept and passed between its organization's
 *   phones, and never leaves that organization
 *   (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md).
 * - Everything else is under a licence that allows all three.
 */
export function contentRightsOf(item: { itemId?: string | undefined; doc?: Pick<LibraryDoc, 'format'> | null | undefined }): ContentRights {
  const doc = item.doc;
  if (doc?.format === 'source@1') {
    const source = doc as Extract<LibraryDoc, { format: 'source@1' }>;
    if (source.provider?.kind === 'biblebrain') return { keep: source.offline === 'allowed', pass: false, leaveOrganization: true };
  }
  if (typeof item.itemId === 'string' && item.itemId.startsWith('dbl.')) return { keep: true, pass: true, leaveOrganization: false };
  return OPEN;
}

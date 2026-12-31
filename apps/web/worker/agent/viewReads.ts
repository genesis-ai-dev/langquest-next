import {
  approvedVersion, buildIndexes, changedKeyTerms, decodeHlc, derivePassage, indexesOf, isBroughtIn, keyTermView, keyWordFlagOf, kindOf, languageInfo, libraryUnitRange,
  LISTENER_KIND, mayViewLanguage, orgLanguages, passageWork, privilegesFor, recordedCard, releasesOf, stepAllowsLinks,
  unitLabel, unitOrder, unitParent, type Card, type KindState, type LanguageState, type OrgState, type PassageState, type Version
} from '@langquest-next/core';
import { canRead, canReadValues, coversLanguage, type Grant } from './tokens';
import { canManage } from './adminView';
import { reviewNotesOut, type NoteOnOut } from './reviewNotes';
import { inSlices, positionIn, type LanguageRecords } from '../languageRecords';

/**
 * What a token may read, from the organization object's records of each
 * language (decisions.md 44 and 147): its languages, and its passages with
 * their audio, reviews and steps. Writes are viewWrites.ts, external values
 * externalValues.ts and review links reviewLinks.ts; view.ts names them all.
 * Pure apart from hashing and the link signer it is handed, so tests drive
 * it with an in-memory log.
 */

export type ApiStatus = 'not_started' | 'drafting' | 'in_review' | 'feedback' | 'approved';

export interface LanguageView {
  languageId: string;
  name: string;
  code: string;
  country: string | null;
  /** What this token can do here, given its scopes and the person's privileges today. */
  can: {
    read: 'all' | 'published' | null; review: boolean; release: boolean; externalValues: { read: boolean; write: boolean };
    /** What it can change of the language's settings: it holds the `manage:` scope, and its person a privilege the scope needs (adminView.ts). */
    manage: ReturnType<typeof canManage>;
  };
}

interface PassageSummary {
  unitId: string;
  label: string;
  /** Labels of the units that hold it, outermost first ("Genesis", "Chapter 1"). */
  path: string[];
  /** What the template calls it, such as passage or chapter. */
  kind: string;
  /** Sorts passages into display order, compared as plain strings. */
  order: string;
  /** The verses it holds, read from its unit id; null for a unit made by hand. */
  reference: PassageReference | null;
  status: ApiStatus;
  /**
   * The version this token hears: the latest shared for review with `read`,
   * the approved one with `read:published` alone. Null when there is none.
   * `submittedAt` is the publishing phone's clock; `uploadedAt` the server's,
   * when the publish reached it (decisions.md 188); `v2UploadedAt`, for a
   * version brought over from LangQuest v2, when v2's server had all of it.
   * `origin` says how its parts were made (`VersionOrigin`).
   */
  version: { n: number; takeId: string; submittedAt: string; uploadedAt: string | null; v2UploadedAt: string | null; origin: VersionOrigin; durationMs: number } | null;
  /** The newest version every step approved on its own (core approvedVersion); what a listening app should play. */
  approvedVersion: { n: number; takeId: string } | null;
  /** Where a version is live, one entry per channel (core releasesOf). */
  releases: { channel: string; versionN: number; takeId: string; url?: string; at: string; uploadedAt: string | null }[];
  /** Listener feedback on `version`. */
  listenerFeedback: { looksGood: number; needsChanges: number };
  /** The newest thing that happened to the passage's versions or reviews, or a version kept as the answer to a review. */
  updatedAt: string | null;
}

/**
 * How a part was made: recorded in an app (LangQuest Next, or v2's app), or
 * a file uploaded to LangQuest v2's website instead (decisions.md 188,
 * amended 2026-11-12). Next takes no uploaded audio yet.
 */
type Origin = 'app_recording' | 'web_upload';
/** A version's parts: all recorded, all uploaded, or some of each. */
type VersionOrigin = Origin | 'mixed';

export interface AudioCard {
  hash: string;
  format: 'wav' | 'm4a';
  durationMs: number;
  /** Plays without a token until `expiresAt` (Range supported); ask for the passage again for a fresh one. */
  url: string;
  expiresAt: string;
  /** When the server stored the file; null while the phone has not uploaded it yet (decisions.md 188). */
  uploadedAt: string | null;
  /** For audio brought over from LangQuest v2: when v2's server had the file. Null for audio made here, or where v2 kept no time. */
  v2UploadedAt: string | null;
  origin: Origin;
}

/**
 * How the translator answered a `needs_changes` review: a version published
 * after it (`revised`), or the version kept as it is, with a reason
 * (`kept`). Only a version published after the review answers it
 * (docs/decisions/2026-12-02-a-version-answers-only-feedback-given-before-it.md).
 */
type ReviewAnswer =
  | { decision: 'revised'; versionN: number; takeId: string; at: string; note?: string; voiceNote?: { url: string; expiresAt: string; uploadedAt: string | null } }
  | { decision: 'kept'; at: string; note?: string; voiceNote?: { url: string; expiresAt: string; uploadedAt: string | null } };

interface ReviewOut {
  /** The review's own id: what POST …/reviews answered as `reviewId`. */
  reviewId: string;
  kindId: string;
  kind: string;
  outcome: 'looks_good' | 'needs_changes' | 'recorded';
  via: 'app' | 'link' | 'logged';
  versionN: number;
  /** The reviewer's clock: the phone's, or LangQuest's for one given by link. */
  at: string;
  /** When the server received it (decisions.md 188). */
  uploadedAt: string | null;
  /** For a review brought over from LangQuest v2: when v2's server got the newest of its votes. */
  v2UploadedAt: string | null;
  comment?: string;
  givenBy?: string;
  /** Voice notes, each with where in the version it is about (`atMs`) when the reviewer said, and when the server stored its file. */
  voiceNotes?: { url: string; expiresAt: string; durationMs: number; atMs?: number; uploadedAt: string | null }[];
  /**
   * The notes sent with it, each on what it is about: a part of the version (and one of its verses), a key word, a study
   * step, a help, a Bible verse or the whole passage (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
   */
  notes?: { noteId: string; on: NoteOnOut; replyTo?: string; text?: string; voiceNote?: { url: string; expiresAt: string; uploadedAt: string | null } }[];
  /** With `read`, on `needs_changes`: how the translator answered it. Absent while nobody has. */
  answer?: ReviewAnswer;
}

export interface PassageDetail extends PassageSummary {
  /** `version`'s cards, in playing order. Empty when there is none. */
  audio: AudioCard[];
  /** With `read`: every review of every version. With `read:published` only: listener reviews of `version`. */
  reviews: ReviewOut[];
  /**
   * With `read`: the language's flow and where the passage is in it. Each
   * kind's `kindId` is what a review of that step sends; `apiReviewCounts`
   * says whether a review sent through this API completes it (an ordinary
   * step that takes links, never a checkpoint: decisions.md 72).
   */
  steps?: { name: string; complete: boolean; checkpoint: boolean; kinds: { kindId: string; name: string; state: KindState; apiReviewCounts: boolean }[] }[];
  /**
   * With `read`: requests not done yet, oldest first. `forYou` when it is to
   * the token's person, or to a review team they are in; a review of its
   * `kindId` answers it.
   */
  requests?: { requestId: string; what: 'record' | 'review'; kindId?: string; kind?: string; forYou: boolean; team?: string; note?: string; askedAt: string; versionN?: number; takeId?: string; uploadedAt: string | null }[];
  versions?: { n: number; takeId: string; submittedAt: string; uploadedAt: string | null; v2UploadedAt: string | null; origin: VersionOrigin }[];
  /**
   * With `read`: `approvedVersion`'s cards, so a listening app keeps playing what it
   * published while a newer recording is in review. Empty when nothing is approved.
   */
  approvedAudio?: AudioCard[];
  /**
   * With `read`, when the request names a `takeId`: that version's cards, so
   * an app can play any version, such as the one that answered its review.
   */
  takeAudio?: AudioCard[];
  /**
   * With `read`: key marks, each key word the team said a new word for,
   * instead of an older one, after the newest version was recorded
   * (docs/decisions/2026-12-02-key-word-change-flags.md).
   */
  keyWordFlags?: KeyWordFlagOut[];
}

/** A version older than a change of a key word's word: the two words, and when the team changed it. */
interface KeyWordFlagOut {
  termId: string;
  term: string;
  takeId: string;
  versionN: number;
  wordId: string;
  word: string;
  replacedWordId: string;
  replacedWord: string;
  changedAt: string;
}

/** The passage's key marks: its newest version against every key word whose word changed after it. */
function keyWordFlagsOut(state: LanguageState, s: PassageState): KeyWordFlagOut[] {
  const v = s.latest;
  if (!v) return [];
  const out: KeyWordFlagOut[] = [];
  for (const termId of changedKeyTerms(state)) {
    const f = keyWordFlagOf(state, { unitId: s.unitId, termId, takeId: v.takeId, versionHlc: v.hlc });
    if (!f) continue;
    const term = keyTermView(state, termId);
    const written = (id: string) => term?.renderings.find((r) => r.renderingId === id)?.rendering ?? '';
    out.push({
      termId, term: term?.term ?? '', takeId: v.takeId, versionN: v.n,
      wordId: f.wordId, word: written(f.wordId), replacedWordId: f.replacedWordId, replacedWord: written(f.replacedWordId), changedAt: iso(f.hlc)
    });
  }
  return out;
}

/** What a list may add to each passage, named as one passage's own fields. */
export const PASSAGE_INCLUDES = ['audio', 'reviews', 'steps', 'requests', 'versions', 'approvedAudio', 'keyWordFlags'] as const;
type PassageInclude = (typeof PASSAGE_INCLUDES)[number];

/** A passage on the list: its summary, and what the caller included. */
export type PassageListItem = PassageSummary & Partial<Pick<PassageDetail, PassageInclude>>;

export interface Refusal {
  status: number;
  code: string;
  error: string;
}

export const isRefusal = (x: unknown): x is Refusal => typeof x === 'object' && x !== null && 'code' in x && 'status' in x;

/** Signs a read link for an object key; the Worker's own `readPath`, absolute. */
export type Signer = (key: string) => Promise<{ url: string; expiresAt: number }>;

/**
 * When the server received what an answer names (decisions.md 188), by key:
 * `submitted:<takeId>` for a version (its first publish to arrive),
 * `review:<reviewId>`, `request:<requestId>`, and `event:<eventId>` for
 * anything else. Each is the database's own stamp on the event
 * (`public.events.received_at`, read by `received_times`), as ISO text; a
 * key with no row is left out. Asked once for a whole page.
 *
 * For work brought over from LangQuest v2, `v2:` keys ask what the import
 * kept of v2's own stamps: `v2:review:<reviewId>`, `v2:file:<hash>` (when
 * v2 had the audio) and `v2:segment:<hash>` (when it got the segment that
 * names the file).
 */
export type Receipts = (keys: readonly string[]) => Promise<ReadonlyMap<string, string>>;

/**
 * What one answer asks `Receipts` for: each item is built with its times
 * null, named here by its keys, and stamped once every passage of the page
 * is built, with one question for them all.
 *
 * A page is held whole until that question, so what it holds grows with the
 * keys it asks, not with how often they are named: the import's versions of
 * a chapter name the same recordings again and again (up to 79 versions of
 * a chapter in one language), and a use for each name outgrew the object's
 * 128 MB (LAN-399). Every use is made by a helper of this module, never by a
 * closure inside `passageOut`, so no use keeps a slice's LanguageState alive
 * after the slice is read.
 */
export class Arrivals {
  private readonly keys = new Set<string>();
  private readonly wants: [string, (at: string) => void][] = [];
  private readonly afters: ((at: ReadonlyMap<string, string>) => void)[] = [];
  private readonly shared = new Map<string, string>();

  /** The item's `uploadedAt`, from the key's time. */
  want(key: string, item: { uploadedAt: string | null }): void {
    this.on(key, (at) => { item.uploadedAt = at; });
  }

  /** The key's time, if it has one, to `use`. */
  on(key: string, use: (at: string) => void): void {
    this.ask(key);
    this.wants.push([key, use]);
  }

  /** Ask for the key's time with no use of its own: an `after` reads it. A key asked again costs nothing. */
  ask(key: string): void {
    this.keys.add(key);
  }

  /** Once the times are in, `use` reads those it asked for: one entry for a list, however many parts it has. */
  after(use: (at: ReadonlyMap<string, string>) => void): void {
    this.afters.push(use);
  }

  /**
   * One copy of each part's hash for the page. Each slice's records are read
   * apart, so every version brings its own copies of the same hashes; an
   * `after` keeps these, never a version's own list.
   */
  parts(hashes: readonly string[]): string[] {
    return hashes.map((h) => {
      const kept = this.shared.get(h);
      if (kept !== undefined) return kept;
      this.shared.set(h, h);
      return h;
    });
  }

  /** Entries held until the page is stamped: its distinct keys and parts, and its uses. */
  get held(): number {
    return this.keys.size + this.shared.size + this.wants.length + this.afters.length;
  }

  async stamp(received: Receipts): Promise<void> {
    if (!this.keys.size) return;
    const at = await received([...this.keys]);
    for (const [key, use] of this.wants) {
      const t = at.get(key);
      if (t !== undefined) use(t);
    }
    for (const use of this.afters) use(at);
  }
}

/** The v2 import's device (`DEVICE` in packages/v2-import reconcile.ts): its events' clocks name it. */
const V2_IMPORT = 'v2import';
const byImport = (hlc: string) => decodeHlc(hlc).nodeId === V2_IMPORT;

const v2Keys = (hash: string) => [`v2:segment:${hash}`, `v2:file:${hash}`];

/**
 * A version the import brought over: when v2 had all of it, the newest of
 * v2's stamps on its parts' segments and audio. Each part is asked once per
 * page, and the version read back from the answer once.
 */
export function wantV2Version(arrivals: Arrivals, ver: Pick<Version, 'hlc' | 'cardHashes'>, item: { v2UploadedAt: string | null }): void {
  if (!byImport(ver.hlc)) return;
  const hashes = arrivals.parts(ver.cardHashes);
  for (const hash of hashes) for (const key of v2Keys(hash)) arrivals.ask(key);
  arrivals.after((at) => {
    for (const hash of hashes) {
      for (const key of v2Keys(hash)) {
        const t = at.get(key);
        if (t !== undefined && (!item.v2UploadedAt || t > item.v2UploadedAt)) item.v2UploadedAt = t;
      }
    }
  });
}

/**
 * A version's `origin`, from the parts the import marked as uploads to v2
 * (`v2:upload:<hash>`); a part without that mark was recorded, or brought in
 * here (`here`). Asked only in a passage the import brought over.
 */
export function wantOrigin(arrivals: Arrivals, ver: Pick<Version, 'cardHashes'>, item: { origin: VersionOrigin }, here: (hash: string) => boolean = () => false): void {
  const hashes = arrivals.parts(ver.cardHashes);
  for (const hash of hashes) arrivals.ask(`v2:upload:${hash}`);
  arrivals.after((at) => {
    const parts = new Set(hashes);
    let uploaded = 0;
    for (const hash of parts) if (here(hash) || at.get(`v2:upload:${hash}`) !== undefined) uploaded += 1;
    if (uploaded) item.origin = uploaded === parts.size ? 'web_upload' : 'mixed';
  });
}

/** A version's `origin` as our own record says it: which of its parts were files brought in from a computer (docs/own-content.md, Recordings). */
function originHere(state: LanguageState, ver: Pick<Version, 'cardHashes'>): VersionOrigin {
  const uploaded = ver.cardHashes.filter((h) => isBroughtIn(state, h)).length;
  return !uploaded ? 'app_recording' : uploaded === ver.cardHashes.length ? 'web_upload' : 'mixed';
}

/**
 * A list of audio the import brought over: each part's v2 stamp on its file,
 * and `web_upload` for a part uploaded to v2. Each part is asked once per
 * page, and the whole list read back from the answer with one entry.
 */
export function wantV2Audio(arrivals: Arrivals, items: readonly Pick<AudioCard, 'hash' | 'v2UploadedAt' | 'origin'>[]): void {
  if (!items.length) return;
  for (const item of items) {
    arrivals.ask(`v2:file:${item.hash}`);
    arrivals.ask(`v2:upload:${item.hash}`);
  }
  arrivals.after((at) => {
    for (const item of items) {
      const t = at.get(`v2:file:${item.hash}`);
      if (t !== undefined) item.v2UploadedAt = t;
      if (at.get(`v2:upload:${item.hash}`) !== undefined) item.origin = 'web_upload';
    }
  });
}

/** A review the import brought over: when v2's server had it. */
export function wantV2Review(arrivals: Arrivals, r: { id: string; hlc: string }, review: { v2UploadedAt: string | null }): void {
  if (byImport(r.hlc)) arrivals.on(`v2:review:${r.id}`, (at) => { review.v2UploadedAt = at; });
}

/** A whole chapter has null verses; a whole book, null chapters too. A range may end in a later chapter. */
interface PassageReference {
  book: string;
  chapter: number | null;
  verse: number | null;
  endChapter: number | null;
  endVerse: number | null;
}

/** "GEN" + "1.1-2.3", in the template's own numbering ("~org" or not, decisions.md 80). Core reads an unknown end as 999. */
export function referenceOf(unitId: string): PassageReference | null {
  const r = libraryUnitRange(unitId);
  if (!r) return null;
  const wholeBook = r.end.chapter >= 999;
  const wholeChapters = r.end.verse >= 999;
  return {
    book: r.book,
    chapter: wholeBook ? null : r.start.chapter, verse: wholeChapters ? null : r.start.verse,
    endChapter: wholeBook ? null : r.end.chapter, endVerse: wholeChapters ? null : r.end.verse
  };
}

export const wallOf = (hlc: string): number => Number(hlc.slice(0, hlc.indexOf(':')));
export const iso = (hlc: string) => new Date(wallOf(hlc)).toISOString();

/**
 * When the server stored a file's bytes: its v1.BlobStored, which only the
 * server appends, stamped with the server's clock (decisions.md 69 and 188).
 * Null while no upload has been confirmed, or after the server found the
 * bytes wrong or gone.
 */
export const fileUploadedAt = (state: LanguageState, hash: string): string | null => {
  const b = state.blobs[hash];
  return b?.stored ? iso(b.hlc) : null;
};

export const refuse = (status: number, code: string, error: string): Refusal => ({ status, code, error });

/** The languages this token reaches: covered by it, and viewable by its person today. */
export function languagesFor(grant: Grant, org: OrgState): LanguageView[] {
  return orgLanguages(org)
    .filter((l) => coversLanguage(grant, l.languageId) && mayViewLanguage(org, grant.profileId, l.languageId))
    .map((l) => ({ languageId: l.languageId, name: l.name, code: l.code, country: l.country, can: abilities(grant, org, l.languageId) }));
}

function abilities(grant: Grant, org: OrgState, languageId: string): LanguageView['can'] {
  const privs = privilegesFor(org, grant.profileId, languageId);
  return {
    read: canRead(grant, true) ? 'all' : canRead(grant) ? 'published' : null,
    // Recorded like a check logged from outside the app: review or translate (core privilegeFor, via link).
    review: (privs.has('review') || privs.has('translate')) && grant.scopes.includes('review'),
    release: privs.has('assign_work') && grant.scopes.includes('release'),
    externalValues: { read: canReadValues(grant), write: mayStoreValues(privs) && grant.scopes.includes('external_values') },
    manage: canManage(grant, org, languageId)
  };
}

/** Whoever contributes to a language's work may store values there through a token (core EVENT_PRIVILEGE, decisions.md 79). */
export const mayStoreValues = (privs: ReadonlySet<string>): boolean => privs.has('translate') || privs.has('review') || privs.has('fill_reference');

/** Null when the token may not open this language; otherwise what it may do there. */
export function languageAccess(grant: Grant, org: OrgState, languageId: string): LanguageView['can'] | null {
  if (!languageInfo(org, languageId) || !coversLanguage(grant, languageId) || !mayViewLanguage(org, grant.profileId, languageId)) return null;
  return abilities(grant, org, languageId);
}

export function pathOf(state: LanguageState, unitId: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  let parent = unitParent(state, unitId);
  while (parent && !seen.has(parent)) {
    seen.add(parent);
    const label = unitLabel(state, parent);
    if (label === undefined) break;
    out.unshift(label);
    parent = unitParent(state, parent);
  }
  return out;
}

const statusOf = (s: PassageState): ApiStatus => {
  const w = passageWork(s);
  return w === 'done' ? 'approved' : w;
};

/** The version a token hears: the approved one for a published-only token, else the latest. */
export const heard = (grant: Grant, s: PassageState): Version | null => (canRead(grant, true) ? s.latest ?? null : approvedVersion(s));

function summarize(grant: Grant, state: LanguageState, s: PassageState): PassageSummary {
  const v = heard(grant, s);
  const approved = approvedVersion(s);
  const onVersion = v ? s.reviews.filter((r) => r.takeId === v.takeId && r.kindId === LISTENER_KIND) : [];
  const releases = releasesOf(state, s);
  let newest: string | null = s.latest?.hlc ?? null;
  for (const r of s.reviews) if (!newest || r.hlc > newest) newest = r.hlc;
  // Keeping a version despite feedback answers that review, so a reading app following changes hears it too.
  for (const d of s.departures) if (d.type === 'keep' && !d.undone && (!newest || d.hlc > newest)) newest = d.hlc;
  // A take-down leaves no release behind, so every report on any version counts as a change.
  for (const v of s.versions) for (const reg of Object.values(state.releases?.[v.takeId] ?? {})) if (!newest || reg.hlc > newest) newest = reg.hlc;
  return {
    unitId: s.unitId,
    label: unitLabel(state, s.unitId) ?? s.unitId,
    path: pathOf(state, s.unitId),
    kind: state.units[s.unitId]?.kind ?? 'passage',
    order: unitOrder(state, s.unitId) ?? '',
    reference: referenceOf(s.unitId),
    status: statusOf(s),
    version: v
      ? { n: v.n, takeId: v.takeId, submittedAt: iso(v.hlc), uploadedAt: null, v2UploadedAt: null, origin: originHere(state, v), durationMs: v.cardHashes.reduce((t, h) => t + (recordedCard(state, h)?.durationMs ?? 0), 0) }
      : null,
    approvedVersion: approved ? { n: approved.n, takeId: approved.takeId } : null,
    releases: releases.map((r) => ({ channel: r.channel, versionN: r.versionN, takeId: r.takeId, at: iso(r.hlc), ...(r.url !== undefined ? { url: r.url } : {}), uploadedAt: null })),
    listenerFeedback: {
      looksGood: onVersion.filter((r) => r.outcome === 'looks_good').length,
      needsChanges: onVersion.filter((r) => r.outcome === 'needs_changes').length
    },
    updatedAt: newest ? iso(newest) : null
  };
}

/** A token with only `read:published` sees passages with an approved version, and only that version. */
const visible = (grant: Grant, s: PassageState) => canRead(grant, true) || (canRead(grant) && approvedVersion(s) !== null);

export const API_STATUSES: readonly ApiStatus[] = ['not_started', 'drafting', 'in_review', 'feedback', 'approved'];
/** The flow, the work asked for and older versions are the team's; read:published never gets them. */
const TEAM_ONLY: readonly PassageInclude[] = ['steps', 'requests', 'versions', 'approvedAudio', 'keyWordFlags'];
/** Passages on a page when the caller does not say, and the most one page holds. */
export const PASSAGES_PAGE = 100;
export const PASSAGES_PAGE_MAX = 500;

interface PassageFilter {
  status?: ApiStatus;
  /** ISO time: only passages with something newer than it. */
  changedSince?: string;
  /** Only these, still in display order. Ids that do not exist, or the token cannot see, are left out. */
  unitIds?: string[];
}

export interface PassageListQuery {
  filter: PassageFilter;
  include: PassageInclude[];
  limit: number;
  /** The `nextAfter` of the page before: passages after this one in display order. */
  after?: string;
}

/** A list request from REST or MCP, as plain values (strings, a string array, a number); one set of rules for both. */
export function parsePassageQuery(raw: { status?: unknown; changedSince?: unknown; unitIds?: unknown; include?: unknown; limit?: unknown; after?: unknown }): PassageListQuery | Refusal {
  const bad = (error: string) => refuse(400, 'bad_request', error);
  const strings = (v: unknown) => Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length > 0);
  const filter: PassageFilter = {};
  if (raw.status !== undefined) {
    if (!(API_STATUSES as readonly unknown[]).includes(raw.status)) return bad(`status is one of ${API_STATUSES.join(', ')}.`);
    filter.status = raw.status as ApiStatus;
  }
  if (raw.changedSince !== undefined) {
    const ms = typeof raw.changedSince === 'string' ? Date.parse(raw.changedSince) : NaN;
    if (Number.isNaN(ms)) return bad('changedSince must be an ISO date and time.');
    filter.changedSince = new Date(ms).toISOString();
  }
  if (raw.unitIds !== undefined) {
    if (!strings(raw.unitIds) || (raw.unitIds as string[]).length > PASSAGES_PAGE_MAX) return bad(`unitIds is a list of at most ${PASSAGES_PAGE_MAX} unit ids.`);
    filter.unitIds = raw.unitIds as string[];
  }
  const include = raw.include ?? [];
  if (!strings(include) || !(include as string[]).every((i) => (PASSAGE_INCLUDES as readonly string[]).includes(i))) {
    return bad(`include lists any of ${PASSAGE_INCLUDES.join(', ')}.`);
  }
  const limit = raw.limit ?? PASSAGES_PAGE;
  if (!Number.isInteger(limit) || (limit as number) < 1 || (limit as number) > PASSAGES_PAGE_MAX) return bad(`limit is a whole number from 1 to ${PASSAGES_PAGE_MAX}.`);
  if (raw.after !== undefined && (typeof raw.after !== 'string' || !raw.after)) return bad('after is the nextAfter of the page before.');
  return { filter, include: [...new Set(include as PassageInclude[])], limit: limit as number, ...(raw.after !== undefined ? { after: raw.after as string } : {}) };
}

/**
 * One page of passages in display order, each with what the caller
 * included. Links are signed only for the page given, and `nextAfter` is
 * null when no passage after the page matches. The language is read a
 * slice of passages at a time (decisions.md 147), so a Bible-size one is
 * never whole in the object's memory.
 */
export async function passagesFor(
  grant: Grant, orgId: string, languageId: string, records: LanguageRecords, q: PassageListQuery, sign: Signer, received: Receipts
): Promise<{ passages: PassageListItem[]; nextAfter: string | null } | Refusal> {
  const teamOnly = q.include.filter((i) => TEAM_ONLY.includes(i));
  if (teamOnly.length && !canRead(grant, true)) return refuse(403, 'scope', `${teamOnly.join(' and ')} need the read scope; read:published shows approved passages only.`);
  const order = records.passages;
  const start = q.after === undefined ? -1 : positionIn(order, q.after);
  if (q.after !== undefined && start === -1) return refuse(400, 'bad_request', 'after is not a passage in this language. Start again without it.');
  const wanted = q.filter.unitIds ? new Set(q.filter.unitIds) : null;
  const include = new Set(q.include);
  const passages: PassageListItem[] = [];
  const arrivals = new Arrivals();
  let nextAfter: string | null = null;
  // Once for every slice: it sorts all the language's units (digestOfRecords).
  const idx = indexesOf(records.shared);
  scan: for await (const { unitIds, state } of inSlices(records, order.slice(start + 1).filter((u) => !wanted || wanted.has(u)))) {
    for (const unitId of unitIds) {
      const s = derivePassage(state, unitId, idx);
      if (!visible(grant, s)) continue;
      const sum = summarize(grant, state, s);
      if (q.filter.status && sum.status !== q.filter.status) continue;
      if (q.filter.changedSince && (!sum.updatedAt || sum.updatedAt <= q.filter.changedSince)) continue;
      if (passages.length === q.limit) {
        nextAfter = passages[passages.length - 1]!.unitId;
        break scan;
      }
      passages.push(await passageOut(grant, orgId, languageId, state, s, sum, include, sign, arrivals));
    }
  }
  await arrivals.stamp(received);
  return { passages, nextAfter };
}

/** One passage with everything the token may see; the list with every include, for one unit. */
export async function passageFor(
  grant: Grant, orgId: string, languageId: string, records: LanguageRecords, unitId: string, sign: Signer, received: Receipts, takeId?: string
): Promise<PassageDetail | Refusal> {
  if (positionIn(records.passages, unitId) < 0) return refuse(404, 'no_passage', 'There is no passage with that id in this language.');
  const state = await records.view([unitId]);
  const idx = buildIndexes(state);
  if (!idx.passages.includes(unitId)) return refuse(404, 'no_passage', 'There is no passage with that id in this language.');
  const s = derivePassage(state, unitId, idx);
  if (!visible(grant, s)) return refuse(404, 'no_passage', 'There is no approved passage with that id in this language.');
  // Any version but the approved one is the team's, as `versions` is.
  if (takeId !== undefined && !canRead(grant, true)) return refuse(403, 'scope', 'takeId needs the read scope; read:published hears only the approved version.');
  const taken = takeId === undefined ? undefined : s.versions.find((v) => v.takeId === takeId);
  if (takeId !== undefined && !taken) return refuse(404, 'no_version', 'That takeId is not a version of this passage.');
  const include = new Set<PassageInclude>(canRead(grant, true) ? PASSAGE_INCLUDES : PASSAGE_INCLUDES.filter((i) => !TEAM_ONLY.includes(i)));
  const arrivals = new Arrivals();
  const out = (await passageOut(grant, orgId, languageId, state, s, summarize(grant, state, s), include, sign, arrivals, taken)) as PassageDetail;
  await arrivals.stamp(received);
  return out;
}

async function passageOut(
  grant: Grant, orgId: string, languageId: string, state: LanguageState, s: PassageState, sum: PassageSummary,
  include: ReadonlySet<PassageInclude>, sign: Signer, arrivals: Arrivals, taken?: Version
): Promise<PassageListItem> {
  const out: PassageListItem = { ...sum };
  const v = heard(grant, s);
  // A passage the import brought over may hold v2's audio in any version, a later one made here too.
  const fromV2 = s.versions.some((ver) => byImport(ver.hlc));
  if (out.version && v) {
    arrivals.want(`submitted:${out.version.takeId}`, out.version);
    wantV2Version(arrivals, v, out.version);
    if (fromV2) wantOrigin(arrivals, v, out.version, (h) => isBroughtIn(state, h));
  }
  for (const r of out.releases) {
    const reg = state.releases?.[r.takeId]?.[r.channel];
    if (reg) arrivals.want(`event:${reg.eventId}`, r);
  }
  const link = async (hash: string, format: string) => {
    const l = await sign(`${orgId}/${languageId}/${hash}.${format}`);
    return { url: l.url, expiresAt: new Date(l.expiresAt).toISOString() };
  };
  const audioOf = async (ver: Version | null) => {
    const audio: AudioCard[] = [];
    for (const hash of ver?.cardHashes ?? []) {
      const card = recordedCard(state, hash);
      const format = card?.format ?? 'wav';
      audio.push({ hash, format, durationMs: card?.durationMs ?? 0, ...(await link(hash, format)), uploadedAt: fileUploadedAt(state, hash), v2UploadedAt: null, origin: isBroughtIn(state, hash) ? 'web_upload' : 'app_recording' });
    }
    if (fromV2) wantV2Audio(arrivals, audio);
    return audio;
  };
  if (include.has('audio')) out.audio = await audioOf(v);
  if (include.has('approvedAudio')) out.approvedAudio = await audioOf(approvedVersion(s));
  if (taken) (out as PassageDetail).takeAudio = await audioOf(taken);
  if (include.has('keyWordFlags')) out.keyWordFlags = keyWordFlagsOut(state, s);
  if (include.has('reviews')) {
    const all = canRead(grant, true);
    out.reviews = [];
    for (const r of s.reviews) {
      if (!all && (r.kindId !== LISTENER_KIND || r.takeId !== v?.takeId)) continue;
      const review: ReviewOut = { reviewId: r.id, kindId: r.kindId, kind: kindOf(state, r.kindId).name, outcome: r.outcome, via: r.via, versionN: r.versionN, at: iso(r.hlc), uploadedAt: null, v2UploadedAt: null };
      arrivals.want(`review:${r.id}`, review);
      wantV2Review(arrivals, r, review);
      if (r.comment !== undefined) review.comment = r.comment;
      if (r.givenBy !== undefined) review.givenBy = r.givenBy;
      // Voice notes: one in commentBlobHash (the app's; m4a unless the log says otherwise, decisions.md 77), and
      // clips among the artifacts (from outside; for a kind that makes content, the artifacts are that content, not notes).
      const notes: Card[] = [
        ...(r.commentBlobHash ? [{ hash: r.commentBlobHash, durationMs: 0, format: state.audioFormats[r.commentBlobHash]?.value ?? 'm4a' }] : []),
        ...(r.outcome !== 'recorded' ? r.artifacts ?? [] : [])
      ];
      if (notes.length) {
        review.voiceNotes = [];
        for (const n of notes) {
          review.voiceNotes.push({ ...(await link(n.hash, n.format ?? 'wav')), durationMs: n.durationMs, ...(n.atMs !== undefined ? { atMs: n.atMs } : {}), uploadedAt: fileUploadedAt(state, n.hash) });
        }
      }
      const noted = reviewNotesOut(state, s, r.id);
      if (noted.length) {
        review.notes = [];
        for (const { voiceNote, ...n } of noted) {
          review.notes.push({ ...n, ...(voiceNote ? { voiceNote: { ...(await link(voiceNote.hash, voiceNote.format)), uploadedAt: fileUploadedAt(state, voiceNote.hash) } } : {}) });
        }
      }
      // How it was answered is the team's work, as older versions are: read:published sees only listener feedback on its own version anyway.
      const a = all ? r.response : undefined;
      if (a) {
        const answered = a.decision === 'revised' ? s.versions.find((x) => x.takeId === a.revisedTakeId) : undefined;
        const extra = {
          ...(a.note !== undefined ? { note: a.note } : {}),
          ...(a.blobHash ? { voiceNote: { ...(await link(a.blobHash, state.audioFormats[a.blobHash]?.value ?? 'm4a')), uploadedAt: fileUploadedAt(state, a.blobHash) } } : {})
        };
        if (answered) review.answer = { decision: 'revised', versionN: answered.n, takeId: answered.takeId, at: iso(a.hlc), ...extra };
        else if (a.decision === 'kept') review.answer = { decision: 'kept', at: iso(a.hlc), ...extra };
      }
      out.reviews.push(review);
    }
  }
  if (include.has('steps')) {
    out.steps = s.steps.map((st) => {
      const counts = !st.step.checkpoint && stepAllowsLinks(state, st.step);
      return {
        name: st.step.kindIds.map((k) => kindOf(state, k).name).join(' + '), complete: st.complete, checkpoint: st.step.checkpoint,
        kinds: st.kinds.map((k) => ({ kindId: k.kindId, name: kindOf(state, k.kindId).name, state: k.state, apiReviewCounts: counts }))
      };
    });
  }
  if (include.has('requests')) {
    out.requests = s.openRequests.map((r) => {
      const request: NonNullable<PassageDetail['requests']>[number] = {
        requestId: r.id, what: r.what,
        ...(r.kindId ? { kindId: r.kindId, kind: kindOf(state, r.kindId).name } : {}),
        forYou: r.profileId === grant.profileId || (r.team?.memberIds.includes(grant.profileId) ?? false),
        ...(r.team ? { team: r.team.name } : {}), ...(r.note ? { note: r.note } : {}),
        // Asked about one version, not the latest (docs/decisions/2026-12-02-ask-for-review-on-any-version.md).
        ...(r.versionN !== undefined && r.takeId ? { versionN: r.versionN, takeId: r.takeId } : {}),
        askedAt: iso(r.hlc), uploadedAt: null
      };
      arrivals.want(`request:${r.id}`, request);
      return request;
    });
  }
  if (include.has('versions')) {
    out.versions = s.versions.map((ver) => {
      const version: NonNullable<PassageDetail['versions']>[number] = { n: ver.n, takeId: ver.takeId, submittedAt: iso(ver.hlc), uploadedAt: null, v2UploadedAt: null, origin: originHere(state, ver) };
      arrivals.want(`submitted:${ver.takeId}`, version);
      wantV2Version(arrivals, ver, version);
      if (fromV2) wantOrigin(arrivals, ver, version, (h) => isBroughtIn(state, h));
      return version;
    });
  }
  return out;
}

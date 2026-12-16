import type { EventEnvelope } from './events';
import type { Hlc } from './hlc';
import { CONTENT_TYPES, contentType, type ContentType, type ContentTypeId } from './contentTypes';
import type { TimingDoc } from './libraryDocs';
import type { Register } from './state';

/**
 * Reference material a translator sees (docs/reference-material.md).
 *
 * Three levels decide what is offered. An organization recommends items
 * from its library (`v1.ReferenceRecommended`, organization stream); a
 * language narrows or adds to that for its team (`v1.ReferenceSet`, its own
 * stream); translators then choose for themselves, on their own
 * device, and may explore anything. A passage gets the recommended items its
 * coordinates match, plus what an admin linked to it by hand
 * (`v1.PassageReferenceLinked`, which can also hide a match).
 *
 * Publishing a version or recording a review names what was offered and
 * what was opened or played (`v1.ReferencesUsed`): a reference to the
 * material, never the material, and part of the record, so it stays inside
 * the organization whatever its license (decision 38).
 *
 * Merges: recommendations and links are registers; what was used is
 * grow-only per subject and item, with `opened` true once any event says so.
 */

export type LanguageRecommendation = 'recommended' | 'hidden' | 'inherit';

/** One item in the record of what was used. */
export interface UsedReference {
  /** A library item id, or `biblebrain.<bibleId>` for a Bible explored outside the library. */
  itemId: string;
  /** What people read: "Berean Standard Bible", "FIA · Genesis 1:1–2:3". */
  name: string;
  kind: 'source' | 'guide' | 'note' | 'questions';
  /** The exact document version that was offered. */
  docHash?: string;
  /** The part offered: "GEN 1:1-31", a study step id. */
  ref?: string;
  /** Played, read in a chosen version, opened or expanded, not only offered. */
  opened: boolean;
  /** Provider ids, e.g. "ENGESVO1DA ENGESVO_ET". */
  detail?: string;
  /** The copyright line as it stood. */
  copyright?: string;
}

export interface ReferenceOrgEvents {
  /** The organization recommends (or stops recommending) one of its library items to every language. Register per item. */
  'v1.ReferenceRecommended': { itemId: string; recommended: boolean };
  /**
   * The organization offers a type of reference material to its languages' phones, or stops
   * (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md):
   * a type it does not offer is on nobody's download list, whatever a language says. `type`
   * is a type's id (contentTypes.ts), a plain word so that a type added later needs no new
   * event. Register per type; none written is offered.
   */
  'v1.OrgContentTypeOffered': { type: string; offered: boolean };
}

export interface ReferenceWorkEvents {
  /** The language's own say on one item: recommend it to the team, hide the organization's recommendation, or follow the organization. Register per item. */
  'v1.ReferenceSet': { itemId: string; state: LanguageRecommendation };
  /** The language the team's reference material is in (ISO 639-3, or a glottocode): its Bibles, guides and notes (decision 84). Register. */
  'v1.ReferenceLanguageSet': { language: string };
  /**
   * Another language the team's reference material may be in, beside the
   * one `v1.ReferenceLanguageSet` names (decision 130): Greek and Hebrew
   * beside English, say. Register per language.
   */
  'v1.ReferenceLanguageAdded': { language: string; added: boolean };
  /**
   * Whether the team's phones download videos with the passages they keep
   * (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md):
   * always, never (no switch for anyone), or as each person chooses on their
   * phone, on until they turn it off. Register.
   */
  'v1.VideoDownloadsSet': { downloads: VideoDownloads };
  /**
   * The language offers a type of reference material to its team's phones, or stops: it
   * narrows what the organization offers (`v1.OrgContentTypeOffered`) and cannot widen it.
   * Register per type; none written is the type's own start (`languageStartsOn`: every type
   * but videos), and for videos what `v1.VideoDownloadsSet` said, which this takes the place of.
   */
  'v1.ContentTypeOffered': { type: string; offered: boolean };
  /** An admin places an item on one passage by hand, or hides a match there. Register per passage and item. */
  'v1.PassageReferenceLinked': { unitId: string; itemId: string; linked: boolean };
  /** What was in front of the person for a version (`takeId`) or a review (`reviewId`); exactly one of the two. Grow-only. */
  'v1.ReferencesUsed': { unitId: string; takeId?: string; reviewId?: string; items: UsedReference[] };
}

/** Whether phones download videos: always, never, or as each person chooses (`v1.VideoDownloadsSet`). */
export type VideoDownloads = 'always' | 'never' | 'person';
export const VIDEO_DOWNLOADS: readonly VideoDownloads[] = ['always', 'never', 'person'];

/**
 * The admin's choice of whether phones download videos. Until an admin chooses, phones download none
 * (Caleb, 2026-12-09): a team that has FIA guides or a video dictionary does not start downloading
 * films when they come, and its admin turns them on.
 */
export const videoDownloadsOf = (state: Pick<ReferenceState, 'videoDownloads'> | null | undefined): VideoDownloads => state?.videoDownloads?.value ?? 'never';

export interface ReferenceState {
  /** itemId -> the language's say. */
  languageReferences: Record<string, Register<LanguageRecommendation>>;
  /** unitId -> itemId -> linked (true) or hidden (false). */
  passageLinks: Record<string, Record<string, Register<boolean>>>;
  /** `take:<id>` or `review:<id>` -> itemId -> what was used. */
  referencesUsed: Record<string, Record<string, UsedReference & { by: string; hlc: Hlc; eventId: string }>>;
  /** The language the team's reference material is in (`v1.ReferenceLanguageSet`); absent until set, and in older snapshots. */
  referenceLanguage?: Register<string>;
  /** language -> added (`v1.ReferenceLanguageAdded`); absent in older snapshots. */
  referenceLanguagesAdded?: Record<string, Register<boolean>>;
  /** Whether phones download videos (`v1.VideoDownloadsSet`); absent until set (no phone downloads them, `videoDownloadsOf`), and in older snapshots. */
  videoDownloads?: Register<VideoDownloads>;
  /** A type's id -> whether the language offers it (`v1.ContentTypeOffered`); absent until one is set, and in older snapshots. */
  contentTypes?: Record<string, Register<boolean>>;
}

export function emptyReferenceState(): ReferenceState {
  return { languageReferences: {}, passageLinks: {}, referencesUsed: {} };
}
const usedKey = (s: { takeId?: string; reviewId?: string }) => (s.takeId ? `take:${s.takeId}` : `review:${s.reviewId}`);

const later = (current: Register<unknown> | undefined, e: EventEnvelope) =>
  !current || current.hlc === '' || current.hlc < e.hlc || (current.hlc === e.hlc && current.eventId < e.id);

/** Fold one language-stream reference event. Order-independent and idempotent (the caller guards ids). */
export function applyReferenceEvent(state: ReferenceState, e: EventEnvelope): void {
  switch (e.type) {
    case 'v1.ReferenceSet': {
      const p = e.payload as ReferenceWorkEvents['v1.ReferenceSet'];
      if (later(state.languageReferences[p.itemId], e)) state.languageReferences[p.itemId] = { value: p.state, hlc: e.hlc, eventId: e.id };
      break;
    }
    case 'v1.ReferenceLanguageSet': {
      const p = e.payload as ReferenceWorkEvents['v1.ReferenceLanguageSet'];
      if (later(state.referenceLanguage, e)) state.referenceLanguage = { value: p.language, hlc: e.hlc, eventId: e.id };
      break;
    }
    case 'v1.ReferenceLanguageAdded': {
      const p = e.payload as ReferenceWorkEvents['v1.ReferenceLanguageAdded'];
      const added = (state.referenceLanguagesAdded ??= {});
      if (later(added[p.language], e)) added[p.language] = { value: p.added, hlc: e.hlc, eventId: e.id };
      break;
    }
    case 'v1.VideoDownloadsSet': {
      const p = e.payload as ReferenceWorkEvents['v1.VideoDownloadsSet'];
      if (later(state.videoDownloads, e)) state.videoDownloads = { value: p.downloads, hlc: e.hlc, eventId: e.id };
      break;
    }
    case 'v1.ContentTypeOffered': {
      const p = e.payload as ReferenceWorkEvents['v1.ContentTypeOffered'];
      applyContentTypeOffered((state.contentTypes ??= {}), p, e);
      break;
    }
    case 'v1.PassageReferenceLinked': {
      const p = e.payload as ReferenceWorkEvents['v1.PassageReferenceLinked'];
      const links = (state.passageLinks[p.unitId] ??= {});
      if (later(links[p.itemId], e)) links[p.itemId] = { value: p.linked, hlc: e.hlc, eventId: e.id };
      break;
    }
    case 'v1.ReferencesUsed': {
      const p = e.payload as ReferenceWorkEvents['v1.ReferencesUsed'];
      const used = (state.referencesUsed[usedKey(p)] ??= {});
      for (const item of p.items) {
        const prior = used[item.itemId];
        // The earliest event describes the item; `opened` is true once anyone says so.
        const earliest = !prior || e.hlc < prior.hlc || (e.hlc === prior.hlc && e.id < prior.eventId);
        const opened = item.opened || (prior?.opened ?? false);
        used[item.itemId] = earliest
          ? { ...item, opened, by: e.actorId, hlc: e.hlc, eventId: e.id }
          : { ...prior!, opened };
      }
      break;
    }
  }
}

/** Fold the organization's recommendation into `recommendations` (OrgState). */
export function applyOrgRecommendation(recs: Record<string, Register<boolean>>, e: EventEnvelope): void {
  const p = e.payload as ReferenceOrgEvents['v1.ReferenceRecommended'];
  if (later(recs[p.itemId], e)) recs[p.itemId] = { value: p.recommended, hlc: e.hlc, eventId: e.id };
}

const own = (o: object, key: string) => Object.prototype.hasOwnProperty.call(o, key);

/** One register per type. The id is an own key only: `constructor` is a word a type could be called. */
function applyContentTypeOffered(types: Record<string, Register<boolean>>, p: { type: string; offered: boolean }, e: EventEnvelope): void {
  const current = own(types, p.type) ? types[p.type] : undefined;
  if (later(current, e)) types[p.type] = { value: p.offered, hlc: e.hlc, eventId: e.id };
}

/** Fold the organization's say on a type into `contentTypes` (OrgState). */
export function applyOrgContentType(types: Record<string, Register<boolean>>, e: EventEnvelope): void {
  applyContentTypeOffered(types, e.payload as ReferenceOrgEvents['v1.OrgContentTypeOffered'], e);
}

// ---- derivations ----------------------------------------------------------------

type TypeSays = Record<string, Register<boolean>> | null | undefined;

/** What was said for a type, or for the type it was split from (contentTypes.ts `from`), nearest first; undefined when nothing was. */
function saidFor(says: TypeSays, type: ContentType): boolean | undefined {
  let t: ContentType | null = type;
  for (let n = 0; t && n < 8; n += 1) {
    const r = says && own(says, t.id) ? says[t.id] : undefined;
    if (r && typeof r.value === 'boolean') return r.value;
    t = t.from === undefined ? null : contentType(t.from);
  }
  return undefined;
}

/** Where a type of reference material stands for a language: the organization's switch, the language's, and whether phones are offered it. */
export interface ContentTypeSwitch {
  id: ContentTypeId;
  /** The organization offers it: on until its admin turns it off. */
  organization: boolean;
  /** The language's own switch, whatever the organization says. */
  language: boolean;
  /** On a person's download list: only when both are on. The organization limits and a language narrows. */
  offered: boolean;
}

/**
 * Each type's switches for one language, in the list's order
 * (docs/offline-content-plan.md section 4). `org` is the organization's state, `language` the
 * language's; either may be missing (a phone that has neither yet), and then says nothing.
 * For videos, a language that has only the setting this replaces (`v1.VideoDownloadsSet`)
 * reads `always` and `person` as on and `never` as off.
 */
export function contentTypeSwitches(org: { contentTypes?: TypeSays } | null | undefined, language: Pick<ReferenceState, 'contentTypes' | 'videoDownloads'> | null | undefined): ContentTypeSwitch[] {
  return CONTENT_TYPES.map((type) => {
    const organization = saidFor(org?.contentTypes, type) ?? true;
    const before = type.id === 'videos' && language?.videoDownloads ? language.videoDownloads.value !== 'never' : undefined;
    const lang = saidFor(language?.contentTypes, type) ?? before ?? type.languageStartsOn;
    return { id: type.id, organization, language: lang, offered: organization && lang };
  });
}

/** Is this type on a person's download list for the language? False for a type this build does not know. */
export function contentTypeOffered(org: { contentTypes?: TypeSays } | null | undefined, language: Pick<ReferenceState, 'contentTypes' | 'videoDownloads'> | null | undefined, id: string): boolean {
  return contentTypeSwitches(org, language).find((s) => s.id === id)?.offered ?? false;
}

export type RecommendationSource = 'organization' | 'language';

/**
 * What a language recommends to its team: the organization's
 * recommendations, minus what the language hid, plus what it added. Each
 * item says where the recommendation comes from.
 */
export function recommendedFor(
  orgRecs: Record<string, Register<boolean>> | undefined,
  state: ReferenceState | null
): Map<string, RecommendationSource> {
  const out = new Map<string, RecommendationSource>();
  for (const [itemId, r] of Object.entries(orgRecs ?? {})) if (r.value) out.set(itemId, 'organization');
  for (const [itemId, r] of Object.entries(state?.languageReferences ?? {})) {
    if (r.value === 'hidden') out.delete(itemId);
    else if (r.value === 'recommended') out.set(itemId, 'language');
  }
  return out;
}

/** An admin's choice on one passage: true linked by hand, false hidden here, undefined when the coordinates decide. */
export function passageLink(state: ReferenceState, unitId: string, itemId: string): boolean | undefined {
  return state.passageLinks[unitId]?.[itemId]?.value;
}

/** Items linked to a passage by hand. */
export function linkedTo(state: ReferenceState, unitId: string): string[] {
  return Object.entries(state.passageLinks[unitId] ?? {}).filter(([, r]) => r.value).map(([id]) => id).sort();
}

/** What a version or review records as used, sources first, then by name. */
export function usedOn(state: ReferenceState, subject: { takeId?: string; reviewId?: string }): (UsedReference & { by: string })[] {
  const order = { source: 0, guide: 1, note: 2, questions: 3 } as const;
  return Object.values(state.referencesUsed[usedKey(subject)] ?? {})
    .map(({ hlc: _h, eventId: _e, ...rest }) => rest)
    .sort((a, b) => order[a.kind] - order[b.kind] || a.name.localeCompare(b.name) || (a.itemId < b.itemId ? -1 : 1));
}

// ---- sources and timings ---------------------------------------------------------

const OT_BOOKS = new Set([
  'GEN', 'EXO', 'LEV', 'NUM', 'DEU', 'JOS', 'JDG', 'RUT', '1SA', '2SA', '1KI', '2KI', '1CH', '2CH', 'EZR', 'NEH', 'EST',
  'JOB', 'PSA', 'PRO', 'ECC', 'SNG', 'ISA', 'JER', 'LAM', 'EZK', 'DAN', 'HOS', 'JOL', 'AMO', 'OBA', 'JON', 'MIC', 'NAM',
  'HAB', 'ZEP', 'HAG', 'ZEC', 'MAL'
]);

/** Which testament a book is in, for picking Bible Brain filesets (many Bibles have New Testament audio only). */
export function testamentOf(book: string): 'OT' | 'NT' {
  return OT_BOOKS.has(book) ? 'OT' : 'NT';
}

/** A verse span in one chapter's recording. */
interface Span { startMs: number; endMs: number }

/** Where verses `from`..`to` (inclusive) sit in a chapter's recording, by the segments that cover them; null when none do. */
export function verseSpan(timing: Pick<TimingDoc, 'segments'>, from: number, to: number = from): Span | null {
  const hit = timing.segments.filter((s) => s.verseEnd >= from && s.verseStart <= to);
  if (hit.length === 0) return null;
  return { startMs: Math.min(...hit.map((s) => s.startMs)), endMs: Math.max(...hit.map((s) => s.endMs)) };
}

/** The verse (segment) playing at `ms`: before the first verse there is none (the spoken heading). */
export function segmentAt(timing: Pick<TimingDoc, 'segments'>, ms: number): { verseStart: number; verseEnd: number } | null {
  for (const s of timing.segments) if (ms >= s.startMs && ms < s.endMs) return { verseStart: s.verseStart, verseEnd: s.verseEnd };
  const last = timing.segments[timing.segments.length - 1];
  return last && ms >= last.endMs ? { verseStart: last.verseStart, verseEnd: last.verseEnd } : null;
}

/**
 * FCBH's `/timestamps` rows (verse starts in seconds, "0" the spoken
 * heading) as segments that run end to end, the last to the end of the file.
 */
export function segmentsFromStarts(rows: { verse: number; seconds: number }[], durationMs: number): { introEndMs: number; segments: TimingDoc['segments'] } {
  const sorted = [...rows].sort((a, b) => a.verse - b.verse);
  const verses = sorted.filter((r) => r.verse > 0);
  const introEndMs = verses[0] ? Math.round(verses[0].seconds * 1000) : 0;
  const segments = verses.map((r, i) => {
    const startMs = Math.round(r.seconds * 1000);
    const next = verses[i + 1];
    const endMs = next ? Math.round(next.seconds * 1000) : Math.max(startMs, durationMs);
    return { verseStart: r.verse, verseEnd: next ? Math.max(r.verse, next.verse - 1) : r.verse, startMs, endMs: Math.max(startMs, endMs) };
  });
  return { introEndMs, segments };
}

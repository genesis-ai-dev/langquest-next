import type { EventEnvelope } from './events';
import type { Hlc } from './hlc';
import { KEY_TERM_FIELD_ID } from './keyTermFields';

/**
 * A key word's pictures and videos: the built-in field `picture`
 * (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md),
 * which the key-word fields decision kept for later
 * (docs/decisions/2026-11-30-key-word-fields.md).
 *
 * Someone who fills in key words puts a picture or a video on a word in one
 * of two ways: they choose one from the pictures and videos the team's
 * reference material has (UBS's pictures, a dictionary of videos), which
 * the word then names by the library item and LangQuest's copy; or, on the
 * web, they add a file of the team's own, which goes to the language's
 * files (`<org>/<language>/<hash>.<ext>`). Nothing is put on a word by the
 * verses it is in: a verse can have many pictures that have nothing to do
 * with the word (Caleb, 2026-12-18).
 *
 * One event, `v1.KeyTermMediaSet`, in the word's language: a register per
 * (word, picture), the later clock winning (then the higher event id), and
 * `shown` false takes it off. A word shows its pictures in the order they
 * were first put on it.
 */

/** Pictures and videos, as their files are kept: the formats the file store keeps for them. */
export const KEY_TERM_MEDIA_FORMATS = { picture: ['jpg', 'png', 'webp', 'gif'], video: ['mp4', 'webm'] } as const;
export type KeyTermMediaKind = keyof typeof KEY_TERM_MEDIA_FORMATS;

/** The longest title and credit a picture carries, in characters. */
export const KEY_TERM_MEDIA_TITLE_MAX = 300;
export const KEY_TERM_MEDIA_CREDIT_MAX = 2000;
/** The longest web address a picture names. */
const URL_MAX = 2000;

export interface KeyTermMediaWorkEvents {
  /**
   * A picture or a video on a word, or taken off it (`shown` false). Register per (word, `mediaId`), later clock wins.
   * `hash` and `format` name the file a phone shows or plays: the team's own file in the language's files, or, with
   * `itemId`, LangQuest's copy of a picture or video in the library item it comes from, whose `url` is the publisher's
   * address for it. `poster` is a video's still picture (a hash or an address), `seconds` its length.
   */
  'v1.KeyTermMediaSet': {
    termId: string;
    mediaId: string;
    kind: KeyTermMediaKind;
    hash: string;
    format: string;
    itemId?: string;
    url?: string;
    poster?: string;
    seconds?: number;
    title: string;
    credit?: string;
    shown: boolean;
  };
}

type MediaPayload = KeyTermMediaWorkEvents['v1.KeyTermMediaSet'];

/** One picture or video as the fold keeps it: the latest event's payload, and the clock it was first put on at. */
export interface KeyTermMediaEntry {
  value: Omit<MediaPayload, 'termId' | 'mediaId'>;
  hlc: Hlc;
  eventId: string;
  actorId: string;
  /** The earliest clock any event for this picture carried: the word's pictures are in this order. */
  first: Hlc;
}

/** A picture or video on a word, as a screen shows it. */
export interface KeyTermMedia extends Omit<MediaPayload, 'termId' | 'shown'> {
  /** Who put it on the word last, and when. */
  actorId: string;
  hlc: Hlc;
}

const HASH = /^[0-9a-f]{64}$/;
const HTTPS = /^https:\/\/\S+$/;

/** Why a `v1.KeyTermMediaSet` payload is not one, or null. Core's half of the SQL check in `_validate_payload_key_terms`. */
export function keyTermMediaError(p: Record<string, unknown>): string | null {
  for (const k of ['termId', 'mediaId', 'hash', 'format'] as const) if (typeof p[k] !== 'string' || p[k] === '') return `${k} must be a non-empty string`;
  if (!KEY_TERM_FIELD_ID.test(p['mediaId'] as string)) return 'mediaId may use letters, digits, _ and - only';
  if (!HASH.test(p['hash'] as string)) return 'hash must be a SHA-256 hex digest';
  const kind = p['kind'];
  if (kind !== 'picture' && kind !== 'video') return 'kind must be one of picture, video';
  if (!(KEY_TERM_MEDIA_FORMATS[kind] as readonly string[]).includes(p['format'] as string)) return `format must be one of ${KEY_TERM_MEDIA_FORMATS[kind].join(', ')}`;
  if (p['itemId'] !== undefined && (typeof p['itemId'] !== 'string' || p['itemId'] === '')) return 'itemId must be a non-empty string';
  if (p['url'] !== undefined && !(typeof p['url'] === 'string' && HTTPS.test(p['url']) && p['url'].length <= URL_MAX)) return 'url must be an https address';
  const poster = p['poster'];
  if (poster !== undefined && !(typeof poster === 'string' && (HASH.test(poster) || (HTTPS.test(poster) && poster.length <= URL_MAX)))) return 'poster must be a SHA-256 hex digest or an https address';
  if (p['seconds'] !== undefined && !(typeof p['seconds'] === 'number' && Number.isFinite(p['seconds']) && p['seconds'] >= 0 && p['seconds'] <= 86400)) return 'seconds must be a number from 0 to 86400';
  if (typeof p['title'] !== 'string' || p['title'].length > KEY_TERM_MEDIA_TITLE_MAX) return `title must be a string of at most ${KEY_TERM_MEDIA_TITLE_MAX} characters`;
  if (p['credit'] !== undefined && !(typeof p['credit'] === 'string' && p['credit'].length <= KEY_TERM_MEDIA_CREDIT_MAX)) return `credit must be a string of at most ${KEY_TERM_MEDIA_CREDIT_MAX} characters`;
  if (typeof p['shown'] !== 'boolean') return 'shown must be a boolean';
  return null;
}

const later = (current: { hlc: Hlc; eventId: string } | undefined, e: Pick<EventEnvelope, 'hlc' | 'id'>) =>
  !current || current.hlc < e.hlc || (current.hlc === e.hlc && current.eventId < e.id);

/** Fold one `v1.KeyTermMediaSet` into its word's pictures. Order-independent: each picture is a register, and `first` the least clock. */
export function applyKeyTermMediaEvent(media: Record<string, KeyTermMediaEntry>, e: EventEnvelope): void {
  const { termId: _termId, mediaId, ...value } = e.payload as MediaPayload;
  const prior = media[mediaId];
  const first = prior && prior.first < e.hlc ? prior.first : e.hlc;
  media[mediaId] = later(prior, e)
    ? { value, hlc: e.hlc, eventId: e.id, actorId: e.actorId, first }
    : { ...prior!, first };
}

/** A word's pictures and videos that are on it, in the order they were first put on it. */
export function keyTermMediaOf(media: Record<string, KeyTermMediaEntry> | undefined): KeyTermMedia[] {
  return Object.entries(media ?? {})
    .filter(([, m]) => m.value.shown)
    .sort(([a, x], [b, y]) => (x.first < y.first ? -1 : x.first > y.first ? 1 : a < b ? -1 : 1))
    .map(([mediaId, m]) => {
      const { shown: _shown, ...rest } = m.value;
      return { mediaId, ...rest, actorId: m.actorId, hlc: m.hlc };
    });
}

/** The picture of this file on a word, when there is one: a file is put on a word once. */
export function keyTermMediaByFile(media: readonly KeyTermMedia[], hash: string): KeyTermMedia | null {
  return media.find((m) => m.hash === hash) ?? null;
}

/**
 * The picture files a language's words show, each once: what a phone keeps ahead while it keeps any passage of the
 * language, so a word's pictures show offline. `own`: the team's own file, in the language's files; else LangQuest's
 * copy, which the organization reads through the library item. Videos are left out: a film is large, and plays when
 * tapped.
 */
export function keyTermPictureFiles(terms: Record<string, { media?: Record<string, KeyTermMediaEntry> }>): { hash: string; format: string; own: boolean }[] {
  const out = new Map<string, { hash: string; format: string; own: boolean }>();
  for (const term of Object.values(terms)) {
    for (const m of Object.values(term.media ?? {})) {
      const v = m.value;
      if (v.shown && v.kind === 'picture' && !out.has(v.hash)) out.set(v.hash, { hash: v.hash, format: v.format, own: !v.itemId });
    }
  }
  return [...out.values()];
}

import type { DocumentSize, SizePart } from '@langquest-next/core';

/**
 * What teammates' phones said of the documents this phone lacks (`doc-sizes`, docs/offline-content-plan.md section 6):
 * each document's size by type and what that phone held of its files, kept so "Download from Sam's phone" can list an
 * item this phone holds none of. Pure: the store is nearbySizes.native.ts.
 *
 * Kept as an index (`nearbySizes:<org>/<language>`: each teammate, and when each item's head was last answered) and,
 * for each teammate, the answers by head (`nearbySizes:<org>/<language>/<key>`). An answer for a publisher's guides is
 * hundreds of KB, so only a few teammates are kept, the latest heard.
 */

/** A teammate is asked about an item again once its answer is this old: what a phone holds changes as it downloads. */
export const SIZES_FRESH_MS = 6 * 60 * 60 * 1000;
/** Teammates whose answers are kept, the latest answered. */
export const SIZES_TEAMMATES_KEPT = 4;
/** Heads kept for one teammate: far above the items a language has. */
const HEADS_KEPT = 64;

/** What a teammate said of one document: its size, and the files of it that phone held (sync's `DocOffer`). */
export interface DocOffer { hash: string; size: DocumentSize; here: SizePart[] }

export type SizesIndex = Record<string, { at: number; heads: Record<string, number> }>;

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** The index as it was saved, held to its shape; anything else reads as empty. */
export function readSizesIndex(raw: string | null | undefined): SizesIndex {
  let v: unknown;
  try { v = JSON.parse(raw ?? 'null'); } catch { return {}; }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return {};
  const out: SizesIndex = {};
  for (const [key, entry] of Object.entries(v as Record<string, unknown>)) {
    const e = entry as { at?: unknown; heads?: unknown } | null;
    if (!e || !isCount(e.at) || typeof e.heads !== 'object' || e.heads === null) continue;
    const heads: Record<string, number> = {};
    for (const [head, at] of Object.entries(e.heads as Record<string, unknown>)) if (isCount(at)) heads[head] = at;
    out[key] = { at: e.at, heads };
  }
  return out;
}

/** Of these heads, those this teammate was not asked about within `SIZES_FRESH_MS`. */
export function sizesWantedOf(index: SizesIndex, key: string, heads: readonly string[], now: number): string[] {
  const asked = index[key]?.heads ?? {};
  return heads.filter((h) => asked[h] === undefined || now - asked[h] >= SIZES_FRESH_MS || asked[h] > now);
}

/** The index once a teammate answered for a head, and the teammates whose answers go to keep no more than `SIZES_TEAMMATES_KEPT`. */
export function sizesIndexAfter(index: SizesIndex, key: string, head: string, now: number): { index: SizesIndex; dropped: string[] } {
  const next: SizesIndex = { ...index, [key]: { at: now, heads: { ...(index[key]?.heads ?? {}), [head]: now } } };
  const latest = Object.keys(next).sort((a, b) => next[b]!.at - next[a]!.at);
  const dropped = latest.slice(SIZES_TEAMMATES_KEPT);
  for (const k of dropped) delete next[k];
  return { index: next, dropped };
}

type Rows = [string, DocOffer['size'], DocOffer['here']][];

/** A teammate's kept answers with one head's replaced; a head the index no longer names is dropped. */
export function offersTextAfter(raw: string | null | undefined, head: string, docs: readonly DocOffer[], heads: Readonly<Record<string, number>>): string {
  let before: Record<string, unknown> = {};
  try {
    const v: unknown = JSON.parse(raw ?? 'null');
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) before = v as Record<string, unknown>;
  } catch { /* A text that does not read is started again. */ }
  const next: Record<string, unknown> = {};
  for (const [h, rows] of Object.entries(before)) if (h !== head && heads[h] !== undefined) next[h] = rows;
  next[head] = docs.map((d): Rows[number] => [d.hash, d.size, d.here]);
  const kept = Object.keys(next).sort((a, b) => (heads[b] ?? 0) - (heads[a] ?? 0)).slice(0, HEADS_KEPT);
  return JSON.stringify(Object.fromEntries(kept.map((h) => [h, next[h]])));
}

/**
 * A teammate's kept answers by document: each head's read as a session's answer is (`parse`, sync's `parseDocSizes`,
 * handed in because only a phone's file imports the nearby entry), a head that does not read left out.
 */
export function readOffers(raw: string | null | undefined, parse: (text: string) => DocOffer[] | null): Map<string, DocOffer> {
  const out = new Map<string, DocOffer>();
  let v: unknown;
  try { v = JSON.parse(raw ?? 'null'); } catch { return out; }
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return out;
  for (const rows of Object.values(v as Record<string, unknown>)) {
    for (const offer of parse(JSON.stringify(rows)) ?? []) out.set(offer.hash, offer);
  }
  return out;
}

import { askText, isObject, type CopyAsker } from './nearbyCopyPaging';
import { OfflineError } from './types';

/** What a library's items are called in a language, between two phones (`labels`, with `copy-labels`, review item 13). */

/**
 * The most a `labels` answer may be, and the names it may hold (review item 13): a language's
 * library is a few thousand items at most, each named in a line or two.
 */
export const COPY_LABELS_MAX_CHARS = 2 * 1024 * 1024;
export const COPY_LABELS_MAX_COUNT = 5_000;
const LABEL_KEY_MAX_CHARS = 512;
const LABEL_NAME_MAX_CHARS = 256;
const LABEL_DESCRIPTION_MAX_CHARS = 4_000;

/** What another organization's library item is called in one language (decision 195), as the app keeps it. */
export interface NearbyLabel {
  name: string;
  description?: string;
}

/**
 * The names this phone keeps for library items in the language the app shows (`library-labels:<lang>`,
 * decision 195), between teammates (2026-11-24, review item 13): a phone that joined offline, or one
 * that never got online in its language, sees its team's guides and templates under the names the
 * inviter's phone shows, until the server's own read replaces them.
 */
export interface NearbyLabels {
  /** The language the app shows, whose names this phone keeps; null for one that needs none (English), which asks for none. */
  lang(): Promise<string | null>;
  /** What this phone keeps in a language, by `${orgId}/${itemId}`. */
  kept(lang: string): Promise<ReadonlyMap<string, NearbyLabel>>;
  /** What it keeps there came whole from the server, whose word no teammate's improves: then nothing is asked. */
  fromServer(lang: string): Promise<boolean>;
  /** Keep a teammate's names for keys this phone has none for; what it has stays. */
  keep(lang: string, labels: ReadonlyMap<string, NearbyLabel>): Promise<void>;
  /** A read or keep of names that threw: the app notes it in its diagnostics. The names are left for another session. */
  failed?(err: unknown): void;
}

/** The names kept for these keys, as a `labels` answer: sorted by key, within `COPY_LABELS_MAX_CHARS`, the rest left out. */
export function labelsText(kept: ReadonlyMap<string, NearbyLabel>, keys: readonly string[]): string {
  const out: [string, NearbyLabel][] = [];
  let chars = 2;
  for (const key of keys) {
    const label = kept.get(key);
    if (!label || typeof label.name !== 'string') continue;
    const entry: [string, NearbyLabel] = [key, label.description ? { name: label.name, description: label.description } : { name: label.name }];
    const size = JSON.stringify(entry).length + 1;
    if (out.length >= COPY_LABELS_MAX_COUNT || chars + size > COPY_LABELS_MAX_CHARS) break;
    out.push(entry);
    chars += size;
  }
  return JSON.stringify(out);
}

/** A teammate's `labels` answer: only entries of the form a phone keeps, for keys `wanted` takes, within bounds. Anything else is dropped. */
export function parseLabels(text: string, wanted: (key: string) => boolean): Map<string, NearbyLabel> {
  const out = new Map<string, NearbyLabel>();
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return out; }
  if (!Array.isArray(raw)) return out;
  for (const entry of raw.slice(0, COPY_LABELS_MAX_COUNT) as unknown[]) {
    if (!Array.isArray(entry) || entry.length !== 2 || typeof entry[0] !== 'string' || !isObject(entry[1])) continue;
    const [key, label] = entry as [string, Record<string, unknown>];
    const { name, description } = label;
    if (key.length > LABEL_KEY_MAX_CHARS || !wanted(key) || out.has(key)) continue;
    if (typeof name !== 'string' || name.trim() === '' || name.length > LABEL_NAME_MAX_CHARS) continue;
    if (description !== undefined && (typeof description !== 'string' || description.length > LABEL_DESCRIPTION_MAX_CHARS)) continue;
    out.set(key, typeof description === 'string' && description !== '' ? { name, description } : { name });
  }
  return out;
}

/**
 * The names this phone's library items go by in the app's language, asked of a teammate that serves
 * them (`copy-labels`, 2026-11-24, review item 13), each kept only where this phone has none: none
 * is asked when the app needs none (English), when what it keeps came from the server, or when no
 * item of `wanted` lacks one. Answers how many it kept. A drop throws, as any ask does; any other
 * failure, this phone's own store's among them, answers 0 and is told to `labels.failed`.
 */
export async function takeLabels(asker: CopyAsker, labels: NearbyLabels, wanted: readonly string[] | (() => Promise<readonly string[]>)): Promise<number> {
  try {
    return await labelsFrom(asker, labels, wanted);
  } catch (err) {
    if (err instanceof OfflineError) throw err;
    // Names are a nice-to-have (the review of item 13's fix): a store that cannot read or keep them gives none this
    // time, as the names step does, and the session's documents, Have and events, or the copy's documents, go on.
    try {
      labels.failed?.(err);
    } catch {
      // Noting is best effort.
    }
    return 0;
  }
}

async function labelsFrom(asker: CopyAsker, labels: NearbyLabels, wanted: readonly string[] | (() => Promise<readonly string[]>)): Promise<number> {
  const lang = await labels.lang();
  if (!lang || await labels.fromServer(lang)) return 0;
  // Worked out only now: a phone in English, or whose names came from the server, walks nothing for them.
  const keys = typeof wanted === 'function' ? await wanted() : wanted;
  if (keys.length === 0) return 0;
  const kept = await labels.kept(lang);
  const lacking = new Set(keys.filter((k) => !kept.has(k)));
  if (lacking.size === 0) return 0;
  let text: string;
  try {
    text = await askText(asker, { part: 'labels', lang }, COPY_LABELS_MAX_CHARS);
  } catch (err) {
    if (err instanceof OfflineError) throw err;
    // A teammate that cannot answer gives none this time.
    return 0;
  }
  const got = parseLabels(text, (key) => lacking.has(key));
  if (got.size > 0) await labels.keep(lang, got);
  return got.size;
}

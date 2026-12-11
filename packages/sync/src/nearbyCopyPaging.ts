import type { Message } from './nearbyWire';

/**
 * What every copy part shares (docs/nearby-sync-plan.md 14.1, 4): a text paged by character offsets in decimal, or a
 * passage's rows by `[unitId, offset]`, so a dropped link resumes from what came; the sender's side cuts a part, the
 * newcomer's asks for the next until the text is whole.
 */

export type CopyAsk = Extract<Message, { t: 'copy-ask' }>;
export type CopyPart = Extract<Message, { t: 'copy-part' }>;
export type CopyNo = Extract<Message, { t: 'copy-no' }>;
export type CopyNoReason = CopyNo['reason'];

/** Encoded bytes a part's body may take inside its message, under `NEARBY_MESSAGE_MAX` with room for the rest. */
export const COPY_PART_BODY_BYTES = 900 * 1024;
/** The most a newcomer joins from one text: a hostile sender cannot fill its memory. */
export const COPY_TEXT_MAX_CHARS = 256 * 1024 * 1024;

/**
 * The longest prefix of `text` from `start` whose JSON string takes at most `budget` bytes of
 * UTF-8, never splitting a surrogate pair. Answers the end offset.
 */
export function sliceEnd(text: string, start: number, budget = COPY_PART_BODY_BYTES): number {
  // No character costs more than 6 bytes in a JSON string: when the rest fits even so, it is not walked (review P6).
  if (2 + (text.length - start) * 6 <= budget) return text.length;
  let cost = 2;
  let i = start;
  while (i < text.length) {
    const c = text.charCodeAt(i);
    const pair = c >= 0xd800 && c <= 0xdbff && i + 1 < text.length && text.charCodeAt(i + 1) >= 0xdc00 && text.charCodeAt(i + 1) <= 0xdfff;
    const step = pair ? 4 : c === 0x22 || c === 0x5c ? 2 : c < 0x20 ? 6 : c < 0x80 ? 1 : c < 0x800 ? 2 : c >= 0xd800 && c <= 0xdfff ? 6 : 3;
    if (cost + step > budget) break;
    cost += step;
    i += pair ? 2 : 1;
  }
  return i;
}

export const offsetOf = (after: string | undefined): number | null => {
  if (after === undefined) return 0;
  return /^(0|[1-9][0-9]{0,15})$/.test(after) ? Number(after) : null;
};

/** A text's part from `after`: the body and where the next begins. */
export function partOf(text: string, after: string | undefined): { body: string; next: string | null } | null {
  const at = offsetOf(after);
  if (at === null || at > text.length) return null;
  const end = sliceEnd(text, at);
  if (end === at && at < text.length) return null;
  return { body: text.slice(at, end), next: end < text.length ? String(end) : null };
}

export const rowsKey = (after: string | undefined): [string, number] | null => {
  if (after === undefined) return null;
  try {
    const v = JSON.parse(after) as unknown;
    return Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number' && Number.isSafeInteger(v[1]) && v[1] >= 0 ? [v[0], v[1]] : null;
  } catch {
    return null;
  }
};

/** One row on the wire: everything but its passage, which the ask names. */
export type WireRow = [kind: string, id: string, ref: string, json: string];

const NO_REASONS: ReadonlySet<string> = new Set<CopyNoReason>(['not-allowed', 'not-filled', 'not-here', 'versions']);
export const isNo = (text: string | CopyNoReason): text is CopyNoReason => NO_REASONS.has(text);

/** One ask over the link and its answer. Rejects with `OfflineError` when the link goes. */
export type CopyAsker = (ask: Omit<CopyAsk, 't'>) => Promise<CopyPart | CopyNo>;

/**
 * Refused by the sender, for this reason: the newcomer asks another teammate. `moved`: the
 * sender's checkpoint changed during the session in which this phone took its copy from it, so
 * its rows belong to another copy (2026-11-24, review item 4).
 */
export class CopyRefused extends Error {
  override name = 'CopyRefused';
  constructor(readonly reason: CopyNoReason | 'malformed' | 'moved') {
    super(reason);
  }
}

/** A whole text, part by part, from offset 0. */
export async function askText(asker: CopyAsker, ask: Omit<CopyAsk, 't' | 'after'>, max = COPY_TEXT_MAX_CHARS, first?: Promise<CopyPart | CopyNo>): Promise<string> {
  const parts: string[] = [];
  let at = 0;
  for (;;) {
    // The first part may have been asked ahead of its turn (review P5); the rest only once it is this text's turn.
    const got = at === 0 && first ? await first : await asker(at === 0 ? ask : { ...ask, after: String(at) });
    if (got.t === 'copy-no') throw new CopyRefused(got.reason);
    at += got.body.length;
    // Past its bound, the last part included: nothing more is joined.
    if (at > max) throw new CopyRefused('malformed');
    parts.push(got.body);
    if (got.next === null) return parts.join('');
    if (got.next !== String(at)) throw new CopyRefused('malformed');
  }
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

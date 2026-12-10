import { decodeHlc, encodeHlc, externalKeyError, externalValue, type AnyEvent, type LanguageState } from '@langquest-next/core';
import { iso, languageAccess, refuse, wallOf, type Refusal } from './viewReads';
import { checked, deviceOf, envelope, type WriteContext } from './viewWrites';
/**
 * Third-party apps' values in a language (decisions.md 79): read by key or
 * by change, and written as the token's person from the token's device.
 * Core says what the event holds (outsideWrites.ts `externalValue`).
 */

/** The most a value's data may hold, as UTF-8 JSON. Only the Worker writes them, so the cap is kept here. */
export const EXTERNAL_DATA_MAX_BYTES = 4096;
/** Values in one answer; `after` (the last key) asks for the next ones. */
export const EXTERNAL_VALUES_PAGE = 500;

/** A third-party app's value as the API gives it, with who wrote it. */
export interface ExternalValueOut {
  key: string;
  /** Null when the key was deleted (listed only with changedSince, so a follower sees deletions). */
  data: Record<string, unknown> | null;
  /** The person, and the token by its id; http.ts adds the app's name. */
  writtenBy: { profileId: string; tokenId: string | null; app?: string };
  at: string;
}

export interface ExternalValueFilter {
  keyPrefix?: string;
  changedSince?: string;
  /** Keys after this one, for the next page. */
  after?: string;
}

/** The token behind a device, `api-<tokenId>` (deviceOf), or null for a review link's (`api-link-…`) or anything else. */
const tokenOfDevice = (deviceId: string): string | null =>
  deviceId.startsWith('api-') && !deviceId.startsWith('api-link-') ? deviceId.slice(4) : null;

function valueOut(key: string, r: LanguageState['externalValues'][string]): ExternalValueOut {
  return { key, data: r.value.data, writtenBy: { profileId: r.value.actorId, tokenId: tokenOfDevice(r.value.deviceId) }, at: iso(r.hlc) };
}

/** The latest value per key, in key order. A deleted key is left out unless the caller follows changes. */
export function externalValuesFor(state: LanguageState, filter: ExternalValueFilter = {}): { values: ExternalValueOut[]; nextAfter: string | null } {
  const since = filter.changedSince ? Date.parse(filter.changedSince) : null;
  const keys = Object.keys(state.externalValues ?? {})
    .filter((k) => (!filter.keyPrefix || k.startsWith(filter.keyPrefix)) && (!filter.after || k > filter.after))
    .sort();
  const values: ExternalValueOut[] = [];
  for (const k of keys) {
    const r = state.externalValues[k]!;
    if (since !== null ? wallOf(r.hlc) <= since : r.value.data === null) continue;
    if (values.length === EXTERNAL_VALUES_PAGE) return { values, nextAfter: values[values.length - 1]!.key };
    values.push(valueOut(k, r));
  }
  return { values, nextAfter: null };
}

/** One key's value, or why not: a key never written, or deleted, is not found. */
export function externalValueFor(state: LanguageState, key: string): ExternalValueOut | Refusal {
  const r = state.externalValues?.[key];
  return r && r.value.data !== null ? valueOut(key, r) : refuse(404, 'no_value', 'There is no value under that key in this language.');
}

/** A PUT's body: `{ "data": { … } }`, at most 4 KB as JSON. */
export function parseExternalValue(body: unknown): { data: Record<string, unknown> } | Refusal {
  const data = (body as Record<string, unknown> | null)?.['data'];
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return refuse(400, 'bad_request', 'Send { "data": { … } }: data is a JSON object. DELETE removes a key.');
  if (new TextEncoder().encode(JSON.stringify(data)).length > EXTERNAL_DATA_MAX_BYTES) {
    return refuse(413, 'too_large', `data can be at most ${EXTERNAL_DATA_MAX_BYTES} bytes of JSON. Keep totals, not one value per event.`);
  }
  return { data: data as Record<string, unknown> };
}

/** A value stored (or a key deleted, with null) as the token's person, from the token's device. Only this ever appends v1.ExternalValueSet. */
export function externalValueEvent(ctx: Omit<WriteContext, 'unitId'>, key: string, data: Record<string, unknown> | null): AnyEvent | Refusal {
  const { grant, org, records, languageId } = ctx;
  // External values are the whole language's, held in memory with what it shares.
  const state = records.shared;
  if (!grant.scopes.includes('external_values')) return refuse(403, 'scope', 'This token was not given the "external_values" scope.');
  const can = languageAccess(grant, org, languageId);
  if (!can) return refuse(404, 'no_language', 'This token cannot open that language.');
  if (!can.externalValues.write) return refuse(403, 'privilege', 'The account behind this token cannot translate, review or fill reference material in this language, which storing values needs.');
  const bad = externalKeyError(key);
  if (bad) return refuse(400, 'bad_key', `${bad}. Start keys with your app's own name, such as org.example.app/…`);
  const device = deviceOf(grant.tokenId);
  const spec = externalValue(key, data);
  const event = envelope(grant.orgId, languageId, grant.profileId, device, ctx.now, spec.type, `api-ev-${crypto.randomUUID()}`, spec.payload);
  // Stamped after the value it replaces, so a second write in the same millisecond wins as the newer one.
  const prior = state.externalValues?.[key];
  if (prior && prior.hlc >= event.hlc) {
    const p = decodeHlc(prior.hlc);
    event.hlc = encodeHlc(p.wallMs, p.counter + 1, device);
  }
  return checked(event);
}

import {
  canonicalJson, CommandError, HlcClock, isHlc, languageInfo, languageOfOrgEvent, mayViewLanguage, membershipsOf, privilegeAllows,
  privilegeFor, privilegesFor, validateEvent, type AnyEvent, type LanguageState, type LibraryDoc, type OrgState
} from '@langquest-next/core';
import type { AppendResult } from '@langquest-next/sync';
import type { LanguageRecords } from '../languageRecords';
import { HANDLERS, ORG, Refused, refuse, type After, type Ctx, type Draft } from './adminBuild';
import { ADMIN_OPS, opAllowed, type AdminOp } from './adminOps';
import { problem, type Schema } from './adminSchema';
import { adminSchemas } from './adminSchemas';
import { adminScopeOf } from './adminScopes';
import type { Answer } from './org';
import { DatabaseRefusal } from './store';
import { coversLanguage, sha256Hex, type Grant } from './tokens';

/**
 * Runs one admin operation of the access-token API
 * (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md): checks the
 * request against the operation's schema, lets adminBuild.ts say which
 * events the change is, and appends them as the token's person through
 * `append_events_for_token`, where the database checks the token, its
 * scopes, its languages and what its person may do today.
 *
 * The checks here repeat the database's so a refusal comes in plain words
 * and before anything is written. The database is the one that decides.
 */

/** Events in one call to the database: under its 500, so a call is never refused for its size. One call is written whole or not at all. */
export const EVENTS_PER_APPEND = 400;
/** Library documents one token may store in an hour: a set of guides for the whole Bible is one or two thousand. */
export const DOCUMENTS_PER_HOUR = 5000;
/** Documents one question to the database names (`library_documents_for_token` takes 200). */
const DOCUMENTS_PER_ASK = 200;
/** What an Idempotency-Key may be: text a header carries, at most 200 characters. */
const IDEMPOTENCY_KEY = /^[\x21-\x7e]{1,200}$/;

export interface AdminCall {
  /** An `AdminOp.id`. */
  op: string;
  params: Record<string, string>;
  query: Record<string, string>;
  body: unknown;
  /** The caller's Idempotency-Key: the same key and the same request write nothing twice. */
  idempotencyKey: string | null;
}

export interface AdminDeps {
  /** The organization's fold. `fresh`: caught up to the log now. */
  orgState(fresh: boolean): Promise<OrgState>;
  records(languageId: string, fresh: boolean): Promise<LanguageRecords>;
  /** `append_events_for_token`: one row for each event. Throws `DatabaseRefusal` when the token is no longer live. */
  appendForToken(tokenId: string, events: AnyEvent[]): Promise<AppendResult[]>;
  /** `library_put_document_for_token`: the document's hash. */
  putDocument(tokenId: string, body: string): Promise<string>;
  /** `library_put_documents_for_token`: every document's hash, in their order. All are stored, or none. */
  putDocuments(tokenId: string, bodies: readonly string[]): Promise<string[]>;
  /** `library_documents_for_token`: each document's text, by hash, of those the organization holds. */
  documents(tokenId: string, hashes: readonly string[]): Promise<ReadonlyMap<string, string>>;
  now(): number;
  /** Count one change against the token's writes for this hour; false when they are spent. */
  allowWrite(tokenId: string): boolean;
  /** Count stored documents against the token's documents for this hour: all of them, or false and none. */
  allowDocuments(tokenId: string, count: number): boolean;
}

type No = Extract<Answer<never>, { ok: false }>;
const no = (status: number, code: string, error: string): No => ({ ok: false, status, code, error });

let schemas: Record<string, Schema> | null = null;
const allSchemas = () => (schemas ??= adminSchemas());

const adminOp = (id: string): AdminOp | undefined => ADMIN_OPS.find((o) => o.id === id);

/** Why a token may not use an operation, in the words of its scopes. */
function scopeRefusal(op: AdminOp): string {
  if (!op.write) return 'Reading settings, the library and key words needs the read scope or a manage: scope.';
  const scopes = op.write.scopes.join(op.write.need === 'all' ? ' and ' : ' or ');
  return `This needs the ${scopes} scope${op.write.scopes.length > 1 && op.write.need === 'all' ? 's' : ''}, and this token was not given ${op.write.scopes.length > 1 ? 'them' : 'it'}.`;
}

export async function runAdmin(deps: AdminDeps, grant: Grant, call: AdminCall): Promise<Answer<unknown>> {
  try {
    return await run(deps, grant, call);
  } catch (e) {
    if (e instanceof Refused) return no(e.status, e.code, e.error);
    // Core's commands refuse in the app's own words.
    if (e instanceof CommandError) return no(400, 'bad_request', e.message);
    if (e instanceof DatabaseRefusal) return databaseRefusal(e);
    throw e;
  }
}

function databaseRefusal(e: DatabaseRefusal): No {
  if (/unknown, revoked or expired/.test(e.message)) return no(401, 'revoked', 'This token was revoked or has expired.');
  if (e.sqlstate === '54000') return no(413, 'too_large', 'A library document can be at most 4 MB.');
  if (e.sqlstate === '22023') return no(400, 'bad_document', `The server did not take it: ${e.message}.`);
  return no(403, 'refused', `The server refused it: ${e.message}.`);
}

async function run(deps: AdminDeps, grant: Grant, call: AdminCall): Promise<Answer<unknown>> {
  const op = adminOp(call.op);
  const handler = op && HANDLERS[op.id];
  if (!op || !handler) return no(404, 'not_found', 'Not found. GET /api/v1 lists what is here.');
  if (!opAllowed(op, grant)) return no(403, 'scope', scopeRefusal(op));
  if (op.wholeOrg && grant.languageIds !== null) {
    return no(403, 'reach', 'This changes what the whole organization shares, so it needs a token that reaches every language.');
  }
  let body: Record<string, unknown> = {};
  if (op.body) {
    if (call.body === null || typeof call.body !== 'object' || Array.isArray(call.body)) return no(400, 'bad_request', 'Send a JSON object.');
    const bad = problem(allSchemas()[op.body]!, call.body, allSchemas());
    if (bad) return no(400, 'bad_request', bad);
    body = call.body as Record<string, unknown>;
  }
  if (call.idempotencyKey !== null && !IDEMPOTENCY_KEY.test(call.idempotencyKey)) {
    return no(400, 'bad_request', 'Idempotency-Key is 1 to 200 characters, with no spaces.');
  }

  const write = !!op.write;
  const tokenId = grant.tokenId;
  const org = await deps.orgState(write);
  if (membershipsOf(org, grant.profileId).length === 0) return no(403, 'refused', 'The person this token belongs to is no longer in the organization.');

  // Every state the operation read, by stream: the clock must pass what it replaces.
  const read = new Map<string, LanguageState[]>();
  const world = (o: OrgState, fresh: boolean): Pick<Ctx, 'language' | 'passage'> => {
    const records = new Map<string, Promise<LanguageRecords>>();
    const open = (languageId: string) => {
      if (!languageInfo(o, languageId) || !coversLanguage(grant, languageId) || !mayViewLanguage(o, grant.profileId, languageId)) {
        return refuse(404, 'no_language', 'This token cannot open that language.');
      }
      let held = records.get(languageId);
      if (!held) records.set(languageId, (held = deps.records(languageId, fresh)));
      return held;
    };
    const keep = (languageId: string, state: LanguageState) => {
      read.set(languageId, [...(read.get(languageId) ?? []), state]);
      return state;
    };
    return {
      language: async (languageId) => keep(languageId, (await open(languageId)).shared),
      passage: async (languageId, unitId) => keep(languageId, await (await open(languageId)).view([unitId]))
    };
  };

  const key = call.idempotencyKey ?? `auto-${crypto.randomUUID()}`;
  const seed = (await sha256Hex(`${tokenId}\n${key}`)).slice(0, 20);
  const before = world(org, write);
  // A language named in the address is checked before anything else is read.
  if (call.params['languageId'] !== undefined) await before.language(call.params['languageId']);
  const spendDocuments = (count: number) => {
    if (!deps.allowDocuments(tokenId, count)) refuse(429, 'rate_limited', `A token stores at most ${DOCUMENTS_PER_HOUR} library documents in an hour, and this one has too few left. Try again later.`);
  };
  const ctx: Ctx = {
    grant, org, seed, commandId: `by:${grant.profileId}:api-${seed}`, params: call.params, query: call.query, body, ...before,
    docs: async (hashes) => {
      const out = new Map<string, LibraryDoc>();
      const ask = [...new Set(hashes)];
      for (let i = 0; i < ask.length; i += DOCUMENTS_PER_ASK) {
        for (const [hash, text] of await deps.documents(tokenId, ask.slice(i, i + DOCUMENTS_PER_ASK))) out.set(hash, JSON.parse(text) as LibraryDoc);
      }
      return out;
    },
    put: async (doc) => {
      spendDocuments(1);
      return deps.putDocument(tokenId, canonicalJson(doc));
    },
    putAll: async (docs) => {
      spendDocuments(docs.length);
      return deps.putDocuments(tokenId, docs.map((d) => canonicalJson(d)));
    }
  };

  const outcome = await handler(ctx);
  // Documents stored on their own are no change to the log: an item that names them is.
  if (!write || op.noEvents) return { ok: true, data: await outcome.view({ grant, org, ...before }) };
  if (outcome.drafts.length === 0) return { ok: true, data: { changed: false, events: 0, ...(await outcome.view({ grant, org, ...before }) as object) } };

  const events = await stamp(deps, grant, org, ctx.commandId, outcome.drafts, read);
  const refusal = mayNot(grant, org, events);
  if (refusal) return refusal;
  if (!deps.allowWrite(tokenId)) return no(429, 'rate_limited', 'This token has used its writes for this hour. Try again later.');

  const appended = await append(deps, tokenId, events, key);
  if (!appended.ok) return appended;

  // Read it back so the answer shows the change. It is written either way, and the same request with the same key writes nothing more.
  try {
    const orgAfter = await deps.orgState(true);
    const after: After = { grant, org: orgAfter, ...world(orgAfter, true) };
    return { ok: true, data: { changed: appended.data > 0, events: appended.data, ...(await outcome.view(after) as object) } };
  } catch (e) {
    console.error(`agent admin read-back ${op.id}:`, e);
    return no(502, 'unavailable', 'Written, but it could not be read back just now. Read it again.');
  }
}

/** The newest clock in a fold: every register and record keeps the clock of the event that set it, as `hlc`. */
function newestHlc(value: unknown, newest: { hlc: string | null }): void {
  if (value === null || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    if (k === 'hlc') {
      if (isHlc(v) && (newest.hlc === null || v > newest.hlc)) newest.hlc = v;
    } else if (v !== null && typeof v === 'object') newestHlc(v, newest);
  }
}

/**
 * Give each draft its envelope, as the token's person from the device
 * `api-<token id>`, the organization's events first.
 *
 * Its id is made from the change's command and from what the event says, so
 * the same request sent again with the same Idempotency-Key makes the same
 * ids, which the database then counts as already written, whatever was
 * written in between. Its clock is later than every clock in the folds the
 * change was worked out from, as a phone's is after it pulls, so the change
 * wins over what it read and replaces.
 */
async function stamp(deps: AdminDeps, grant: Grant, org: OrgState, commandId: string, drafts: readonly Draft[], read: ReadonlyMap<string, LanguageState[]>): Promise<AnyEvent[]> {
  const deviceId = `api-${grant.tokenId}`;
  const ordered = [...drafts.filter((d) => d.streamId === ORG), ...drafts.filter((d) => d.streamId !== ORG)];
  const newest = { hlc: null as string | null };
  const streams = new Set(ordered.map((d) => d.streamId));
  if (streams.has(ORG)) newestHlc(org, newest);
  for (const streamId of streams) for (const state of read.get(streamId) ?? []) newestHlc(state, newest);
  const clock = new HlcClock(deviceId, deps.now);
  if (newest.hlc !== null) clock.receive(newest.hlc);
  const seen = new Set<string>();
  const events: AnyEvent[] = [];
  for (const d of ordered) {
    const id = `${commandId}:${(await sha256Hex(`${d.streamId}\n${d.type}\n${canonicalJson(d.payload)}`)).slice(0, 16)}`;
    if (seen.has(id)) continue;
    seen.add(id);
    events.push({ id, type: d.type, orgId: grant.orgId, streamId: d.streamId, actorId: grant.profileId, deviceId, hlc: clock.next(), payload: d.payload } as AnyEvent);
  }
  return events;
}

/** What the database will check, in plain words first: each event is valid, in the token's scopes, and what its person may do today. */
function mayNot(grant: Grant, org: OrgState, events: readonly AnyEvent[]): No | null {
  for (const e of events) {
    const invalid = validateEvent(e);
    if (invalid) return no(400, 'invalid', `This change is not valid: ${invalid}.`);
    const scope = adminScopeOf(e.type, e.payload);
    if (!scope) return no(400, 'bad_request', 'This is not a change the API makes.');
    if (!grant.scopes.includes(scope)) return no(403, 'scope', `Part of this change needs the ${scope} scope, which this token was not given.`);
    const languageId = e.streamId === ORG ? languageOfOrgEvent(e) : e.streamId;
    if (grant.languageIds !== null && (languageId === undefined || !grant.languageIds.includes(languageId))) {
      return no(403, 'reach', languageId === undefined
        ? 'Part of this change is for the whole organization, so it needs a token that reaches every language.'
        : 'Part of this change is in a language this token does not reach.');
    }
    const needed = privilegeFor(e);
    if (!privilegeAllows(needed, privilegesFor(org, grant.profileId, languageId))) {
      const words = Array.isArray(needed) ? needed.join(' or ') : String(needed);
      return no(403, 'privilege', `The person this token belongs to cannot make this change in the app${languageId === undefined ? '' : ' in this language'} (it needs ${words}), so the token cannot.`);
    }
  }
  return null;
}

/** Why the database refused, as an answer. The rows of one call share one cause; the others only say they were not written. */
function refusedRows(rows: readonly AppendResult[]): No {
  const reason = rows.find((r) => !r.accepted && r.reason && !r.reason.startsWith('not written:'))?.reason ?? rows.find((r) => !r.accepted)?.reason ?? 'no answer';
  if (/this account has written/.test(reason)) return no(429, 'daily_limit', `The server refused it: ${reason.replace(/^may not emit: /, '')}. Try again tomorrow.`);
  if (/^(invalid payload|malformed envelope)/.test(reason)) return no(400, 'invalid', `The server refused it: ${reason}.`);
  if (/the token needs the .* scope/.test(reason)) return no(403, 'scope', `The server refused it: ${reason}.`);
  if (/the token (must reach|does not reach)/.test(reason)) return no(403, 'reach', `The server refused it: ${reason}.`);
  return no(403, 'refused', `The server refused it: ${reason}.`);
}

/**
 * Append a change: each stream's events in calls of at most
 * EVENTS_PER_APPEND, the organization's first. The answer is how many events
 * are new. One call is written whole or not at all; a change of several
 * calls that stops part way says so, and the same request with the same
 * Idempotency-Key finishes it.
 */
async function append(deps: AdminDeps, tokenId: string, events: readonly AnyEvent[], key: string): Promise<Answer<number>> {
  const pages: AnyEvent[][] = [];
  for (const streamId of new Set(events.map((e) => e.streamId))) {
    const own = events.filter((e) => e.streamId === streamId);
    for (let i = 0; i < own.length; i += EVENTS_PER_APPEND) pages.push(own.slice(i, i + EVENTS_PER_APPEND));
  }
  let written = 0;
  const partly = (why: string) => `Part of this change is written (${written} events), and the rest is not: ${why} Send the same request again with "Idempotency-Key: ${key}" to finish it. Nothing is written twice.`;
  for (const [i, page] of pages.entries()) {
    let rows: AppendResult[];
    try {
      rows = await deps.appendForToken(tokenId, page);
    } catch (e) {
      if (i === 0) throw e;
      if (e instanceof DatabaseRefusal) {
        const told = databaseRefusal(e);
        return no(told.status, 'partly_written', partly(told.error));
      }
      console.error('agent admin append:', e);
      return no(502, 'partly_written', partly('the server could not answer just now.'));
    }
    if (rows.length !== page.length || rows.some((r) => !r.accepted)) {
      const refused = refusedRows(rows);
      return i === 0 ? refused : no(refused.status, 'partly_written', partly(refused.error));
    }
    written += rows.filter((r) => r.reason !== 'duplicate').length;
  }
  return { ok: true, data: written };
}

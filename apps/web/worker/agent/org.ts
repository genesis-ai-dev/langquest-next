import { languageInfo, languageName, privilegesFor, mayViewLanguage, orgLanguages, type AnyEvent, type OrgState } from '@langquest-next/core';
import type { AppendResult } from '@langquest-next/sync';
import type { OrgFolder } from '../orgFolder';
import type { LanguageRecords } from '../languageRecords';
import { MANAGE_SCOPES, type Grant, type ManageScope } from './tokens';
import { DOCUMENTS_PER_HOUR, runAdmin, type AdminCall, type AdminDeps } from './admin';
import { SCOPE_NEEDS } from './adminScopes';
import type { ChangePage, DeliveryOut, WebhookDispatcher } from './dispatch';
import type { WebhookRecord } from './store';
import {
  checkLinkSpec, externalValueEvent, externalValueFor, externalValuesFor, isRefusal, languageAccess, languagesFor, linkIsOpen, linkReviewEvent, linkView,
  mayRevokeLinks, mayStoreValues, passageFor, passagesFor, releaseEvent, reviewEvent,
  type ExternalValueFilter, type ExternalValueOut, type LanguageView, type LinkReviewInput, type LinkSpec, type LinkView, type PassageDetail,
  type PassageListItem, type PassageListQuery, type Receipts, type Refusal, type ReleaseInput, type ReviewInput, type ReviewLink, type Signer
} from './view';

export type AgentQuery =
  | { op: 'languages' }
  | { op: 'can'; languageId: string }
  | { op: 'passages'; languageId: string; query: PassageListQuery }
  | { op: 'passage'; languageId: string; unitId: string; takeId?: string }
  | { op: 'externalValues'; languageId: string; filter: ExternalValueFilter }
  | { op: 'externalValue'; languageId: string; key: string };

export type AgentWrite =
  | { op: 'review'; languageId: string; unitId: string; input: ReviewInput }
  | { op: 'release'; languageId: string; unitId: string; input: ReleaseInput }
  | { op: 'externalValue'; languageId: string; key: string; data: Record<string, unknown> | null };

export type Answer<T> = { ok: true; data: T } | (Refusal & { ok: false });

export interface OrgAccess {
  orgId: string;
  name: string;
  /**
   * Languages the person may view, whether they may review there (what the review scope needs), store values (the
   * external_values scope), and the `manage:` scopes they can use there (adminScopes.ts `SCOPE_NEEDS`).
   */
  languages: { languageId: string; name: string; mayReview: boolean; mayStoreValues: boolean; manage: ManageScope[] }[];
  /**
   * The `manage:` scopes the person can use across the whole organization. An organization with no
   * language yet has nothing above to say so, and its admin needs a token to add the first one.
   */
  manage: ManageScope[];
}

/** Writes one token (or one review link) may make in an hour, across every language. */
export const WRITES_PER_HOUR = 600;
/**
 * Voice notes one token or link may upload in an hour: ten answers' worth
 * of clips. Each is up to 20 MB and is recorded in the language's log, so
 * this is much lower than the writes (decisions.md 75).
 */
export const UPLOADS_PER_HOUR = 100;
/** Library files one token may upload in an hour (files.ts): a set of guides names thousands of recordings and pictures. */
export const FILES_PER_HOUR = 5000;
const HOUR_MS = 60 * 60 * 1000;
/**
 * Server receipts the object remembers: each is the database's stamp on an
 * event, which never changes (decisions.md 188), so a partner reading the
 * same passages again asks the database only about what is new to it.
 */
const RECEIPTS_KEPT = 20_000;
/**
 * How long the object trusts that the import has kept no LangQuest v2 stamp
 * for something: it keeps them on each pass (every 15 minutes), for audio
 * that reached v2 late too, and fills them in for work it brought over
 * before (decisions.md 188). One it has kept is remembered like a receipt.
 */
export const V2_RECHECK_MS = 15 * 60 * 1000;
/**
 * A passage read that takes this long writes one line to the Worker's log
 * saying where the time went (catching up the language, the database's
 * receipts, building the answer), with counts and no ids, so a slow read
 * can be found in Workers Logs by its parts. It sees network waits only:
 * a Worker's clock stands still while code runs and while the object's
 * SQLite answers, so a read slowed by those writes no line. The nightly
 * bulk read of 2026-11-17 took 2 to 19 s a page in the object and wrote
 * none; Workers Logs' CPU time for the object's call is the measure there.
 */
export const SLOW_READ_MS = 1_000;

/** What one answer's receipts cost: keys it named, keys the database was asked about, and the time those asks took. */
interface ReceiptCost { keys: number; asked: number; ms: number }

const no = (r: Refusal): Answer<never> => ({ ok: false, ...r });
const yes = <T>(data: T): Answer<T> => ({ ok: true, data });
const NO_LANGUAGE: Refusal = { status: 404, code: 'no_language', error: 'This token cannot open that language.' };

/**
 * The access-token API's side of an organization's Durable Object: it
 * answers from the organization stream and each language's records (the
 * shared part in memory, a few passages read from the object's SQLite at a
 * time, decisions.md 147), and writes through `append_events` as the
 * token's person (or a link's sharer), so the database applies the same
 * privilege checks it applies to their phone.
 */
export class AgentOrg {
  private readonly writes = new Map<string, number[]>();

  constructor(
    private readonly folder: OrgFolder,
    private readonly orgId: string,
    private readonly deps: {
      append(events: AnyEvent[]): Promise<AppendResult[]>; sign: Signer; now?: () => number; webhooks?: WebhookDispatcher;
      /**
       * A language's records. `fresh`: caught up to the log's head now (`LanguageRecordsKeeper.records`); otherwise
       * the object may answer from what it checked a few seconds ago, which is what a read needs.
       */
      records(languageId: string, fresh: boolean): Promise<LanguageRecords>;
      /** When the server received these records of a language (`received_times`); keys as `Receipts` names them. */
      received(languageId: string, keys: readonly string[]): Promise<ReadonlyMap<string, string>>;
      /** The database's doors for a token that changes settings (store.ts `adminStore`); without them the admin controls answer 503. */
      admin?: Pick<AdminDeps, 'appendForToken' | 'putDocument' | 'putDocuments' | 'documents'>;
    }
  ) {}

  /** Each receipt by language and key: its time (null for a v2 stamp not kept yet), and until when that holds. */
  private readonly receipts = new Map<string, { at: string | null; until: number }>();

  /** A language's receipts, from what the object remembers first and the database for the rest, in one question. */
  private receivedIn(languageId: string, cost?: ReceiptCost): Receipts {
    return async (keys) => {
      const out = new Map<string, string>();
      const ask: string[] = [];
      const now = this.now();
      for (const key of keys) {
        const known = this.receipts.get(`${languageId}\n${key}`);
        if (!known || known.until <= now) ask.push(key);
        else if (known.at !== null) out.set(key, known.at);
      }
      if (cost) cost.keys += keys.length;
      if (!ask.length) return out;
      const answer = await this.deps.received(languageId, ask);
      if (cost) {
        cost.asked += ask.length;
        cost.ms += this.now() - now;
      }
      for (const key of ask) {
        const at = answer.get(key) ?? null;
        if (at !== null) out.set(key, at);
        // A v2 stamp not kept yet may be by the import's next pass; anything else missing is asked again next time.
        if (at === null && !key.startsWith('v2:')) continue;
        // The oldest go first once there are too many: a Map keeps the order they came in.
        this.receipts.delete(`${languageId}\n${key}`);
        if (this.receipts.size >= RECEIPTS_KEPT) this.receipts.delete(this.receipts.keys().next().value!);
        this.receipts.set(`${languageId}\n${key}`, { at, until: at === null ? now + V2_RECHECK_MS : Infinity });
      }
      return out;
    };
  }

  /**
   * A language the organization lists, caught up now: the organization
   * stream alone (no language is folded for it) and the language's records.
   * Null when the organization does not list it. A write, or a read of
   * what was just written, passes `fresh`: it must see the log as it is.
   */
  private async language(languageId: string, fresh = false): Promise<{ org: OrgState; records: LanguageRecords } | null> {
    const org = await this.folder.orgOnly();
    if (!languageInfo(org, languageId)) return null;
    return { org, records: await this.deps.records(languageId, fresh) };
  }

  private now() {
    return (this.deps.now ?? Date.now)();
  }

  async access(profileId: string): Promise<OrgAccess | null> {
    // The organization stream alone: /connect asks every organization of a person, and must not fold their languages (decisions.md 140).
    const org = await this.folder.orgOnly();
    if (!org.members[profileId]) return null;
    const everywhere = privilegesFor(org, profileId, undefined);
    return {
      orgId: this.orgId, name: org.org?.value.name ?? '',
      manage: MANAGE_SCOPES.filter((scope) => SCOPE_NEEDS[scope].some((p) => everywhere.has(p))),
      languages: orgLanguages(org)
        .filter((l) => mayViewLanguage(org, profileId, l.languageId))
        .map((l) => {
          const privs = privilegesFor(org, profileId, l.languageId);
          return {
            languageId: l.languageId, name: languageName(org, l.languageId), mayReview: privs.has('review') || privs.has('translate'), mayStoreValues: mayStoreValues(privs),
            manage: MANAGE_SCOPES.filter((scope) => SCOPE_NEEDS[scope].some((p) => privs.has(p)))
          };
        })
    };
  }

  async read(grant: Grant, q: AgentQuery): Promise<Answer<LanguageView[] | LanguageView['can'] | { passages: PassageListItem[]; nextAfter: string | null } | PassageDetail | ExternalValueOut | ReturnType<typeof externalValuesFor>>> {
    if (q.op === 'languages') return yes(languagesFor(grant, await this.folder.orgOnly()));
    // What a token may do is the organization stream's alone, so it is answered, and a token refused, before the language
    // is opened. The change feed asks 'can' on every poll: opening the language for it made a poll wait while a new reducer
    // started the language over, seconds for a large one (LAN-297). A read the token may not make is refused as cheaply.
    const began = this.now();
    const can = languageAccess(grant, await this.folder.orgOnly(), q.languageId);
    if (!can) return no(NO_LANGUAGE);
    if (q.op === 'can') return yes(can);
    const values = q.op === 'externalValues' || q.op === 'externalValue';
    if (values && !can.externalValues.read) return no({ status: 403, code: 'scope', error: 'Reading external values needs the read or external_values scope.' });
    if (!values && !can.read) return no({ status: 403, code: 'scope', error: 'This token was not given a read scope.' });
    const records = await this.deps.records(q.languageId, false);
    const caughtUp = this.now();
    if (q.op === 'externalValues') return yes(externalValuesFor(records.shared, q.filter));
    if (q.op === 'externalValue') {
      const one = externalValueFor(records.shared, q.key);
      return isRefusal(one) ? no(one) : yes(one);
    }
    const cost: ReceiptCost = { keys: 0, asked: 0, ms: 0 };
    if (q.op === 'passages') {
      const page = await passagesFor(grant, grant.orgId, q.languageId, records, q.query, this.deps.sign, this.receivedIn(q.languageId, cost));
      this.logSlow('passages', began, caughtUp, cost, isRefusal(page) ? 0 : page.passages.length, q.query.include);
      return isRefusal(page) ? no(page) : yes(page);
    }
    const detail = await passageFor(grant, grant.orgId, q.languageId, records, q.unitId, this.deps.sign, this.receivedIn(q.languageId, cost), q.takeId);
    this.logSlow('passage', began, caughtUp, cost, isRefusal(detail) ? 0 : 1, []);
    return isRefusal(detail) ? no(detail) : yes(detail);
  }

  /** One line for a read that took SLOW_READ_MS or more: where its time went, in counts and milliseconds only. */
  private logSlow(op: string, began: number, caughtUp: number, cost: ReceiptCost, passages: number, include: readonly string[]): void {
    const total = this.now() - began;
    if (total < SLOW_READ_MS) return;
    const language = caughtUp - began;
    console.log(`slow agent read ${op}: ${total} ms; language ${language} ms, receipts ${cost.ms} ms (${cost.asked} of ${cost.keys} keys asked), `
      + `answer ${total - language - cost.ms} ms; ${passages} passages${include.length ? `, include ${include.join(',')}` : ''}`);
  }

  async write(grant: Grant, w: AgentWrite): Promise<Answer<{ eventId: string; reviewId?: string; duplicate: boolean; passage: PassageDetail | null } | ExternalValueOut | { key: string; deleted: true }>> {
    const held = await this.language(w.languageId, true);
    if (!held) return no({ status: 404, code: 'no_language', error: 'This token cannot open that language.' });
    if (w.op === 'externalValue') return this.storeValue(grant, held, w);
    const ctx = { grant, org: held.org, records: held.records, languageId: w.languageId, unitId: w.unitId, now: this.now() };
    // A review comes with its notes' events after it (reviewNotes.ts); its own is the first.
    const events = w.op === 'review' ? await reviewEvent(ctx, w.input) : await releaseEvent(ctx, w.input);
    if (isRefusal(events)) return no(events);
    const event = Array.isArray(events) ? events[0]! : events;
    if (!this.allowWrite(grant.tokenId)) {
      return no({ status: 429, code: 'rate_limited', error: `This token has made ${WRITES_PER_HOUR} writes in the last hour. Try again later.` });
    }
    const appended = await this.append(Array.isArray(events) ? events : [events]);
    if (!appended.ok) return appended;
    // Read it back so the answer already shows it. It is written either way: a read-back that fails answers null, never an error a client would retry.
    const after = await this.language(w.languageId, true);
    const passage = after
      ? await passageFor(grant, grant.orgId, w.languageId, after.records, w.unitId, this.deps.sign, this.receivedIn(w.languageId)).catch((e: unknown) => {
        console.error(`agent read-back ${w.languageId}/${w.unitId}:`, e);
        return null;
      })
      : null;
    // A review's own id is what its reviewId in the passage's reviews says, so an app can find its review and how it was answered.
    const reviewId = event.type === 'v1.ReviewRecorded' ? (event.payload as { reviewId: string }).reviewId : undefined;
    return yes({ eventId: event.id, ...(reviewId ? { reviewId } : {}), duplicate: appended.data, passage: passage && !isRefusal(passage) ? passage : null });
  }

  /** Store a value, or delete its key with null, and answer with what the fold now holds (decisions.md 79). */
  private async storeValue(grant: Grant, held: { org: OrgState; records: LanguageRecords }, w: Extract<AgentWrite, { op: 'externalValue' }>): Promise<Answer<ExternalValueOut | { key: string; deleted: true }>> {
    const event = externalValueEvent({ grant, org: held.org, records: held.records, languageId: w.languageId, now: this.now() }, w.key, w.data);
    if (isRefusal(event)) return no(event);
    if (!this.allowWrite(grant.tokenId)) {
      return no({ status: 429, code: 'rate_limited', error: `This token has made ${WRITES_PER_HOUR} writes in the last hour. Try again later.` });
    }
    const appended = await this.append([event]);
    if (!appended.ok) return appended;
    const after = await this.language(w.languageId, true);
    if (w.data === null) return yes({ key: w.key, deleted: true as const });
    const value = after ? externalValueFor(after.records.shared, w.key) : null;
    return value && !isRefusal(value) ? yes(value) : no({ status: 502, code: 'unavailable', error: 'Stored, but it could not be read back just now. Read the key again.' });
  }

  /**
   * An admin control (admin.ts, docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md): read settings, the
   * library or key words, or change them as the token's person.
   */
  async admin(grant: Grant, call: AdminCall): Promise<Answer<unknown>> {
    const doors = this.deps.admin;
    if (!doors) return no({ status: 503, code: 'unavailable', error: 'The admin controls are not set up here.' });
    return runAdmin({
      ...doors,
      orgState: (fresh) => this.folder.orgOnly(fresh),
      records: (languageId, fresh) => this.deps.records(languageId, fresh),
      now: () => this.now(),
      allowWrite: (tokenId) => this.allowWrite(tokenId),
      allowDocuments: (tokenId, count) => this.allow(`document:${tokenId}`, DOCUMENTS_PER_HOUR, count)
    }, grant, call);
  }

  // ---- the change feed and webhooks (decisions.md 101) --------------------------------

  /** The language's changes after a cursor (dispatch.ts). Needs read: the feed names versions not yet approved. */
  async changes(grant: Grant, languageId: string, after: number | null, limit: number): Promise<Answer<ChangePage>> {
    const can = await this.read(grant, { op: 'can', languageId });
    if (!can.ok) return can;
    if ((can.data as LanguageView['can']).read !== 'all') return no({ status: 403, code: 'scope', error: 'The change feed needs the read scope.' });
    const page = await this.webhooks().changes(languageId, after, limit);
    return page ? yes(page) : no({
      status: 410, code: 'cursor_expired',
      error: 'That cursor is older than the changes LangQuest keeps (90 days). List the passages again, then follow from the cursor given without after.'
    });
  }

  /** Look for changes now: a webhook was just made, so the languages it sees must have a starting point before anything else happens. */
  async scanWebhooks(): Promise<void> {
    await this.webhooks().scan();
  }

  /** Queue token.revoked for these webhooks; they stop after it. */
  async webhooksEnded(webhooks: WebhookRecord[]): Promise<void> {
    this.webhooks().tokenEnded(webhooks, 'revoked');
  }

  async pingWebhook(webhook: WebhookRecord): Promise<DeliveryOut> {
    return this.webhooks().ping(webhook);
  }

  async webhookDeliveries(webhookId: string): Promise<{ deliveries: DeliveryOut[]; pending: number }> {
    const w = this.webhooks();
    return { deliveries: w.deliveries(webhookId), pending: w.pending(webhookId) };
  }

  private webhooks(): WebhookDispatcher {
    if (!this.deps.webhooks) throw new Error('webhooks are not set up in this object');
    return this.deps.webhooks;
  }

  /** Count an upload (a voice note) against a token's or a link's hourly uploads. */
  async spend(key: string): Promise<boolean> {
    return this.allow(`upload:${key}`, UPLOADS_PER_HOUR);
  }

  /** Count a library file (files.ts) against a token's hourly files. */
  async spendFile(key: string): Promise<boolean> {
    return this.allow(`file:${key}`, FILES_PER_HOUR);
  }

  /** Count a write that is not an event (a review link shared with a token) against the token's writes. */
  async spendWrite(key: string): Promise<boolean> {
    return this.allowWrite(key);
  }

  // ---- review links -----------------------------------------------------------------

  /** May this person share this link? The version it will play, or why not. */
  async checkLink(profileId: string, spec: LinkSpec): Promise<Answer<{ takeId: string }>> {
    const held = await this.language(spec.languageId);
    if (!held) return no({ status: 404, code: 'no_language', error: 'There is no such language.' });
    const out = checkLinkSpec(held.org, await held.records.view([spec.unitId]), profileId, spec);
    return isRefusal(out) ? no(out) : yes(out);
  }

  /** Is the link open now: not revoked or expired, and its sharer can still record what it takes? */
  async linkOpen(link: ReviewLink): Promise<boolean> {
    return linkIsOpen(link, await this.folder.orgOnly(), this.now());
  }

  /** May this person take back a link someone else shared in the language? */
  async mayRevokeLink(profileId: string, link: ReviewLink): Promise<boolean> {
    return mayRevokeLinks(await this.folder.orgOnly(), profileId, link.languageId);
  }

  async linkInfo(link: ReviewLink): Promise<Answer<LinkView>> {
    const held = await this.language(link.languageId);
    if (!held) return no({ status: 404, code: 'gone', error: 'This passage is no longer here.' });
    const out = await linkView(link, held.org, await held.records.view([link.unitId]), this.deps.sign, this.now());
    return isRefusal(out) ? no(out) : yes(out);
  }

  async linkReview(link: ReviewLink, input: LinkReviewInput): Promise<Answer<{ duplicate: boolean }>> {
    const held = await this.language(link.languageId, true);
    if (!held) return no({ status: 404, code: 'gone', error: 'This passage is no longer here.' });
    const events = await linkReviewEvent(link, held.org, held.records, input, this.now());
    if (isRefusal(events)) return no(events);
    if (!this.allowWrite(`link:${link.id}`)) return no({ status: 429, code: 'rate_limited', error: 'This review link is busy. Try again in a while.' });
    const appended = await this.append(events);
    if (!appended.ok) return appended;
    // Pull it now: the per-link counts read the log, and the next answer from this browser must see this one.
    await this.language(link.languageId, true);
    return yes({ duplicate: appended.data });
  }

  /** One write's events in one batch: a review and its notes go together. It is a duplicate when its first event is. */
  private async append(events: AnyEvent[]): Promise<Answer<boolean>> {
    const results = await this.deps.append(events);
    const at = events.findIndex((_, i) => !results[i]?.accepted);
    if (at >= 0) return no({ status: 403, code: 'refused', error: `The server refused it: ${results[at]?.reason ?? 'no answer'}.` });
    return yes(results[0]?.reason === 'duplicate');
  }

  private allowWrite(key: string): boolean {
    return this.allow(key, WRITES_PER_HOUR);
  }

  /** A sliding hour, kept in the object's memory: one object per organization sees every write for its tokens and links. `count` at once: all of them, or none. */
  private allow(key: string, perHour: number, count = 1): boolean {
    const now = this.now();
    const recent = (this.writes.get(key) ?? []).filter((t) => t > now - HOUR_MS);
    if (recent.length + count > perHour) {
      this.writes.set(key, recent);
      return false;
    }
    for (let i = 0; i < count; i += 1) recent.push(now);
    this.writes.set(key, recent);
    return true;
  }
}

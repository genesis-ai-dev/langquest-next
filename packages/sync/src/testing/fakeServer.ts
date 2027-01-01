import {
  applyOrgEvent, CLIENT_PROTOCOL_VERSION, decodeHlc, emptyLanguageState, emptyOrgState, entityKeyOf, foldLanguage, idAuthor, isHlc, languageOfOrgEvent,
  LINES_VERSION, mayGrantRole, mayReadLanguage, ORG_STREAM, privilegeAllows, privilegeFor, privilegesFor, REDUCER_VERSION, takeSnapshot,
  type AnyEvent, type OrgState, type PassageLine, type Snapshot
} from '@langquest-next/core';
import { parseBatchManifest } from '@langquest-next/core/nearby';
import { receivedAt } from '../serverHistory';
import { cutLanguage, languageLinesOf, type ServerCut } from '../serverCut';
import type { AppendResult, KeptRecord, RelayAnswer, RelayBatch, RowCursor, Transport } from '../types';
import { ClientTooOldError, NotAuthorizedError, OfflineError, ServerError } from '../types';

/** What `FakeServer.backup` keeps and `restore` puts back. */
interface ServerBackup {
  log: readonly AnyEvent[];
  snapshots: ReadonlyMap<string, Snapshot>;
  lines: ReadonlyMap<string, { version: number; seq: number; byUnit: Map<string, PassageLine> }>;
}

/**
 * In-memory stand-in for append_events / pull_events with the same
 * semantics: per-stream sequence, idempotent duplicates, a pluggable
 * authorization hook, and an offline switch. Tests and the fleet
 * simulator (`./fleet`) use it; the app never imports `testing/`.
 */
export class FakeServer {
  readonly log: AnyEvent[] = [];
  private seqs = new Map<string, number>();
  /** Indexes over `log`, so a fleet's thousands of pulls stay cheap. */
  private byId = new Map<string, AnyEvent>();
  private byStream = new Map<string, AnyEvent[]>();
  /** Snapshot JSON, serialized once per snapshot rather than per request. */
  private snapshotText = new WeakMap<Snapshot, string>();
  /** Told of every newly accepted batch, as realtime is (the fleet pokes devices with it). */
  readonly appended = new Set<(events: AnyEvent[]) => void>();
  /** Audio files the server holds, by hash, with their size (R2, behind the Worker). */
  readonly blobs = new Map<string, number>();
  private serviceCount = 0;
  offline = false;
  /**
   * Reachable, but every RPC refuses this caller, as the RPCs do with
   * errcode 42501 when the actor has no membership row. Distinct from
   * `offline`: the server answers.
   */
  refuse: string | null = null;
  /** Batches larger than this fail like a statement timeout would. */
  maxBatch = Infinity;
  /** After this many append calls, every append throws (link dropped). */
  failAfterCalls = Infinity;
  appendCalls = 0;
  pullCalls = 0;
  /** Clients below this protocol version are refused, like the server RPCs. */
  minClientVersion = 0;
  knownEventsCalls = 0;
  /** A database from before `knownEvents`: it answers null. */
  knownEventsBehind = false;
  attestCalls = 0;
  /** What the Worker does with rows it read: nothing here until a test gives it a signer, and the call answers null, as when nearby is off. */
  attester: ((orgId: string, streamId: string, rows: readonly AnyEvent[]) => Promise<{ text: string; kid: string; sig: string } | null>) | null = null;
  relayCalls = 0;
  /**
   * The Worker's `/api/relay` (docs/nearby-sync-plan.md section 6). Off, the transport has no
   * `relay`, as a server before delivery: tests of the sweep and of the phases before it model
   * only authors pushing their own work. Delivery's tests and scenarios turn it on.
   */
  relaying = false;
  /** A Worker with no key yet, or a database behind: the relay answers null. */
  relayBehind = false;
  /**
   * What the Worker checks of a batch (chain, signature, digests): the reason it is refused
   * whole, or null. A test gives one with real keys; without it every batch holds.
   */
  relayCheck: ((orgId: string, streamId: string, batch: RelayBatch) => Promise<string | null>) | null = null;
  /** Keys the server holds as revoked, by `<key> <profile>`, with when (`revoke_install_keys`). */
  readonly revokedKeys = new Map<string, number>();
  /** How far past the server's time the relay takes a stamp (`relay_ahead_limit_ms`). */
  relayAheadMs = 86_400_000;
  readonly snapshots = new Map<string, Snapshot>();
  /** The reducer the snapshot worker runs; a test raises it to model a deploy that bumps REDUCER_VERSION. */
  reducerVersion = REDUCER_VERSION;
  /**
   * How long a replaced snapshot can still be downloaded (the purge job keeps
   * it 6 hours, decisions.md 88, 204). 0 drops it at once, as put_snapshot did.
   */
  retainMs = 0;
  /** The server's clock, for retention; the fleet gives it simulated time. */
  now: () => number = () => Date.now();
  private replaced = new Map<string, { snapshot: Snapshot; replacedAt: number }[]>();
  /** Snapshot state is served in pieces of this many characters. */
  chunkChars = 1_000_000;
  /**
   * The order a snapshot's text gives each object's keys. Postgres keeps a
   * snapshot as jsonb and cuts its pieces from that text (decision 89), and
   * jsonb orders keys by length, then by their bytes, not as they were
   * written. 'reversed' puts what hangs on another entry ahead of it.
   */
  keyOrder: 'insertion' | 'jsonb' | 'reversed' = 'insertion';
  /** Chunk fetches after this many throw (link dropped mid-snapshot). */
  failChunkAfter = Infinity;
  chunkCalls = 0;
  authorize: (e: AnyEvent) => string | null = () => null;
  /**
   * The server's own rules on who writes and reads, as core mirrors them (`privilegeFor`,
   * `privilegesFor`, `mayReadLanguage`, `mayGrantRole`): from the organization stream this server
   * holds, an event its author may not emit is refused `may not emit <type>`, or `not a member`
   * when they cannot read the stream; a language's events wait for the organization to list it
   * (`language not listed yet`); the organization's first events are its creator's (the
   * bootstrap); and a read by someone who cannot read the stream raises `not a member`, as
   * `pull_events` and `get_snapshot` do. Only a transport made for a caller (`transportFor(actorId)`)
   * is held to the reads and to `actorId does not match caller`. Off, it accepts everything, as
   * before; `authorize` applies either way.
   */
  rules = false;
  /** Each organization as its stream folds here: what `rules` reads. */
  private readonly orgs = new Map<string, OrgState>();
  /** Authors of each organization's stream, for the bootstrap's "nobody else has written". */
  private readonly orgAuthors = new Map<string, Set<string>>();
  /** Reads refused as not a member, by `rules`. */
  notMemberReads = 0;

  /** The organization as this server folds its stream. */
  orgState(orgId: string): OrgState {
    return this.orgs.get(orgId) ?? emptyOrgState();
  }
  /**
   * The pass cuts each snapshot by passage and writes every passage's line
   * (decisions.md 147), as the server does from then on. Off, the server is
   * one from before: phones download the whole snapshot in pieces.
   */
  serverCut = false;
  /** The cut of each snapshot that has one. */
  private cuts = new WeakMap<Snapshot, ServerCut & { units: { unitId: string; rows: number }[] }>();
  /** Each stream's lines as the last pass wrote them: the LINES_VERSION, the seq they hold at, each passage's. */
  readonly lines = new Map<string, { version: number; seq: number; byUnit: Map<string, PassageLine> }>();
  /** The LINES_VERSION the pass writes; a test lowers or raises it to model a server and a phone on different builds. */
  linesVersion = LINES_VERSION;
  headCalls = 0;
  rowsCalls = 0;
  passageCalls = 0;
  /** Row fetches after this many throw (link dropped mid-fill). */
  failRowsAfter = Infinity;
  /** The head call fails as a server error (a statement timeout, say), not as no connection. */
  headError: string | null = null;

  transportFor(caller?: string): Transport {
    const read = (orgId: string, streamId: string) => {
      this.reach();
      this.mayRead(caller, orgId, streamId);
    };
    return {
      append: async (events) => {
        if (this.offline) throw new OfflineError('offline');
        if (this.refuse) throw new NotAuthorizedError(this.refuse);
        if (this.minClientVersion > CLIENT_PROTOCOL_VERSION) throw new ClientTooOldError('client too old');
        this.appendCalls += 1;
        if (this.appendCalls > this.failAfterCalls) throw new Error('fetch failed');
        if (events.length > this.maxBatch) throw new Error('57014: statement timeout');
        const before = this.log.length;
        const results = events.map((e): AppendResult => (this.rules && caller !== undefined && e.actorId !== caller
          ? { id: e.id, accepted: false, serverSeq: null, reason: 'actorId does not match caller' }
          : this.accept(e)));
        if (this.log.length > before) {
          const fresh = this.log.slice(before);
          for (const listener of this.appended) listener(fresh);
        }
        return results;
      },
      snapshotMeta: async (orgId, streamId, reducerVersion) => {
        read(orgId, streamId);
        const s = this.snapshots.get(`${orgId}/${streamId}`);
        if (!s || s.reducerVersion !== reducerVersion) return null;
        const text = this.textOf(s);
        return { serverSeq: s.serverSeq, chunks: Math.max(1, Math.ceil(text.length / this.chunkChars)), bytes: text.length };
      },
      snapshotChunk: async (orgId, streamId, reducerVersion, serverSeq, index) => {
        read(orgId, streamId);
        this.chunkCalls += 1;
        if (this.chunkCalls > this.failChunkAfter) throw new OfflineError('fetch failed');
        const key = `${orgId}/${streamId}`;
        const s = [this.snapshots.get(key), ...(this.replaced.get(key) ?? []).map((r) => r.snapshot)]
          .find((x) => x && x.reducerVersion === reducerVersion && x.serverSeq === serverSeq);
        if (!s) return null;
        const text = this.textOf(s);
        return text.slice(index * this.chunkChars, (index + 1) * this.chunkChars);
      },
      snapshotHead: async (orgId, streamId, reducerVersion, linesVersion, withShared = true) => {
        read(orgId, streamId);
        this.headCalls += 1;
        if (this.headError) throw new ServerError(this.headError, '57014');
        const s = this.snapshots.get(`${orgId}/${streamId}`);
        const cut = s && s.reducerVersion === reducerVersion ? this.cuts.get(s) : undefined;
        if (!s || !cut) return null;
        const l = this.lines.get(`${orgId}/${streamId}`);
        return {
          serverSeq: s.serverSeq,
          ...(withShared ? { shared: JSON.parse(this.jsonOf(cut.shared)) as unknown } : {}),
          units: cut.units.map((u) => ({ ...u })),
          lines: l && l.version === linesVersion ? { seq: l.seq, lines: [...l.byUnit.values()].map((x) => JSON.parse(this.jsonOf(x)) as unknown) } : null
        };
      },
      snapshotRows: async (orgId, streamId, reducerVersion, minSeq, unitIds, after, limit) => {
        read(orgId, streamId);
        this.rowsCalls += 1;
        if (this.rowsCalls > this.failRowsAfter) throw new OfflineError('fetch failed');
        const key = `${orgId}/${streamId}`;
        const s = [this.snapshots.get(key), ...(this.replaced.get(key) ?? []).map((r) => r.snapshot)]
          .filter((x): x is Snapshot => !!x && x.reducerVersion === reducerVersion && x.serverSeq >= minSeq && this.cuts.has(x))
          .sort((a, b) => b.serverSeq - a.serverSeq)[0];
        if (!s) return null;
        const wanted = new Set(unitIds);
        const rows = this.cuts.get(s)!.rows.filter((r) => wanted.has(r.unitId) && (!after || afterCursor(r, after)));
        const page = rows.slice(0, limit);
        const last = page.at(-1);
        return {
          serverSeq: s.serverSeq,
          // As jsonb hands it back: every object's keys in its order.
          rows: page.map((r) => ({ ...r, json: this.jsonOf(JSON.parse(r.json)) })),
          next: rows.length > limit && last ? { unitId: last.unitId, kind: last.kind, id: last.id } : null
        };
      },
      snapshotPassages: async (orgId, streamId, reducerVersion, items) => {
        read(orgId, streamId);
        this.passageCalls += 1;
        const s = this.snapshots.get(`${orgId}/${streamId}`);
        const cut = s && s.reducerVersion === reducerVersion ? this.cuts.get(s) : undefined;
        if (!cut) return [];
        const wanted = new Set(items.map((i) => `${i.kind}\u0000${i.id}`));
        return cut.rows.filter((r) => wanted.has(`${r.kind}\u0000${r.id}`)).map((r) => ({ kind: r.kind, id: r.id, unitId: r.unitId }));
      },
      pull: async (orgId, streamId, after, limit) => {
        if (this.offline) throw new OfflineError('offline');
        if (this.refuse) throw new NotAuthorizedError(this.refuse);
        if (this.minClientVersion > CLIENT_PROTOCOL_VERSION) throw new ClientTooOldError('client too old');
        this.mayRead(caller, orgId, streamId);
        this.pullCalls += 1;
        // Seqs in a stream run 1, 2, 3, ... so the event after `after` is at index `after`.
        return (this.byStream.get(`${orgId}/${streamId}`) ?? []).slice(after, after + limit);
      },
      knownEvents: async (orgId, streamId, ids) => {
        read(orgId, streamId);
        this.knownEventsCalls += 1;
        if (this.knownEventsBehind) return null;
        if (ids.length > 500) throw new ServerError('too many ids', '22023');
        return ids.flatMap((id) => {
          const e = this.byId.get(id);
          return e && e.orgId === orgId && e.streamId === streamId && e.serverSeq !== undefined ? [{ id, serverSeq: e.serverSeq, hlc: e.hlc, actorId: e.actorId }] : [];
        });
      },
      attest: async (orgId, streamId, afterSeq) => {
        read(orgId, streamId);
        this.attestCalls += 1;
        return this.attester ? this.attester(orgId, streamId, (this.byStream.get(`${orgId}/${streamId}`) ?? []).slice(afterSeq, afterSeq + 200)) : null;
      },
      ...(this.relaying ? { relay: this.relayAs() } : {})
    };
  }

  /** The relay as a transport calls it, made once per transport. */
  private relayAs(): NonNullable<Transport['relay']> {
    return async (orgId, streamId, batches) => {
      this.reach();
      if (this.minClientVersion > CLIENT_PROTOCOL_VERSION) throw new ClientTooOldError('client too old');
      this.relayCalls += 1;
      if (this.relayBehind) return null;
      const before = this.log.length;
      const out: RelayAnswer[] = [];
      for (const b of batches) out.push(await this.relayOne(orgId, streamId, b));
      if (this.log.length > before) {
        const fresh = this.log.slice(before);
        for (const listener of this.appended) listener(fresh);
      }
      return out;
    };
  }

  /** Offline or refused, as every RPC answers. */
  private reach(): void {
    if (this.offline) throw new OfflineError('offline');
    if (this.refuse) throw new NotAuthorizedError(this.refuse);
  }

  /** A read by someone who cannot read the stream raises, as `pull_events` does (`rules`, a transport made for a caller). */
  private mayRead(caller: string | undefined, orgId: string, streamId: string): void {
    if (!this.rules || caller === undefined || mayReadLanguage(this.orgState(orgId), caller, streamId)) return;
    this.notMemberReads += 1;
    throw new NotAuthorizedError('not a member');
  }

  /**
   * Why `append_events` refuses this event under `rules`, or null: may_emit (with the
   * organization's bootstrap and `_grant_refusal`), then a language not listed yet.
   */
  private permit(e: AnyEvent): string | null {
    if (!this.rules || e.actorId === 'service') return null;
    const org = this.orgState(e.orgId);
    if (e.streamId === ORG_STREAM) {
      if (privilegeAllows(privilegeFor(e), privilegesFor(org, e.actorId, languageOfOrgEvent(e)))) {
        if (e.type === 'v1.MemberAdded' && !mayGrantRole(org, e.actorId, e.payload.roleId, e.payload.scope)) return `may not emit ${e.type}: nobody grants more than they hold`;
        return null;
      }
      // The organization's creation: until anyone is a member, and while nobody else has written to it.
      const nobody = Object.keys(org.members).length === 0 && [...(this.orgAuthors.get(e.orgId) ?? [])].every((a) => a === e.actorId);
      if (nobody && (e.type === 'v1.OrgCreated' || e.type === 'v1.RoleDefined'
        || (e.type === 'v1.MemberAdded' && e.payload.profileId === e.actorId && e.payload.scope.level === 'org'))) return null;
      return mayReadLanguage(org, e.actorId, ORG_STREAM) ? `may not emit ${e.type}` : 'not a member';
    }
    if (!privilegeAllows(privilegeFor(e), privilegesFor(org, e.actorId, e.streamId))) {
      return mayReadLanguage(org, e.actorId, e.streamId) ? `may not emit ${e.type}` : 'not a member';
    }
    if (!org.languages[e.streamId]?.added) return 'language not listed yet';
    return null;
  }

  /**
   * What the pass writes each time it folds a language (decisions.md 147):
   * every passage's line, held at the stream's head. Lines of another
   * LINES_VERSION are replaced, as the pass writes its own.
   */
  writeLines(orgId: string, streamId: string, state = foldLanguage([...this.stream(orgId, streamId)], emptyLanguageState())): void {
    const key = `${orgId}/${streamId}`;
    this.lines.set(key, { version: this.linesVersion, seq: this.head(orgId, streamId), byUnit: new Map(languageLinesOf(state).map((l) => [l.unitId, l])) });
  }

  /** A backup of the database as it is now: the log with its numbers and received times, and the snapshots. Files are not in it. */
  backup(): ServerBackup {
    return { log: [...this.log], snapshots: new Map(this.snapshots), lines: new Map(this.lines) };
  }

  /** The database put back to a backup: what came after it is gone, and each stream gives the numbers after it out again. */
  restore(b: ServerBackup): void {
    this.log.length = 0;
    for (const m of [this.seqs, this.byId, this.byStream, this.orgs, this.orgAuthors, this.snapshots, this.replaced, this.lines]) m.clear();
    for (const e of b.log) {
      this.seqs.set(`${e.orgId}/${e.streamId}`, e.serverSeq!);
      this.record(e, receivedAt.get(e));
    }
    for (const [k, v] of b.snapshots) this.snapshots.set(k, v);
    for (const [k, v] of b.lines) this.lines.set(k, v);
  }

  /** The highest seq in a stream, 0 when it has none. */
  head(orgId: string, streamId: string): number {
    return this.seqs.get(`${orgId}/${streamId}`) ?? 0;
  }

  /** A stream's events in seq order. */
  stream(orgId: string, streamId: string): readonly AnyEvent[] {
    return this.byStream.get(`${orgId}/${streamId}`) ?? [];
  }

  /** Append a server-issued event (what the Worker and the reconciler do). */
  serviceEvent(type: 'v1.BlobStored' | 'v1.BlobInvalidated', payload: { hash: string; size?: number; reason?: string }): void {
    const seq = (this.seqs.get('org1/p1') ?? 0) + 1;
    this.seqs.set('org1/p1', seq);
    this.record({
      id: `svc${seq}`, type, orgId: 'org1', streamId: 'p1', actorId: 'service', deviceId: 'storage',
      hlc: `${String(1_800_000_000_000 + seq).padStart(15, '0')}:000000:storage`, payload, serverSeq: seq
    } as AnyEvent);
  }

  /**
   * What the Worker does when an upload lands (decision 69): keep the file
   * and append `v1.BlobStored` to the stream, so every phone learns through
   * its normal pull that the audio can be fetched.
   */
  storeBlob(orgId: string, streamId: string, hash: string, size: number): AnyEvent {
    this.blobs.set(hash, size);
    const key = `${orgId}/${streamId}`;
    const seq = (this.seqs.get(key) ?? 0) + 1;
    this.seqs.set(key, seq);
    this.serviceCount += 1;
    const event = {
      id: `blob:${hash}:${this.serviceCount}`, type: 'v1.BlobStored', orgId, streamId, actorId: 'service', deviceId: 'storage',
      hlc: `${String(this.now()).padStart(15, '0')}:${String(this.serviceCount % 1_000_000).padStart(6, '0')}:storage`,
      payload: { hash, size }, serverSeq: seq
    } as AnyEvent;
    this.record(event);
    for (const listener of this.appended) listener([event]);
    return event;
  }

  /**
   * What the reconciler does when a stored file's bytes are gone or wrong: the server no longer
   * holds it, and `v1.BlobInvalidated` tells every phone, so one that holds the file sends it again.
   */
  invalidateBlob(orgId: string, streamId: string, hash: string, reason = 'gone'): AnyEvent {
    this.blobs.delete(hash);
    return this.appendAsServer(orgId, streamId, `blobinvalid:${hash}`, 'v1.BlobInvalidated', { hash, reason });
  }

  /**
   * An event the server writes itself, as `service` (`_append_event_as`): a redeemed pass's
   * `invitemember:` membership, the reconciler's verdicts. Its id is `idPrefix` and a count.
   */
  appendAsServer(orgId: string, streamId: string, idPrefix: string, type: AnyEvent['type'], payload: unknown): AnyEvent {
    const key = `${orgId}/${streamId}`;
    const seq = (this.seqs.get(key) ?? 0) + 1;
    this.seqs.set(key, seq);
    this.serviceCount += 1;
    const event = {
      id: `${idPrefix}:${this.serviceCount}`, type, orgId, streamId, actorId: 'service', deviceId: 'server',
      hlc: `${String(this.now()).padStart(15, '0')}:${String(this.serviceCount % 1_000_000).padStart(6, '0')}:server`,
      payload, serverSeq: seq
    } as AnyEvent;
    this.record(event);
    for (const listener of this.appended) listener([event]);
    return event;
  }

  /** What the snapshot worker does: fold the whole stream and store it. */
  makeSnapshot(orgId: string, streamId: string): Snapshot {
    const s = { ...takeSnapshot(orgId, streamId, [...this.stream(orgId, streamId)]), reducerVersion: this.reducerVersion };
    const key = `${orgId}/${streamId}`;
    const previous = this.snapshots.get(key);
    const now = this.now();
    // As the purge job: a replaced snapshot goes once its successor has been out `retainMs`.
    const kept = [...(this.replaced.get(key) ?? []), ...(previous ? [{ snapshot: previous, replacedAt: now }] : [])]
      .filter((r) => this.retainMs > 0 && now - r.replacedAt < this.retainMs);
    this.replaced.set(key, kept);
    this.snapshots.set(key, s);
    if (this.serverCut) {
      this.keepCut(s, cutLanguage(s.state));
      this.writeLines(orgId, streamId, s.state);
    }
    return s;
  }

  /** What `put_snapshot` does with the rows the pass staged: the snapshot's cut, in the order the server pages it. */
  keepCut(s: Snapshot, cut: ServerCut): void {
    const units = new Map<string, number>();
    for (const r of cut.rows) units.set(r.unitId, (units.get(r.unitId) ?? 0) + 1);
    const rows = [...cut.rows].sort((a, b) => compareRows(a, b));
    this.cuts.set(s, { shared: cut.shared, rows, units: [...units].sort(([a], [b]) => cmp(a, b)).map(([unitId, rows]) => ({ unitId, rows })) });
  }

  /** Forget every cut, as a server rolled back to before the cut would have none (decisions.md 147). */
  dropCuts(): void {
    this.cuts = new WeakMap();
  }

  /** Does this snapshot have a cut? */
  hasCut(s: Snapshot): boolean {
    return this.cuts.has(s);
  }

  /** What `put_passage_lines` does: a stream's lines of one version, held at `seq`. */
  keepLines(orgId: string, streamId: string, version: number, seq: number, lines: readonly PassageLine[]): void {
    this.lines.set(`${orgId}/${streamId}`, { version, seq, byUnit: new Map(lines.map((l) => [l.unitId, l])) });
  }

  /**
   * What `/api/relay` and `relay_append_events` do with one batch (docs/nearby-sync-plan.md
   * section 6): the Worker's checks, then per event the refusals by name, a revoked key's later
   * work, a stamp far ahead and another author's event, then `append_events` as the author.
   */
  private async relayOne(orgId: string, streamId: string, b: RelayBatch): Promise<RelayAnswer> {
    const m = parseBatchManifest(b.manifest, { orgId, streamId });
    if (!m) return { key: '', n: 0, refused: 'bad manifest' };
    const refused = this.relayCheck ? await this.relayCheck(orgId, streamId, b) : null;
    if (refused) return { key: m.key, n: m.n, refused };
    const signed = new Set(m.events.map(([id]) => id));
    const no = (id: string, reason: string): AppendResult => ({ id, accepted: false, serverSeq: null, reason });
    const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
    const verdicts = b.events.filter((e) => signed.has(e.id)).map((e): AppendResult => {
      const wall = isHlc(e.hlc) ? decodeHlc(e.hlc).wallMs : NaN;
      const revokedAt = this.revokedKeys.get(`${m.key} ${e.actorId}`);
      if (!Number.isFinite(wall)) return no(e.id, 'malformed envelope: a clock no phone can read');
      if (revokedAt !== undefined && wall >= revokedAt) return no(e.id, `key revoked: dated after ${day(revokedAt)}`);
      if (e.type === 'v1.Redacted') return no(e.id, 'invalid payload: a redaction is not relayed');
      if (wall > this.now() + this.relayAheadMs) return no(e.id, `stamped too far ahead: ${day(wall)}`);
      if (e.actorId !== m.actorId || e.orgId !== orgId || e.streamId !== streamId) return no(e.id, 'actorId does not match caller');
      return this.accept(e);
    });
    return { key: m.key, n: m.n, verdicts };
  }

  private accept(e: AnyEvent): AppendResult {
    const existing = this.byId.get(e.id);
    if (existing) return { id: e.id, accepted: true, serverSeq: existing.serverSeq!, reason: 'duplicate' };
    // `append_events`' rule on bound ids: nobody else may take an id that names its author.
    if (!isUnboundOrAuthors(e)) return { id: e.id, accepted: false, serverSeq: null, reason: 'malformed envelope: id names someone else' };
    const reason = this.permit(e) ?? this.authorize(e);
    if (reason) return { id: e.id, accepted: false, serverSeq: null, reason };
    const key = `${e.orgId}/${e.streamId}`;
    const seq = (this.seqs.get(key) ?? 0) + 1;
    this.seqs.set(key, seq);
    this.record({ ...e, serverSeq: seq } as AnyEvent);
    return { id: e.id, accepted: true, serverSeq: seq, reason: null };
  }

  private record(e: AnyEvent, at = this.now()): void {
    receivedAt.set(e, at);
    if (e.streamId === ORG_STREAM) {
      this.orgs.set(e.orgId, applyOrgEvent(this.orgState(e.orgId), e));
      const authors = this.orgAuthors.get(e.orgId) ?? new Set<string>();
      authors.add(e.actorId);
      this.orgAuthors.set(e.orgId, authors);
    }
    this.log.push(e);
    this.byId.set(e.id, e);
    const key = `${e.orgId}/${e.streamId}`;
    const list = this.byStream.get(key) ?? [];
    list.push(e);
    this.byStream.set(key, list);
  }

  /** A value's JSON as the server hands it back: in jsonb's key order when `keyOrder` says so. */
  private jsonOf(value: unknown): string {
    return this.keyOrder === 'insertion' ? JSON.stringify(value) : JSON.stringify(value, keysIn(this.keyOrder));
  }

  private textOf(s: Snapshot): string {
    let text = this.snapshotText.get(s);
    if (text === undefined) {
      text = this.keyOrder === 'insertion' ? JSON.stringify(s.state) : JSON.stringify(s.state, keysIn(this.keyOrder));
      this.snapshotText.set(s, text);
    }
    return text;
  }
}

function isUnboundOrAuthors(e: AnyEvent): boolean {
  const key = entityKeyOf(e);
  return [e.id, ...(key === null ? [] : [key])].every((id) => (idAuthor(id) ?? e.actorId) === e.actorId);
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
/** The server's order of a snapshot's rows: by passage, kind and id. */
function compareRows(a: Pick<KeptRecord, 'unitId' | 'kind' | 'id'>, b: Pick<KeptRecord, 'unitId' | 'kind' | 'id'>): number {
  return cmp(a.unitId, b.unitId) || cmp(a.kind, b.kind) || cmp(a.id, b.id);
}
const afterCursor = (r: KeptRecord, c: RowCursor) => compareRows(r, c) > 0;

/** A JSON.stringify replacer that writes every plain object's keys in another order. */
function keysIn(order: 'jsonb' | 'reversed'): (key: string, value: unknown) => unknown {
  const jsonb = (a: string, b: string) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0);
  return (_key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const keys = Object.keys(value);
    const ordered = order === 'jsonb' ? [...keys].sort(jsonb) : [...keys].reverse();
    const out: Record<string, unknown> = {};
    for (const k of ordered) out[k] = (value as Record<string, unknown>)[k];
    return out;
  };
}

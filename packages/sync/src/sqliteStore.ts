import { WriteQueue } from './writeQueue';
import { UNDO_TARGETS, UNDO_TYPES, type AnyEvent } from '@langquest-next/core';
import type { NearbyVia } from '@langquest-next/core/nearby';
import type { EventStore, KeptKind, KeptRecord, LocalEvent, NearbyAttestRow, NearbyBatchRow, NearbyClaimableBound, NearbyUse, WriteBatch } from './types';

/**
 * Minimal SQL driver so the same store runs on expo-sqlite in the app and on
 * node:sqlite in tests. Positional `?` parameters only.
 */
export interface SqlDriver {
  run(sql: string, params?: unknown[]): Promise<void>;
  /** Sees every `run` and `transaction` that had resolved when it was called, whatever other reads are open: the store reads back what it has just written. */
  all<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /**
   * Run `fn` inside one transaction, on a driver bound to that transaction.
   * The store issues every statement of the batch through `tx`, never
   * through the outer driver, so an implementation may open a separate
   * connection (expo's exclusive transaction) and unrelated queries cannot
   * slip into the batch. Optional: without it, a commit runs statement by
   * statement and is not atomic.
   */
  transaction?(fn: (tx: SqlDriver) => Promise<void>): Promise<void>;
}

/**
 * Write through `db.transaction` when the driver has one, in place when it has none. On a phone a
 * transaction is the database's write connection, which waits its turn behind the one before (and
 * five seconds for any other); a statement outside one runs on the main connection, which waits for
 * no lock and fails as "database is locked" while a transaction holds it. So every write to a
 * database the app also writes in transactions, a `create table if not exists` included, goes
 * through here: the file ledger's database, where a download marks its file kept while a language
 * opens and creates its tables (LAN-377; 2026-12-04, a new phone stuck on "Loading…").
 */
export async function inTransaction(db: SqlDriver, fn: (tx: SqlDriver) => Promise<void>): Promise<void> {
  if (db.transaction) await db.transaction(fn);
  else await fn(db);
}

interface Row {
  id: string;
  status: string;
  reject_reason: string | null;
  server_seq: number | null;
  json: string;
  via: string | null;
}

/**
 * SQLite EventStore. The event envelope is stored as JSON; the columns
 * duplicated beside it exist only for indexing and ordering. Sync status is
 * a column on this table (PLAN.md invariant 7), never on state tables.
 */
/** The undo types and the payload fields naming their targets, as SQL, from core's one table (`UNDO_TARGETS`). Constants, never input. */
const UNDO_TYPE_LIST = UNDO_TYPES.map((t) => `'${t}'`).join(', ');
const UNDO_FIELD_LIST = [...new Set(UNDO_TYPES.map((t) => UNDO_TARGETS[t].field))].map((f) => `json_extract(json, '$.payload.${f}')`).join(', ');

export class SqliteStore implements EventStore {
  private readonly writer = new WriteQueue();
  private constructor(private readonly db: SqlDriver) {}

  static async open(db: SqlDriver): Promise<SqliteStore> {
    // Durability on phones that die mid-write: WAL keeps the main file
    // consistent; NORMAL still syncs the WAL at checkpoint. Pragmas return
    // rows on some drivers, so read them rather than run them.
    await db.all(`pragma journal_mode = wal`);
    await db.all(`pragma synchronous = normal`);
    // A phone from before streams (decisions.md 63) holds a log from a server
    // that was reset since, so it starts empty: its events, cursors, device
    // id and any read-model tables of that time go.
    const columns = await db.all<{ name: string }>(`select name from pragma_table_info('events')`);
    const has = (name: string) => columns.some((c) => c.name === name);
    if (columns.length > 0 && !has('stream_id')) {
      for (const t of ['events', 'cursors', 'meta', 'passage_rows', 'task_rows', 'lane_counts']) await db.run(`drop table if exists ${t}`);
    }
    await db.run(`create table if not exists events (
      id text primary key,
      org_id text not null,
      stream_id text not null,
      status text not null,
      reject_reason text,
      hlc text not null,
      server_seq integer,
      json text not null,
      via text
    )`);
    // A log from before nearby sync. No index on `via`: it would run over everyone's log.
    if (has('stream_id') && !has('via')) await db.run(`alter table events add column via text`);
    await db.run(`create index if not exists events_stream_status on events (org_id, stream_id, status, hlc)`);
    // The log read a page at a time in id order (`page`).
    await db.run(`create index if not exists events_stream_id on events (org_id, stream_id, id)`);
    await db.run(`create table if not exists cursors (
      org_id text not null,
      stream_id text not null,
      seq integer not null,
      primary key (org_id, stream_id)
    )`);
    await db.run(`create table if not exists meta (key text primary key, value text not null)`);
    // Records a big language keeps here rather than in memory (decisions.md 143).
    // A build of pull request 120 before passages kept their versions and
    // reviews here too wrote some to `kept`; that shape is gone, and only a
    // test phone ever had it.
    await db.run(`drop table if exists kept`);
    await db.run(`create table if not exists kept_rows (
      org_id text not null,
      stream_id text not null,
      kind text not null,
      id text not null,
      unit_id text not null,
      ref text not null,
      json text not null,
      primary key (org_id, stream_id, kind, id)
    )`);
    await db.run(`create index if not exists kept_rows_unit on kept_rows (org_id, stream_id, kind, unit_id)`);
    await db.run(`create index if not exists kept_rows_ref on kept_rows (org_id, stream_id, kind, ref)`);
    // Rows of a kind by id in any organization and stream (`keptIdsAnywhere`): without it every library file served scanned
    // every kept row (2026-11-24 review, P7).
    await db.run(`create index if not exists kept_rows_kind_id on kept_rows (kind, id)`);
    // Each stream's rows are under a slot: the stream's own id until a `clear` or `replaceFrom` gives it a new one,
    // and the old slot goes to `kept_hidden`, which no read sees and `sweepKept` empties a few hundred rows a write.
    // So no write deletes or rewrites a language's rows at once (LAN-385: 66,000 rows held an open for seconds).
    await db.run(`create table if not exists kept_keys (
      org_id text not null,
      stream_id text not null,
      slot text not null,
      primary key (org_id, stream_id)
    )`);
    await db.run(`create table if not exists kept_hidden (
      org_id text not null,
      slot text not null,
      primary key (org_id, slot)
    )`);
    await db.run(`create table if not exists nearby_batches (
      org_id text not null,
      stream_id text not null,
      signer_key text not null,
      n integer not null,
      device_id text not null,
      actor_id text not null,
      first_hlc text,
      manifest text not null,
      sig text not null,
      chain text not null,
      primary key (org_id, stream_id, signer_key, n)
    )`);
    await db.run(`create table if not exists nearby_attests (
      org_id text not null,
      stream_id text not null,
      last_seq integer not null,
      text text not null,
      kid text not null,
      sig text not null,
      primary key (org_id, stream_id, last_seq)
    )`);
    // The confirmed rows a checkpoint of this phone's own dropped, newest kept, for claims (2026-11-24, review item 18).
    await db.run(`create table if not exists nearby_claimable (
      org_id text not null,
      stream_id text not null,
      server_seq integer not null,
      id text not null,
      json text not null,
      primary key (org_id, stream_id, server_seq)
    )`);
    return new SqliteStore(db);
  }

  async commit(batch: WriteBatch): Promise<void> {
    const write = async (tx: SqlDriver, kept: KeptSlots | null) => {
      await this.putOn(tx, batch.events ?? []);
      await this.receiveOn(tx, batch.receive ?? []);
      if (batch.dropNearby) await this.dropNearbyOn(tx, batch.dropNearby);
      if (batch.cursor) await this.setCursorOn(tx, batch.cursor.orgId, batch.cursor.streamId, batch.cursor.seq);
      for (const [k, v] of Object.entries(batch.meta ?? {})) await this.setMetaOn(tx, k, v);
      if (batch.prune) await this.pruneOn(tx, batch.prune.orgId, batch.prune.streamId, batch.prune.uptoSeq, batch.prune.claimable);
      if (batch.kept && kept) {
        const { orgId } = batch.kept;
        // The old rows are hidden, and the stream (and the stream its rows came from) points at its slot: three small
        // writes, whatever the number of rows.
        if (kept.hide !== null) await tx.run(`insert into kept_hidden (org_id, slot) values (?, ?) on conflict do nothing`, [orgId, kept.hide]);
        for (const [streamId, slot] of kept.point) {
          await tx.run(`insert into kept_keys (org_id, stream_id, slot) values (?, ?, ?) on conflict(org_id, stream_id) do update set slot = excluded.slot`, [orgId, streamId, slot]);
        }
        // A thousand rows a statement, handed over as one JSON array: a first
        // download writes 160,000 rows for a language like Koro Miyan, and a
        // statement per row took over a minute on a test phone.
        const upsert = batch.kept.upsert ?? [];
        for (let i = 0; i < upsert.length; i += KEPT_ROWS_PER_STATEMENT) {
          const rows = upsert.slice(i, i + KEPT_ROWS_PER_STATEMENT).map((r) => [r.kind, r.id, r.unitId, r.ref, r.json]);
          await tx.run(
            `insert into kept_rows (org_id, stream_id, kind, id, unit_id, ref, json)
             select ?, ?, value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4 from json_each(?) where true
             on conflict(org_id, stream_id, kind, id) do update set unit_id = excluded.unit_id, ref = excluded.ref, json = excluded.json`,
            [orgId, kept.slot, JSON.stringify(rows)]
          );
        }
      }
      await this.nearbyTablesOn(tx, batch);
    };
    // The slots are read before the transaction, never inside it after a write: the Worker's driver runs a
    // transaction's writes at its end (`objectSqlDriver`), so a read there would not see them. The writer's turn keeps
    // any other write of this store out between the read and the commit.
    await this.writer.run(async () => {
      const kept = batch.kept ? await this.keptSlots(batch.kept) : null;
      await inTransaction(this.db, (tx) => write(tx, kept));
    });
  }

  /** The slot a stream's rows are under now: its own id until a `clear` or `replaceFrom` moved it. */
  private async slotOf(orgId: string, streamId: string): Promise<string> {
    const [row] = await this.db.all<{ slot: string }>(`select slot from kept_keys where org_id = ? and stream_id = ?`, [orgId, streamId]);
    return row?.slot ?? streamId;
  }

  /**
   * Where a commit's kept rows go, and what it hides: `clear` moves the stream to a new, empty slot and hides
   * the old one; `replaceFrom` gives the stream the slot the new rows were written under, hides the old one, and
   * moves the stream they came from to a new, empty slot. No row is deleted or rewritten (LAN-385).
   */
  private async keptSlots(kept: NonNullable<WriteBatch['kept']>): Promise<KeptSlots> {
    const { orgId, streamId } = kept;
    const now = await this.slotOf(orgId, streamId);
    if (kept.replaceFrom !== undefined) {
      const from = await this.slotOf(orgId, kept.replaceFrom);
      return { slot: from, hide: now, point: [[streamId, from], [kept.replaceFrom, freshSlot(kept.replaceFrom)]] };
    }
    if (!kept.clear) return { slot: now, hide: null, point: [] };
    // Nothing to hide (a language opened with no rows): the slot stays, so an open does not write for nothing.
    const [any] = await this.db.all(`select 1 as one from kept_rows where org_id = ? and stream_id = ? limit 1`, [orgId, now]);
    if (!any) return { slot: now, hide: null, point: [] };
    const fresh = freshSlot(streamId);
    return { slot: fresh, hide: now, point: [[streamId, fresh]] };
  }

  /**
   * Delete at most `maxRows` hidden rows (`kept_hidden`) in one write, and forget each hidden slot once it is
   * empty. The rows are read first and deleted by row id, since the Worker's driver runs a transaction's writes at
   * its end and a write's count cannot be read there.
   *
   * `cross join` keeps SQLite's outer loop on the few hidden slots, each read by the key's first columns. A plain
   * `join` let it walk every kept row of every stream, looking each up in `kept_hidden`, at each step: in an
   * organization's Durable Object, with millions of rows kept, that spent the 30 s of CPU a call may take (LAN-399).
   */
  async sweepKept(maxRows: number): Promise<number> {
    return this.writer.run(async () => {
      const hidden = await this.db.all<{ org_id: string; slot: string }>(`select org_id, slot from kept_hidden`);
      if (hidden.length === 0) return 0;
      const rows = await this.db.all<{ r: number }>(
        `select k.rowid as r from kept_hidden h cross join kept_rows k on k.org_id = h.org_id and k.stream_id = h.slot limit ?`,
        [maxRows]
      );
      await inTransaction(this.db, async (tx) => {
        if (rows.length > 0) await tx.run(`delete from kept_rows where rowid in (select value from json_each(?))`, [JSON.stringify(rows.map((r) => r.r))]);
        // Fewer than asked for: these were the last hidden rows, so every hidden slot is empty now.
        if (rows.length < maxRows) {
          for (const h of hidden) await tx.run(`delete from kept_hidden where org_id = ? and slot = ?`, [h.org_id, h.slot]);
        }
      });
      return rows.length;
    });
  }

  async put(local: LocalEvent): Promise<void> {
    await this.commit({ events: [local] });
  }

  /**
   * Upsert events, a few hundred a statement handed over as one JSON array,
   * as kept rows are: a pull page of 500 was 500 awaited statements, each a
   * round trip to the native side (performance-audit-2026-10-26.md). Rows
   * apply in order, so an id given twice ends as its last. A row is replaced
   * whole, its organization and stream too, as `MemoryStore` replaces it: the
   * server's event under an id held here in another stream belongs where the
   * server holds it.
   */
  private async putOn(db: SqlDriver, locals: readonly LocalEvent[]): Promise<void> {
    for (let i = 0; i < locals.length; i += EVENTS_PER_STATEMENT) {
      await db.run(
        `${INSERT_EVENTS}
         on conflict(id) do update set
           org_id = excluded.org_id,
           stream_id = excluded.stream_id,
           hlc = excluded.hlc,
           status = excluded.status,
           reject_reason = excluded.reject_reason,
           server_seq = excluded.server_seq,
           json = excluded.json,
           via = excluded.via`,
        [eventRows(locals.slice(i, i + EVENTS_PER_STATEMENT))]
      );
    }
  }

  /** Only ids this phone does not have, whatever status it holds them in. The first row given for an id stays. */
  private async receiveOn(db: SqlDriver, locals: readonly LocalEvent[]): Promise<void> {
    for (let i = 0; i < locals.length; i += EVENTS_PER_STATEMENT) {
      await db.run(`${INSERT_EVENTS} on conflict(id) do nothing`, [eventRows(locals.slice(i, i + EVENTS_PER_STATEMENT))]);
    }
  }

  private async dropNearbyOn(db: SqlDriver, drop: NonNullable<WriteBatch['dropNearby']>): Promise<void> {
    for (let i = 0; i < drop.ids.length; i += KEPT_SLICE) {
      await db.run(
        `delete from events where org_id = ? and stream_id = ? and status = 'nearby' and id in (select value from json_each(?))`,
        [drop.orgId, drop.streamId, JSON.stringify(drop.ids.slice(i, i + KEPT_SLICE))]
      );
    }
  }

  private async nearbyTablesOn(db: SqlDriver, batch: WriteBatch): Promise<void> {
    const batches = batch.batches ?? [];
    for (let i = 0; i < batches.length; i += EVENTS_PER_STATEMENT) {
      const rows = batches.slice(i, i + EVENTS_PER_STATEMENT).map((b) => [b.orgId, b.streamId, b.key, b.n, b.deviceId, b.actorId, b.firstHlc, b.manifest, b.sig, b.chain]);
      await db.run(
        `insert into nearby_batches (org_id, stream_id, signer_key, n, device_id, actor_id, first_hlc, manifest, sig, chain)
         select value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5, value ->> 6, value ->> 7, value ->> 8, value ->> 9
           from json_each(?) where true
         on conflict(org_id, stream_id, signer_key, n) do nothing`,
        [JSON.stringify(rows)]
      );
    }
    if (batch.dropBatches) {
      const { orgId, streamId, keys } = batch.dropBatches;
      for (let i = 0; i < keys.length; i += KEPT_SLICE) {
        await db.run(
          `delete from nearby_batches where org_id = ? and stream_id = ?
             and (signer_key, n) in (select value ->> 0, value ->> 1 from json_each(?))`,
          [orgId, streamId, JSON.stringify(keys.slice(i, i + KEPT_SLICE).map((k) => [k.key, k.n]))]
        );
      }
    }
    const attests = batch.attests ?? [];
    for (let i = 0; i < attests.length; i += EVENTS_PER_STATEMENT) {
      const rows = attests.slice(i, i + EVENTS_PER_STATEMENT).map((a) => [a.orgId, a.streamId, a.lastSeq, a.text, a.kid, a.sig]);
      await db.run(
        `insert into nearby_attests (org_id, stream_id, last_seq, text, kid, sig)
         select value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5
           from json_each(?) where true
         on conflict(org_id, stream_id, last_seq) do nothing`,
        [JSON.stringify(rows)]
      );
    }
    if (batch.dropAttests) {
      const { orgId, streamId, upToSeq } = batch.dropAttests;
      await db.run(`delete from nearby_attests where org_id = ? and stream_id = ? and last_seq <= ?`, [orgId, streamId, upToSeq]);
    }
  }

  async putMany(locals: LocalEvent[]): Promise<void> {
    if (locals.length === 0) return;
    await this.commit({ events: locals });
  }

  async get(id: string): Promise<LocalEvent | undefined> {
    const rows = await this.db.all<Row>(`select * from events where id = ?`, [id]);
    const row = rows[0];
    return row ? toLocal(row) : undefined;
  }

  async pending(orgId: string, streamId: string): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status = 'pending' order by hlc`,
      [orgId, streamId]
    );
    return rows.map(toLocal);
  }

  async pendingPage(orgId: string, streamId: string, afterHlc: string | null, limit: number): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status = 'pending' and hlc > ?
       order by hlc limit ?`,
      [orgId, streamId, afterHlc ?? '', limit]
    );
    return rows.map(toLocal);
  }

  async unconfirmedCount(orgId: string, streamId: string): Promise<number> {
    const rows = await this.db.all<{ n: number }>(
      `select count(*) as n from events where org_id = ? and stream_id = ? and status in ('pending', 'nearby')`,
      [orgId, streamId]
    );
    return Number(rows[0]?.n ?? 0);
  }

  async nearbyCount(orgId: string, streamId: string): Promise<number> {
    const rows = await this.db.all<{ n: number }>(
      `select count(*) as n from events where org_id = ? and stream_id = ? and status = 'nearby'`,
      [orgId, streamId]
    );
    return Number(rows[0]?.n ?? 0);
  }

  async nearbyPage(orgId: string, streamId: string, afterId: string | null, limit: number): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status = 'nearby' and id > ? order by id limit ?`,
      [orgId, streamId, afterId ?? '', limit]
    );
    return rows.map(toLocal);
  }

  async nearbyUndoing(orgId: string, streamId: string, targetIds: readonly string[]): Promise<LocalEvent[]> {
    const unique = [...new Set(targetIds)];
    const out: LocalEvent[] = [];
    for (let i = 0; i < unique.length; i += KEPT_SLICE) {
      const rows = await this.db.all<Row>(
        `select * from events where org_id = ? and stream_id = ? and status = 'nearby'
           and json_extract(json, '$.type') in (${UNDO_TYPE_LIST})
           and coalesce(${UNDO_FIELD_LIST}) in (select value from json_each(?))`,
        [orgId, streamId, JSON.stringify(unique.slice(i, i + KEPT_SLICE))]
      );
      for (const r of rows) out.push(toLocal(r));
    }
    return out;
  }

  async nearbyUse(orgId: string, streamId: string): Promise<NearbyUse[]> {
    // The same answer as `nearbyBudgetOf`, with each batch's pass read from the chain kept with it (`passIdOfChain`).
    const p = `'$[1].body.pass.body.passId'`;
    const who = `case when json_valid(b.chain) and json_array_length(b.chain)=2 and json_type(b.chain,${p})='text' then 'pass:'||json_extract(b.chain,${p}) else 'actor:'||b.actor_id end`;
    const rows = await this.db.all<{ who: string; n: number; bytes: number }>(
      `select case when json_extract(e.via,'$.claim.key') is not null then 'claim:'||json_extract(e.via,'$.claim.key') when b.chain is not null then ${who} else 'actor:'||json_extract(e.json,'$.actorId') end as who,
count(*) as n, sum(length(e.json)) as bytes from events e left join nearby_batches b on b.org_id=e.org_id and b.stream_id=e.stream_id and b.signer_key=json_extract(e.via,'$.key') and b.n=json_extract(e.via,'$.batch')
where e.org_id=? and e.stream_id=? and e.status='nearby' group by 1`,
      [orgId, streamId]
    );
    const kept = await this.db.all<{ who: string; signer_key: string; manifest_bytes: number }>(
      `select ${who} as who, b.signer_key, sum(length(b.manifest)) as manifest_bytes from nearby_batches b where b.org_id=? and b.stream_id=? group by 1, 2`,
      [orgId, streamId]
    );
    const use = new Map<string, NearbyUse>();
    const at = (w: string) => use.get(w) ?? use.set(w, { who: w, rows: 0, bytes: 0, manifestBytes: 0, keys: [] }).get(w)!;
    for (const r of rows) Object.assign(at(r.who), { rows: Number(r.n), bytes: Number(r.bytes) });
    for (const r of kept) {
      const held = at(r.who);
      held.manifestBytes += Number(r.manifest_bytes);
      held.keys.push(r.signer_key);
    }
    return [...use.values()];
  }

  async getMany(ids: readonly string[]): Promise<LocalEvent[]> {
    const unique = [...new Set(ids)];
    const out: LocalEvent[] = [];
    for (let i = 0; i < unique.length; i += KEPT_SLICE) {
      const rows = await this.db.all<Row>(`select * from events where id in (select value from json_each(?))`, [JSON.stringify(unique.slice(i, i + KEPT_SLICE))]);
      for (const r of rows) out.push(toLocal(r));
    }
    return out;
  }

  async unsignedPage(orgId: string, streamId: string, afterHlc: string | null, limit: number): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status = 'pending' and via is null and hlc > ?
       order by hlc limit ?`,
      [orgId, streamId, afterHlc ?? '', limit]
    );
    return rows.map(toLocal);
  }

  async confirmedAfter(orgId: string, streamId: string, afterSeq: number, limit: number): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status = 'confirmed' and server_seq > ?
       order by server_seq limit ?`,
      [orgId, streamId, afterSeq, limit]
    );
    return rows.map(toLocal);
  }

  async claimableAfter(orgId: string, streamId: string, afterSeq: number, limit: number): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from (
         select id, status, reject_reason, server_seq, json, via from events
          where org_id = ? and stream_id = ? and status = 'confirmed' and server_seq > ?
         union all
         select c.id, 'confirmed' as status, null as reject_reason, c.server_seq, c.json, null as via from nearby_claimable c
          where c.org_id = ? and c.stream_id = ? and c.server_seq > ?
            and not exists (select 1 from events e where e.id = c.id and e.status = 'confirmed')
       ) order by server_seq limit ?`,
      [orgId, streamId, afterSeq, orgId, streamId, afterSeq, limit]
    );
    return rows.map(toLocal);
  }

  async claimableFrom(orgId: string, streamId: string): Promise<number | null> {
    const [row] = await this.db.all<{ low: number | null }>(`select min(server_seq) as low from nearby_claimable where org_id = ? and stream_id = ?`, [orgId, streamId]);
    return row?.low === null || row?.low === undefined ? null : Number(row.low);
  }

  async batchKeys(orgId: string, streamId: string): Promise<{ key: string; n: number; actorId: string; firstHlc: string | null }[]> {
    const rows = await this.db.all<{ signer_key: string; n: number; actor_id: string; first_hlc: string | null }>(
      `select signer_key, n, actor_id, first_hlc from nearby_batches where org_id = ? and stream_id = ? order by signer_key, n`,
      [orgId, streamId]
    );
    return rows.map((r) => ({ key: r.signer_key, n: Number(r.n), actorId: r.actor_id, firstHlc: r.first_hlc }));
  }

  async batchesAfter(orgId: string, streamId: string, key: string, afterN: number, limit: number): Promise<NearbyBatchRow[]> {
    const rows = await this.db.all<BatchRow>(
      `select * from nearby_batches where org_id = ? and stream_id = ? and signer_key = ? and n > ? order by n limit ?`,
      [orgId, streamId, key, afterN, limit]
    );
    return rows.map((r) => ({
      orgId: r.org_id, streamId: r.stream_id, key: r.signer_key, n: Number(r.n), deviceId: r.device_id, actorId: r.actor_id,
      firstHlc: r.first_hlc, manifest: r.manifest, sig: r.sig, chain: r.chain
    }));
  }

  async attestedUpTo(orgId: string, streamId: string): Promise<NearbyAttestRow[]> {
    const rows = await this.db.all<AttestRow>(
      `select * from nearby_attests where org_id = ? and stream_id = ? order by last_seq`,
      [orgId, streamId]
    );
    return rows.map((r) => ({ orgId: r.org_id, streamId: r.stream_id, lastSeq: Number(r.last_seq), text: r.text, kid: r.kid, sig: r.sig }));
  }

  async pendingCount(orgId: string, streamId: string): Promise<number> {
    const rows = await this.db.all<{ n: number }>(
      `select count(*) as n from events where org_id = ? and stream_id = ? and status = 'pending'`,
      [orgId, streamId]
    );
    return Number(rows[0]?.n ?? 0);
  }

  async unsentStreams(): Promise<{ orgId: string; streamId: string }[]> {
    const rows = await this.db.all<{ org_id: string; stream_id: string }>(
      `select distinct org_id, stream_id from events where status in ('pending', 'nearby', 'rejected') order by org_id, stream_id`
    );
    return rows.map((r) => ({ orgId: r.org_id, streamId: r.stream_id }));
  }

  async pendingStreamsBy(actorId: string): Promise<{ orgId: string; streamId: string }[]> {
    const rows = await this.db.all<{ org_id: string; stream_id: string }>(
      `select distinct org_id, stream_id from events where status = 'pending' and json_extract(json, '$.actorId') = ?
       order by org_id, stream_id`,
      [actorId]
    );
    return rows.map((r) => ({ orgId: r.org_id, streamId: r.stream_id }));
  }

  async pendingCountBy(orgId: string, streamId: string, actorId: string): Promise<number> {
    // The outbox is small and already narrowed by the index, so reading the
    // author out of the stored event costs less than a column and a migration.
    const rows = await this.db.all<{ n: number }>(
      `select count(*) as n from events where org_id = ? and stream_id = ? and status = 'pending'
       and json_extract(json, '$.actorId') = ?`,
      [orgId, streamId, actorId]
    );
    return Number(rows[0]?.n ?? 0);
  }

  async pendingIdsBy(orgId: string, streamId: string, actorId: string): Promise<string[]> {
    // One string for the whole list: a row each would cross from native code once for every unsent event.
    const rows = await this.db.all<{ ids: string }>(
      `select json_group_array(id) as ids from events where org_id = ? and stream_id = ? and status = 'pending'
       and json_extract(json, '$.actorId') = ?`,
      [orgId, streamId, actorId]
    );
    return JSON.parse(rows[0]?.ids ?? '[]') as string[];
  }

  async count(orgId: string, streamId: string): Promise<number> {
    const rows = await this.db.all<{ n: number }>(
      `select count(*) as n from events where org_id = ? and stream_id = ? and status <> 'rejected'`,
      [orgId, streamId]
    );
    return Number(rows[0]?.n ?? 0);
  }

  async all(orgId: string, streamId: string): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status <> 'rejected'
       order by server_seq is null, server_seq, hlc`,
      [orgId, streamId]
    );
    return rows.map(toLocal);
  }

  async page(orgId: string, streamId: string, afterId: string | null, limit: number, type?: string): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status <> 'rejected' and id > ?
       ${type === undefined ? '' : `and json_extract(json, '$.type') = ?`} order by id limit ?`,
      [orgId, streamId, afterId ?? '', ...(type === undefined ? [] : [type]), limit]
    );
    return rows.map(toLocal);
  }

  async cursor(orgId: string, streamId: string): Promise<number> {
    const rows = await this.db.all<{ seq: number }>(
      `select seq from cursors where org_id = ? and stream_id = ?`,
      [orgId, streamId]
    );
    return rows[0]?.seq ?? 0;
  }

  async setCursor(orgId: string, streamId: string, seq: number): Promise<void> {
    await this.commit({ cursor: { orgId, streamId, seq } });
  }

  private async setCursorOn(db: SqlDriver, orgId: string, streamId: string, seq: number): Promise<void> {
    await db.run(
      `insert into cursors (org_id, stream_id, seq) values (?, ?, ?)
       on conflict(org_id, stream_id) do update set seq = excluded.seq`,
      [orgId, streamId, seq]
    );
  }

  async prune(orgId: string, streamId: string, uptoSeq: number): Promise<void> {
    await this.commit({ prune: { orgId, streamId, uptoSeq } });
  }

  private async pruneOn(db: SqlDriver, orgId: string, streamId: string, uptoSeq: number, claimable?: NearbyClaimableBound): Promise<void> {
    if (!claimable) {
      // A server's snapshot, or anything else that is not a checkpoint of this log: the side table could not run on from here.
      await db.run(`delete from nearby_claimable where org_id = ? and stream_id = ?`, [orgId, streamId]);
    } else {
      await db.run(
        `insert into nearby_claimable (org_id, stream_id, server_seq, id, json)
         select org_id, stream_id, server_seq, id, json from events
          where org_id = ? and stream_id = ? and status = 'confirmed' and server_seq <= ?
         on conflict(org_id, stream_id, server_seq) do nothing`,
        [orgId, streamId, uptoSeq]
      );
      // The newest rows within both bounds stay, so what is kept is a run up to the checkpoint.
      const [cut] = await db.all<{ server_seq: number }>(
        `select server_seq from (
           select server_seq,
                  row_number() over (order by server_seq desc) as n,
                  sum(length(json)) over (order by server_seq desc rows unbounded preceding) as chars
             from nearby_claimable where org_id = ? and stream_id = ?
         ) where n > ? or chars > ? order by server_seq desc limit 1`,
        [orgId, streamId, claimable.maxRows, claimable.maxChars]
      );
      if (cut) await db.run(`delete from nearby_claimable where org_id = ? and stream_id = ? and server_seq <= ?`, [orgId, streamId, Number(cut.server_seq)]);
      // An answer whose rows are all gone speaks for nothing here.
      await db.run(
        `delete from nearby_attests where org_id = ? and stream_id = ?
            and last_seq < coalesce((select min(server_seq) from nearby_claimable where org_id = ? and stream_id = ?), ? + 1)`,
        [orgId, streamId, orgId, streamId, uptoSeq]
      );
    }
    await db.run(
      `delete from events where org_id = ? and stream_id = ? and status = 'confirmed' and server_seq <= ?`,
      [orgId, streamId, uptoSeq]
    );
  }

  async keptByUnit(orgId: string, streamId: string, kinds: readonly KeptKind[], unitIds: readonly string[]): Promise<KeptRecord[]> {
    return this.keptWhere('unit_id', orgId, streamId, kinds, unitIds);
  }

  async keptById(orgId: string, streamId: string, kind: KeptKind, ids: readonly string[]): Promise<KeptRecord[]> {
    return this.keptWhere('id', orgId, streamId, [kind], [...new Set(ids)]);
  }

  async keptByRef(orgId: string, streamId: string, kind: KeptKind, refs: readonly string[]): Promise<KeptRecord[]> {
    return this.keptWhere('ref', orgId, streamId, [kind], refs);
  }

  async keptIdsAnywhere(kind: KeptKind, ids: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    const all = [...new Set(ids)];
    for (let i = 0; i < all.length; i += KEPT_SLICE) {
      const rows = await this.db.all<{ id: string }>(
        `select distinct id from kept_rows where kind = ? and id in (select value from json_each(?))
           and not exists (select 1 from kept_hidden h where h.org_id = kept_rows.org_id and h.slot = kept_rows.stream_id)`,
        [kind, JSON.stringify(all.slice(i, i + KEPT_SLICE))]
      );
      for (const r of rows) out.add(r.id);
    }
    return out;
  }

  /**
   * In slices, each list handed over as one JSON array: four parameters a
   * statement, whatever the list's length, since a Durable Object's SQLite
   * takes far fewer bound parameters than a phone's (decisions.md 147).
   */
  async keptUnitsAmong(orgId: string, streamId: string, kinds: readonly KeptKind[], unitIds: readonly string[]): Promise<string[]> {
    const out: string[] = [];
    if (kinds.length === 0) return out;
    for (let i = 0; i < unitIds.length; i += KEPT_SLICE) {
      const rows = await this.db.all<{ unit_id: string }>(
        `select distinct unit_id from kept_rows where ${IN_SLOT}
           and kind in (select value from json_each(?)) and unit_id in (select value from json_each(?))`,
        [...slotArgs(orgId, streamId), JSON.stringify(kinds), JSON.stringify(unitIds.slice(i, i + KEPT_SLICE))]
      );
      for (const r of rows) out.push(r.unit_id);
    }
    return out;
  }

  private async keptWhere(column: 'unit_id' | 'id' | 'ref', orgId: string, streamId: string, kinds: readonly KeptKind[], values: readonly string[]): Promise<KeptRecord[]> {
    const out: KeptRecord[] = [];
    if (kinds.length === 0) return out;
    for (let i = 0; i < values.length; i += KEPT_SLICE) {
      const slice = values.slice(i, i + KEPT_SLICE);
      const rows = await this.db.all<KeptRow>(
        `select kind, id, unit_id, ref, json from kept_rows where ${IN_SLOT}
           and kind in (select value from json_each(?)) and ${column} in (select value from json_each(?))`,
        [...slotArgs(orgId, streamId), JSON.stringify(kinds), JSON.stringify(slice)]
      );
      for (const r of rows) out.push(keptRecord(r));
    }
    return out;
  }

  async keptAll(orgId: string, streamId: string, kind: KeptKind): Promise<KeptRecord[]> {
    const rows = await this.db.all<KeptRow>(
      `select kind, id, unit_id, ref, json from kept_rows where ${IN_SLOT} and kind = ?`,
      [...slotArgs(orgId, streamId), kind]
    );
    return rows.map(keptRecord);
  }

  async keptUnits(orgId: string, streamId: string, kinds: readonly KeptKind[], ref?: string): Promise<string[]> {
    if (kinds.length === 0) return [];
    const rows = await this.db.all<{ unit_id: string }>(
      `select distinct unit_id from kept_rows where ${IN_SLOT} and kind in (select value from json_each(?))${ref === undefined ? '' : ' and ref = ?'}`,
      [...slotArgs(orgId, streamId), JSON.stringify(kinds), ...(ref === undefined ? [] : [ref])]
    );
    return rows.map((r) => r.unit_id);
  }

  async keptCount(orgId: string, streamId: string, kind: KeptKind): Promise<number> {
    const rows = await this.db.all<{ n: number }>(
      `select count(*) as n from kept_rows where ${IN_SLOT} and kind = ?`,
      [...slotArgs(orgId, streamId), kind]
    );
    return Number(rows[0]?.n ?? 0);
  }

  async meta(key: string): Promise<string | undefined> {
    const rows = await this.db.all<{ value: string }>(`select value from meta where key = ?`, [key]);
    return rows[0]?.value;
  }

  /**
   * `substr`, not `like`, as `clearMeta`. Only the keys cross to the app: a saved piece is 256 KB of text.
   * `octet_length` answers from the row's header; comparing the value would read every piece from the disk.
   */
  async metaKeysHeld(prefix: string): Promise<string[]> {
    if (prefix === '') return [];
    const rows = await this.db.all<{ key: string }>(`select key from meta where substr(key, 1, length(?)) = ? and octet_length(value) > 0`, [prefix, prefix]);
    return rows.map((r) => r.key);
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.commit({ meta: { [key]: value } });
  }

  /** `substr`, not `like`: `like` is blind to case and reads `_` and `%` in a key as wildcards. */
  async clearMeta(prefix: string): Promise<void> {
    if (prefix === '') return;
    await this.writer.run(() => this.db.run(`delete from meta where substr(key, 1, length(?)) = ?`, [prefix, prefix]));
  }

  async metaUnder(prefix: string): Promise<Map<string, string>> {
    if (prefix === '') return new Map();
    const rows = await this.db.all<{ key: string; value: string }>(`select key, value from meta where substr(key, 1, length(?)) = ?`, [prefix, prefix]);
    return new Map(rows.map((r) => [r.key.slice(prefix.length), r.value]));
  }

  private async setMetaOn(db: SqlDriver, key: string, value: string): Promise<void> {
    await db.run(
      `insert into meta (key, value) values (?, ?) on conflict(key) do update set value = excluded.value`,
      [key, value]
    );
  }

  /**
   * What this phone holds, for the `device` diagnostics record: streams
   * (with events or a cursor), events of every stream, and the database's
   * size in bytes (pages in use, not the WAL beside it). Counts over the
   * index and two pragmas: cheap enough for once per delivery.
   */
  async footprint(): Promise<{ streams: number; events: number; bytes: number }> {
    const [row] = await this.db.all<{ streams: number; events: number; bytes: number }>(
      `select
         (select count(*) from (select org_id, stream_id from cursors union select distinct org_id, stream_id from events)) as streams,
         (select count(*) from events) as events,
         (select page_count from pragma_page_count()) * (select page_size from pragma_page_size()) as bytes`
    );
    return { streams: Number(row?.streams ?? 0), events: Number(row?.events ?? 0), bytes: Number(row?.bytes ?? 0) };
  }

  /** Rejected events for a stream, for the UI to show what was refused. */
  async rejected(orgId: string, streamId: string): Promise<LocalEvent[]> {
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status = 'rejected' order by hlc`,
      [orgId, streamId]
    );
    return rows.map(toLocal);
  }

  async rejectedCount(orgId: string, streamId: string): Promise<number> {
    const rows = await this.db.all<{ n: number }>(
      `select count(*) as n from events where org_id = ? and stream_id = ? and status = 'rejected'`,
      [orgId, streamId]
    );
    return Number(rows[0]?.n ?? 0);
  }

  async rejectedWith(orgId: string, streamId: string, text: string): Promise<LocalEvent[]> {
    // like is case-blind for ASCII, as rejectCodeOf's patterns are; % and _ are not in the texts asked for.
    const rows = await this.db.all<Row>(
      `select * from events where org_id = ? and stream_id = ? and status = 'rejected' and reject_reason like ? order by hlc`,
      [orgId, streamId, `%${text}%`]
    );
    return rows.map(toLocal);
  }
}

/** Ids per lookup. */
const KEPT_SLICE = 1_000;
/** Events written per statement. */
const EVENTS_PER_STATEMENT = 500;
/** Kept rows written per statement. */
const KEPT_ROWS_PER_STATEMENT = 1_000;

const INSERT_EVENTS = `insert into events (id, org_id, stream_id, status, reject_reason, hlc, server_seq, json, via)
         select value ->> 0, value ->> 1, value ->> 2, value ->> 3, value ->> 4, value ->> 5, value ->> 6, value ->> 7, value ->> 8
           from json_each(?) where true`;

function eventRows(locals: readonly LocalEvent[]): string {
  return JSON.stringify(locals.map(({ event: e, status, rejectReason, via }) =>
    [e.id, e.orgId, e.streamId, status, rejectReason ?? null, e.hlc, e.serverSeq ?? null, JSON.stringify(e), via ? JSON.stringify(via) : null]));
}

function toLocal(row: Row): LocalEvent {
  const event = JSON.parse(row.json) as AnyEvent;
  return {
    event,
    status: row.status as LocalEvent['status'],
    ...(row.reject_reason ? { rejectReason: row.reject_reason } : {}),
    ...(row.via ? { via: JSON.parse(row.via) as NearbyVia } : {})
  };
}

interface KeptRow { kind: KeptKind; id: string; unit_id: string; ref: string; json: string }

/** A commit's kept rows: the slot they go under, the slot it hides, and the streams it points at a slot. */
interface KeptSlots { slot: string; hide: string | null; point: [streamId: string, slot: string][] }

/**
 * A stream's rows are under its slot (`kept_keys`): a read finds the stream's own id when it has none. Parameters:
 * `slotArgs`. The slot is one value for the whole statement, so the table's index on the stream still serves it.
 */
const IN_SLOT = `org_id = ? and stream_id = coalesce((select k.slot from kept_keys k where k.org_id = ? and k.stream_id = ?), ?)`;
const slotArgs = (orgId: string, streamId: string) => [orgId, orgId, streamId, streamId];

/** A new slot for a stream's rows. `~` is in no stream id, so it never names another stream's rows. */
function freshSlot(streamId: string): string {
  return `${streamId}~${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}
interface BatchRow { org_id: string; stream_id: string; signer_key: string; n: number; device_id: string; actor_id: string; first_hlc: string | null; manifest: string; sig: string; chain: string }
interface AttestRow { org_id: string; stream_id: string; last_seq: number; text: string; kid: string; sig: string }

function keptRecord(r: KeptRow): KeptRecord {
  return { kind: r.kind, id: r.id, unitId: r.unit_id, ref: r.ref, json: r.json };
}

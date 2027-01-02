import { CLIENT_PROTOCOL_VERSION, type AnyEvent } from '@langquest-next/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AppendResult, KnownEvent, RowCursor, SnapshotHead, SnapshotMeta, SnapshotRowsPage, Transport, WatchHandlers } from './types';
import { receivedAt } from './serverHistory';
import { ClientTooOldError, MissingRpcError, NotAuthorizedError, OfflineError, ServerError, UNRENEWED_TEXT, UnrenewedError } from './types';

interface EventRow {
  id: string;
  org_id: string;
  stream_id: string;
  server_seq: number;
  type: string;
  actor_id: string;
  device_id: string;
  hlc: string;
  parent_event_id: string | null;
  payload: unknown;
  received_at: string;
}

/**
 * What the database answers, before any RPC runs, to an access token whose
 * sign-in the server has ended (`request_session_live`, migration
 * 20261217010100).
 */
const SIGN_IN_ENDED = 'LQ002';

/** Transport over the Postgres RPCs in supabase/migrations. */
export class SupabaseTransport implements Transport {
  constructor(private readonly supabase: SupabaseClient) {}

  /**
   * Every RPC goes through here. A tab or phone that slept wakes holding an
   * access token that expired meanwhile, and PostgREST answers PGRST303
   * ("JWT expired") before supabase-js has renewed it. Renew the sign-in and
   * ask once more; every RPC here is safe to repeat (appends are idempotent
   * by event id). A second PGRST303 is left for `toError`: the sign-in could
   * not be renewed, which reads as offline, not as a server error.
   *
   * LQ002 is the database's answer to a token whose sign-in the server ended
   * (decision 118, amended 2026-12-13): a phone reported lost and signed out
   * from another. Renewing asks Supabase Auth, which refuses an ended
   * sign-in. supabase-js keeps it until its access token ends, then signs
   * the phone out (decision 87); until then a second LQ002 is left for
   * `toError`, as is one after a renewal that found no network.
   */
  private async call(fn: string, args: Record<string, unknown>): Promise<{ data: unknown; error: { message: string; code?: string } | null; status: number }> {
    const first = await this.supabase.rpc(fn, args);
    if (first.error?.code !== 'PGRST303' && first.error?.code !== SIGN_IN_ENDED) return first;
    try {
      await this.supabase.auth.refreshSession();
    } catch {
      /* the retry below fails the same way and is classified */
    }
    return this.supabase.rpc(fn, args);
  }

  async append(events: AnyEvent[]): Promise<AppendResult[]> {
    const { data, error, status } = await this.call('append_events', {
      p_events: events.map(({ serverSeq: _s, ...e }) => e),
      p_client_version: CLIENT_PROTOCOL_VERSION
    });
    if (error) throw toError(error, status);
    return (data as { id: string; accepted: boolean; server_seq: number | null; reason: string | null }[]).map(
      (r) => ({ id: r.id, accepted: r.accepted, serverSeq: r.server_seq, reason: r.reason })
    );
  }

  async snapshotMeta(orgId: string, streamId: string, reducerVersion: number): Promise<SnapshotMeta | null> {
    const { data, error, status } = await this.call('get_snapshot_meta', {
      p_org_id: orgId,
      p_stream_id: streamId,
      p_reducer_version: reducerVersion
    });
    if (error) throw toError(error, status);
    const row = (data as { server_seq: number; chunks: number; bytes: number }[] | null)?.[0];
    return row ? { serverSeq: row.server_seq, chunks: row.chunks, bytes: row.bytes } : null;
  }

  async snapshotChunk(orgId: string, streamId: string, reducerVersion: number, serverSeq: number, index: number): Promise<string | null> {
    const { data, error, status } = await this.call('get_snapshot_chunk', {
      p_org_id: orgId,
      p_stream_id: streamId,
      p_reducer_version: reducerVersion,
      p_server_seq: serverSeq,
      p_index: index
    });
    if (error) throw toError(error, status);
    return (data as string | null) ?? null;
  }

  async snapshotHead(orgId: string, streamId: string, reducerVersion: number, linesVersion: number, withShared = true): Promise<SnapshotHead | null> {
    const { data, error, status } = await this.call('get_snapshot_head', {
      p_org_id: orgId,
      p_stream_id: streamId,
      p_reducer_version: reducerVersion,
      p_lines_version: linesVersion,
      p_with_shared: withShared
    });
    // A server from before the cut (decisions.md 147) has no such function: the phone downloads the whole snapshot,
    // and says it was for want of the function (`no_rpc`), not of a cut of the newest snapshot (`no_cut`).
    if (error?.code === 'PGRST202') throw new MissingRpcError(error.message);
    if (error) throw toError(error, status);
    const head = data as { server_seq: number; shared?: unknown; units: [string, number][]; lines: { seq: number; lines: unknown[] } | null } | null;
    if (!head) return null;
    return {
      serverSeq: Number(head.server_seq),
      ...(head.shared !== undefined && head.shared !== null ? { shared: head.shared } : {}),
      units: head.units.map(([unitId, rows]) => ({ unitId, rows: Number(rows) })),
      lines: head.lines ? { seq: Number(head.lines.seq), lines: head.lines.lines } : null
    };
  }

  async snapshotRows(
    orgId: string, streamId: string, reducerVersion: number, minSeq: number, unitIds: readonly string[], after: RowCursor | null, limit: number
  ): Promise<SnapshotRowsPage | null> {
    const { data, error, status } = await this.call('get_snapshot_rows', {
      p_org_id: orgId,
      p_stream_id: streamId,
      p_reducer_version: reducerVersion,
      p_min_seq: minSeq,
      p_unit_ids: unitIds,
      p_after: after ? [after.unitId, after.kind, after.id] : null,
      p_limit: limit
    });
    if (error) throw toError(error, status);
    const page = data as { server_seq: number; rows: [string, string, string, string, unknown][]; next: [string, string, string] | null } | null;
    if (!page) return null;
    return {
      serverSeq: Number(page.server_seq),
      rows: page.rows.map(([kind, id, unitId, ref, json]) => ({ kind, id, unitId, ref, json: JSON.stringify(json) })),
      next: page.next ? { unitId: page.next[0], kind: page.next[1], id: page.next[2] } : null
    };
  }

  async snapshotPassages(orgId: string, streamId: string, reducerVersion: number, items: readonly { kind: string; id: string }[]): Promise<{ kind: string; id: string; unitId: string }[]> {
    const { data, error, status } = await this.call('get_snapshot_passages', {
      p_org_id: orgId,
      p_stream_id: streamId,
      p_reducer_version: reducerVersion,
      p_items: items.map((i) => [i.kind, i.id])
    });
    if (error) throw toError(error, status);
    return ((data as [string, string, string][] | null) ?? []).map(([kind, id, unitId]) => ({ kind, id, unitId }));
  }

  /**
   * A database trigger (events_notify) broadcasts a poke on
   * `events:<org>/<stream>` after every push. The channel is private: the
   * server lets only someone who may read the stream hear it
   * (20261016090000_private_pokes.sql), since even a bare poke says when a
   * language is working. The events themselves come through the RPC.
   *
   * The join carries whatever sign-in the realtime client holds at the moment
   * of `subscribe`, and supabase-js reads the saved sign-in from storage
   * afterwards. A stream opened as the app starts joined as no one and was
   * refused (LAN-324). So read the sign-in into the realtime client first
   * (`realtime.setAuth()` asks the auth client for the session), then join.
   */
  watch(orgId: string, streamId: string, handlers: WatchHandlers): () => void {
    let channel: ReturnType<SupabaseClient['channel']> | null = null;
    let stopped = false;
    void Promise.resolve()
      .then(() => this.supabase.realtime.setAuth())
      .catch(() => { /* the join goes with what the client holds, as before */ })
      .then(() => {
        if (stopped) return;
        channel = this.supabase
          .channel(`events:${orgId}/${streamId}`, { config: { private: true } })
          .on('broadcast', { event: 'appended' }, () => handlers.onPoke())
          .subscribe((status) => handlers.onStatus(status === 'SUBSCRIBED'));
      });
    return () => {
      stopped = true;
      if (channel) void this.supabase.removeChannel(channel);
    };
  }

  /**
   * What the server holds of these ids in this stream, at most 500 (`known_events`,
   * docs/nearby-sync-plan.md 5.7, 5.12). Supabase, the Worker and app updates deploy
   * apart, so a database from before the function answers null, and the sweep waits.
   */
  async knownEvents(orgId: string, streamId: string, ids: readonly string[]): Promise<KnownEvent[] | null> {
    if (ids.length === 0) return [];
    const { data, error, status } = await this.call('known_events', { p_org: orgId, p_stream: streamId, p_ids: ids });
    if (error?.code === 'PGRST202') return null;
    if (error) throw toError(error, status);
    return ((data as { id: string; server_seq: number | string; hlc: string; actor_id: string }[] | null) ?? []).map(
      (r) => ({ id: r.id, serverSeq: Number(r.server_seq), hlc: r.hlc, actorId: r.actor_id })
    );
  }

  async pull(orgId: string, streamId: string, after: number, limit: number): Promise<AnyEvent[]> {
    const { data, error, status } = await this.call('pull_events', {
      p_org_id: orgId,
      p_stream_id: streamId,
      p_after: after,
      p_limit: limit,
      p_client_version: CLIENT_PROTOCOL_VERSION
    });
    if (error) throw toError(error, status);
    return (data as EventRow[]).map((r) => {
      const event = {
        id: r.id,
        type: r.type,
        orgId: r.org_id,
        streamId: r.stream_id,
        actorId: r.actor_id,
        deviceId: r.device_id,
        hlc: r.hlc,
        payload: r.payload,
        serverSeq: r.server_seq,
        ...(r.parent_event_id ? { parentEventId: r.parent_event_id } : {})
      } as AnyEvent;
      receivedAt.set(event, Date.parse(r.received_at));
      return event;
    });
  }
}

/**
 * Classify an RPC failure. The distinction that matters to the app is
 * whether the server answered: a refusal is an answer, so it must never
 * become an `OfflineError` (the offline path keeps work queued and, in the
 * UI, blocks escapes like sign-out).
 */
function toError(error: { message: string; code?: string }, status?: number): Error {
  if (error.code === 'LQ001') return new ClientTooOldError(error.message);
  // Stopped on the phone because the sign-in could not be renewed: offline
  // for every purpose but diagnostics. Before the network test, which its
  // text also passes.
  if (UNRENEWED_TEXT.test(error.message)) return new UnrenewedError(error.message);
  // PostgREST's own answer to an access token that expired while the request
  // was on its way (PGRST303, "JWT expired"): a tab or phone that slept
  // woke with the old token. The next request carries a renewed one, so it
  // is the same as a sign-in not yet renewed: queued, retried, not an error.
  if (error.code === 'PGRST303') return new UnrenewedError(error.message);
  // The server ended this sign-in, and the renewal in `call` was refused or
  // found no network: nothing reaches the server, and the work stays queued
  // on the phone until the phone signs out.
  if (error.code === SIGN_IN_ENDED) return new UnrenewedError(error.message);
  // insufficient_privilege: every `raise ... using errcode = '42501'` in
  // supabase/migrations, which is how the RPCs refuse a non-member.
  if (error.code === '42501' || /not a member|permission denied|service role only|not authorized/i.test(error.message)) {
    return new NotAuthorizedError(error.message);
  }
  // Safari says "Load failed" where Chrome says "Failed to fetch" ("Download failed" is ours, an answer).
  if (/fetch failed|failed to fetch|\bload failed\b|network|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|timed out/i.test(error.message)) {
    return new OfflineError(error.message);
  }
  return new ServerError(`${error.code ?? 'rpc'}: ${error.message}`, error.code || (status ? `http${status}` : undefined));
}

/**
 * Push delivery (decisions.md 68): what the database queued for phones goes
 * to Expo, every minute, from the Edge Function `push-delivery` that pg_cron
 * calls (server/pushDeliveryEdge.ts). A push says only that there is an
 * update; the app shows what it is.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { check } from './dbError';

/** Why a push did not go out (`notifications.push_last_error`, 20261016010000_diag_jobs.sql). */
type PushError = 'no_token' | 'http_4xx' | 'http_5xx' | 'timeout' | 'unreachable' | 'ticket_error' | 'receipt_error';

/** What one push delivery pass did, for its job run. */
export interface PushCounts {
  claimed: number;
  /** Every phone of the person has accepted it, in this pass or an earlier one. */
  sent: number;
  /** The person's phones were unregistered between the claim and the send. */
  noToken: number;
  /** A send was refused or never answered; the phones that did not accept it are tried again later, ten times at most. */
  failed: number;
  /** Failed rows by their code. */
  failHttp4xx: number;
  failHttp5xx: number;
  failTimeout: number;
  failUnreachable: number;
  failTicket: number;
  /** Tokens Expo said no longer exist, dropped. */
  unregistered: number;
  /** Receipts read back from Expo, and how many said the send failed after all. */
  receipts: number;
  receiptErrors: number;
  /** 1 when Expo's receipts could not be read this pass (they are read again next time). */
  receiptsError: number;
  /**
   * The failed receipts by Expo's code (`details.error`: InvalidCredentials,
   * MismatchSenderId, MessageRateExceeded…), which says what to repair. Before
   * 2026-12-13 only the count was kept, and a phone that never got a push
   * left no reason (LAN-406).
   */
  receiptCodes: Record<string, number>;
  /** The sends Expo refused at once (`failTicket`), by its code in the ticket, the same way. */
  ticketCodes: Record<string, number>;
}

/**
 * Expo's code in a refused ticket or a failed receipt, as a job run may keep it: letters only,
 * never its message, and short enough that `receipt_<code>` is a key
 * diag.numbers keeps (at most 40 characters).
 */
export function receiptCode(status: { details?: { error?: unknown } } | null | undefined): string {
  const code = status?.details?.error;
  if (code === undefined || code === null) return 'unknown';
  return typeof code === 'string' && /^[A-Za-z]{1,32}$/.test(code) ? code : 'other';
}

/** The run's numbers for diag.job_runs: the counts, and each refused send's and failed receipt's code as `ticket_<code>` and `receipt_<code>`. */
export function pushRunNumbers(p: PushCounts): Record<string, number> {
  const { receiptCodes, ticketCodes, ...counts } = p;
  const n: Record<string, number> = { ...counts };
  for (const [code, count] of Object.entries(ticketCodes)) n[`ticket_${code}`] = count;
  for (const [code, count] of Object.entries(receiptCodes)) n[`receipt_${code}`] = count;
  return n;
}

/**
 * What a pass that did not do all its work says went wrong: the failure most
 * of its sends ended in; else `receipt_<code>`, the commonest code of the
 * receipts that said a send failed after all; else `receipts_unread` when
 * every send went and only Expo's receipts could not be read. Null for a pass
 * with nothing wrong.
 */
export function pushFailureClass(p: PushCounts): string | null {
  if (p.failed > 0) {
    const codes = { http_4xx: p.failHttp4xx, http_5xx: p.failHttp5xx, timeout: p.failTimeout, unreachable: p.failUnreachable, ticket_error: p.failTicket };
    return Object.entries(codes).sort((a, b) => b[1] - a[1])[0]![0];
  }
  if (p.receiptErrors > 0) {
    const commonest = Object.entries(p.receiptCodes).sort((a, b) => b[1] - a[1])[0];
    return `receipt_${commonest ? commonest[0] : 'unknown'}`;
  }
  return p.receiptsError ? 'receipts_unread' : null;
}

/**
 * A call without the right secret leaves an `unauthorized` run, at most one a
 * minute per isolate: when the secret pg_cron sends and the function's differ
 * (a rotation half done), every pass is refused, and the job looked only
 * stale; but anyone may call the function, so a stranger's calls cannot fill
 * diag.job_runs.
 */
export const UNAUTHORIZED_EVERY_MS = 60_000;
let unauthorizedAt = -Infinity;
export function unauthorizedRunDue(now: number): boolean {
  if (now - unauthorizedAt < UNAUTHORIZED_EVERY_MS) return false;
  unauthorizedAt = now;
  return true;
}

const FAIL_COUNT = {
  http_4xx: 'failHttp4xx', http_5xx: 'failHttp5xx', timeout: 'failTimeout', unreachable: 'failUnreachable', ticket_error: 'failTicket'
} as const satisfies Partial<Record<PushError, keyof PushCounts>>;

const isTimeout = (e: unknown) => e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');

/**
 * Each claimed row's outcome: pushed, or an attempt counted with its code.
 * Before the migration that adds the columns is applied, a row that went out
 * is marked as the pass marked it before, so nothing is pushed twice.
 */
async function recordPushes(service: SupabaseClient, results: { id: string; error: PushError | null }[]) {
  if (!results.length) return;
  if (!(await service.rpc('record_notification_pushes', { p_results: results })).error) return;
  for (const r of results) {
    if (r.error === null) {
      check(await service.from('notifications').update({ pushed_at: new Date().toISOString(), push_lease_until: null }).eq('id', r.id), 'notifications');
    } else if (r.error === 'receipt_error') {
      check(await service.from('notifications').update({ pushed_at: null }).eq('id', r.id), 'notifications');
    }
  }
}

/** The phones Expo has already taken this notification for, so a try for one that refused it does not reach the others again. */
async function phonesThatHave(service: SupabaseClient, notificationId: string): Promise<ReadonlySet<string>> {
  const found = await service.from('push_receipts').select('token').eq('notification_id', notificationId);
  check(found, 'push_receipts');
  return new Set(((found.data ?? []) as { token: string }[]).map((r) => r.token));
}

/** A receipt is read once Expo has had a quarter of an hour to reach the phone, and not after the day Expo keeps it. */
const RECEIPT_AFTER_MS = 15 * 60_000;
const RECEIPT_UNTIL_MS = 24 * 60 * 60_000;

/** Push contains no language name or personal content on the lock screen. */
export async function deliverPushes(service: SupabaseClient, fetcher = fetch): Promise<PushCounts> {
  const counts: PushCounts = {
    claimed: 0, sent: 0, noToken: 0, failed: 0, failHttp4xx: 0, failHttp5xx: 0, failTimeout: 0, failUnreachable: 0, failTicket: 0,
    unregistered: 0, receipts: 0, receiptErrors: 0, receiptsError: 0, receiptCodes: {}, ticketCodes: {}
  };
  const claimed = await service.rpc('claim_notification_pushes');
  check(claimed, 'claim_notification_pushes');
  const results: { id: string; error: PushError | null }[] = [];
  try {
    // Every claimed person's phones in one query, not one per row.
    const rows: { id: string; profile_id: string; push_attempts?: number }[] = claimed.data ?? [];
    const tokensOf = new Map<string, { token: string }[]>();
    if (rows.length) {
      const found = await service.from('push_tokens').select('token,profile_id')
        .in('profile_id', [...new Set(rows.map((r) => r.profile_id))]);
      check(found, 'push_tokens');
      for (const t of (found.data ?? []) as { token: string; profile_id: string }[]) {
        const list = tokensOf.get(t.profile_id);
        if (list) list.push({ token: t.token }); else tokensOf.set(t.profile_id, [{ token: t.token }]);
      }
    }
    for (const row of rows) {
      counts.claimed += 1;
      const tokens = { data: tokensOf.get(row.profile_id) ?? [] };
      // No registered phone any more: leave it pending with a five-minute lease.
      if (!tokens.data.length) {
        counts.noToken += 1;
        results.push({ id: row.id, error: 'no_token' });
        continue;
      }
      let error: keyof typeof FAIL_COUNT | null = null;
      const had = row.push_attempts ? await phonesThatHave(service, row.id) : null;
      for (const { token } of tokens.data) {
        if (had?.has(token)) continue;
        // One phone that does not answer is that row's failure, not the pass's.
        let response: Response;
        try {
          response = await fetcher('https://exp.host/--/api/v2/push/send', {
            signal: AbortSignal.timeout(15_000),
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ to: token, title: 'LangQuest',
              body: 'You have an update in your inbox.',
              data: { notificationId: row.id }, channelId: 'work' })
          });
        } catch (e) {
          error = isTimeout(e) ? 'timeout' : 'unreachable';
          continue;
        }
        if (!response.ok) {
          error = response.status >= 500 ? 'http_5xx' : 'http_4xx';
          await response.body?.cancel().catch(() => undefined);
          continue;
        }
        const result = await response.json().catch(() => null);
        const ticket = result?.data;
        if (ticket?.status === 'ok' && ticket.id) {
          check(await service.from('push_receipts').upsert({
            ticket_id: ticket.id, token, notification_id: row.id
          }), 'push_receipts');
        } else if (ticket?.details?.error === 'DeviceNotRegistered') {
          check(await service.from('push_tokens').delete().eq('token', token), 'push_tokens');
          counts.unregistered += 1;
        } else {
          error = 'ticket_error';
          const code = receiptCode(ticket);
          counts.ticketCodes[code] = (counts.ticketCodes[code] ?? 0) + 1;
        }
      }
      if (error) {
        counts.failed += 1;
        counts[FAIL_COUNT[error]] += 1;
      } else counts.sent += 1;
      results.push({ id: row.id, error });
    }
  } finally {
    // What went out is marked even when the pass stops part way, so it is not sent again.
    await recordPushes(service, results);
  }
  const receipts = await service.from('push_receipts').select('*').is('read_at', null)
    .lt('created_at', new Date(Date.now() - RECEIPT_AFTER_MS).toISOString())
    .gt('created_at', new Date(Date.now() - RECEIPT_UNTIL_MS).toISOString())
    .order('created_at').limit(100);
  check(receipts, 'push_receipts');
  if (!receipts.data?.length) return counts;
  let response: Response;
  try {
    response = await fetcher('https://exp.host/--/api/v2/push/getReceipts', {
      signal: AbortSignal.timeout(15_000),
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: receipts.data.map((r) => r.ticket_id) })
    });
  } catch {
    counts.receiptsError = 1;
    return counts;
  }
  if (!response.ok) {
    counts.receiptsError = 1;
    await response.body?.cancel().catch(() => undefined);
    return counts;
  }
  const result = await response.json();
  const back: { id: string; error: PushError }[] = [];
  /** Receipts that say the phone has it, kept so it is not sent again; and those that say it has not. */
  const has: string[] = [];
  const hasNot: string[] = [];
  for (const receipt of receipts.data) {
    const status = result.data?.[receipt.ticket_id];
    if (!status) continue;
    counts.receipts += 1;
    if (status.details?.error === 'DeviceNotRegistered') {
      check(await service.from('push_tokens').delete().eq('token', receipt.token), 'push_tokens');
      counts.unregistered += 1;
      hasNot.push(receipt.ticket_id);
    } else if (status.status === 'error') {
      counts.receiptErrors += 1;
      const code = receiptCode(status);
      counts.receiptCodes[code] = (counts.receiptCodes[code] ?? 0) + 1;
      back.push({ id: receipt.notification_id, error: 'receipt_error' });
      hasNot.push(receipt.ticket_id);
    } else has.push(receipt.ticket_id);
  }
  // Back to pending before the receipts go, so a failure here leaves them to be read again.
  await recordPushes(service, back);
  if (hasNot.length) check(await service.from('push_receipts').delete().in('ticket_id', hasNot), 'push_receipts');
  if (has.length) check(await service.from('push_receipts').update({ read_at: new Date().toISOString() }).in('ticket_id', has), 'push_receipts');
  return counts;
}

import type { SupabaseClient } from '@supabase/supabase-js';
import { deliverPushes, pushFailureClass, UNAUTHORIZED_EVERY_MS, unauthorizedRunDue, type PushCounts } from '../server/pushDelivery';

/**
 * Just enough of supabase-js for deliverPushes: the claim, tokens, receipts,
 * and what it records. `recordFails` stands for a database where
 * record_notification_pushes does not exist yet.
 */
function fakeService(o: {
  claimed: { id: string; profile_id: string }[]; tokens: Record<string, string[]>; recordFails?: boolean;
  receipts?: { ticket_id: string; token: string; notification_id: string }[];
}) {
  const recorded: unknown[] = [];
  const updates: { values: Record<string, unknown>; id: unknown }[] = [];
  const query = (table: string) => {
    const q: Record<string, unknown> = {};
    let filter: { col: string; value: unknown } | null = null;
    let update: Record<string, unknown> | null = null;
    q['select'] = () => q;
    q['upsert'] = async () => ({ error: null });
    q['delete'] = () => q;
    q['update'] = (values: Record<string, unknown>) => { update = values; return q; };
    q['lt'] = () => q;
    // Every claimed person's phones in one query (deliverPushes).
    q['in'] = async (col: string, values: unknown[]) => {
      if (table === 'push_tokens' && col === 'profile_id') {
        return { data: values.flatMap((p) => (o.tokens[String(p)] ?? []).map((token) => ({ token, profile_id: p }))), error: null };
      }
      return { data: [], error: null };
    };
    q['limit'] = async () => ({ data: table === 'push_receipts' ? o.receipts ?? [] : [], error: null });
    q['eq'] = async (col: string, value: unknown) => {
      filter = { col, value };
      if (update) updates.push({ values: update, id: value });
      if (table === 'push_tokens' && filter.col === 'profile_id') return { data: (o.tokens[String(value)] ?? []).map((token) => ({ token })), error: null };
      return { data: null, error: null };
    };
    return q;
  };
  const service = {
    from: query,
    rpc: async (name: string, args: { p_results?: unknown }) => {
      if (name === 'claim_notification_pushes') return { data: o.claimed, error: null };
      if (name === 'record_notification_pushes') {
        if (o.recordFails) return { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } };
        recorded.push(...(args.p_results as unknown[]));
        return { data: 1, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    }
  } as unknown as SupabaseClient;
  return { service, recorded, updates };
}

describe('push delivery (decisions.md 68) leaves what support needs (diag.inbox_health, diag.jobs)', () => {
  it('records each row as pushed or with why not, and one phone not answering does not stop the pass', async () => {
    const { service, recorded } = fakeService({
      claimed: [{ id: 'n1', profile_id: 'a' }, { id: 'n2', profile_id: 'b' }, { id: 'n3', profile_id: 'c' }, { id: 'n4', profile_id: 'gone' }],
      tokens: { a: ['ta'], b: ['tb'], c: ['tc'] }
    });
    const counts = await deliverPushes(service, async (_url, init) => {
      const to = JSON.parse(String(init?.body)).to;
      if (to === 'tb') throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      if (to === 'tc') return new Response('busy', { status: 503 });
      return Response.json({ data: { status: 'ok', id: `ticket-${to}` } });
    });
    expect(recorded).toEqual([
      { id: 'n1', error: null }, { id: 'n2', error: 'timeout' }, { id: 'n3', error: 'http_5xx' }, { id: 'n4', error: 'no_token' }
    ]);
    expect(counts).toMatchObject({ claimed: 4, sent: 1, failed: 2, noToken: 1, failTimeout: 1, failHttp5xx: 1, receiptsError: 0 });
  });

  it('marks what went out as before when the database has no record_notification_pushes yet', async () => {
    const { service, updates } = fakeService({ claimed: [{ id: 'n1', profile_id: 'a' }, { id: 'n2', profile_id: 'b' }], tokens: { a: ['ta'], b: ['tb'] }, recordFails: true });
    await deliverPushes(service, async (_url, init) => {
      const to = JSON.parse(String(init?.body)).to;
      return to === 'ta' ? Response.json({ data: { status: 'ok', id: 't1' } }) : new Response('no', { status: 400 });
    });
    expect(updates).toEqual([{ values: { pushed_at: expect.any(String), push_lease_until: null }, id: 'n1' }]);
  });

  it('keeps Expo\'s code for each failed receipt, so a phone that never gets a push is not a clean run (LAN-406)', async () => {
    // Expo accepted the sends; 15 minutes later its receipts say Apple refused them.
    const { service, recorded } = fakeService({
      claimed: [], tokens: {},
      receipts: [
        { ticket_id: 'k1', token: 'ta', notification_id: 'n1' },
        { ticket_id: 'k2', token: 'ta', notification_id: 'n2' },
        { ticket_id: 'k3', token: 'tb', notification_id: 'n3' }
      ]
    });
    const counts = await deliverPushes(service, async () => Response.json({ data: {
      k1: { status: 'error', message: 'refused', details: { error: 'InvalidCredentials' } },
      k2: { status: 'error', message: 'refused', details: { error: 'InvalidCredentials' } },
      k3: { status: 'error', message: 'refused', details: { error: 'not a code!' } }
    } }));
    expect(recorded).toEqual([
      { id: 'n1', error: 'receipt_error' }, { id: 'n2', error: 'receipt_error' }, { id: 'n3', error: 'receipt_error' }
    ]);
    expect(counts).toMatchObject({ receipts: 3, receiptErrors: 3, receipt_InvalidCredentials: 2, receipt_Unknown: 1 });
    expect(pushFailureClass(counts)).toBe('receipt_InvalidCredentials');
  });
});

describe('a push_delivery run that did not do all its work says why (diag.jobs)', () => {
  const none: PushCounts = {
    claimed: 0, sent: 0, noToken: 0, failed: 0, failHttp4xx: 0, failHttp5xx: 0, failTimeout: 0, failUnreachable: 0, failTicket: 0,
    unregistered: 0, receipts: 0, receiptErrors: 0, receiptsError: 0
  };

  it('names the failure most sends ended in, or the receipts it could not read, and nothing for a clean pass', () => {
    expect(pushFailureClass({ ...none, claimed: 3, sent: 3 })).toBeNull();
    expect(pushFailureClass({ ...none, claimed: 4, sent: 1, failed: 3, failTimeout: 1, failHttp5xx: 2 })).toBe('http_5xx');
    expect(pushFailureClass({ ...none, claimed: 2, sent: 1, failed: 1, failUnreachable: 1 })).toBe('unreachable');
    expect(pushFailureClass({ ...none, claimed: 2, sent: 2, receiptsError: 1 })).toBe('receipts_unread');
    expect(pushFailureClass({ ...none, receipts: 2, receiptErrors: 2, receipt_MismatchSenderId: 2 })).toBe('receipt_MismatchSenderId');
    expect(pushFailureClass({ ...none, receipts: 1, receiptErrors: 1 })).toBe('receipt_error');
  });

  it('leaves an unauthorized call\'s run at most once a minute, so strangers cannot fill diag.job_runs', () => {
    const at = 9_000_000_000_000;
    expect(unauthorizedRunDue(at)).toBe(true);
    expect(unauthorizedRunDue(at + 1_000)).toBe(false);
    expect(unauthorizedRunDue(at + UNAUTHORIZED_EVERY_MS - 1)).toBe(false);
    expect(unauthorizedRunDue(at + UNAUTHORIZED_EVERY_MS)).toBe(true);
  });
});

describe('push delivery (performance-audit-app.md V9)', () => {
  it('looks up every claimed person\'s phones in one query', async () => {
    // Why: the job runs every minute and used one query per claimed row.
    const queries: string[] = [];
    const sent: string[] = [];
    const ok = { data: [], error: null };
    const table = (name: string) => {
      const q: Record<string, unknown> = {};
      const chain = (result: unknown) => new Proxy(q, {
        get: (_t, prop) => prop === 'then' ? (resolve: (v: unknown) => void) => resolve(result) : () => chain(result)
      });
      if (name === 'push_tokens') {
        return { select: () => ({ in: (_c: string, ids: string[]) => {
          queries.push(`tokens for ${ids.sort().join(',')}`);
          return Promise.resolve({ data: [
            { profile_id: 'a', token: 't1' }, { profile_id: 'a', token: 't2' }, { profile_id: 'b', token: 't3' }
          ], error: null });
        } }) };
      }
      return chain(ok);
    };
    const service = {
      rpc: async () => ({ data: [{ id: 'n1', profile_id: 'a' }, { id: 'n2', profile_id: 'b' }, { id: 'n3', profile_id: 'a' }, { id: 'n4', profile_id: 'c' }], error: null }),
      from: table
    } as unknown as SupabaseClient;
    const fetcher = (async (_url: string, init: { body: string }) => {
      sent.push(JSON.parse(init.body).to);
      return { ok: true, json: async () => ({ data: { status: 'ok', id: 'ticket' } }) };
    }) as unknown as typeof fetch;
    await deliverPushes(service, fetcher);
    expect(queries).toEqual(['tokens for a,b,c']);
    // n1 and n3 (person a) go to both of a's phones, n2 to b's; n4 has no phone yet.
    expect(sent.sort()).toEqual(['t1', 't1', 't2', 't2', 't3']);
  });
});

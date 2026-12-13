import type { SupabaseClient } from '@supabase/supabase-js';
import {
  deliverPushes, pushFailureClass, pushRunNumbers, receiptCode, UNAUTHORIZED_EVERY_MS, unauthorizedRunDue, type PushCounts
} from '../server/pushDelivery';

/**
 * Just enough of supabase-js for deliverPushes: the claim, tokens, receipts,
 * and what it records. `recordFails` stands for a database where
 * record_notification_pushes does not exist yet.
 */
function fakeService(o: { claimed: { id: string; profile_id: string }[]; tokens: Record<string, string[]>; recordFails?: boolean }) {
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
    for (const step of ['lt', 'gt', 'is', 'order']) q[step] = () => q;
    // Every claimed person's phones in one query (deliverPushes).
    q['in'] = async (col: string, values: unknown[]) => {
      if (table === 'push_tokens' && col === 'profile_id') {
        return { data: values.flatMap((p) => (o.tokens[String(p)] ?? []).map((token) => ({ token, profile_id: p }))), error: null };
      }
      return { data: [], error: null };
    };
    q['limit'] = async () => ({ data: [], error: null });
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
});

describe('a push_delivery run that did not do all its work says why (diag.jobs)', () => {
  const none: PushCounts = {
    claimed: 0, sent: 0, noToken: 0, failed: 0, failHttp4xx: 0, failHttp5xx: 0, failTimeout: 0, failUnreachable: 0, failTicket: 0,
    unregistered: 0, receipts: 0, receiptErrors: 0, receiptsError: 0, receiptCodes: {}, ticketCodes: {}
  };

  it('names the failure most sends ended in, or the receipts it could not read, and nothing for a clean pass', () => {
    expect(pushFailureClass({ ...none, claimed: 3, sent: 3 })).toBeNull();
    expect(pushFailureClass({ ...none, claimed: 4, sent: 1, failed: 3, failTimeout: 1, failHttp5xx: 2 })).toBe('http_5xx');
    expect(pushFailureClass({ ...none, claimed: 2, sent: 1, failed: 1, failUnreachable: 1 })).toBe('unreachable');
    expect(pushFailureClass({ ...none, claimed: 2, sent: 2, receiptsError: 1 })).toBe('receipts_unread');
  });

  it('names the commonest code of the receipts that said a send failed after all (LAN-406)', () => {
    // Why: for a day every push failed in Expo's receipts, each run said ok, and nothing kept why.
    expect(pushFailureClass({ ...none, receipts: 2, receiptErrors: 2, receiptCodes: { InvalidCredentials: 2 } })).toBe('receipt_InvalidCredentials');
    expect(pushFailureClass({ ...none, receipts: 3, receiptErrors: 3, receiptCodes: { MessageRateExceeded: 1, MismatchSenderId: 2 } }))
      .toBe('receipt_MismatchSenderId');
    expect(pushFailureClass({ ...none, receipts: 1, receiptErrors: 1, receiptsError: 1, receiptCodes: { unknown: 1 } })).toBe('receipt_unknown');
  });

  it('keeps each failed receipt\'s code among the run\'s numbers, and never its message', () => {
    expect(receiptCode({ details: { error: 'InvalidCredentials' } })).toBe('InvalidCredentials');
    expect(receiptCode({})).toBe('unknown');
    expect(receiptCode({ details: { error: 'A'.repeat(33) } }), 'receipt_<code> stays a key diag.numbers keeps').toBe('other');
    expect(receiptCode({ details: { error: 'Token ExponentPushToken[abc] is bad' } })).toBe('other');
    const numbers = Object.fromEntries(Object.entries(none).filter(([k]) => k !== 'receiptCodes' && k !== 'ticketCodes'));
    expect(pushRunNumbers({
      ...none, failed: 1, failTicket: 1, receipts: 3, receiptErrors: 3,
      ticketCodes: { MessageTooBig: 1 }, receiptCodes: { InvalidCredentials: 2, unknown: 1 }
    })).toEqual({
      ...numbers, failed: 1, failTicket: 1, receipts: 3, receiptErrors: 3,
      ticket_MessageTooBig: 1, receipt_InvalidCredentials: 2, receipt_unknown: 1
    });
  });

  it('counts a send Expo refused at once by the code in its ticket', async () => {
    const { service, recorded } = fakeService({ claimed: [{ id: 'n1', profile_id: 'a' }], tokens: { a: ['ta'] } });
    const counts = await deliverPushes(service, async () =>
      Response.json({ data: { status: 'error', message: 'refused', details: { error: 'InvalidCredentials' } } }));
    expect(recorded).toEqual([{ id: 'n1', error: 'ticket_error' }]);
    expect(counts).toMatchObject({ failed: 1, failTicket: 1, ticketCodes: { InvalidCredentials: 1 } });
    expect(pushRunNumbers(counts)).toMatchObject({ ticket_InvalidCredentials: 1 });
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

/**
 * The two push tables, kept as deliverPushes writes them, for what one pass
 * leaves to the next. `age` moves the receipts back, as time passing does.
 */
function pushStore(phones: Record<string, string[]>) {
  type Row = Record<string, unknown>;
  const tables: Record<string, Row[]> = {
    push_tokens: Object.entries(phones).flatMap(([profile_id, tokens]) => tokens.map((token) => ({ token, profile_id }))),
    push_receipts: []
  };
  const recorded: { id: string; error: string | null }[] = [];
  let claimed: Row[] = [];
  const from = (name: string) => {
    const tests: ((r: Row) => boolean)[] = [];
    let act: (rows: Row[]) => void = () => undefined;
    const q: Record<string, unknown> = {
      select: () => q, order: () => q, limit: () => q,
      eq: (c: string, v: unknown) => { tests.push((r) => r[c] === v); return q; },
      in: (c: string, vs: unknown[]) => { tests.push((r) => vs.includes(r[c])); return q; },
      is: (c: string, v: unknown) => { tests.push((r) => (r[c] ?? null) === v); return q; },
      lt: (c: string, v: string) => { tests.push((r) => String(r[c]) < v); return q; },
      gt: (c: string, v: string) => { tests.push((r) => String(r[c]) > v); return q; },
      upsert: async (row: Row) => { tables[name]!.push({ created_at: new Date().toISOString(), ...row }); return { error: null }; },
      delete: () => { act = (rows) => { tables[name] = tables[name]!.filter((r) => !rows.includes(r)); }; return q; },
      update: (values: Row) => { act = (rows) => { for (const r of rows) Object.assign(r, values); }; return q; },
      then: (resolve: (v: unknown) => void) => {
        const data = tables[name]!.filter((r) => tests.every((t) => t(r)));
        act(data);
        resolve({ data, error: null });
      }
    };
    return q;
  };
  const service = {
    from,
    rpc: async (name: string, args: { p_results: { id: string; error: string | null }[] }) => {
      if (name === 'claim_notification_pushes') return { data: claimed, error: null };
      recorded.push(...args.p_results);
      return { data: 1, error: null };
    }
  } as unknown as SupabaseClient;
  return {
    service, recorded, tables,
    claim: (...rows: { id: string; profile_id: string; push_attempts: number }[]) => { claimed = rows; },
    age: (ms: number) => { for (const r of tables['push_receipts']!) r['created_at'] = new Date(Date.parse(String(r['created_at'])) - ms).toISOString(); }
  };
}

describe('a notification that one of a person\'s phones refused', () => {
  const MINUTE = 60_000;
  /** Expo: `refuses` phones get a 503, and each receipt says what `receipts` says of its phone, or nothing yet. */
  function expo(refuses: Set<string>, receipts: Record<string, unknown> = {}) {
    const sent: string[] = [];
    const tokenOf = new Map<string, string>();
    const asked: string[][] = [];
    const fetcher = (async (url: string, init: { body: string }) => {
      const body = JSON.parse(init.body);
      if (url.endsWith('/getReceipts')) {
        asked.push(body.ids);
        return Response.json({ data: Object.fromEntries((body.ids as string[]).map((id) => [id, receipts[tokenOf.get(id)!]]).filter(([, r]) => r)) });
      }
      sent.push(body.to);
      if (refuses.has(body.to)) return new Response('busy', { status: 503 });
      const id = `ticket-${sent.length}`;
      tokenOf.set(id, body.to);
      return Response.json({ data: { status: 'ok', id } });
    }) as unknown as typeof fetch;
    return { sent, asked, fetcher, refuses };
  }

  it('is sent again to that phone only, even after the other\'s receipt has been read', async () => {
    // Why: every five minutes, for as long as one phone refused, the others were told again.
    const store = pushStore({ a: ['good', 'bad'] });
    const at = expo(new Set(['bad']), { good: { status: 'ok' } });
    store.claim({ id: 'n1', profile_id: 'a', push_attempts: 0 });
    await deliverPushes(store.service, at.fetcher);
    expect(at.sent).toEqual(['good', 'bad']);

    store.age(20 * MINUTE);
    store.claim({ id: 'n1', profile_id: 'a', push_attempts: 1 });
    await deliverPushes(store.service, at.fetcher);
    store.claim({ id: 'n1', profile_id: 'a', push_attempts: 2 });
    at.refuses.clear();
    await deliverPushes(store.service, at.fetcher);
    expect(at.sent).toEqual(['good', 'bad', 'bad', 'bad']);
    expect(store.recorded.map((r) => r.error)).toEqual(['http_5xx', 'http_5xx', null]);
  });

  it('is sent again to a phone whose receipt says the send failed after all, and to no other', async () => {
    const store = pushStore({ a: ['one', 'two'] });
    const at = expo(new Set(), { one: { status: 'ok' }, two: { status: 'error', details: { error: 'MessageRateExceeded' } } });
    store.claim({ id: 'n1', profile_id: 'a', push_attempts: 0 });
    await deliverPushes(store.service, at.fetcher);
    store.age(20 * MINUTE);
    store.claim();
    const run = await deliverPushes(store.service, at.fetcher);
    expect(store.recorded).toEqual([{ id: 'n1', error: null }, { id: 'n1', error: 'receipt_error' }]);
    expect(run).toMatchObject({ receipts: 2, receiptErrors: 1, receiptCodes: { MessageRateExceeded: 1 } });
    expect(pushFailureClass(run)).toBe('receipt_MessageRateExceeded');
    store.claim({ id: 'n1', profile_id: 'a', push_attempts: 2 });
    await deliverPushes(store.service, at.fetcher);
    expect(at.sent).toEqual(['one', 'two', 'two']);
  });

  it('asks for each receipt until it is read or a day old, and not again', async () => {
    const store = pushStore({ a: ['heard', 'unheard'] });
    const at = expo(new Set(), { heard: { status: 'ok' } });
    store.claim({ id: 'n1', profile_id: 'a', push_attempts: 0 });
    await deliverPushes(store.service, at.fetcher);
    store.claim();
    await deliverPushes(store.service, at.fetcher);
    expect(at.asked, 'too soon').toEqual([]);
    store.age(20 * MINUTE);
    await deliverPushes(store.service, at.fetcher);
    await deliverPushes(store.service, at.fetcher);
    store.age(24 * 60 * MINUTE);
    await deliverPushes(store.service, at.fetcher);
    expect(at.asked).toEqual([['ticket-1', 'ticket-2'], ['ticket-2']]);
  });
});

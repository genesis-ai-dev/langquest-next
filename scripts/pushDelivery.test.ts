import type { SupabaseClient } from '@supabase/supabase-js';
import { PUSH_WORDS } from '../server/pushWords';
import { deliverPushes, expoErrorCode, pushFailureClass, pushRunCounts, UNAUTHORIZED_EVERY_MS, unauthorizedRunDue, type PushCounts } from '../server/pushDelivery';

/**
 * Just enough of supabase-js for deliverPushes: the claim, tokens, receipts,
 * and what it records. `recordFails` stands for a database where
 * record_notification_pushes does not exist yet.
 */
function fakeService(o: { claimed: { id: string; profile_id: string }[]; tokens: Record<string, string[]>; recordFails?: boolean; badges?: Record<string, number> | null; languages?: Record<string, string | null> }) {
  const recorded: unknown[] = [];
  // Each phone's number on its app icon (next_push_badge); null stands for a database without it yet.
  const badges = o.badges === undefined ? {} as Record<string, number> : o.badges;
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
        return { data: values.flatMap((p) => (o.tokens[String(p)] ?? []).map((token) => ({ token, profile_id: p, ...(o.languages ? { ui_language: o.languages[token] ?? null } : {}) }))), error: null };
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
    rpc: async (name: string, args: { p_results?: unknown; p_token?: string }) => {
      if (name === 'claim_notification_pushes') return { data: o.claimed, error: null };
      if (name === 'next_push_badge') {
        if (!badges) return { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } };
        const token = String(args.p_token);
        badges[token] = (badges[token] ?? 0) + 1;
        return { data: badges[token], error: null };
      }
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

describe('an alert carries the number for the app icon (2026-12-16)', () => {
  const sent = (bodies: Record<string, unknown>[]) => async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    return Response.json({ data: { status: 'ok', id: `ticket-${bodies.length}` } });
  };

  it('is one more than the phone\'s bell, for each phone of the person', async () => {
    const { service } = fakeService({ claimed: [{ id: 'n1', profile_id: 'a' }, { id: 'n2', profile_id: 'a' }], tokens: { a: ['phone', 'tablet'] }, badges: { phone: 2 } });
    const bodies: Record<string, unknown>[] = [];
    await deliverPushes(service, sent(bodies));
    expect(bodies.map((b) => [b['to'], b['badge']])).toEqual([['phone', 3], ['tablet', 1], ['phone', 4], ['tablet', 2]]);
  });

  it('goes without a number while the database has none, as before', async () => {
    const { service } = fakeService({ claimed: [{ id: 'n1', profile_id: 'a' }], tokens: { a: ['phone'] }, badges: null });
    const bodies: Record<string, unknown>[] = [];
    const counts = await deliverPushes(service, sent(bodies));
    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty('badge');
    expect(counts).toMatchObject({ sent: 1, failed: 0 });
  });
});

describe('an alert comes in the language the app shows on that phone (2026-12-23)', () => {
  const words = async (languages?: Record<string, string | null>) => {
    const { service } = fakeService({ claimed: [{ id: 'n1', profile_id: 'a' }], tokens: { a: ['phone', 'tablet'] }, ...(languages ? { languages } : {}) });
    const said: Record<string, string> = {};
    await deliverPushes(service, async (_url, init) => {
      const body = JSON.parse(String(init?.body));
      said[body.to] = body.body;
      return Response.json({ data: { status: 'ok', id: `ticket-${body.to}` } });
    });
    return said;
  };

  it('is each phone\'s own, for a person with two', async () => {
    expect(await words({ phone: 'am', tablet: 'ar' })).toEqual({ phone: PUSH_WORDS.am, tablet: PUSH_WORDS.ar });
  });

  it('is English for a phone that said none, and for one the server has no words for', async () => {
    expect(await words({ phone: null, tablet: 'xx' })).toEqual({ phone: PUSH_WORDS.en, tablet: PUSH_WORDS.en });
  });

  it('is English, and still goes, while the database keeps no language', async () => {
    expect(await words()).toEqual({ phone: PUSH_WORDS.en, tablet: PUSH_WORDS.en });
  });
});

describe('a push_delivery run that did not do all its work says why (diag.jobs)', () => {
  const none: PushCounts = {
    claimed: 0, sent: 0, noToken: 0, failed: 0, failHttp4xx: 0, failHttp5xx: 0, failTimeout: 0, failUnreachable: 0, failTicket: 0,
    unregistered: 0, receipts: 0, receiptErrors: 0, receiptsError: 0, errors: {}
  };

  it('names Expo\'s code when Expo took the alerts and the phones never got them, which said "ok" before (LAN-380)', () => {
    expect(pushFailureClass({ ...none, claimed: 2, sent: 2, receipts: 2, receiptErrors: 2, errors: { InvalidCredentials: 2 } })).toBe('receipt_error:InvalidCredentials');
    expect(pushFailureClass({ ...none, claimed: 1, failed: 1, failTicket: 1, errors: { MessageTooBig: 1 } })).toBe('ticket_error:MessageTooBig');
    expect(pushFailureClass({ ...none, receipts: 1, receiptErrors: 1 })).toBe('receipt_error:other');
    expect(expoErrorCode({ error: 'InvalidCredentials' })).toBe('InvalidCredentials');
    expect(expoErrorCode({ error: 'the key of team X is wrong' })).toBe('other');
    expect(expoErrorCode(undefined)).toBe('other');
    // Apple's reason beside Expo's general code: the receipt a simulator got on 2026-12-15 (LAN-380).
    expect(expoErrorCode({ apns: { reason: 'BadEnvironmentKeyInToken', statusCode: 403 }, error: 'ExpoError', errorCodeEnum: 0 })).toBe('BadEnvironmentKeyInToken');
    expect(expoErrorCode({ apns: { reason: 'BadDeviceToken' }, error: 'DeviceNotRegistered' })).toBe('DeviceNotRegistered');
    expect(expoErrorCode({ apns: { reason: 'not a word!' }, error: 'ExpoError' })).toBe('ExpoError');
    expect(pushRunCounts({ ...none, receiptErrors: 2, errors: { InvalidCredentials: 2 } })).toEqual({ ...pushRunCounts(none), receiptErrors: 2, expoInvalidCredentials: 2 });
    expect(pushRunCounts(none)).not.toHaveProperty('errors');
  });

  it('names the failure most sends ended in, or the receipts it could not read, and nothing for a clean pass', () => {
    expect(pushFailureClass({ ...none, claimed: 3, sent: 3 })).toBeNull();
    expect(pushFailureClass({ ...none, claimed: 4, sent: 1, failed: 3, failTimeout: 1, failHttp5xx: 2 })).toBe('http_5xx');
    expect(pushFailureClass({ ...none, claimed: 2, sent: 1, failed: 1, failUnreachable: 1 })).toBe('unreachable');
    expect(pushFailureClass({ ...none, claimed: 2, sent: 2, receiptsError: 1 })).toBe('receipts_unread');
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
      // A database without the app icon's number yet: alerts go without it.
      if (name === 'next_push_badge') return { data: null, error: { message: 'Could not find the function', code: 'PGRST202' } };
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
    const counts = await deliverPushes(store.service, at.fetcher);
    expect(store.recorded).toEqual([{ id: 'n1', error: null }, { id: 'n1', error: 'receipt_error' }]);
    // The pass keeps Expo's code, so the records say why the phone did not get it (LAN-380).
    expect(counts.errors).toEqual({ MessageRateExceeded: 1 });
    expect(pushFailureClass(counts)).toBe('receipt_error:MessageRateExceeded');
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

import { describe, expect, it } from 'vitest';
import { handlePoke } from '../worker/poke';

/** The route the database calls when an organization's log moved (decisions.md 101): only the shared secret wakes anything. */

const SECRET = 'the-shared-poke-secret';

function call(body: unknown, secret?: string): Request {
  return new Request('https://app.test/api/internal/poke', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(secret === undefined ? {} : { 'x-poke-secret': secret }) },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  });
}

function route(secret: string | undefined = SECRET) {
  const woken: string[] = [];
  return { woken, handle: (request: Request) => handlePoke(request, { secret, wake: (orgId) => woken.push(orgId) }) };
}

describe('the webhook poke route', () => {
  it('refuses a call with no secret, and wakes nothing', async () => {
    const r = route();
    expect((await r.handle(call({ orgId: 'org1' }))).status).toBe(401);
    expect(r.woken).toEqual([]);
  });

  it('refuses a call with a wrong secret, an empty one, or one that only starts like it', async () => {
    const r = route();
    for (const wrong of ['wrong', '', SECRET.slice(0, -1), `${SECRET}x`, SECRET.toUpperCase()]) {
      expect((await r.handle(call({ orgId: 'org1' }, wrong))).status).toBe(401);
    }
    expect(r.woken).toEqual([]);
  });

  it('refuses every call when the Worker has no secret set, even one that sends none', async () => {
    for (const secret of [undefined, '']) {
      const r = route(secret);
      expect((await r.handle(call({ orgId: 'org1' }))).status).toBe(401);
      expect((await r.handle(call({ orgId: 'org1' }, ''))).status).toBe(401);
      expect(r.woken).toEqual([]);
    }
  });

  it('wakes the organization named by a call with the right secret', async () => {
    const r = route();
    expect((await r.handle(call({ orgId: 'org1' }, SECRET))).status).toBe(202);
    expect(r.woken).toEqual(['org1']);
  });

  it('answers 400 to the right secret with no organization, and wakes nothing', async () => {
    const r = route();
    for (const body of [{}, { orgId: '' }, { orgId: 7 }, 'not json']) {
      expect((await r.handle(call(body, SECRET))).status).toBe(400);
    }
    expect(r.woken).toEqual([]);
  });
});

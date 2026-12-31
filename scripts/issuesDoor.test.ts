import { describe, expect, it } from 'vitest';
import { issueUrl, issuesDoor, IssuesError } from './issues-door.mjs';

/** The jobs' client of the issues door (scripts/issues-door.mjs, apps/web/worker/issuesDoor.ts). */
describe('the issues door client', () => {
  it('sends each op with the job\'s token and who it is by, and answers the result', async () => {
    const sent: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      sent.push({ url, init });
      return new Response(JSON.stringify({ result: { issue: 'LAN-580', number: 580 } }), { status: 200 });
    }) as unknown as typeof fetch;
    const door = issuesDoor({ token: 't', as: 'Claude (research)', fetchImpl });
    expect(await door.create({ title: 'X' })).toEqual({ issue: 'LAN-580', number: 580 });
    await door.update('LAN-5', { state: 'Live' });
    await door.link('LAN-5', 'https://github.com/x/y/pull/1');
    expect(sent.map((s) => JSON.parse(String(s.init.body)))).toEqual([
      { op: 'new', as: 'Claude (research)', issue: { title: 'X' } },
      { op: 'update', as: 'Claude (research)', issue: 'LAN-5', change: { state: 'Live' } },
      { op: 'link', as: 'Claude (research)', issue: 'LAN-5', url: 'https://github.com/x/y/pull/1' }
    ]);
    expect((sent[0]!.init.headers as Record<string, string>)['authorization']).toBe('Bearer t');
  });

  it('says the door\'s own words when it refuses', async () => {
    const fetchImpl = (async () => new Response(JSON.stringify({ error: 'no state Nowhere' }), { status: 400 })) as unknown as typeof fetch;
    const err = await issuesDoor({ token: 't', fetchImpl }).update('LAN-5', { state: 'Nowhere' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(IssuesError);
    expect((err as IssuesError).status).toBe(400);
    expect((err as Error).message).toBe('the issues door answered 400: no state Nowhere');
  });

  it('links an issue to its page on the ops dashboard', () => {
    expect(issueUrl('lan-295')).toBe('https://app.langquest.org/ops-dashboard#g/issues/LAN-295');
  });
});

import { describe, expect, it } from 'vitest';
import { SEEN_CAP, badgeShape, badgeTotal, readCount, seeAll, staleCount } from '../src/ui/badgeModel';
import { syncStanding } from '../src/sync/syncStanding';
import { tabsFor } from '../src/shell/session';
import { roleSession } from './sessions';

// LAN-221: an Inbox badge must not look certain when its count could not be refreshed.
describe('Inbox badge when a count cannot load', () => {
  const none = new Set<string>();
  it('adds the last counts and is stale when any read failed', () => {
    expect(badgeTotal(['u1', 'u2'], [{ ids: ['r1', 'r2', 'r3'], stale: false }, { ids: ['j1'], stale: false }], none)).toMatchObject({ total: 6, waiting: 6, stale: false });
    expect(badgeTotal(['u1', 'u2'], [{ ids: ['r1', 'r2', 'r3'], stale: false }, { ids: ['j1'], stale: true }], none)).toMatchObject({ total: 6, stale: true });
  });
  it('shows a number, a grey number, a grey dot, or nothing', () => {
    expect(badgeShape(0, false)).toEqual({ kind: 'none' });
    expect(badgeShape(4, false)).toEqual({ kind: 'count', n: 4, grey: false });
    expect(badgeShape(4, true)).toEqual({ kind: 'count', n: 4, grey: true });
    expect(badgeShape(0, true)).toEqual({ kind: 'dot' });
  });
  it('reaches the Inbox tab', () => {
    const viewer = roleSession('viewer');
    expect(tabsFor(viewer, { forYou: 0, unread: 0, unreadStale: true }).find((t) => t.id === 'inbox')?.badgeStale).toBe(true);
    expect(tabsFor(viewer, { forYou: 0, unread: 0 }).find((t) => t.id === 'inbox')?.badgeStale).toBe(false);
  });
});

// Read every minute, the count is state the whole app draws from: the same answer keeps the same object, so nothing redraws.
describe('a count read again', () => {
  const was = { ids: ['join:1', 'join:2'], stale: false };
  it('is the one there was when it brings nothing new, in whatever order the server lists it', () => {
    expect(readCount(was, ['join:1', 'join:2'])).toBe(was);
    expect(readCount(was, ['join:2', 'join:1'])).toBe(was);
  });
  it('is a new one when a request came, went or changed place with another, or the last read failed', () => {
    expect(readCount(was, ['join:1'])).toEqual({ ids: ['join:1'], stale: false });
    expect(readCount(was, ['join:1', 'join:3'])).toEqual({ ids: ['join:1', 'join:3'], stale: false });
    expect(readCount(was, ['join:1', 'join:2', 'join:3']).ids).toHaveLength(3);
    expect(readCount({ ...was, stale: true }, was.ids)).toEqual(was);
  });
  it('that fails keeps the ids, stale, and is the same one while it goes on failing', () => {
    const stale = staleCount(was);
    expect(stale).toEqual({ ids: was.ids, stale: true });
    expect(staleCount(stale)).toBe(stale);
  });
});

// Caleb 2026-12-03: the bell's number goes away once the Inbox is seen, as in most apps.
describe('the bell counts what is new since the Inbox was seen', () => {
  it('counts nothing that was showing when the Inbox was last seen, but still knows what waits', () => {
    const seen = new Set(seeAll(new Set(), ['u1', 'report:a:1', 'join:j1']));
    expect(badgeTotal(['u1'], [{ ids: ['report:a:1'], stale: false }, { ids: ['join:j1'], stale: false }], seen)).toMatchObject({ total: 0, waiting: 3 });
  });
  it('counts what arrived after', () => {
    const seen = new Set(['u1', 'report:a:1']);
    // A new update, and a new report on a thing already reported (its latest report moved).
    expect(badgeTotal(['u1', 'u2'], [{ ids: ['report:a:2'], stale: false }], seen).total).toBe(2);
  });
  it('adds only new ids, keeps the newest, and says when nothing is new', () => {
    expect(seeAll(new Set(['a']), ['a'])).toBeNull();
    expect(seeAll(new Set(['a']), ['a', 'b', 'b'])).toEqual(['a', 'b']);
    const full = new Set(Array.from({ length: SEEN_CAP }, (_, i) => `old${i}`));
    const next = seeAll(full, ['new'])!;
    expect(next).toHaveLength(SEEN_CAP);
    expect(next.at(-1)).toBe('new');
    expect(next).not.toContain('old0');
  });
});

// LAN-221: a sign-in that cannot be renewed while online is told apart from no connection.
describe('sync standing when the sign-in cannot renew', () => {
  const offline = { refused: null, tooOld: false, refusedEvents: 0, online: false, live: false } as unknown as Parameters<typeof syncStanding>[0];
  it('says sign-in only when the phone is offline and renewal is blocked', () => {
    expect(syncStanding(offline)).toBe('offline');
    expect(syncStanding(offline, true)).toBe('signIn');
    expect(syncStanding({ ...offline, online: true, live: true }, true)).toBe('live');
  });
});

import { describe, expect, it } from 'vitest';
import { keptValue } from '../src/shell/reopenKept';
import { pageToReopen, REOPEN_AFTER_STORE_UPDATE_MS, REOPEN_WITHIN_MS } from '../src/shell/reopenModel';

/** What the update line wrote before 2026-12-09 (no person, no build). */
const keepPage = (routes: { name: string; params?: Record<string, unknown> }[], savedAt: number) =>
  JSON.stringify({ v: 1, savedAt, routes: routes.map((r) => (r.params ? { screen: r.name, params: r.params } : { screen: r.name })) });

const KNOWN = new Set(['org_home', 'new_language', 'sign_in', 'my_work']);
const NEVER = ['sign_in'] as const;

describe('an update restart reopens the page that was open (docs/decisions/2026-12-03-an-update-keeps-the-page-and-new-language.md)', () => {
  it('gives back the same screens, oldest first, with their params', () => {
    const raw = keepPage([{ name: 'org_home' }, { name: 'new_language', params: { clusterId: 'C-1', key: 'not kept' } }], 1000);
    expect(pageToReopen(raw, 1000 + 2000, KNOWN, [...NEVER])).toEqual([
      { screen: 'org_home' },
      { screen: 'new_language', params: { clusterId: 'C-1', key: 'not kept' } }
    ]);
  });

  it('drops params that are not text', () => {
    const raw = keepPage([{ name: 'new_language', params: { clusterId: 'C-1', n: 3 } }], 0);
    expect(pageToReopen(raw, 1, KNOWN, [...NEVER])).toEqual([{ screen: 'new_language', params: { clusterId: 'C-1' } }]);
  });

  it('opens the home as before when the kept page is old, unreadable, unknown or a signed-out screen', () => {
    const raw = keepPage([{ name: 'org_home' }, { name: 'new_language' }], 0);
    expect(pageToReopen(raw, REOPEN_WITHIN_MS + 1, KNOWN, [...NEVER])).toBeNull();
    expect(pageToReopen(null, 0, KNOWN, [...NEVER])).toBeNull();
    expect(pageToReopen('{not json', 0, KNOWN, [...NEVER])).toBeNull();
    expect(pageToReopen(keepPage([{ name: 'gone_screen' }], 0), 1, KNOWN, [...NEVER])).toBeNull();
    expect(pageToReopen(keepPage([{ name: 'sign_in' }], 0), 1, KNOWN, [...NEVER])).toBeNull();
    expect(pageToReopen(JSON.stringify({ v: 2, savedAt: 0, routes: [{ screen: 'org_home' }] }), 1, KNOWN, [...NEVER])).toBeNull();
  });
});

describe('any restart reopens the page that was open, a store update too (decision amended 2026-12-09)', () => {
  const HOUR = 60 * 60 * 1000;
  const here = { actor: 'P-1', build: '1.4.0 (61)' };
  const kept = (savedAt: number, owner: { actor?: string; build?: string | null }) =>
    keptValue([{ name: 'org_home' }, { name: 'new_language', params: { clusterId: 'C-1', n: 3 } }], savedAt, owner);

  it('keeps each screen and its text params, with who had it open and the store build', () => {
    expect(JSON.parse(kept(5, { actor: 'P-1', build: '1.3.0 (60)' })!)).toEqual({
      v: 1, savedAt: 5, actor: 'P-1', build: '1.3.0 (60)',
      routes: [{ screen: 'org_home' }, { screen: 'new_language', params: { clusterId: 'C-1' } }]
    });
    expect(keptValue([], 5, {})).toBeNull();
  });

  it('leaves out what a page was opened to do once, so a restart does not do it again', () => {
    const raw = keptValue([{ name: 'org_home', params: { unitId: 'U-1', askSomeone: 'peer', checkNow: 'peer', reported: 'R-1', publish: '1' } }], 0, here);
    expect(pageToReopen(raw, 1, KNOWN, [...NEVER], here)).toEqual([{ screen: 'org_home', params: { unitId: 'U-1' } }]);
  });

  it('reopens the page after a crash or the phone turned off, within an hour of the last use', () => {
    const raw = kept(0, here);
    expect(pageToReopen(raw, HOUR - 1, KNOWN, [...NEVER], here)).toEqual([{ screen: 'org_home' }, { screen: 'new_language', params: { clusterId: 'C-1' } }]);
    expect(pageToReopen(raw, HOUR + 1, KNOWN, [...NEVER], here)).toBeNull();
    expect(REOPEN_WITHIN_MS).toBe(HOUR);
  });

  it('after a store update (another build), reopens the page within a day', () => {
    const raw = kept(0, { actor: 'P-1', build: '1.3.0 (60)' });
    expect(pageToReopen(raw, 20 * HOUR, KNOWN, [...NEVER], here)).toEqual([{ screen: 'org_home' }, { screen: 'new_language', params: { clusterId: 'C-1' } }]);
    expect(pageToReopen(raw, REOPEN_AFTER_STORE_UPDATE_MS + 1, KNOWN, [...NEVER], here)).toBeNull();
  });

  it("never reopens another person's page", () => {
    expect(pageToReopen(kept(0, { actor: 'P-2', build: here.build }), 1, KNOWN, [...NEVER], here)).toBeNull();
  });

  it('still reopens a page the update line kept with no person or build (web, or an older version)', () => {
    expect(pageToReopen(keepPage([{ name: 'my_work' }], 0), 1, KNOWN, [...NEVER], here)).toEqual([{ screen: 'my_work' }]);
    expect(pageToReopen(keepPage([{ name: 'my_work' }], 0), 1, KNOWN, [...NEVER], { actor: 'P-1', build: null })).toEqual([{ screen: 'my_work' }]);
  });
});

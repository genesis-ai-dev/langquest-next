import { describe, expect, it } from 'vitest';
import { pageToReopen, REOPEN_WITHIN_MS } from '../src/shell/reopenModel';

/** What keepPageForRestart (shell/reopen.ts) writes. */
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

import type { SourceList } from '@langquest-next/own-content';
import { firstChoice, listKey, sameSite, shownSources, stateOf, type ContentSource } from '../src/ownContent/sourceModel';

const NOW = Date.parse('2026-12-28T12:00:00Z');
const list = (name: string, over: Partial<SourceList> = {}): SourceList => ({ kind: 'records', url: `https://hope.example/api/${name}`, name, count: 3, ...over });
const source = (over: Partial<ContentSource> = {}): ContentSource => ({
  id: 's', address: 'https://hope.example/api', lists: [], daily: false, rulesId: null, hasKey: false, linkUntil: null, newAt: null, createdAt: '2026-12-01T00:00:00Z', ...over
});

describe('what is ticked at an address', () => {
  it('what was chosen last time, though it holds more now', () => {
    const found = [list('guides', { count: 9 }), list('words')];
    expect([...firstChoice(found, [list('guides')])]).toEqual([listKey(found[0]!)]);
  });

  it('nothing on a first look at many lists, and the list when it is the only one', () => {
    expect(firstChoice([list('guides'), list('words')], []).size).toBe(0);
    expect(firstChoice([list('guides')], []).size).toBe(1);
  });

  it('two parts of one site are two lists', () => {
    expect(listKey(list('a', { kind: 'pages', url: 'https://hope.example/sitemap.xml', under: '/studies/' })))
      .not.toBe(listKey(list('a', { kind: 'pages', url: 'https://hope.example/sitemap.xml', under: '/news/' })));
  });
});

describe('what a kept address says', () => {
  it('new content first, then the key, then the wait for it', () => {
    expect(stateOf(source({ lists: [list('guides')], newAt: '2026-12-28T00:00:00Z' }), NOW)).toBe('new');
    expect(stateOf(source({ lists: [list('guides')], hasKey: true }), NOW)).toBe('plain');
    expect(stateOf(source({ hasKey: true, linkUntil: '2027-01-01T00:00:00Z' }), NOW)).toBe('key');
    expect(stateOf(source({ linkUntil: '2027-01-01T00:00:00Z' }), NOW)).toBe('waiting');
    expect(stateOf(source({ linkUntil: '2026-12-20T00:00:00Z' }), NOW)).toBe('plain');
  });

  it('one that was only tried has no row', () => {
    expect(shownSources([source({ id: 'tried' }), source({ id: 'used', lists: [list('guides')] }), source({ id: 'keyed', hasKey: true })], NOW).map((s) => s.id)).toEqual(['used', 'keyed']);
  });
});

it('a site is its origin', () => {
  expect(sameSite('https://hope.example/api', 'https://hope.example/v2')).toBe(true);
  expect(sameSite('https://hope.example/api', 'https://api.hope.example/')).toBe(false);
  expect(sameSite('https://hope.example/api', 'hope')).toBe(false);
});

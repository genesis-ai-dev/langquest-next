import { describe, expect, it } from 'vitest';
import { cleanKnown, firstKnown, knownCode, knownOrApp, knownFirst, toggleKnown, KNOWN_LIMIT } from '../src/reference/knownModel';

describe('Languages I know', () => {
  it('keeps codes once, lower case, in order', () => {
    expect(cleanKnown(['FRA', 'eng', 'fra', 'swh', 'swa', ''])).toEqual(['fra', 'eng', 'swh']);
    expect(knownCode('stan1293')).toBe('stan1293');
    expect(knownCode('fr a')).toBeNull();
    expect(cleanKnown(Array.from({ length: 30 }, (_, i) => `l${String(i).padStart(2, '0')}`))).toHaveLength(KNOWN_LIMIT);
  });

  it('falls back to the app language when none is chosen', () => {
    expect(knownOrApp([], 'spa')).toEqual(['spa']);
    expect(knownOrApp(null, 'eng')).toEqual(['eng']);
    expect(knownOrApp(['fra', 'hau'], 'eng')).toEqual(['fra', 'hau']);
  });

  it('adds and takes away a language', () => {
    expect(toggleKnown(['eng'], 'fra')).toEqual(['eng', 'fra']);
    expect(toggleKnown(['eng', 'swh'], 'swa')).toEqual(['eng']);
  });
});

describe('the person’s languages first', () => {
  const helps = [
    { name: 'Notes (English)', language: 'eng' },
    { name: 'Notes (French)', language: 'fra' },
    { name: 'Our own questions', language: null },
    { name: 'Guide (Swahili)', language: 'swh' }
  ];
  const lang = (h: { language: string | null }) => h.language;

  it('puts the person’s languages first and keeps the others under them', () => {
    const { mine, other } = knownFirst(helps, lang, ['fra']);
    expect(mine.map((h) => h.name)).toEqual(['Notes (French)', 'Our own questions']);
    expect(other.map((h) => h.name)).toEqual(['Notes (English)', 'Guide (Swahili)']);
  });

  it('shows two reviewers of the same step different lists from the same helps', () => {
    expect(knownFirst(helps, lang, ['eng']).mine.map((h) => h.language)).toEqual(['eng', null]);
    expect(knownFirst(helps, lang, ['swa']).mine.map((h) => h.language)).toEqual([null, 'swh']);
  });

  it('shows everything as before when nothing is in the person’s languages', () => {
    const { mine, other } = knownFirst(helps, lang, ['hau']);
    expect(mine).toHaveLength(4);
    expect(other).toEqual([]);
  });

  it('opens the translator’s Bible only when the reviewer knows it', () => {
    const bibles = [{ itemId: 'esv', language: 'eng' }, { itemId: 'lsg', language: 'fra' }, { itemId: 'snt', language: 'swh' }];
    expect(firstKnown(bibles, 'esv', ['eng', 'fra'])?.itemId).toBe('esv');
    expect(firstKnown(bibles, 'esv', ['fra'])?.itemId).toBe('lsg');
    expect(firstKnown(bibles, 'esv', ['hau'])?.itemId).toBe('esv');
    expect(firstKnown(bibles, null, ['hau'])?.itemId).toBe('esv');
    expect(firstKnown(bibles, null, ['swa'])?.itemId).toBe('snt');
  });
});

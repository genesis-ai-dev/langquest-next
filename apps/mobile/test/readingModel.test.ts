import { describe, expect, it } from 'vitest';
import { cleanReading, firstToRead, readingCode, readingOrApp, readsFirst, toggleReading, READING_LIMIT } from '../src/reference/readingModel';

describe('Languages I read', () => {
  it('keeps codes once, lower case, in order', () => {
    expect(cleanReading(['FRA', 'eng', 'fra', 'swh', 'swa', ''])).toEqual(['fra', 'eng', 'swh']);
    expect(readingCode('stan1293')).toBe('stan1293');
    expect(readingCode('fr a')).toBeNull();
    expect(cleanReading(Array.from({ length: 30 }, (_, i) => `l${String(i).padStart(2, '0')}`))).toHaveLength(READING_LIMIT);
  });

  it('falls back to the app language when none is chosen', () => {
    expect(readingOrApp([], 'spa')).toEqual(['spa']);
    expect(readingOrApp(null, 'eng')).toEqual(['eng']);
    expect(readingOrApp(['fra', 'hau'], 'eng')).toEqual(['fra', 'hau']);
  });

  it('adds and takes away a language', () => {
    expect(toggleReading(['eng'], 'fra')).toEqual(['eng', 'fra']);
    expect(toggleReading(['eng', 'swh'], 'swa')).toEqual(['eng']);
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
    const { mine, other } = readsFirst(helps, lang, ['fra']);
    expect(mine.map((h) => h.name)).toEqual(['Notes (French)', 'Our own questions']);
    expect(other.map((h) => h.name)).toEqual(['Notes (English)', 'Guide (Swahili)']);
  });

  it('shows two reviewers of the same step different lists from the same helps', () => {
    expect(readsFirst(helps, lang, ['eng']).mine.map((h) => h.language)).toEqual(['eng', null]);
    expect(readsFirst(helps, lang, ['swa']).mine.map((h) => h.language)).toEqual([null, 'swh']);
  });

  it('shows everything as before when nothing is in the person’s languages', () => {
    const { mine, other } = readsFirst(helps, lang, ['hau']);
    expect(mine).toHaveLength(4);
    expect(other).toEqual([]);
  });

  it('opens the translator’s Bible only when the reviewer reads it', () => {
    const bibles = [{ itemId: 'esv', language: 'eng' }, { itemId: 'lsg', language: 'fra' }, { itemId: 'snt', language: 'swh' }];
    expect(firstToRead(bibles, 'esv', ['eng', 'fra'])?.itemId).toBe('esv');
    expect(firstToRead(bibles, 'esv', ['fra'])?.itemId).toBe('lsg');
    expect(firstToRead(bibles, 'esv', ['hau'])?.itemId).toBe('esv');
    expect(firstToRead(bibles, null, ['hau'])?.itemId).toBe('esv');
    expect(firstToRead(bibles, null, ['swa'])?.itemId).toBe('snt');
  });
});

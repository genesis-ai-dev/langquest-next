// The order of an Arabic line that holds Latin names (src/i18n/index.ts, LAN-599).
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addCatalog, factParts, hasRtl, lineStart, showLanguage, t } from '../src/i18n';
import { formatNumber, formatPercent } from '../src/i18n/format';

const alone = (text: string) => (factParts(text) || []).filter(([, own]) => own).map(([part]) => part);

describe('a line of facts in Arabic', () => {
  it('keeps a Latin name to itself, so the count after it stays whole', () => {
    // Why: "1 من 2" after "FIA" or a Bible's name was read as part of the name and came apart.
    expect(alone('أدلة دراسة FIA · 1 من 2')).toEqual(['أدلة دراسة FIA']);
    expect(alone('World English Bible · 1 من 1')).toEqual(['World English Bible']);
    expect(alone('Standard Bible Flow · 6 من 613 مُسجَّلة · 1 مكتملة')).toEqual(['Standard Bible Flow']);
  });

  it('keeps nothing to itself in a line that is all Arabic', () => {
    expect(alone('0 من 3 · 8 أعضاء')).toEqual([]);
  });

  it('changes no words', () => {
    const line = 'World English Bible · الإنجليزية · 1 من 1';
    expect((factParts(line) || []).map(([part]) => part).join('')).toBe(line);
  });

  it('leaves a line of one part, or with nothing written from the right, as it is', () => {
    expect(factParts('World English Bible · 1 of 1')).toBe(false);
    expect(factParts('In the beginning, God created the heavens.')).toBe(false);
    expect(factParts('أدلة دراسة FIA')).toBe(false);
  });

  it('starts an Arabic hint at the right, and no other', () => {
    expect(hasRtl('ابحث بالاسم')).toBe(true);
    expect(hasRtl('123 456')).toBe(false);
    expect(hasRtl('Find by name')).toBe(false);
  });
});

describe('an Arabic line that only starts with a name', () => {
  it('runs from the right as one part', () => {
    // Why: a browser ran "Kitara has gone quiet" from the left, its name after its words (LAN-673).
    for (const line of ['Kitara تسجّل من جديد', 'Bravo تستخدم', 'Lumari: سُجّل 25% من الأناجيل']) expect(factParts(line), line).toEqual([[line, false]]);
  });

  it('is not a text in another language with an Arabic or Hebrew word in it', () => {
    for (const text of ['The word here is חסד in Hebrew.', 'Jesus said to her, “Talitha”', 'Say سلام when you come in,', '613', '']) expect(factParts(text), text).toBe(false);
  });
});

describe('a percent in an Arabic line', () => {
  beforeAll(() => {
    addCatalog('ar', JSON.parse(readFileSync(new URL('../src/i18n/ar.json', import.meta.url), 'utf8')) as object);
    showLanguage('ar');
  });
  afterAll(() => showLanguage('en'));
  /** The first character that gives a line its direction, as a browser looks for it. */
  const firstStrong = (line: string) => /[\u200e\u200f\p{L}]/u.exec(line)?.[0] ?? '';

  it('does not turn the line round', () => {
    // Why: Arabic percents hold left-to-right marks, which a browser took for the line's first letter (LAN-673).
    const line = t('reports.field.advancedFromTo', { before: formatPercent(0), after: formatPercent(2.1), scope: t('reports.scope.gospels') });
    expect(firstStrong(line)).toBe('\u200f');
    // Between two percents stands a right-to-left mark on each side, so they do not join into one run.
    expect(line).toMatch(/%\u200e\u200f ← \u200f2\.1\u200e%/);
    expect(firstStrong(formatNumber(-3))).toBe('\u200f');
    expect(formatNumber(613)).toBe('613');
  });

  it('adds nothing in a language written from the left', () => {
    expect(lineStart()).toBe('\u200f');
    showLanguage('en');
    expect([lineStart(), formatPercent(2.1), formatNumber(-3)]).toEqual(['', '2.1%', '-3']);
    showLanguage('ar');
  });
});

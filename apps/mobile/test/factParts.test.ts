// The order of an Arabic line that holds Latin names (src/i18n/index.ts, LAN-599).
import { describe, expect, it } from 'vitest';
import { factParts, hasRtl } from '../src/i18n';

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

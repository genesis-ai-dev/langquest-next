import { ownDigits, UI_LANGUAGES, zeroDigit } from '../src';

/** The digits each app language writes (src/uiDigits.ts, LAN-771). */
describe('a language’s own digits', () => {
  // Named, since an engine's default for a language can change (Apple's did for Bengali).
  const SYSTEM: Record<string, string> = { bn: 'beng', my: 'mymr', ne: 'deva' };

  it('are CLDR’s for every app language, and 0 to 9 for the rest', () => {
    for (const { locale } of UI_LANGUAGES) {
      const written = new Intl.NumberFormat(`${locale}-u-nu-${SYSTEM[locale] ?? 'latn'}`, { useGrouping: false }).format(1_234_567_890);
      expect(ownDigits('1234567890', locale), locale).toBe(written);
      expect(zeroDigit(locale), locale).toBe(SYSTEM[locale] ? written.charCodeAt(9) : null);
    }
  });

  it('replace only 0 to 9, and leave digits that are already the language’s', () => {
    expect(ownDigits('27 ডিসে, 2026 · ৬/97', 'bn')).toBe('২৭ ডিসে, ২০২৬ · ৬/৯৭');
  });
});

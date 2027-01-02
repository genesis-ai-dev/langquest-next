// The digits a language writes numbers with, where they are not 0 to 9. An
// engine's own number data cannot be trusted for these: Apple's newer systems
// write Bengali with 0 to 9, and Hermes there ignores `numberingSystem`; Chrome
// and the Worker's engine have no Burmese or Nepali at all (LAN-771). So every
// number and date for a person goes through `ownDigits` after Intl. Arabic is
// not here: CLDR writes it with 0 to 9.

/** The code of each language's digit zero; its other nine follow it. */
const ZERO: Readonly<Record<string, number>> = { bn: 0x09e6, my: 0x1040, ne: 0x0966 };

/** The code of the language's own digit zero, or null for a language that writes 0 to 9 (for a page's script, which cannot import `ownDigits`). */
export const zeroDigit = (locale: string): number | null => ZERO[locale] ?? null;

/** A number or date that Intl wrote, in the language's own digits: "৬/৯৭" for "6/97" in Bengali. Digits already its own stay. */
export function ownDigits(written: string, locale: string): string {
  const zero = zeroDigit(locale);
  return zero === null ? written : written.replace(/[0-9]/g, (d) => String.fromCharCode(zero + Number(d)));
}

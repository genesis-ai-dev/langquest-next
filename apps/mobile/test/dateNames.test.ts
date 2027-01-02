// Dates and numbers in an app language that the engine writes wrong: a browser with no date words for it
// (core's uiDates.ts, LAN-669), and one that writes it with 0 to 9 (core's uiDigits.ts, LAN-771).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UiLanguage } from '../src/i18n';
import type * as Words from '../src/i18n';
import type * as Dates from '../src/i18n/format';
import type * as ReportDates from '../src/reports/format';

const MISSING = ['ha', 'my', 'ne'] as const;

const NodeFormat = Intl.DateTimeFormat;
/** Chrome's Intl.DateTimeFormat: no Hausa, Burmese or Nepali, so it formats those in its own language. */
class ChromeFormat extends NodeFormat {
  constructor(locale?: string | string[], options?: Intl.DateTimeFormatOptions) {
    super(MISSING.some((l) => l === locale) ? 'en-US' : locale, options);
  }

  static override supportedLocalesOf(locales: string | string[]): string[] {
    return NodeFormat.supportedLocalesOf(locales).filter((l) => !MISSING.some((m) => m === l));
  }
}
/** Chrome's Intl.NumberFormat: the same three fall back to English. */
class ChromeNumbers extends Intl.NumberFormat {
  constructor(locale?: string | string[], options?: Intl.NumberFormatOptions) {
    super(MISSING.some((l) => l === locale) ? 'en-US' : locale, options);
  }
}
const CHROME = { DateTimeFormat: { value: ChromeFormat }, NumberFormat: { value: ChromeNumbers } };

/** An iPhone's Intl since about iOS 18.4: it has Bengali, and writes it with 0 to 9. */
const latin = (locale?: string | string[]) => (locale === 'bn' ? 'bn-u-nu-latn' : locale);
const APPLE = {
  DateTimeFormat: { value: class extends NodeFormat { constructor(locale?: string | string[], options?: Intl.DateTimeFormatOptions) { super(latin(locale), options); } } },
  NumberFormat: { value: class extends Intl.NumberFormat { constructor(locale?: string | string[], options?: Intl.NumberFormatOptions) { super(latin(locale), options); } } }
};
const engine = (parts: PropertyDescriptorMap) => vi.stubGlobal('Intl', Object.create(Intl, parts));

const days = Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2026, m, 3 + m * 2, m * 2, 7, 9)));

/** Every date the app and Reports write, for a day of each month. */
function written(app: typeof Dates, reports: typeof ReportDates): string[] {
  return days.flatMap((d) => {
    const iso = d.toISOString();
    return [
      app.formatDay(d), app.formatDayYear(d), app.formatShortDate(d), app.formatDayTime(d), app.formatTime(d), app.formatTime(d, { seconds: true }),
      app.formatMonthYear(iso), app.formatMonthShort(iso),
      reports.shortDate(iso), reports.dayYear(iso), reports.weekday(iso), reports.longDay(iso), reports.monthName(iso), reports.monthShort(iso),
      reports.utcTime(iso), reports.dateTime(iso)
    ];
  });
}

/** The numbers the app writes: its own formats, and the counts that i18next formats in the catalog's words. */
function numbers(app: typeof Dates, t: typeof Words.t): string[] {
  return [
    app.formatNumber(6), app.formatNumber(1234.5), app.formatNumber(7, { minimumIntegerDigits: 2 }), app.formatPercent(42.5), app.formatPercent(97),
    app.formatClock(74_500), app.formatBytes(3.4 * 1024 ** 2), app.formatYear('2026-10-01'), app.formatAgo(0, 5 * 60_000), app.formatAgo(0, 3 * 3_600_000),
    t('map.passages', { count: 97 }), t('map.titles.count', { done: 8, total: 1350 })
  ];
}

/** The same dates and numbers from modules of their own, so no formatter is kept from another engine. */
async function writtenIn(code: UiLanguage): Promise<string[]> {
  vi.resetModules();
  const i18n = await import('../src/i18n');
  i18n.addCatalog(code, JSON.parse(readFileSync(new URL(`../src/i18n/${code}.json`, import.meta.url), 'utf8')) as object);
  i18n.showLanguage(code);
  const app = await import('../src/i18n/format');
  return [...written(app, await import('../src/reports/format')), ...numbers(app, i18n.t)];
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('dates and numbers in a browser that has no words for the language', () => {
  for (const code of MISSING) {
    it(`are the ones Node's Intl writes in ${code}`, async () => {
      const node = await writtenIn(code);
      engine(CHROME);
      const chrome = await writtenIn(code);
      expect(chrome).toEqual(node);
      expect(chrome.join(' ')).not.toMatch(/Dec|Sun|[AP]M/);
      if (code !== 'ha') expect(chrome.filter((w) => /[0-9]/.test(w))).toEqual([]);
    });
  }

  it('stay the browser’s own in a language it has', async () => {
    const node = await writtenIn('fr');
    engine(CHROME);
    expect(await writtenIn('fr')).toEqual(node);
  });
});

describe('dates and numbers on an iPhone that writes Bengali with 0 to 9', () => {
  it('are in Bengali’s own digits, as Android and the web write them', async () => {
    const node = await writtenIn('bn');
    engine(APPLE);
    expect(new Intl.NumberFormat('bn').format(97)).toBe('97');
    const apple = await writtenIn('bn');
    expect(apple).toEqual(node);
    expect(apple.filter((w) => /[0-9]/.test(w))).toEqual([]);
    expect(apple).toContain('৯৭টি অংশ');
  });
});

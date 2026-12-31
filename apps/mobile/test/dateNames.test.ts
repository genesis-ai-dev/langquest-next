// Dates in an app language that the browser has no date words for (src/i18n/dateNames.ts, LAN-669).
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UiLanguage } from '../src/i18n';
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

/** The same dates from modules of their own, so no formatter is kept from another engine. */
async function writtenIn(code: UiLanguage): Promise<string[]> {
  vi.resetModules();
  const i18n = await import('../src/i18n');
  i18n.addCatalog(code, JSON.parse(readFileSync(new URL(`../src/i18n/${code}.json`, import.meta.url), 'utf8')) as object);
  i18n.showLanguage(code);
  return written(await import('../src/i18n/format'), await import('../src/reports/format'));
}

afterEach(() => { vi.unstubAllGlobals(); });

describe('dates in a browser that has no date words for the language', () => {
  for (const code of MISSING) {
    it(`are the ones Node's Intl writes in ${code}`, async () => {
      const node = await writtenIn(code);
      vi.stubGlobal('Intl', Object.create(Intl, { DateTimeFormat: { value: ChromeFormat } }));
      const chrome = await writtenIn(code);
      expect(chrome).toEqual(node);
      expect(chrome.join(' ')).not.toMatch(/Dec|Sun|[AP]M/);
    });
  }

  it('stay the browser’s own in a language it has', async () => {
    const node = await writtenIn('fr');
    vi.stubGlobal('Intl', Object.create(Intl, { DateTimeFormat: { value: ChromeFormat } }));
    expect(await writtenIn('fr')).toEqual(node);
  });
});

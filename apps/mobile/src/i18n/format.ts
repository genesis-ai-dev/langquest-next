// Dates, numbers and sizes in the language showing, through Intl (LAN-42).
// Hermes has Intl.NumberFormat and Intl.DateTimeFormat on both platforms; it
// lacks RelativeTimeFormat, ListFormat and DisplayNames, so "5 min ago" and
// lists are catalog strings and country names come from reports/countries.ts.
// Chrome has no dates in Hausa, Burmese or Nepali: dateNames.ts holds those.
import { dateFormatter, type DateFormatter } from './dateNames';
import { currentLocale, isRtl, t } from './index';

const numberFormats = new Map<string, Intl.NumberFormat>();
const dateFormats = new Map<string, DateFormatter>();

function numberFormat(options?: Intl.NumberFormatOptions): Intl.NumberFormat {
  const locale = currentLocale();
  const key = `${locale}|${JSON.stringify(options ?? {})}`;
  let f = numberFormats.get(key);
  if (!f) { f = new Intl.NumberFormat(locale, options); numberFormats.set(key, f); }
  return f;
}

/** The formatter of dates for the language showing, kept for the next date. */
export function dateFormat(options: Intl.DateTimeFormatOptions): DateFormatter {
  const locale = currentLocale();
  const key = `${locale}|${JSON.stringify(options)}`;
  let f = dateFormats.get(key);
  if (!f) { f = dateFormatter(locale, options); dateFormats.set(key, f); }
  return f;
}

/** 1234 → "1,234" (English), "1.234" (Portuguese), "١٬٢٣٤" (Arabic). */
export function formatNumber(n: number, options?: Intl.NumberFormatOptions): string {
  return numberFormat(options).format(n);
}

/** 42.5 (a percentage already) → "42.5%"; whole numbers keep no decimals. */
export function formatPercent(percent: number): string {
  return numberFormat({ style: 'percent', maximumFractionDigits: Number.isInteger(percent) ? 0 : 1 }).format(percent / 100);
}

/**
 * A number with its sign already before it ("+12", "+5%"), for a line in the language showing. In an Arabic line a
 * plain "+" was drawn on the right of its number (LAN-770): a left-to-right mark keeps it on the left, as Intl does
 * for "-3", and a right-to-left mark on each side keeps the line around it running from the right. Marks the number
 * already holds go, so that none comes between the sign and its number.
 */
export const signFirst = (number: string): string => (isRtl() ? `\u200f\u200e${number.replace(/[\u200e\u200f]/g, '')}\u200f` : number);

type DateLike = Date | number | string;
const asDate = (d: DateLike) => (d instanceof Date ? d : new Date(d));

/** "Oct 1" */
export function formatDay(d: DateLike, options: { utc?: boolean } = {}): string {
  return dateFormat({ month: 'short', day: 'numeric', ...(options.utc ? { timeZone: 'UTC' } : {}) }).format(asDate(d));
}

/** "Oct 1, 2025" */
export function formatDayYear(d: DateLike, options: { utc?: boolean } = {}): string {
  return dateFormat({ month: 'short', day: 'numeric', year: 'numeric', ...(options.utc ? { timeZone: 'UTC' } : {}) }).format(asDate(d));
}

/** "10/1/2025", the short date people write. */
export function formatShortDate(d: DateLike): string {
  return dateFormat({ year: 'numeric', month: 'numeric', day: 'numeric' }).format(asDate(d));
}

/** "Oct 1, 3:05 PM" */
export function formatDayTime(d: DateLike): string {
  return dateFormat({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(asDate(d));
}

/** "3:05 PM" */
export function formatTime(d: DateLike, options: { seconds?: boolean } = {}): string {
  return dateFormat({ hour: 'numeric', minute: '2-digit', ...(options.seconds ? { second: '2-digit' } : {}) }).format(asDate(d));
}

/** A month ("2025-10") as "October 2025". */
export function formatMonthYear(month: string): string {
  return dateFormat({ month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${month.slice(0, 7)}-15T12:00:00Z`));
}

/** A month ("2025-10") as "Oct". */
export function formatMonthShort(month: string): string {
  return dateFormat({ month: 'short', timeZone: 'UTC' }).format(new Date(`${month.slice(0, 7)}-15T12:00:00Z`));
}

/**
 * The year of a day ("2025-10-01") as the dates beside it say it: "2025", "2568" in Thai (its own calendar),
 * "২০২৫" in Bengali. The number alone: Intl adds an era in Thai and 年 in Chinese, which the catalogs' words hold.
 */
export function formatYear(day: string): string {
  const said = dateFormat({ year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day.slice(0, 10)}T12:00:00Z`));
  return /\p{Nd}+/u.exec(said)?.[0] ?? said;
}

/** How long ago, as people say it: "Just now", "5 min ago", "3 h ago", then the day. */
export function formatAgo(ms: number, now = Date.now()): string {
  const ago = now - ms;
  if (ago < 60_000) return t('time.justNow');
  if (ago < 3_600_000) return t('time.minutesAgo', { count: Math.floor(ago / 60_000) });
  if (ago < 86_400_000) return t('time.hoursAgo', { count: Math.floor(ago / 3_600_000) });
  return new Date(ms).getFullYear() === new Date(now).getFullYear() ? formatDay(ms) : formatDayYear(ms);
}

/** A length of audio: 74 500 ms → "1:14". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return t('time.clock', { minutes: formatNumber(minutes), seconds: formatNumber(seconds, { minimumIntegerDigits: 2 }) });
}

/** A time the record holds ("0:14", core `clockMs`) as the language showing writes it ("০:১৪"); anything else as stored. */
export function formatStoredClock(at: string): string {
  const m = /^(\d+):(\d{2})$/.exec(at);
  return m ? formatClock((Number(m[1]) * 60 + Number(m[2])) * 1000) : at;
}

/** Bytes as "512 KB", "3.4 MB", "1.2 GB" (Hermes has no unit style, so the units are catalog strings). */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return t('units.gigabytes', { value: formatNumber(bytes / 1024 ** 3, { maximumFractionDigits: 1 }) });
  if (bytes >= 1024 ** 2) return t('units.megabytes', { value: formatNumber(bytes / 1024 ** 2, { maximumFractionDigits: 1 }) });
  return t('units.kilobytes', { value: formatNumber(bytes / 1024, { maximumFractionDigits: 0 }) });
}

/**
 * A name inside a sentence ("after the peer check"): its first letter lower case, so a language's name
 * later in it stays as it is ("after the review Swahili to English back translation"). A name with
 * every word capitalised ("Final Approval") is lowered whole. Scripts without case are unchanged.
 */
export function nameInSentence(name: string): string {
  const review = reviewInSentence(name);
  if (review) return review;
  const locale = currentLocale();
  const words = name.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => !/^\p{Ll}/u.test(w))) return name.toLocaleLowerCase(locale);
  return name.charAt(0).toLocaleLowerCase(locale) + name.slice(1);
}

/**
 * A check named for the work by the app ("Review Swahili to English back translation", checks/stepNames.ts) as a
 * sentence says it: "after the review of the Swahili to English back translation". Read by matching the name
 * against the language's own pattern for it, so a name someone typed differently is left to nameInSentence.
 */
function reviewInSentence(name: string): string | undefined {
  const pattern = t('passage.path.checkIt', { what: '\u0000what\u0000', from: '\u0000from\u0000', into: '\u0000into\u0000' });
  const keys: string[] = [];
  const source = pattern.split(/\u0000(what|from|into)\u0000/).map((part, i) => {
    if (i % 2 === 0) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    keys.push(part);
    return '(.+?)';
  }).join('');
  if (keys.length !== 3) return undefined;
  const m = new RegExp(`^${source}$`, 'u').exec(name);
  if (!m) return undefined;
  const values = Object.fromEntries(keys.map((k, i) => [k, m[i + 1]!])) as { what: string; from: string; into: string };
  return t('passage.path.checkItInSentence', values);
}

/**
 * "Amharic and English", "Amharic, English and Oromo", in the language
 * showing (Hermes has no Intl.ListFormat). Repeats are said once unless
 * `unique` is false (a step may hold one kind twice).
 */
export function joinAnd(names: readonly string[], unique = true): string {
  const list = unique ? [...new Set(names.filter(Boolean))] : names.filter(Boolean);
  if (list.length <= 1) return list.join('');
  return t('admin.list.and', { before: list.slice(0, -1).join(t('admin.list.separator')), last: list.at(-1)! });
}

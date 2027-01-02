// Dates in an app language, for the app, the Worker's pages and the emails.
// Chrome and the Worker's engine leave Hausa, Burmese and Nepali out of their
// Intl data, and Intl.DateTimeFormat then falls back to its own language
// without a word: a Hausa report said "Dec 27" (LAN-669). The names and the
// order below are CLDR's.
// An engine that has the language (a phone, Node) formats the date itself;
// apps/mobile/test/dateNames.test.ts holds this table to Node's own Intl.
import { ownDigits } from './uiDigits';

export interface DateFormatter { format: (d: Date) => string }

interface DateWords {
  /** January first. */
  months: { long: readonly string[]; short: readonly string[] };
  /** Sunday first. */
  weekdays: { long: readonly string[]; short: readonly string[] };
  /** Each order by the parts it holds. */
  orders: Record<string, string>;
  /** Between a day and its time. */
  beforeTime: string;
}

const MY_WEEKDAYS = ['တနင်္ဂနွေ', 'တနင်္လာ', 'အင်္ဂါ', 'ဗုဒ္ဓဟူး', 'ကြာသပတေး', 'သောကြာ', 'စနေ'];
const NE_MONTHS = ['जनवरी', 'फेब्रुअरी', 'मार्च', 'अप्रिल', 'मे', 'जुन', 'जुलाई', 'अगस्ट', 'सेप्टेम्बर', 'अक्टोबर', 'नोभेम्बर', 'डिसेम्बर'];

const WORDS: Record<string, DateWords> = {
  ha: {
    months: {
      long: ['Janairu', 'Faburairu', 'Maris', 'Afirilu', 'Mayu', 'Yuni', 'Yuli', 'Agusta', 'Satumba', 'Oktoba', 'Nuwamba', 'Disamba'],
      short: ['Jan', 'Fab', 'Mar', 'Afi', 'May', 'Yun', 'Yul', 'Agu', 'Sat', 'Okt', 'Nuw', 'Dis']
    },
    weekdays: {
      long: ['Lahadi', 'Litinin', 'Talata', 'Laraba', 'Alhamis', 'Jummaʼa', 'Asabar'],
      short: ['Lah', 'Lit', 'Tal', 'Lar', 'Alh', 'Jum', 'Asa']
    },
    orders: { numeric: '{year}-{month2}-{day2}', day: '{month} {day}', dayYear: '{day} {month}, {year}', monthYear: '{month} {year}', weekdayDay: '{weekday}, {month} {day}', full: '{weekday} {day} {month}, {year}' },
    beforeTime: ', '
  },
  my: {
    months: {
      long: ['ဇန်နဝါရီ', 'ဖေဖော်ဝါရီ', 'မတ်', 'ဧပြီ', 'မေ', 'ဇွန်', 'ဇူလိုင်', 'ဩဂုတ်', 'စက်တင်ဘာ', 'အောက်တိုဘာ', 'နိုဝင်ဘာ', 'ဒီဇင်ဘာ'],
      short: ['ဇန်', 'ဖေ', 'မတ်', 'ဧ', 'မေ', 'ဇွန်', 'ဇူ', 'ဩ', 'စက်', 'အောက်', 'နို', 'ဒီ']
    },
    weekdays: { long: MY_WEEKDAYS, short: MY_WEEKDAYS },
    orders: { numeric: '{day}/{month}/{year}', day: '{month} {day}', dayYear: '{year} {month} {day}', monthYear: '{year} {month}', weekdayDay: '{month} {day} {weekday}', full: '{year} {month} {day} {weekday}' },
    beforeTime: ' '
  },
  ne: {
    months: { long: NE_MONTHS, short: NE_MONTHS },
    weekdays: {
      long: ['आइतबार', 'सोमबार', 'मङ्गलबार', 'बुधबार', 'बिहिबार', 'शुक्रबार', 'शनिबार'],
      short: ['आइत', 'सोम', 'मङ्गल', 'बुध', 'बिहि', 'शुक्र', 'शनि']
    },
    orders: { numeric: '{year}-{month2}-{day2}', day: '{month} {day}', dayYear: '{year} {month} {day}', monthYear: '{year} {month}', weekdayDay: '{month} {day}, {weekday}', full: '{year} {month} {day}, {weekday}' },
    beforeTime: ', '
  }
};

/** The order these options ask for: '' for a time alone, undefined for parts the table has no order for. */
function orderOf(o: Intl.DateTimeFormatOptions, orders: DateWords['orders']): string | undefined {
  const parts = [o.weekday && 'weekday', o.month === 'numeric' ? 'number' : o.month && 'month', o.day && 'day', o.year && 'year'].filter(Boolean).join(' ');
  switch (parts) {
    case '': return '';
    case 'weekday': return '{weekday}';
    case 'month': return '{month}';
    case 'number day year': return orders.numeric;
    case 'month day': return orders.day;
    case 'month day year': return orders.dayYear;
    case 'month year': return orders.monthYear;
    case 'weekday month day': return orders.weekdayDay;
    case 'weekday month day year': return orders.full;
    default: return undefined;
  }
}

/** The parts of Intl's two long date styles, which the emails use. */
const STYLES: Partial<Record<string, Intl.DateTimeFormatOptions>> = {
  full: { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' },
  long: { month: 'long', day: 'numeric', year: 'numeric' }
};

/** A formatter from the table, or null when it has no words for the language or no order for the parts. */
function fromTable(locale: string, asked: Intl.DateTimeFormatOptions): DateFormatter | null {
  const style = asked.dateStyle && STYLES[asked.dateStyle];
  if ((asked.dateStyle && !style) || asked.timeStyle) return null;
  const o = { ...asked, ...style };
  const words = WORDS[locale];
  const order = words && orderOf(o, words.orders);
  if (!words || order === undefined) return null;
  const plain = new Intl.NumberFormat(locale, { useGrouping: false });
  const padded = new Intl.NumberFormat(locale, { useGrouping: false, minimumIntegerDigits: 2 });
  const utc = o.timeZone === 'UTC';
  return {
    format: (d) => {
      const month = utc ? d.getUTCMonth() : d.getMonth();
      const day = utc ? d.getUTCDate() : d.getDate();
      const values: Record<string, string> = {
        weekday: words.weekdays[o.weekday === 'long' ? 'long' : 'short'][utc ? d.getUTCDay() : d.getDay()]!,
        month: o.month === 'numeric' ? plain.format(month + 1) : words.months[o.month === 'long' ? 'long' : 'short'][month]!,
        month2: padded.format(month + 1),
        day: plain.format(day),
        day2: padded.format(day),
        year: plain.format(utc ? d.getUTCFullYear() : d.getFullYear())
      };
      const date = order.replace(/\{(\w+)\}/g, (_, part: string) => values[part]!);
      if (!o.hour) return date;
      const time = [(o.hour === '2-digit' ? padded : plain).format(utc ? d.getUTCHours() : d.getHours()), padded.format(utc ? d.getUTCMinutes() : d.getMinutes())];
      if (o.second) time.push(padded.format(utc ? d.getUTCSeconds() : d.getSeconds()));
      return (date ? date + words.beforeTime : '') + time.join(':');
    }
  };
}

/** Intl's formatter for a language, or one from the table above when the engine has no date words for it; in the language's own digits. */
export function dateFormatter(locale: string, options: Intl.DateTimeFormatOptions): DateFormatter {
  const known = Intl.DateTimeFormat.supportedLocalesOf([locale]).length > 0;
  const dates = (known ? null : fromTable(locale, options)) ?? new Intl.DateTimeFormat(locale, options);
  return { format: (d) => ownDigits(dates.format(d), locale) };
}

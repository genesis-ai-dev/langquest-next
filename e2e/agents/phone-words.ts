// The words between an agent and its phone (phone-server.ts): what it may ask for, and what the phone answers. Pure.
import type { Seen, Way } from './phone-eyes';

/**
 * How much a person reads: everything, words of at most two, or no words. Most people know numbers, so those stay inside
 * a longer line too, and who reads a little knows a passage by its book and numbers.
 */
export type Reads = 'all' | 'little' | 'none';

export type Command =
  | { do: 'look' } | { do: 'back' } | { do: 'enter' } | { do: 'open' }
  | { do: 'tap'; at: number | string }
  | { do: 'type'; at: number | null; text: string }
  | { do: 'paste'; at: number }
  | { do: 'scroll'; way: Way; at: number | null }
  | { do: 'drag'; at: number; to: number | { along: number } }
  | { do: 'wait'; seconds: number }
  | { do: 'hold'; at: number; seconds: number }
  | { do: 'end'; how: 'done' | 'stuck'; why: string };

export const USAGE = [
  'look                      what the screen shows now',
  'tap <number or "words">   tap one thing on the screen',
  'type <number> "text"      write in a field, in place of what it holds (with no number: in the field with the cursor)',
  'paste <number>            put what the phone copied last in a field',
  'enter                     the big key of the keyboard: Go, Search or Done',
  'scroll up|down [number]   move the page, or the list that holds that number (left and right too)',
  'back                      the phone\'s Back button',
  'wait <seconds>            wait, at most 30 seconds',
  'hold <number> <seconds>   press on one thing and keep the finger there, at most 30 seconds',
  'drag <number> <number>    drag one thing to the place of another',
  'drag <number> <n>%        put a slider at n percent of its length',
  'open                      open the link in the last message that came to this phone',
  'end done|stuck "why"      stop: you did it, or you cannot go on, and why in one sentence'
].join('\n');

const whole = (s: string | undefined): number | null => (s !== undefined && /^\d{1,3}$/.test(s) ? Number(s) : null);
const seconds = (s: string | undefined): number | null => (s !== undefined && /^\d+(\.\d+)?s?$/.test(s) ? Math.min(30, Math.max(0.3, parseFloat(s))) : null);

/** The command in the words after `phone.mjs`, or what is wrong with them. */
export function parseCommand(args: readonly string[]): Command | { wrong: string } {
  const [name = '', ...rest] = args.map(String);
  const words = rest.join(' ').trim();
  switch (name.toLowerCase()) {
    case 'look': case 'back': case 'enter': case 'open': return { do: name.toLowerCase() as 'look' };
    case 'tap': return words ? { do: 'tap', at: whole(words) ?? words.replace(/^["“']+|["”']+$/g, '') } : { wrong: 'Say what to tap: its number, or its words.' };
    case 'type': {
      const at = rest.length > 1 ? whole(rest[0]) : null;
      return rest.length ? { do: 'type', at, text: (at === null ? rest : rest.slice(1)).join(' ') } : { wrong: 'Say what to write.' };
    }
    case 'scroll': case 'swipe': {
      const way = (rest[0] ?? '').toLowerCase();
      return /^(up|down|left|right)$/.test(way) ? { do: 'scroll', way: way as Way, at: whole(rest[1]) } : { wrong: 'Scroll up or down.' };
    }
    case 'paste': { const at = whole(rest[0]); return at === null ? { wrong: 'Say the number of the field to paste in.' } : { do: 'paste', at }; }
    case 'drag': {
      const at = whole(rest[0]), to = rest.slice(1).filter((w) => w.toLowerCase() !== 'to')[0] ?? '';
      const along = /^(\d{1,3})%$/.exec(to);
      const other = whole(to);
      if (at === null || (!along && other === null)) return { wrong: 'Say what to drag, and to which other number, or how far along: drag 3 5, or drag 3 40%.' };
      return { do: 'drag', at, to: along ? { along: Math.min(100, Number(along[1])) } : other! };
    }
    case 'wait': { const s = seconds(rest[0]); return s === null ? { wrong: 'Say how many seconds to wait, at most 30.' } : { do: 'wait', seconds: s }; }
    case 'hold': {
      const at = whole(rest[0]), s = seconds(rest[1] ?? '1');
      return at === null || s === null ? { wrong: 'Say what to hold and for how long: hold <number> <seconds>.' } : { do: 'hold', at, seconds: s };
    }
    case 'end': {
      const how = (rest[0] ?? '').toLowerCase(), why = rest.slice(1).join(' ').trim();
      return (how === 'done' || how === 'stuck') && why ? { do: 'end', how, why } : { wrong: 'Say how it ended and why: end done "why" or end stuck "why".' };
    }
    default: return { wrong: `This phone can only do this:\n${USAGE}` };
  }
}

/** The most a person writes at one time, and the addresses that nobody has (RFC 2606). */
const LONGEST = 1_000;
const INVENTED = /(^|[.@])(example\.(com|org|net)|example|test|invalid|localhost)$/i;

/**
 * Why a phone does not write these words, or null when it does. What an agent writes stays on this machine, but the
 * record of it is public (docs/app-agents.md): so no address or number that could be a real person's, and no page.
 */
export function notWritten(text: string): string | null {
  if (text.length > LONGEST) return `That is too long for this phone: at most ${LONGEST} letters at one time.`;
  if ((text.match(/[^\s<>"'(),;:]+@[^\s<>"'(),;:]+\.[^\s<>"'(),;:]+/g) ?? []).some((a) => !INVENTED.test(a.replace(/[.!?]+$/, '')))) return 'This phone writes only invented email addresses: end it in @example.test.';
  if ((text.match(/\+?\d[\d\s().-]{7,}\d/g) ?? []).some((n) => n.replace(/\D/g, '').length >= 9)) return 'This phone writes no telephone numbers. Leave it out.';
  if ((text.match(/(?:https?:\/\/|www\.)[^\s/:"<>]+/gi) ?? []).some((u) => !/(^|\/|\.)(localhost|127\.0\.0\.1|langquest\.org)$/i.test(u) && !INVENTED.test(u))) return 'This phone writes no addresses of pages outside the app. Leave it out.';
  return null;
}

/** Whether a person reads this block of words. */
export function canRead(words: string, reads: Reads): boolean {
  if (reads === 'all' || !/\p{L}/u.test(words)) return true;
  return reads === 'little' && words.split(/\s+/).length <= 2 && [...words].length <= 24;
}

const NUMBER = String.raw`(?<![\p{L}\p{Nd}]|[\p{L}\p{Nd}]-)\p{Nd}+(?:[:.,–-]\p{Nd}+)*%?(?![\p{L}\p{Nd}])`;
const PASSAGE = String.raw`(?<![\p{L}\p{M}\p{Nd}])(?:[1-3] )?\p{L}[\p{L}\p{M}]{1,23} ?\p{Nd}+:\p{Nd}+(?:[–-]\p{Nd}+(?::\p{Nd}+)?)?(?![\p{L}\p{Nd}])`;
const PARTS = { little: new RegExp(`${PASSAGE}|${NUMBER}`, 'gu'), none: new RegExp(NUMBER, 'gu') };

/** The parts of a block of words that a person reads: the whole block, its passages and numbers, or nothing. */
export function partsRead(words: string, reads: Reads): string[] {
  if (!words) return [];
  return reads === 'all' || canRead(words, reads) ? [words] : words.match(PARTS[reads]) ?? [];
}

/** The block as this person reads it: "…" stands for the words between that they cannot read. */
function asRead(words: string, reads: Reads): string {
  const parts = partsRead(words, reads);
  if (!parts.length || parts[0] === words) return parts[0] ?? '';
  return `${words.startsWith(parts[0]!) ? '' : '… '}${parts.join(' … ')}${words.endsWith(parts.at(-1)!) ? '' : ' …'}`;
}

/** The words of a thing that a person reads, each block apart. */
export const readable = (item: Seen, reads: Reads): string[] =>
  [...item.words.map((w) => asRead(w, reads)), ...[item.value, item.hint].filter((w) => canRead(w, reads))].filter(Boolean);

const cut = (s: string, most: number) => (s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s);
const NAMES: Record<Seen['kind'], string> = {
  button: 'button', tab: 'tab', link: 'link', switch: 'switch', checkbox: 'tick box', choice: 'choice', slider: 'slider', field: 'field',
  text: 'words', title: 'title', picture: 'picture', busy: 'a turning wheel: the app is busy'
};

/** One thing on the screen as this person sees it, or null when there is nothing in it for them. */
export function itemText(item: Seen, reads: Reads, screen: { width: number; height: number }): string | null {
  const place = `${Math.round(((item.x + item.w / 2) / screen.width) * 100)}% across, ${Math.round(((item.y + item.h / 2) / screen.height) * 100)}% down`;
  const known = item.words.map((w) => asRead(w, reads)).filter(Boolean);
  const plain = item.kind === 'text' || item.kind === 'title';
  if (plain && !known.length) return null;
  // Around a sheet the screen under it is dark, and a tap there closes the sheet.
  if (item.kind === 'button' && !item.words.length && !item.drawing && item.w * item.h > screen.width * screen.height * 0.6) return 'the dark part around this sheet';
  const parts = [NAMES[item.kind]];
  if (known.length) parts.push(plain ? `"${cut(known.join(' '), 900)}"` : `"${cut(known.join(' · '), 300)}"`);
  if (item.kind === 'field') {
    parts.push(item.value ? (canRead(item.value, reads) ? `that holds "${cut(item.value, 300)}"` : 'that holds words') : 'with nothing in it');
    if (item.hint && canRead(item.hint, reads)) parts.push(`(in grey: "${cut(item.hint, 80)}")`);
    if (item.typing) parts.push('(the cursor is here)');
  }
  if (item.on !== null) parts.push(item.kind === 'switch' ? (item.on ? '(on)' : '(off)') : item.kind === 'checkbox' ? (item.on ? '(ticked)' : '(not ticked)') : item.on ? '(chosen)' : '');
  if (item.grey) parts.push('(grey)');
  // What has no words for this person is found by its drawing and its place.
  if (!plain && !known.length && item.kind !== 'busy') {
    const unread = item.words.length > 0;
    if (item.kind !== 'field' && item.kind !== 'picture') parts.push(item.drawing ? (reads === 'all' ? '(a drawing, no words)' : 'with a drawing') : unread ? 'with words you cannot read' : '(no words)');
    parts.push(`(${place})`);
  }
  return parts.filter(Boolean).join(' ');
}

export interface Line { n: number; text: string; item: Seen }

/** The numbered list a person gets. The numbers count what is on the list, so none is missing. */
export function listOf(items: readonly Seen[], reads: Reads, screen: { width: number; height: number }): Line[] {
  const out: Line[] = [];
  for (const item of items) {
    const text = itemText(item, reads, screen);
    if (text) out.push({ n: out.length + 1, text, item });
  }
  return out;
}

const plainWords = (s: string) => s.toLowerCase().replace(/["“”'’…]/g, '').replace(/\s+/g, ' ').trim();
const answers = (l: Line) => l.item.kind !== 'text' && l.item.kind !== 'title' && l.item.kind !== 'picture';

/** The line a person means by its number or its words, or what is wrong. */
export function lineFor(lines: readonly Line[], at: number | string, reads: Reads): Line | { wrong: string } {
  if (typeof at === 'number') return lines[at - 1] ?? { wrong: `There is no number ${at} on the screen.` };
  const want = plainWords(at);
  const said = lines.map((l) => { const known = readable(l.item, reads).map(plainWords); return { l, words: [...known, known.join(' ')] }; });
  // "Record" is the button that says only that, before a card that also says it.
  const alone = said.filter((s) => s.words.at(-1) === want && answers(s.l));
  if (alone.length === 1) return alone[0]!.l;
  for (const fits of [(w: string) => w === want, (w: string) => w.startsWith(want), (w: string) => w.includes(want)]) {
    const found = said.filter((s) => want && s.words.some(fits)).map((s) => s.l);
    const best = found.some(answers) ? found.filter(answers) : found;
    if (best.length === 1) return best[0]!;
    if (best.length > 1) return { wrong: `More than one thing says "${at}": ${best.map((l) => `${l.n}. ${l.text}`).join('; ')}. Give its number.` };
  }
  return { wrong: `Nothing on the screen says "${at}".` };
}

/** The title of the screen: the topmost heading that shows, else its first words. */
export function screenName(items: readonly Seen[]): string {
  const first = (kind: Seen['kind']) => items.filter((i) => i.kind === kind).sort((a, b) => a.y - b.y)[0]?.words.join(' ');
  return cut(first('title') ?? first('text') ?? items.find((i) => i.words.length)?.words[0] ?? '(no words)', 120);
}

/** The app's own words for a failure carry a code (apps/mobile/src/diagnostics/report.ts). */
export const errorsShown = (items: readonly Seen[]): string[] =>
  [...new Set(items.flatMap((i) => i.words).filter((w) => /\bE-[0-9A-Z]{4,10}\b/.test(w)))].map((w) => `The screen says: ${cut(w, 200)}`);

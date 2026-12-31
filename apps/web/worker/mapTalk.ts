/**
 * One question of the chat on the ops dashboard's "Videos and issues map", from the moment a person sends it until
 * the answer is on their page (docs/stage-map.md, "Claude in the chat"). The page reads the lines as they come; a
 * GitHub machine with the team's Claude plan writes them (.github/workflows/map-chat.yml, scripts/map-chat.mjs). The
 * lines are kept, so a page whose connection broke goes on from the last line it has. An hour after the end the
 * question and the answer are gone. The Durable Object around it is in mapChat.ts.
 */

import type { ClaudeWords } from './claudeWords';

/** What Claude reads (`ask`), and the map and its numbers for its tools. */
export interface MapQuestion { ask: string; map: object; live: object }

/** One line for the page. `n` counts from 0. */
export type MapLine =
  /** Where the question is, and when that began. `usual`: how long an answer usually takes, in ms. */
  | { state: 'sent' | 'machine' | 'claude'; at: number; usual?: number | null }
  /** What Claude does now. */
  | { now: 'thinks' | 'writes' | 'changes' | 'suggests' | 'asks' | 'looks' }
  | { text: string }
  /** A change or suggestions that work on the map the question came with, which the page makes, or a text for the fix team. */
  | { use: 'change_map' | 'suggest_map' | 'ask_team'; input: object }
  | { done: true; at: number }
  /** Why there is no whole answer. `until`: when the Claude plan has room again. */
  | { error: string; until?: string | null; at: number };

interface Kept {
  by: string;
  at: number;
  /** The run of GitHub Actions that took the question. No other run gets it. */
  run: string | null;
  /** When the machine was last heard from. */
  heard: number | null;
  ended: number | null;
  stopped: boolean;
}

/** What this needs of a Durable Object's storage. */
export interface TalkStorage {
  get<T>(key: string): Promise<T | undefined>;
  list<T>(options: { prefix: string }): Promise<Map<string, T>>;
  put(entries: Record<string, unknown>): Promise<void>;
  deleteAll(): Promise<void>;
  setAlarm(at: number): Promise<void>;
}

export const TALK = {
  /** GitHub gives a machine in some seconds; the slowest of 40 was 23 s. */
  noMachineMs: 150_000,
  /** A machine that works is heard from each 3 s. */
  silentMs: 45_000,
  /** How long a line with nothing keeps the page's connection open. */
  beatMs: 10_000,
  keepMs: 3_600_000,
  /** Three questions on 2026-12-23 took 17, 18 and 40 s, the start of the machine included. */
  trialMs: 18_000,
  /** One answer has far less. */
  mostLines: 5000,
  mostBytes: 600_000
} as const;

const NOW = new Set(['thinks', 'writes', 'changes', 'suggests', 'asks', 'looks']);
const USES = new Set(['change_map', 'suggest_map', 'ask_team']);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A question as the page sent it, or null. Its words go to Claude through `withoutNames`; the map is checked by the tools. */
export function questionOf(input: unknown): MapQuestion | null {
  if (!isObject(input)) return null;
  const { ask, map, live } = input;
  return typeof ask === 'string' && ask.trim() && isObject(map) && Array.isArray(map['stages']) && isObject(live) ? { ask, map, live } : null;
}

/** Where the page's own words about the map begin and end in `ask` (apps/admin/map/chat.ts). */
const MAP_NOW = 'THE MAP NOW is ', SAYS = '\n\nTHE PERSON SAYS:\n';

/**
 * The question as Claude may read it: what the person typed, now and earlier in the talk, without email addresses,
 * phone numbers and people's names. The page's own words about the map stay, with their ids and counts. A question
 * that is not made like that goes through whole.
 */
export async function withoutNames(question: MapQuestion, words: ClaudeWords): Promise<MapQuestion> {
  const { ask } = question;
  const from = ask.indexOf(MAP_NOW), to = from < 0 ? -1 : ask.indexOf(SAYS, from);
  if (to < 0) return { ...question, ask: (await words([ask]))[0]! };
  const [before, said] = await words([ask.slice(0, from), ask.slice(to)]);
  return { ...question, ask: `${before}${ask.slice(from, to)}${said}` };
}

/** A line of the machine as the page gets it, or null for anything else. */
export function lineOf(input: unknown, at: number): MapLine | null {
  if (!isObject(input)) return null;
  if (typeof input['text'] === 'string') return { text: input['text'] };
  if (typeof input['now'] === 'string' && NOW.has(input['now'])) return { now: input['now'] as 'thinks' };
  if (typeof input['use'] === 'string' && USES.has(input['use']) && isObject(input['input'])) return { use: input['use'] as 'change_map', input: input['input'] };
  if (input['state'] === 'claude') return { state: 'claude', at };
  if (input['done'] === true) return { done: true, at };
  if (typeof input['error'] === 'string') return { error: input['error'].slice(0, 300), ...(typeof input['until'] === 'string' ? { until: input['until'] } : {}), at };
  return null;
}

const over = (line: MapLine | undefined) => !!line && ('done' in line || 'error' in line);
const key = (n: number) => `line:${String(n).padStart(6, '0')}`;

export class MapTalk {
  private kept: Kept | undefined;
  private lines: MapLine[] = [];
  private readonly readers = new Set<() => void>();

  constructor(private readonly storage: TalkStorage, private readonly now: () => number = Date.now) {}

  /** After the object woke: what it kept. */
  async load(): Promise<void> {
    this.kept = await this.storage.get<Kept>('kept');
    this.lines = [...(await this.storage.list<MapLine>({ prefix: 'line:' })).values()];
  }

  private get ended(): boolean { return over(this.lines[this.lines.length - 1]); }

  private async add(lines: MapLine[], change: Partial<Kept> = {}): Promise<void> {
    const from = this.lines.length;
    this.lines.push(...lines);
    this.kept = { ...this.kept!, ...change, ...(this.ended && !this.kept!.ended ? { ended: this.now() } : {}) };
    for (const wake of this.readers) wake();
    await this.storage.put({ kept: this.kept, ...Object.fromEntries(lines.map((line, i) => [key(from + i), line])) });
  }

  async ask(by: string, question: MapQuestion, usual: number | null): Promise<void> {
    if (this.kept) throw new Error('This question is here already.');
    const at = this.now();
    this.kept = { by, at, run: null, heard: null, ended: null, stopped: false };
    await this.storage.put({ question });
    await this.add([{ state: 'sent', at, usual }]);
    await this.storage.setAlarm(at + TALK.noMachineMs);
  }

  /** The question ends with no answer, for a reason in words. */
  async fail(error: string): Promise<void> { if (this.kept && !this.ended) await this.add([{ error, at: this.now() }]); }

  /** The lines from line `from` on, for the page of the person who asked; null for anybody else. */
  follow(by: string, from: number): ReadableStream<Uint8Array> | null {
    if (this.kept?.by !== by) return null;
    const words = new TextEncoder();
    let next = from;
    let wake = () => {};
    let beat: ReturnType<typeof setInterval>;
    const leave = () => { this.readers.delete(wake); clearInterval(beat); };
    return new ReadableStream({
      type: 'bytes',
      start: (to) => {
        wake = () => {
          const more = this.lines.slice(next).map((line, i) => `${JSON.stringify({ n: next + i, ...line })}\n`).join('');
          next = Math.max(next, this.lines.length);
          if (more) to.enqueue(words.encode(more));
          if (this.ended) { leave(); to.close(); }
        };
        this.readers.add(wake);
        beat = setInterval(() => { to.enqueue(words.encode('\n')); }, TALK.beatMs);
        wake();
      },
      cancel: leave
    });
  }

  /** The person does not want the answer any more. The machine hears it with its next words, and ends. */
  async stop(by: string): Promise<void> {
    if (this.kept?.by === by && !this.ended) await this.add([{ done: true, at: this.now() }], { stopped: true });
  }

  /** The question for the machine: null when it ended, or when another run has it. */
  async take(run: string): Promise<MapQuestion | null> {
    if (!this.kept || this.ended || (this.kept.run && this.kept.run !== run)) return null;
    const at = this.now();
    if (!this.kept.run) {
      await this.add([{ state: 'machine', at }], { run, heard: at });
      await this.storage.setAlarm(at + TALK.silentMs);
    }
    return (await this.storage.get<MapQuestion>('question')) ?? null;
  }

  /**
   * Lines of the machine, the first of which is its line `from`. A call that came twice adds nothing twice: the page's
   * lines before the machine's own are "sent" and "machine". Answers whether the machine must stop.
   */
  async write(run: string, from: number, input: unknown[]): Promise<{ stop: boolean }> {
    if (!this.kept || this.kept.run !== run || this.ended) return { stop: true };
    const at = this.now();
    const lines = input.slice(Math.max(0, this.lines.length - 2 - from)).map((l) => lineOf(l, at));
    const end = lines.findIndex((l) => l && over(l));
    const good = (end < 0 ? lines : lines.slice(0, end + 1)).map((l): MapLine => l ?? { text: '' });
    if (this.lines.length + good.length > TALK.mostLines) { await this.fail('The answer is too long. Ask for a smaller part.'); return { stop: true }; }
    await this.add(good, { heard: at });
    return { stop: false };
  }

  /** Whether the machine went away, and when all of this can go. */
  async alarm(): Promise<void> {
    const { kept } = this;
    if (!kept) return;
    const now = this.now();
    if (kept.ended) {
      if (now >= kept.ended + TALK.keepMs) { this.kept = undefined; this.lines = []; await this.storage.deleteAll(); return; }
      await this.storage.setAlarm(kept.ended + TALK.keepMs);
      return;
    }
    const until = kept.heard ? kept.heard + TALK.silentMs : kept.at + TALK.noMachineMs;
    if (now < until) { await this.storage.setAlarm(until); return; }
    await this.fail(kept.heard ? 'The GitHub machine stopped before the answer was complete. Send it again.' : 'GitHub did not start a machine. Send it again in some minutes.');
    await this.storage.setAlarm(now + TALK.keepMs);
  }

  /** How long the whole answer took, in ms; null before the end, and for one that failed or was stopped. */
  get took(): number | null {
    const last = this.lines[this.lines.length - 1];
    return last && 'done' in last && this.kept && !this.kept.stopped ? last.at - this.kept.at : null;
  }
}

/** The middle of the last answers' times. Before there are three: the middle of the trial's, from GitHub's start of the machine to the end. */
export function usualOf(times: number[]): number {
  if (times.length < 3) return TALK.trialMs;
  const sorted = [...times].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)]!;
}

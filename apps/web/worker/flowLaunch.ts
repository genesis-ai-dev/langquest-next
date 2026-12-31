/**
 * A draft of the ops dashboard's "Videos and issues map" on its way to be the approved flow (docs/stage-map.md, "Make a
 * draft the real process"): Claude checks it on a GitHub machine (.github/workflows/flow.yml, scripts/flow-launch.mjs),
 * a person approves it, its pull request merges, and then the open issues move as the person approved. One at a time.
 * Nothing here changes the process: the agents read scripts/flow.json on main, and only the merge changes that. The
 * Durable Object around it is in flowLaunches.ts, the machine's door in flowDoor.ts.
 */
import type { ClaudeWords } from './claudeWords';

/** What the page sends when a person presses Apply. */
export interface FlowQuestion {
  /** The draft and its version (ops.map_drafts, ops.map_versions), and its name. */
  draft: string; version: string; name: string;
  /** The draft itself, and its differences from the approved flow in words. */
  map: object; what: string[];
  /** The open issues at the stages that the draft changes: the issue, its stage, and where it came from. */
  issues: { issue: string; stage: string; from: string }[];
  /** The pull request of the last try for this draft, when its tests failed: Claude reads why. */
  before?: number;
}
type TitledQuestion = Omit<FlowQuestion, 'issues'> & { issues: (FlowQuestion['issues'][number] & { title?: string })[] };
/** The question as Claude may read it: the names, the differences and the issues' titles without people's names, addresses and numbers. The map is the process itself, which is public once it is approved. */
export async function questionForClaude(question: TitledQuestion, words: ClaudeWords): Promise<TitledQuestion> {
  const [name, ...rest] = await words([question.name, ...question.what, ...question.issues.map((i) => i.title ?? '')]);
  const titles = rest.slice(question.what.length);
  return { ...question, name: name!, what: rest.slice(0, question.what.length), issues: question.issues.map((i, n) => (i.title === undefined ? i : { ...i, title: titles[n]! })) };
}

/** What happens to one open issue at the launch: it goes on as it is, Claude works on it again with these words, or it closes. */
export interface FlowMove { issue: string; stage: string; does: 'stays' | 'again' | 'closes'; tell?: string; why: string; title?: string }

export type FlowStep =
  /** Claude checks. `now` says what the machine does. */
  | 'checks'
  /** Red light: the draft needs a correction. */
  | 'no'
  /** Green light: the pull request is open and waits for a person's yes. */
  | 'ready'
  /** Approved: the pull request merges, and the new version of the app's Worker starts. */
  | 'merges'
  /** The agents follow it. */
  | 'live'
  | 'failed' | 'stopped';

export interface FlowLaunch {
  id: string;
  draft: string; version: string; name: string; what: string[];
  by: string; at: number;
  step: FlowStep;
  /** When this step began, and when each part of the check did. */
  since: number;
  now?: 'machine' | 'tests' | 'claude' | 'code' | 'opens';
  parts: { now: NonNullable<FlowLaunch['now']>; at: number }[];
  /** Claude's words: why, what to correct (red), or what will be different (green). */
  why?: string; list?: string[];
  /** What Claude wrote code for, in one sentence. */
  code?: string;
  moves?: FlowMove[];
  pr?: number; sha?: string;
  /** What GitHub says of the pull request's tests. */
  tests?: 'run' | 'passed' | 'failed';
  approvedBy?: string; approvedAt?: number;
  /** What happened to each of `moves` that is no 'stays', in their order. */
  moved?: { issue: string; ok: boolean; said: string }[];
  error?: string;
}

export interface FlowStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(entries: Record<string, unknown>): Promise<void>;
  setAlarm(at: number): Promise<void>;
}
/** What it asks of the world. */
export interface FlowWorld {
  /** The id of the launch whose flow this very version of the Worker has (scripts/flow.json `launch`). */
  running: string | undefined;
  /** The pull request now, or null when GitHub does not say. */
  pull(pr: number, sha: string): Promise<{ merged: boolean; open: boolean; conflict: boolean; tests: 'run' | 'passed' | 'failed' } | null>;
  /** One move, in the name of the person who approved it. */
  move(move: FlowMove, by: string): Promise<{ ok: boolean; said: string }>;
  /** The numbers that an admin can also set on the dashboard become the ones of the flow that is live now. */
  takeNumbers(by: string): Promise<void>;
  /** The agents' runs start now, so nobody waits for the next schedule. */
  startAgents(): Promise<void>;
}

export const FLOW = {
  /** GitHub gives a machine in some seconds; the slowest of 40 was 23 s. */
  noMachineMs: 180_000,
  /** The check with Claude's code has an hour (flow.yml). */
  checkMs: 75 * 60_000,
  /** How often it looks whether an approved change is live. */
  lookMs: 60_000,
  /** One look at GitHub is enough for this long, whoever opens the page. */
  pullMs: 20_000,
  most: { words: 600, list: 12, moves: 200, acts: 40, tell: 1000 }
} as const;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const words = (v: unknown, most: number = FLOW.most.words) => (typeof v === 'string' ? v.trim().slice(0, most) : '');
const list = (v: unknown) => (Array.isArray(v) ? v.map((x) => words(x)).filter(Boolean).slice(0, FLOW.most.list) : []);
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ISSUE = /^LAN-\d{1,6}$/;

export function flowQuestionOf(input: unknown): FlowQuestion | null {
  if (!isObject(input)) return null;
  const { draft, version, map, issues } = input;
  const name = words(input['name'], 60), what = Array.isArray(input['what']) ? input['what'].map((w) => words(w)).filter(Boolean).slice(0, 100) : [];
  if (typeof draft !== 'string' || !ID.test(draft) || typeof version !== 'string' || !ID.test(version) || !name || !what.length) return null;
  if (!isObject(map) || !Array.isArray(map['stages']) || !Array.isArray(issues)) return null;
  const good = issues.flatMap((i): FlowQuestion['issues'] => (isObject(i) && typeof i['issue'] === 'string' && ISSUE.test(i['issue']) ? [{ issue: i['issue'], stage: words(i['stage'], 60), from: words(i['from'], 20) }] : []));
  return { draft, version, name, map, what, issues: good.slice(0, FLOW.most.moves) };
}

/** Claude's list of moves, held to the issues it was asked about: one for each, and no other. An issue it left out stays. */
export function movesOf(input: unknown, issues: readonly (FlowQuestion['issues'][number] & { title?: string })[]): FlowMove[] {
  const said = new Map((Array.isArray(input) ? input : []).filter(isObject).map((m) => [String(m['issue']), m]));
  let acts = 0;
  return issues.map(({ issue, stage, title }) => {
    const m = said.get(issue);
    const tell = words(m?.['tell'], FLOW.most.tell);
    const does = m?.['does'] === 'closes' ? 'closes' : m?.['does'] === 'again' && tell ? 'again' : 'stays';
    const act = does !== 'stays' && acts < FLOW.most.acts;
    if (act) acts += 1;
    return { issue, stage, does: act ? does : 'stays', ...(act && does === 'again' ? { tell } : {}), why: words(m?.['why'], 300), ...(title ? { title } : {}) };
  });
}

const PARTS = new Set(['tests', 'claude', 'code', 'opens']);
/** While one of these holds, a second draft waits. */
export const isBusy = (l: Pick<FlowLaunch, 'step'> | undefined) => l?.step === 'checks' || l?.step === 'merges';

export class FlowRun {
  launch: FlowLaunch | undefined;
  private looked = 0;
  private moving = false;

  constructor(private readonly storage: FlowStorage, private readonly world: FlowWorld, private readonly clock: () => number = Date.now) {}

  async load(): Promise<void> { this.launch = await this.storage.get<FlowLaunch>('launch'); }
  private async set(change: Partial<FlowLaunch>): Promise<void> {
    const at = this.clock();
    this.launch = { ...this.launch!, ...change, ...(change.step ? { since: at } : {}) };
    await this.storage.put({ launch: this.launch });
  }

  // ---- the person ----

  /** Starts a check. Answers why not, in words, or null. */
  async start(id: string, by: string, question: FlowQuestion): Promise<string | null> {
    if (isBusy(this.launch)) return this.launch!.step === 'merges' ? `"${this.launch!.name}" goes live now. Wait until it is done.` : `Claude checks "${this.launch!.name}" now. Wait until it is done, or stop that check.`;
    const at = this.clock();
    const { draft, version, name, what } = question;
    const last = this.launch;
    const before = last?.draft === draft && last.tests === 'failed' ? last.pr : undefined;
    this.launch = { id, draft, version, name, what, by, at, step: 'checks', since: at, parts: [] };
    await this.storage.put({ launch: this.launch, question: { ...question, ...(before ? { before } : {}) } });
    await this.storage.setAlarm(at + FLOW.noMachineMs);
    return null;
  }
  async stop(id: string): Promise<string | null> {
    if (this.launch?.id !== id || !['checks', 'ready', 'no', 'failed'].includes(this.launch.step)) return 'This cannot be stopped now.';
    await this.set({ step: 'stopped' });
    return null;
  }
  /** The person's final decision, on exactly the change and the list that they saw. `begin` starts the machine that merges it, or says why not. */
  async approve(id: string, sha: string, by: string, begin: () => Promise<string | null>): Promise<string | null> {
    const waits = () => this.launch?.id === id && this.launch.step === 'ready' && this.launch.sha === sha;
    if (!waits()) return 'This is not the change that waits for a yes any more. Load the page again.';
    const fault = await begin();
    if (fault || !waits()) return fault;
    const at = this.clock();
    await this.set({ step: 'merges', approvedBy: by, approvedAt: at });
    await this.storage.setAlarm(at + FLOW.lookMs);
    return null;
  }
  async fail(error: string): Promise<void> { if (this.launch && ['checks', 'ready', 'merges'].includes(this.launch.step)) await this.set({ step: 'failed', error }); }

  // ---- the machine ----

  async take(id: string): Promise<{ launch: FlowLaunch; question: FlowQuestion } | null> {
    if (this.launch?.id !== id) return null;
    if (this.launch.step === 'checks' && !this.launch.now) {
      const at = this.clock();
      await this.set({ now: 'machine', parts: [{ now: 'machine', at }] });
      await this.storage.setAlarm(at + FLOW.checkMs);
    }
    const question = await this.storage.get<FlowQuestion>('question');
    return question && ['checks', 'merges'].includes(this.launch.step) ? { launch: this.launch, question } : null;
  }
  /** News of the machine. Answers whether it must stop. */
  async hear(id: string, input: unknown, issues?: readonly (FlowQuestion['issues'][number] & { title?: string })[]): Promise<{ stop: boolean }> {
    if (this.launch?.id !== id || !isObject(input)) return { stop: true };
    const failed = words(input['failed'], 300);
    if (failed) { await this.fail(failed); return { stop: true }; }
    if (this.launch.step !== 'checks') return { stop: true };
    if (typeof input['now'] === 'string' && PARTS.has(input['now'])) {
      const now = input['now'] as 'tests';
      if (this.launch.now !== now) await this.set({ now, parts: [...this.launch.parts, { now, at: this.clock() }] });
    } else if (input['light'] === 'red') {
      await this.set({ step: 'no', why: words(input['why']), list: list(input['list']) });
    } else if (input['light'] === 'green') {
      const asked = issues ?? (await this.storage.get<FlowQuestion>('question'))?.issues ?? [];
      const code = words(input['code']);
      await this.set({ why: words(input['why']), list: list(input['list']), ...(code ? { code } : {}), moves: movesOf(input['moves'], asked) });
    } else if (Number.isInteger(input['pr']) && typeof input['sha'] === 'string' && /^[0-9a-f]{40}$/.test(input['sha']) && this.launch.moves) {
      await this.set({ step: 'ready', pr: input['pr'] as number, sha: input['sha'], tests: 'run' });
    } else return { stop: true };
    return { stop: false };
  }

  // ---- by itself ----

  /** Asks GitHub about the pull request, at most each 20 s, while a person looks at it or it merges. */
  async look(): Promise<void> {
    const l = this.launch;
    if (!l?.pr || !['ready', 'merges'].includes(l.step) || this.clock() - this.looked < FLOW.pullMs) return;
    this.looked = this.clock();
    const pull = await this.world.pull(l.pr, l.sha!).catch(() => null);
    if (!pull || this.launch !== l) return;
    if (pull.merged) { if (l.tests !== 'passed') await this.set({ tests: 'passed' }); return; }
    if (!pull.open) await this.fail(`Somebody closed pull request ${l.pr}.`);
    else if (pull.conflict) await this.fail('Another change of the approved flow came first. Check the draft again.');
    else if (pull.tests === 'failed' && l.step === 'merges') { await this.set({ tests: 'failed' }); await this.fail('The tests of the change failed, so it did not go live. Check the draft again: Claude then reads what failed.'); }
    else if (pull.tests !== l.tests) await this.set({ tests: pull.tests });
  }
  async alarm(): Promise<void> {
    const l = this.launch;
    if (!l) return;
    const at = this.clock();
    if (l.step === 'checks') {
      if (!l.now) await this.fail('GitHub did not start a machine. Try it again in some minutes.');
      else if (at - l.parts[0]!.at >= FLOW.checkMs) await this.fail('The check did not end in time. Try it again.');
      else await this.storage.setAlarm(l.parts[0]!.at + FLOW.checkMs);
      return;
    }
    if (l.step !== 'merges') return;
    await this.settle();
    await this.look();
    if (this.launch?.step === 'merges') await this.storage.setAlarm(at + FLOW.lookMs);
  }
  /** When this version of the Worker has the approved flow, the issues move, each one time. */
  async settle(): Promise<void> {
    if (this.launch?.step !== 'merges' || this.world.running !== this.launch.id || this.moving) return;
    this.moving = true;
    try {
      await this.world.takeNumbers(this.launch.approvedBy!).catch(() => {});
      const acts = (this.launch.moves ?? []).filter((m) => m.does !== 'stays');
      for (const move of acts.slice(this.launch.moved?.length ?? 0)) {
        const said = await this.world.move(move, this.launch.approvedBy!).catch(() => ({ ok: false, said: 'It did not work.' }));
        await this.set({ moved: [...(this.launch.moved ?? []), { issue: move.issue, ...said }] });
      }
      await this.set({ step: 'live' });
      await this.world.startAgents().catch(() => {});
    } finally { this.moving = false; }
  }
}

/** The launch as the page gets it: no person's id, and whether the person who looks started it. */
export function launchFor(launch: FlowLaunch | undefined, me: string): (Omit<FlowLaunch, 'by' | 'approvedBy'> & { mine: boolean }) | null {
  if (!launch) return null;
  const { by, approvedBy: _approvedBy, ...rest } = launch;
  return { ...rest, mine: by === me };
}

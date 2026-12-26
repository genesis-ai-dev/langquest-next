/** What the dashboard's page gives the map (src/pageStageMap.ts): its data, the team's drafts and the way to Claude. */
import type { Live } from './checks';
import type { StageMap } from './model';
import type { Past } from './moves';

/** What the map shows of the real process now, and of the last 72 hours. */
export interface MapData { live: Live; past: Past | null; waits?: Waits; /** Claude's last look; null: there is none yet, undefined: this database keeps none. */ look?: Look | null; /** When the numbers were read, in ms. */ at: number }

/** How one open issue waits at its stage. Times in seconds. */
export interface IssueWait {
  made: number;
  /** When it came to its stage. `after`: later than this, at a time that no record has. */
  since: number; after?: true;
  /** How many times Claude took it. */
  tries: number;
  /** The run that takes it: 1 is the next one. `now`: Claude works on it. `next`: when Claude tries it again. */
  run?: number; now?: true; next?: number;
  /** Why no run takes it yet: too many fixes wait for a yes, or another issue of its group goes first. */
  held?: 'fixes' | 'group';
}
/** What waits at each stage, for the list in the panel (src/sources/stageWaits.ts). */
export interface Waits {
  /** By the issue's number. */
  issues: Record<number, IssueWait>;
  /** The videos at each stage, in the order that the stage takes them: the place in Past.items, and since when. */
  videos: Record<string, [item: number, since: number | null][]>;
  /** Each video's id for the dashboard, and how many changes Claude tried, by its place in Past.items. */
  ids: string[];
  tries: Record<number, number>;
  /** How many a stage takes in one run. `about`: what it did on a usual day of the last week. */
  each: Record<string, { n: number; about?: true }>;
  /** The fix team's pull requests that wait for a yes, and how many may wait before it stops new fixes. */
  fixes: { wait: number; most: number };
  /** The moves from stage to stage in the last `days` days: how many, and how many came to a stage that the issue or the video had been at before. */
  flow: [from: string, to: string, all: number, again: number][];
  days: number;
}

/**
 * What only the dashboard knows of the stages of the videos, for today's map (src/pageStageVideos.ts): HTML in the
 * dashboard's words, whose buttons have `data-video`. Each answers '' or null for a stage that is not one of them, and
 * before the page has the videos.
 */
export interface VideoHost {
  css: string;
  /** On a stage's card: its button Run now, or why it cannot start now. */
  run(stage: string): string;
  /** In a stage's panel: Run now, and the number that an admin can set at once. */
  now(stage: string): string;
  /** In a stage's panel: its last 14 days, and on YouTube the videos by language. */
  past(stage: string): string;
  /** The picture and the words of what is wrong with a video that waits. */
  problem(stage: string, id: string): { picture: string; words: string } | null;
  /** What a button does. Answers whether a number of the flow is different now. */
  press(button: Element): Promise<boolean>;
  /** Loads the pictures in a part that was just drawn. */
  drawn(root: Element): void;
}

/** Claude's last look for stuck work (scripts/stuck-look.mjs). `at` in seconds; `on` is `stage:yes`, `issue:LAN-1` or `video:<tutorial>/<language>`. */
export interface Look {
  at: number;
  /** `minutes`: the time of people that the advice needs in 30 days. */
  warnings: { on: string; see: string; do: string; minutes?: number; now: boolean }[];
  /** What became of the warnings of the look before. */
  earlier?: { about: string; result: string; shows: string }[];
}

export interface Version { id: string; at: number; by: string; what: string[]; map: StageMap; name?: string }
export interface SharedDraft { id: string; name: string; at: number; by: string; map: StageMap; /** Its last version. */ version: string }
/** The drafts of the team. `save` answers 'changed' when somebody else saved after the version the person started from. */
export interface SharedDrafts {
  list(): Promise<SharedDraft[]>;
  versions(draft: string): Promise<Version[]>;
  save(draft: { id: string; name: string }, version: Version, after: string | null): Promise<'saved' | 'changed'>;
  remove(draft: string): Promise<void>;
}

/** A question to Claude: all it reads, and the map with its numbers for its tools (apps/web/worker/mapTalk.ts). */
export interface Question { ask: string; map: StageMap; live: Live }
/** One line of the answer, as it comes: where the question is, what Claude does now, its words, and its changes. */
export type Line =
  | { state: 'sent' | 'machine' | 'claude'; at: number; usual?: number | null }
  | { now: 'thinks' | 'writes' | 'changes' | 'suggests' | 'asks' | 'looks' }
  | { text: string }
  | { use: 'change_map' | 'suggest_map' | 'ask_team'; input: unknown };
/** Why there is no whole answer, in words for the person. */
export class ChatError extends Error {}

/** Where a question is, for the status that every chat of the dashboard shows (src/pageWork.ts). Times in ms. */
export interface Work {
  sentAt: number;
  usual: number | null;
  /** The first line, in place of "Sent". */
  got?: string;
  steps: { words: string; state: 'waiting' | 'running' | 'done' | 'failed'; from?: number; to?: number; now?: string }[];
}

/** A change of the page for the fix team, as Claude wrote it down: its title and what a person wants to see. */
export interface TeamAsk { title: string; text: string }

/** An issue in the list of "Follow one issue". `changed`: when it last changed, in seconds. */
export interface IssueLine { n: number; title: string; state: string; changed: number }
/** One step on the way of an issue: when (seconds), the stage it came to, and the record that says so (src/sources/issueWay.ts). */
export interface WayStep {
  at: number; to: string;
  /** The watch's kind of step, or `made`, `began`, `again`, `state`, `now`. */
  k: string;
  /** What a fix ended with, the issue's new state, and the pull request. */
  dec?: string; st?: string; pr?: number;
  /** A stage that it went through to come there. */
  via?: string;
}
export interface IssueWay { n: number; title: string; state: string; closed: boolean; /** In seconds. */ made: number; /** The source it came from. */ from: string; steps: WayStep[] }

/**
 * A draft on its way to be the approved flow, as the app's Worker holds it (apps/web/worker/flowLaunch.ts). Times in ms.
 * `checks`: Claude checks it. `no`: a red light. `ready`: a green light, it waits for a person. `merges`: approved.
 */
export interface Launch {
  id: string; draft: string; version: string; name: string; what: string[]; at: number; since: number; mine: boolean;
  step: 'checks' | 'no' | 'ready' | 'merges' | 'live' | 'failed' | 'stopped';
  parts: { now: 'machine' | 'tests' | 'claude' | 'code' | 'opens'; at: number }[];
  why?: string; list?: string[]; code?: string; error?: string;
  moves?: { issue: string; stage: string; does: 'stays' | 'again' | 'closes'; tell?: string; why: string; title?: string }[];
  moved?: { issue: string; ok: boolean; said: string }[];
  pr?: number; sha?: string; tests?: 'run' | 'passed' | 'failed';
}
/** A draft that a person wants to apply: its differences in words, and the open issues at the stages that it changes. */
export interface FlowQuestion { draft: string; version: string; name: string; map: StageMap; what: string[]; issues: { issue: string; stage: string; from: string }[] }

export interface Host {
  load(fresh: boolean): Promise<MapData>;
  /** Every issue of the team, and the way of one. */
  issues(): Promise<IssueLine[]>;
  issueWay(n: number): Promise<IssueWay>;
  shared: SharedDrafts | null;
  /** Claude's answer to one question; `on` gets each line as it comes. It ends with the answer, or throws a ChatError. */
  chat(question: Question, on: (line: Line) => void, signal: AbortSignal): Promise<void>;
  /** The dashboard's status of a question to Claude: its look, its HTML, and its clocks moved to now. */
  work: { css: string; html(work: Work): string; tick(root: Element): void };
  /** The agents that change the code of the dashboard (docs/agent-team.md). */
  team: {
    /** Files the request in the person's name and starts the team; answers the issue's number. Throws the reason in words. */
    send(ask: TeamAsk): Promise<{ issue: number; at: string }>;
    /** Where the team's work on it is. `key` changes when the HTML must be drawn again. */
    status(issue: number, at: string): { key: string; html: string; ended: boolean };
  };
  /** "Apply": where the launch is, and what a person does with it. Each throws the reason in words. */
  flow: {
    read(): Promise<Launch | null>;
    check(question: FlowQuestion): Promise<Launch | null>;
    /** The final decision, on exactly the change that the person saw. */
    approve(id: string, sha: string): Promise<Launch | null>;
    stop(id: string): Promise<Launch | null>;
  } | null;
  /** The address of a pull request. */
  pullLink(pr: number): string;
  /** The address that opens Claude Code in the cloud on this repository, with a message that the person can send. */
  threadLink(message: string): string;
  /** The address of an issue's page. */
  issueLink(issue: number): string;
  /** Run now, the last days and the pictures of the stages of the videos. */
  videos: VideoHost;
  /** Opens a video's window over the page. Answers false when the page does not have the videos yet. */
  openVideo(id: string): boolean;
  /** Starts Claude's look for stuck work now. Throws the reason in words. */
  lookNow(): Promise<void>;
  /** When a stage of the videos works next, in ms; null when it has no clock. */
  nextRun(stage: string, now: number): number | null;
}

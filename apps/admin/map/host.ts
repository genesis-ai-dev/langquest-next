/** What the dashboard's page gives the map (src/pageStageMap.ts): its data, the team's drafts and the way to Claude. */
import type { Live } from './checks';
import type { StageMap } from './model';
import type { Past } from './moves';

/** What the map shows of the real process now, and of the last 72 hours. */
export interface MapData { live: Live; past: Past | null; waits?: Waits; /** When the numbers were read, in ms. */ at: number }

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
  /** The address that opens Claude Code in the cloud on this repository, with a message that the person can send. */
  threadLink(message: string): string;
  /** The address of an issue's page. */
  issueLink(issue: number): string;
  /** Opens a video's window over the page. Answers false when the page does not have the videos yet. */
  openVideo(id: string): boolean;
  /** When a stage of the videos works next, in ms; null when it has no clock. */
  nextRun(stage: string, now: number): number | null;
}

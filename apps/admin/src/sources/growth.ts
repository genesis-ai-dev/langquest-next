/**
 * diag.ops_growth() (20261226234500_ops_growth.sql): the people who start with
 * LangQuest Next each week and the ones who stay, counted every hour and never
 * named (docs/decisions/2026-12-26-new-people-and-retention-by-week.md). Weeks
 * start on Monday (UTC), as YYYY-MM-DD.
 */
export interface GrowthStart {
  week: string;
  /** They come from LangQuest v2 ("old LangQuest"). */
  v2: boolean;
  people: number;
  /** How many of them took each first step. */
  joined: number; opened: number; worked: number; again: number;
}
export interface GrowthWeek {
  week: string;
  /** The week these people started. */
  start: string;
  v2: boolean;
  /** Used the app in `week`; `kept`, also the week before; `stopped`, only the week before. */
  active: number; kept: number; stopped: number;
}
export interface Growth {
  countedAt: string | null;
  thisWeek: string;
  people: number | null; accounts: number | null;
  /** LangQuest's own accounts, left out. */
  ours: number | null;
  /** People from v2 with an account here, and people the import names who have none yet. */
  v2Here: number | null; v2Waiting: number | null;
  starts: GrowthStart[];
  weeks: GrowthWeek[];
}

/** The fewest people a point of the retention lines stands on. */
export const GROWTH_FEW = 10;

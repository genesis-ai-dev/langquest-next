import { REPOSITORY } from './tutorialFeedback';

/**
 * What Claude's look for stuck work sends back (`POST /api/stuck-look`, docs/stage-map.md "Claude's warnings"): the
 * warnings, the worst first. `on` is what a warning is about: a stage of the approved flow, an issue or a video.
 * `see` says what goes wrong, `do` what a person or the process must do, `minutes` how much time of people that needs
 * in the next 30 days, and `now` that it must not wait. `earlier` says what became of each warning of the look before.
 */
export interface StuckWarning { on: string; see: string; do: string; minutes?: number; now: boolean }
export const RESULTS = ['helped', 'no help', 'not done', 'too early'] as const;
export interface StuckResult { about: string; result: (typeof RESULTS)[number]; shows: string }
export interface StuckLook { runUrl: string; warnings: StuckWarning[]; earlier: StuckResult[] }

export const WARNINGS_MAX = 12;
export const WARNING_TEXT_MAX = 300;
export const MINUTES_MAX = 6000;
const ON = /^(stage:[a-z-]{1,30}|issue:LAN-[0-9]{1,7}|video:[a-z0-9-]{1,80}\/[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*)$/;
const RUN = new RegExp(`^https://github\\.com/${REPOSITORY}/actions/runs/[0-9]{1,20}$`);
const EMAIL = /[^\s@]+@[^\s@]+\.[a-z]{2,}/i;

export class StuckLookError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StuckLookError';
  }
}
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** What the workflow sent, checked; a StuckLookError says what is wrong. */
export function parseStuckLook(input: unknown): StuckLook {
  if (!isObj(input)) throw new StuckLookError('an object');
  const { runUrl, warnings, earlier = [] } = input;
  if (typeof runUrl !== 'string' || !RUN.test(runUrl)) throw new StuckLookError(`runUrl: a run of ${REPOSITORY}`);
  return {
    runUrl,
    warnings: listOf('warnings', warnings, 'on').map(({ where, about: on, w }) => {
      const { minutes } = w;
      if (minutes !== undefined && !(Number.isInteger(minutes) && Number(minutes) >= 0 && Number(minutes) <= MINUTES_MAX)) throw new StuckLookError(`${where}.minutes: 0 to ${MINUTES_MAX}`);
      return { on, see: textOf(where, w, 'see'), do: textOf(where, w, 'do'), ...(minutes === undefined ? {} : { minutes: Number(minutes) }), now: w['now'] === true };
    }),
    earlier: listOf('earlier', earlier, 'about').map(({ where, about, w }) => {
      const result = RESULTS.find((r) => r === w['result']);
      if (!result) throw new StuckLookError(`${where}.result: one of ${RESULTS.join(', ')}`);
      return { about, result, shows: textOf(where, w, 'shows') };
    })
  };
}

/** The entries of a list, each about a stage, an issue or a video, once. */
function listOf(name: string, list: unknown, key: 'on' | 'about') {
  if (!Array.isArray(list) || list.length > WARNINGS_MAX) throw new StuckLookError(`${name}: a list of at most ${WARNINGS_MAX}`);
  const seen = new Set<string>();
  return list.map((w: unknown, n) => {
    const where = `${name}[${n}]`;
    if (!isObj(w)) throw new StuckLookError(`${where}: an object`);
    const about = w[key];
    if (typeof about !== 'string' || !ON.test(about) || seen.has(about)) throw new StuckLookError(`${where}.${key}: a stage, an issue or a video, once`);
    seen.add(about);
    return { where, about, w };
  });
}
function textOf(where: string, w: Record<string, unknown>, key: string): string {
  const v = w[key];
  if (typeof v !== 'string' || !v.trim() || v.length > WARNING_TEXT_MAX || EMAIL.test(v)) throw new StuckLookError(`${where}.${key}: 1 to ${WARNING_TEXT_MAX} characters, and no email address`);
  return v.trim();
}

/** The one list that ops.stuck_looks keeps of a look: its warnings, then what became of the earlier ones. */
export const keptOf = (look: StuckLook): (StuckWarning | StuckResult)[] => [...look.warnings, ...look.earlier];
/** The two parts of that list again. */
export function partsOf(kept: readonly (StuckWarning | StuckResult)[]): Pick<StuckLook, 'warnings' | 'earlier'> {
  return { warnings: kept.filter((w): w is StuckWarning => 'on' in w), earlier: kept.filter((w): w is StuckResult => 'about' in w) };
}

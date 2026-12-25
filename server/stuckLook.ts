import { REPOSITORY } from './tutorialFeedback';

/**
 * What Claude's look for stuck work sends back (`POST /api/stuck-look`, docs/stage-map.md "Claude's warnings"): the
 * warnings, the worst first. `on` is what a warning is about: a stage of the approved flow, an issue or a video.
 * `see` says what goes wrong, `do` what a person or the process must do, and `now` that it must not wait.
 */
export interface StuckWarning { on: string; see: string; do: string; now: boolean }
export interface StuckLook { runUrl: string; warnings: StuckWarning[] }

export const WARNINGS_MAX = 12;
export const WARNING_TEXT_MAX = 300;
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
  const { runUrl, warnings } = input;
  if (typeof runUrl !== 'string' || !RUN.test(runUrl)) throw new StuckLookError(`runUrl: a run of ${REPOSITORY}`);
  if (!Array.isArray(warnings) || warnings.length > WARNINGS_MAX) throw new StuckLookError(`warnings: a list of at most ${WARNINGS_MAX}`);
  const seen = new Set<string>();
  return { runUrl, warnings: warnings.map((w: unknown, n) => {
    const where = `warnings[${n}]`;
    if (!isObj(w)) throw new StuckLookError(`${where}: an object`);
    const text = (key: 'see' | 'do') => {
      const v = w[key];
      if (typeof v !== 'string' || !v.trim() || v.length > WARNING_TEXT_MAX || EMAIL.test(v)) throw new StuckLookError(`${where}.${key}: 1 to ${WARNING_TEXT_MAX} characters, and no email address`);
      return v.trim();
    };
    const on = w['on'];
    if (typeof on !== 'string' || !ON.test(on) || seen.has(on)) throw new StuckLookError(`${where}.on: a stage, an issue or a video, once`);
    seen.add(on);
    return { on, see: text('see'), do: text('do'), now: w['now'] === true };
  }) };
}

// A video is filmed one time for all the changes to its screens, not each time one of them changes
// (docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md). On 2026-12-26 about 427 films were made each
// day and YouTube took about 66, and most films were made again of a video whose last film the frame check held, though
// nothing in it had changed. The number of days is the setting `days` of the stage `film` in scripts/flow.json. Pure:
// nightly.ts reads the files.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { limitOf } from '../../scripts/flow-code.mjs';
import type { StatusEntry } from './test-films';
import type { Cause } from './why';

/** How long the changes to a video collect after its film was made. */
export const COLLECT_DAYS: number = limitOf(JSON.parse(readFileSync(new URL('../../scripts/flow.json', import.meta.url), 'utf8')), 'film', 'days');
const DAY = 24 * 3600_000;

/** The code that plays a script and moves the light, as a hash: a film that it held for its light can pass after a correction there. */
export const PLAYS: string = ['film.ts', 'light-times.ts']
  .reduce((hash, file) => hash.update(readFileSync(new URL(file, import.meta.url))), createHash('sha256')).digest('hex');

/** How a video reads: its screens' words, its script, how films are framed, and the code that plays the script. */
export interface Read { look: string; script: string; frame: string; plays: string }

export interface Collect {
  /** Why it would be filmed tonight (why.ts whyFilm); a video with no cause is not filmed anyway. */
  causes: readonly Cause[];
  /** When the film the release keeps was made; undefined when there is none. */
  filmedAt?: string | undefined;
  /** What the last filming said of it, with its time (test-films.ts asBefore). */
  last?: StatusEntry | undefined;
  now: Read;
  /** Whether a problem of this video waits for an answer, which its next film gives (server/tutorialRefilm.ts). */
  open: boolean;
  at: number;
  days?: number;
}

/** What nightly.ts does with a video that has a reason to be filmed: film it, keep its held film as it is, or let its changes collect until a day. */
export type Collected = { act: 'film' } | { act: 'held' } | { act: 'waits'; until: string };

export function collect(c: Collect): Collected {
  const film: Collected = { act: 'film' };
  const age = (days = c.days ?? COLLECT_DAYS) => days * DAY;
  if (!c.causes.length) return film;
  // Its last film was held: the same video, played by the same code, gives the same film. It is filmed again as soon as
  // one of them changes, which can be the correction: on 2026-12-28 the light was mended in film.ts, and the films that
  // were held for a light on the wrong row would have stayed held for 14 days. A test film does not say which code played it.
  if (c.last?.tonight === 'held') {
    const read = c.last.testFilm ?? c.last.read, made = Date.parse(c.last.at ?? '');
    return read && read.look === c.now.look && read.script === c.now.script && read.frame === c.now.frame
      && (!!c.last.testFilm || c.last.read?.plays === c.now.plays) && c.at - made < age() ? { act: 'held' } : film;
  }
  // Only what its screens show changed, or how films are framed: that collects. No film yet, or a change to what the
  // video says, which can be a correction, is filmed at once.
  const made = Date.parse(c.filmedAt ?? '');
  if (c.open || !Number.isFinite(made) || c.causes.some((w) => w.kind !== 'screen' && w.kind !== 'frame')) return film;
  const until = made + age();
  return c.at < until ? { act: 'waits', until: new Date(until).toISOString() } : film;
}

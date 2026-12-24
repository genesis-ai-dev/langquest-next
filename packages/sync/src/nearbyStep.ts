import type { NearbyCrypto, NearbyLink } from './nearbyLink';
import type { NearbySessionOptions } from './nearbySessionOptions';
import type { ByeReason, HelloMessage, NearbySessionReport } from './nearbySessionTypes';
import type { Message } from './nearbyWire';
import { OfflineError } from './types';

/**
 * What a session's step modules (`NearbyCopyStep`, `NearbyFilesStep`) share with it: how a step ends the session, and
 * the narrow wire each talks through. Not in the nearby entry.
 */

/** The other phone said goodbye. */
export class HeardBye extends Error {
  constructor(readonly reason: ByeReason, readonly why?: 'not-kept') {
    super(reason);
  }
}

/** This phone ends it, with this reason. */
export class SayBye extends Error {
  constructor(readonly reason: ByeReason, readonly detail?: string) {
    super(reason);
  }
}

export const isDrop = (err: unknown) => err instanceof OfflineError;

/**
 * A session as its steps see it. One read of the link stays open across steps, so every step reads through these, never
 * the link itself, and what one read ahead for another waits in `stash`.
 */
export interface NearbyStepWire {
  /** The options in force: a newcomer's change after its grant and again after a whole copy, so read them each time. */
  opt(): NearbySessionOptions;
  readonly crypto: NearbyCrypto;
  readonly report: NearbySessionReport;
  /** The link in use: `bringUp` swaps the pipe for a faster link mid-session, so never keep it. */
  link(): NearbyLink;
  /** What this phone's Hello said it can, and the other's Hello once it checked. */
  myCan(): readonly string[];
  theirHello(): HelloMessage | null;
  send(m: Message): Promise<void>;
  /** The next message off the link, which stays read until `took` or a take: a race lost to something else loses nothing. */
  next(): Promise<Message>;
  /** The message `next` gave is taken. */
  took(): void;
  /** The next message: one kept in `stash` first, else off the link. */
  take(): Promise<Message>;
  /** The next message off the link, past `stash`. */
  takeLink(): Promise<Message>;
  expect<T extends Message['t']>(t: T): Promise<Extract<Message, { t: T }>>;
  /** Messages read ahead for the step they belong to, oldest first. */
  readonly stash: Message[];
  /** Work on this phone, which says nothing on the link: the stall clock waits for it. */
  local<T>(work: () => Promise<T>): Promise<T>;
  /** Something moved: the stall clock starts again, and the screen hears it. */
  moved(): void;
}

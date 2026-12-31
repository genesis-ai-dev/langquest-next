import type { ChainLink } from '@langquest-next/core/nearby';
import type { NearbyCopySource, NearbyLibrary, StartingCopyTarget } from './nearbyCopy';
import type { NearbyGate, NearbyIntake, NearbySigner } from './nearbyIntake';
import type { NearbyJoinInviter, NearbyJoinNewcomer } from './nearbyJoinPorts';
import type { NearbyKeep } from './nearbyKeep';
import type { NearbyCrypto, NearbyLink } from './nearbyLink';
import type { NearbyArrangeOptions, NearbyFileLimit, NearbyFileMoves, NearbyGenerations, NearbyRole, NearbySessionPort, NearbySessionReport } from './nearbySessionTypes';

/** What a `NearbySession` is made with (docs/nearby-sync-plan.md 5.12), and the times it keeps. */

export interface NearbySessionTunables {
  /** A stranger gets silence, then a close at a random moment in this range. */
  openCloseMinMs: number;
  openCloseMaxMs: number;
  /** For the initiator: no reply by now counts as `busy` in `NearbyRoom`. */
  replyMs: number;
  /** No message moved either way for this long ends the session. */
  stallMs: number;
  /** The same while a file is moving, for which a link says nothing until it ends: the most, and what one of unknown size gets. */
  fileStallMs: number;
  /**
   * Bytes a second a file moves at the least over Wi-Fi: one whose size is known gets its time at this beside `stallMs` (`stallAfter`).
   * The slowest phone measured moves 17 times this, 1.4 MB in 0.83 seconds (docs/nearby-stability-plan.md, section 1).
   */
  fileSlowest: number;
  /** The same over the Bluetooth pipe: real phones moved 7 to 17 KB a second there in December 2026, text both ways. */
  pipeSlowest: number;
  /**
   * The most bytes of recordings two phones move over the Bluetooth pipe itself, both ways together (`short-files`,
   * 2026-12-29): about 19 seconds of sound, two to four usual recordings, which take 20 to 30 seconds. Past it Wi-Fi is
   * worth its question. Both phones work with the same number, so another one needs another ability.
   */
  shortFilesBytes: number;
  /** Dropped pages in one session before `bye` with `busy`. */
  busyAfterDrops: number;
  /** Backups stop after this when another teammate was waiting. */
  backupLimitMs: number;
  /**
   * How long files may go on once another phone waits for either of the two: then each asks for no more, the session ends
   * done, and the phone that waits goes next (`NearbyRoomTunables.yieldMs`). The pair meets again for the rest. With nobody
   * waiting it never ends for this. 0, never.
   */
  turnMs: number;
  /** With all it wanted asked for, how often a phone looks for more to ask while the other still takes files from it. 0, never. */
  lookAgainMs: number;
  /** How long each kind of Wi-Fi gets. */
  attemptMs: number;
  /** The same where an iPhone joins: its person has to read the question and tap Join first (`NearbyAttempt.asks`, 2026-12-23). */
  askMs: number;
  /** How long a last `bye` may hold the link open. */
  byeMs: number;
  /** A hand-on's jump, at most. */
  handOnMaxSteps: number;
  /** On a QR link, from Hello to the grant: the ask and the inviter's tap. */
  joinTapMs: number;
}

export const NEARBY_SESSION_DEFAULTS: NearbySessionTunables = {
  openCloseMinMs: 2_000, openCloseMaxMs: 6_000, replyMs: 8_000, stallMs: 60_000, fileStallMs: 600_000, fileSlowest: 100_000, pipeSlowest: 4_000, shortFilesBytes: 300_000, busyAfterDrops: 36, backupLimitMs: 120_000, turnMs: 180_000, lookAgainMs: 10_000, attemptMs: 30_000, askMs: 60_000, byeMs: 2_000, handOnMaxSteps: 1_000, joinTapMs: 180_000
};

export interface NearbySessionOptions {
  role: NearbyRole;
  link: NearbyLink;
  crypto: NearbyCrypto;
  orgId: string;
  languageId: string;
  deviceId: string;
  /** This phone's certificate for this organization and no other. */
  chain: ChainLink[];
  signer: NearbySigner;
  rootKeys: ReadonlyMap<string, string>;
  /** The door's lookup. Hello's read gate and every page ask it. */
  gate: Pick<NearbyGate, 'people'>;
  port: NearbySessionPort;
  keep: NearbyKeep;
  files?: NearbyFileMoves;
  opening: {
    kSess: Uint8Array;
    /** The responder's advert salt. */
    salt: Uint8Array;
    kFind: Uint8Array;
    /** The responder's nonces under this salt, shared across connections. A repeat is a stranger. */
    seen?: Set<string>;
    /** A QR link's inviter: the ephemeral key and nonce its code's pin was worked out from (`drawOpening`). */
    drawn?: { nonce: Uint8Array; eph: { secret: Uint8Array; public: Uint8Array } };
    /** A QR link's newcomer: the code's pin (`openingPinOf`). An opening that does not match it gets silence. */
    pin?: Uint8Array;
  };
  generations?: NearbyGenerations;
  /** The initiator connected under a generation below its newest: it holds back its `hello`. */
  older?: boolean;
  /** The tag heard in the advert: a phone whose chain works out to another is not who it seemed. */
  heardTag?: string;
  arrange?: NearbyArrangeOptions;
  time: { now(): number; sleep(ms: number): Promise<void> };
  tunables?: Partial<NearbySessionTunables>;
  budget?: NearbyIntake['budget'];
  maxRanges?: number;
  /** True when a teammate was seen waiting before this session began, so backups may be cut. */
  otherWaiting?: () => boolean;
  /**
   * True once another phone waits for this one during this session (2026-12-23): the files' turn ends for it (`turnMs`), and
   * `final` says so, so both leave room for it. `partner`: the tag of the teammate this session is with, who does not count.
   */
  someoneWaits?: (partner: string | null) => boolean;
  /**
   * The most file bytes this session moves, both ways together (`NEARBY_OPEN_FILE_BYTES` while LangQuest is open,
   * 2026-11-25); none for Share nearby and a join. Past it this phone stops asking, and serves what it is asked.
   */
  fileBytes?: number;
  /** Which of the switch's battery tiers set `fileBytes`, for diagnostics only (2026-12-08): the report says it. */
  fileLimit?: NearbyFileLimit;
  /** The opening passed. False: this phone is busy, so it says so, sealed, and ends. Nothing before this point holds the phone. */
  onOpened?: () => boolean;
  /** Anything moved, for a progress line. */
  onProgress?: (report: Readonly<NearbySessionReport>) => void;
  /**
   * Phase 6, Let someone in (docs/nearby-sync-plan.md 14.1, 3): this phone's side of a link a QR
   * code started, where Hello carries no chain, proof or device id from either side.
   */
  join?: NearbyJoinInviter | NearbyJoinNewcomer;
  /** Phase 6: this phone sends a starting copy from these (`starting-copy` in Hello's `can`), to whoever passed its read gate. */
  copy?: NearbyCopySource;
  /** Phase 6: this phone holds a starting copy not yet whole, and asks a teammate on the same versions for the rest after Hello. */
  takeCopy?: Omit<StartingCopyTarget, 'sha256'>;
  /**
   * Any member (14.1, 2026-11-24): this phone serves the library documents its language uses
   * (`copy-library` in Hello's `can`) to whoever passed its read gate, on any versions, and asks a
   * teammate that serves them for those it lacks, after Hello as a copy is. Over the Bluetooth pipe
   * a session takes at most `NEARBY_TOP_UP_PIPE_CHARS` of them, so events are not held up.
   */
  library?: NearbyLibrary;
  /**
   * While LangQuest is open (docs/nearby-sync-plan.md 15.6, 15.8): Hello refuses, as `identity`, a
   * teammate whose certificate was signed longer ago than this by Hello's clock, which setting the
   * date back cannot move. Certificates renew daily online, so a lost or taken phone still signed
   * in collects nothing quietly once this long has passed since it last reached the server, though
   * the revocation list has not reached anyone. A teammate this phone met on Share nearby on a day
   * that began within it passes too (`nearbyMet`), so a team out of reach for longer goes on sharing
   * while each pair meets on Share nearby that often (decision 230 as amended). Left out, as on
   * Share nearby, it refuses nobody for it.
   */
  freshWithinMs?: number;
  /**
   * Share nearby on a phone that may share while LangQuest is open: after Hello, the day this
   * teammate was met (`nearbyMet`), kept this long and no longer. Never while open, where
   * `freshWithinMs` is set: a quiet meeting must not let a taken phone keep itself in, except for a
   * teammate `tappedFor` names.
   */
  notesMetForMs?: number;
  /**
   * A share the person tapped for (docs/decisions/2026-12-08-share-nearby-is-one-switch.md): the install keys of the
   * teammates they saw on Share nearby when they tapped. Hello takes such a teammate whatever `freshWithinMs` says, and
   * notes the day it met them (`notesMetForMs`), so a tap renews the window as a meeting on Share nearby did. Every other
   * teammate is held to `freshWithinMs` still. Left out, nobody is.
   */
  tappedFor?: (installKey: string) => boolean;
  /**
   * Under the switch, this phone makes a hotspot only for a partner whose person tapped (`Radios.hostsForRun`); a session
   * that does ends this long after it began, whatever is left (2026-12-08). Left out, `NEARBY_HOST_FOR_RUN_MS`.
   */
  hostForRunMs?: number;
}

/**
 * The longest a session lasts once this phone made a hotspot under the switch for a partner whose person tapped (2026-12-08;
 * a starting guess): the server behind it listens on every network, and nobody here asked for it.
 */
export const NEARBY_HOST_FOR_RUN_MS = 15 * 60_000;

import type { ChainLink, ChainVerdict, JoinPass } from '@langquest-next/core/nearby';
import type { NearbyLibrary, StartingCopyTarget } from './nearbyCopy';
import type { NearbyGate, NearbySigner } from './nearbyIntake';
import type { NearbyKeep } from './nearbyKeep';
import type { NearbyFileMoves, NearbySessionPort } from './nearbySessionTypes';

/**
 * Let someone in's two sides of a link a QR code started (docs/nearby-sync-plan.md 14.1), what a
 * newcomer's grant may answer, and the port and keep a newcomer runs on before it has a stream.
 */

/** The inviter's side of a QR link (`let-in`). Its `chain` is its certificate for the session's organization. */
export interface NearbyJoinInviter {
  as: 'inviter';
  /** This phone's pass for the session's language. */
  pass: JoinPass;
  /** The newest discovery key of the language, its generation and `floor`, which the grant hands on. */
  discovery: { key: string; gen: number; floor: number };
  /** The one tap, "Let Nyibol in?", beside the two pictures: the chosen role, or null for No. */
  tap(who: { name: string; profileId: string; pictures: [number, number] }): Promise<string | null>;
  /** Why the pass no longer lets anyone in under this role by this phone's fold (`joinPassStop`), or null. */
  stop?(roleId: string): string | null;
  /**
   * The organization's nearby features as this phone last heard them from the server, handed to the
   * newcomer in the grant, so a phone that joined offline shares while LangQuest is open as this one
   * does until its first contact says otherwise (14.1, Carl 2026-11-24).
   */
  features?: readonly string[];
  /**
   * The passages this phone's person chose for the newcomer to work on, handed to them in the grant
   * so their phone keeps them offline and the join brings their recordings
   * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md). Each once, at most
   * `NEARBY_GRANT_KEPT_MAX`.
   */
  kept?: readonly string[];
  /**
   * The library files of `kept` this phone may offer on the join, by the key `lib-held` names each by: a guide's file's
   * or a source chapter's hash, or the SHA-256 of a study file's address (`libraryLinkKey`). Its `lib-held` names only
   * these and key words' audio (`JOIN_WORK_SET_ABILITY`, 2026-12-09). Absent, none but key words.
   */
  keptLibrary?: ReadonlySet<string>;
}

/**
 * The newcomer's side of a QR link. Its `crypto` is the install key just made, and its `chain` is
 * empty. A QR code names no organization, so a newcomer may pass `orgId` and `languageId` as '',
 * and the grant's pass then says which; the chain is checked against those as against any other.
 */
export interface NearbyJoinNewcomer {
  as: 'newcomer';
  idSalt: string;
  /** `newcomerProfileId(installKey, idSalt)`, kept with the join's progress. */
  profileId: string;
  name: string;
  /** The two pictures, to show beside the inviter's. */
  pictures?(pictures: [number, number]): void;
  /**
   * The grant checked: the chain, the discovery key, its generation and `floor`, and the
   * organization and language it is for. Only now may the key be stored. It may answer where the
   * starting copy goes, for a phone that could not know before the grant, and this person's own
   * keep for that organization and language.
   */
  granted(grant: {
    chain: ChainLink[]; verdict: Extract<ChainVerdict, { ok: true }>; discovery: { key: string; gen: number; floor: number }; orgId: string; languageId: string;
    /** The inviter's word for the organization's nearby features; empty from an older inviter. */
    features: readonly string[];
    /** The passages the inviter chose for this person to work on (2026-11-25); empty from an older inviter or when none were chosen. */
    kept: readonly string[];
    /**
     * The Worker's revocation list the inviter's phone held, checked against the Worker's keys
     * (2026-11-24), or null. The session keeps it in its keep before the copy is asked for.
     */
    revoked: { text: string; kid: string; sig: string } | null;
  }): Promise<NearbyJoinGranted | void>;
  /** Where the starting copy goes, over this link once granted, unless `granted` answers one. */
  target?: Omit<StartingCopyTarget, 'sha256'>;
  /**
   * The copy is whole, said once, before any step that follows it on this link (2026-11-24): the
   * app marks the person's record, so a phone that dies during those steps sets the person at its
   * next start with no teammate, as the copy alone would have.
   */
  whole?(): Promise<void>;
  /**
   * After a whole starting copy (2026-11-24, review item 2): this person's own pieces for the
   * granted language, on which the ordinary steps (have, holdings, events, files, done) then run
   * over this same link, when the inviter's Hello names `join-exchange`. So the newcomer leaves
   * with what the inviter's phone holds past its checkpoint, its unsent work, the teammates' work it
   * carries, and their files, not only the checkpoint. `library` says, in this phone's Hello, that
   * the pieces carry `library` and `files.reference`, so library files move too. `open` answers
   * `left` when the person left before the pieces opened, and null when they could not open; null,
   * or pieces short of what Hello said, ends the session after the copy, as before, and the report
   * says which (`join.exchangeSkip`).
   */
  exchange?: { library: boolean; open(): Promise<NearbyJoinOwn | 'left' | null> };
}

/** What a newcomer's `granted` may answer. */
export interface NearbyJoinGranted {
  target?: Omit<StartingCopyTarget, 'sha256'>;
  /**
   * This person's keep for the granted organization and language, which the session uses from now
   * on in place of its own (a newcomer's is `joinOnlyKeep` until then): the grant's revocation list
   * is kept there before the copy, and the inviter's key noted as a teammate's. With none, on
   * `joinOnlyKeep`, the list is held for the session alone, no meeting is noted, and no steps
   * follow the copy unless the pieces bring a keep.
   */
  keep?: NearbyKeep;
  /**
   * As the session option, worked out from the grant's features: where this phone may share while
   * LangQuest is open, the join is noted as a meeting (`nearbyMet`) for this long (2026-11-24).
   */
  notesMetForMs?: number;
}

/** A newcomer's own pieces for its language, once its copy is whole: the ordinary steps after the copy run on them. */
export interface NearbyJoinOwn {
  port: NearbySessionPort;
  /** The keep on that same language, when it is another client's than the one `granted` answered. */
  keep?: NearbyKeep;
  gate: Pick<NearbyGate, 'people'>;
  /** Signs this person's unsent work with the granted chain. */
  signer: NearbySigner;
  files: NearbyFileMoves;
  library?: NearbyLibrary;
}

/**
 * The port and keep a newcomer's QR session runs on before it has any stream: a join reads only
 * the clock from its port and the revocation list (none) from its keep, and never reaches the
 * rest, which refuse. The starting copy goes through the target `granted` answers, and the
 * person's own keep, which `granted` answers too, takes over from this one (2026-11-24).
 */
export function joinOnlyPort(now: () => number): NearbySessionPort {
  const no = (): Promise<never> => Promise.reject(new Error('a join reads no stream'));
  return {
    signUnsigned: no, nearbyHave: no, nearbyUncounted: no, nearbyBatchPage: no, nearbyNextClaims: no, nearbyHoldsLess: no, receiveNearby: no,
    startNearbyBudget: no, nearbyDoorAgain: no, nearbyApplyRevoked: no,
    get nearbyWallNow() { return now(); },
    get nearbyHelloNow() { return now(); },
    nearbyFarAhead: []
  };
}

/**
 * The keeps `joinOnlyKeep` made. A newcomer whose `granted` answered no keep of the person's still
 * runs on one (2026-11-24): the grant's revocation list is then held for the session alone and no
 * meeting is noted, rather than written to a keep that refuses, which would end the join.
 */
const JOIN_ONLY_KEEPS = new WeakSet<NearbyKeep>();

export function joinOnlyKeep(): NearbyKeep {
  const no = (): Promise<never> => Promise.reject(new Error('a join keeps nothing'));
  const keep: NearbyKeep = {
    holdings: no, saveHoldings: no, revoked: async () => null, saveRevoked: no, noteName: async () => undefined, peers: async () => [], recordPeer: no, met: async () => [], noteMet: no,
    letIn: async () => [], noteLetIn: no
  };
  JOIN_ONLY_KEEPS.add(keep);
  return keep;
}

/** A keep `joinOnlyKeep` made, which keeps nothing: a revocation list is the session's alone, and no meeting is noted. */
export function isJoinOnlyKeep(keep: NearbyKeep): boolean {
  return JOIN_ONLY_KEEPS.has(keep);
}

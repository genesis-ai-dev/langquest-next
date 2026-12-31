import type { LibraryFile } from '@langquest-next/core';
import type { DiscoveryKey, Holdings, RevocationList, WantedFile } from '@langquest-next/core/nearby';
import type { CopyNoReason, CopyProgress, LibraryDocsTaken, StartingCopyTaken } from './nearbyCopy';
import type { NearbyDiagCode } from './nearbyDiagCodes';
import type { NearbyChainName, NearbyGate, NearbyIntake, NearbyPage, NearbyReceipt, NearbySigned, NearbySigner } from './nearbyIntake';
import type { NearbyLink, NearbyRadio } from './nearbyLink';
import type { Message } from './nearbyWire';

/**
 * What a nearby session (`NearbySession`, docs/nearby-sync-plan.md 5.3, 5.12) takes from the
 * phone and gives back: the port onto `SyncClient`, the app's file moves, the report the screen
 * reads, and what each Hello may say it can. Types and constants only.
 */

export type NearbyRole = 'i' | 'r';
export type Radios = Extract<Message, { t: 'arrange' }>['radios'];
export type ByeReason = Extract<Message, { t: 'bye' }>['reason'];
export type HelloMessage = Extract<Message, { t: 'hello' }>;
export type HaveMessage = Extract<Message, { t: 'have' }>;
export type HoldingsMessage = Extract<Message, { t: 'holdings' }>;
export type HostKind = Extract<Message, { t: 'host' }>['kind'];

/** Exactly what a session uses of `SyncClient`. It holds no store handle. */
export interface NearbySessionPort {
  signUnsigned(signer: NearbySigner): Promise<NearbySigned>;
  nearbyHave(): Promise<{ cursor: number; claimedSeq: number; vector: HaveMessage['vector'] }>;
  nearbyUncounted(them: HaveMessage['vector']): Promise<{ key: string; n: number }[]>;
  nearbyBatchPage(key: string, n: number): Promise<Extract<NearbyPage, { t: 'batch' }> | null>;
  nearbyNextClaims(them: { cursor: number; claimedSeq: number }): Promise<{ page: Extract<NearbyPage, { t: 'claims' }>; throughSeq: number } | null>;
  nearbyHoldsLess(them: { cursor: number; claimedSeq: number }): Promise<boolean>;
  receiveNearby(page: NearbyPage, intake: NearbyIntake): Promise<NearbyReceipt>;
  startNearbyBudget(): Promise<void>;
  nearbyDoorAgain(gate: NearbyGate): Promise<number>;
  nearbyApplyRevoked(list: RevocationList): Promise<number>;
  readonly nearbyWallNow: number;
  readonly nearbyHelloNow: number;
  readonly nearbyFarAhead: readonly { actorId: string; hlc: string }[];
}

/** The app's file store and ledger, which this package cannot reach (decision 104). */
export interface NearbyFileMoves {
  /** What this phone would take now, in the order of section 5.6 (`wantedFilesOf`), leaving out what it holds. Asked after the events, so it sees the new fold. */
  wanted(holdings: Holdings): Promise<readonly WantedFile[]>;
  /** A teammate's ask: only a file referenced in this language and not redacted. */
  serveFile(file: { hash: string; format: string }): Promise<{ uri: string; size: number } | { no: 'not-here' | 'not-referenced' | 'redacted' }>;
  /** Where a file lands and the room it may take, after level 1 gave way. Null when taking it would leave too little free: this phone stops asking, and the screen says so. */
  fetchFile(file: WantedFile): Promise<{ stagingUri: string; maxBytes: number; minFreeBytes: number } | null>;
  /** Its hash matched: rename it and mark it. */
  landed(file: WantedFile, stagingUri: string, size: number): Promise<void>;
  discard(stagingUri: string): Promise<void>;
  /**
   * This phone's radio refused a library file (`reference` or `link`) as bigger than the `maxBytes` `fetchFile` gave
   * (2026-12-02). True when that was the room left for it, which then takes no more this session: the file waits, as one
   * `fetchFile` found no room for does. False when it is over the most any file may be. Absent, it is a failed file.
   */
  tooBig?(file: WantedFile): Promise<boolean>;
  /** Unconfirmed files this phone holds, for its own holdings entry. */
  held(): Promise<readonly string[]>;
  /**
   * A fingerprint of every file this phone holds now (`filesFingerprint`, 2026-11-25), kept with the pair when two finish:
   * a file gained since makes the room meet that teammate again. Absent, a pair's record has none, as before.
   */
  fingerprint?(): string;
  /** With "Hold teammates' recordings" off, what no longer needs keeping (`nearbyShedOf`), before this phone's own entry goes. */
  shed?(holdings: Holdings): Promise<void>;
  /** Whether this phone's "Hold teammates' recordings" row is on, signed into its own entry. Absent means off, which lets no teammate shed a file for its sake. */
  holds?(): boolean;
  /**
   * The passages whose every recording this phone holds, at least one (`units-held`, 2026-11-30): what a teammate's Map
   * may offer to save from this phone. Absent, this phone neither says its own nor keeps a teammate's.
   */
  unitsHeld?(): Promise<readonly string[]>;
  /**
   * The passages kept offline here whose own recordings are not all here, at least one recorded (2026-11-30): with a
   * teammate's `units-held` list, the room's `unitsWanted`, so a teammate holding them is worth a session.
   */
  keptLacking?(): Promise<readonly string[]>;
  /**
   * The library files this phone's kept passages need and lack (2026-12-01): their guides' files and their source chapters
   * by hash, and the study files their guides name by address. With a teammate's `lib-held` list (`nearbyLibHeld`), the
   * room's `libraryWanted`, so a teammate holding them is worth a session. Absent, none.
   */
  libraryLacking?(): Promise<{ files: readonly string[]; links: readonly string[] }>;
  /**
   * The files of the passages the person asked to save from a teammate's phone now, on the Map (2026-11-30): this phone
   * asks for them before any other, and outside the session's limit of file bytes (`fileBytes`). Absent or empty, none.
   */
  asked?(): Promise<ReadonlySet<string>>;
  /** Moves the files through the language session's nearby worker (`nearbyFiles`); absent, the session fetches them one by one itself. */
  /** `short`: library files and files named by address that waited for want of room (a library file never makes room). */
  take?(job: NearbyFetchJob): Promise<{ noRoom: boolean; short?: number }>;
  /**
   * Library files its language's documents name (`library-files`, 2026-11-24): a team's guides'
   * pictures and audio and its key words' audio, which land unmarked and never make room by deleting
   * (`WantedFile` group `reference`). Absent, this phone neither serves nor asks for them.
   */
  reference?: {
    /** Of these, the ones here that no recording in any language on this phone names (`keptIdsAnywhere`), so none is passed on as a library file. */
    held(hashes: readonly string[]): Promise<string[]>;
    /**
     * Of these, the ones not here that this phone takes (2026-12-09): a guide's file only when a kept passage of its
     * own needs it, a source's chapter only when one wants it, and a key-word list's audio unless it wears a cover.
     * `join`: a newcomer's on its join, from an inviter whose Hello names `join-work-set` and whose `lib-held` named
     * only the files of the passages it gave the newcomer to work on, and key words: every one not here.
     */
    lacking(files: readonly LibraryFile[], o?: { join?: boolean }): LibraryFile[];
    /**
     * Documents came `waitedMs` ago (2026-12-23): whether the app has worked out by now what its kept passages need of
     * them, as `lacking` reads it, or has had long enough. Absent, it has.
     */
    settled?(waitedMs: number): boolean;
    /** Where to read one to serve it, if `held` still says so. */
    serve(file: LibraryFile): Promise<{ uri: string; size: number } | null>;
    /** Of these held here, each one's size on this phone, where known (`lib-held-sizes`). Absent, none is said. */
    sizes?(hashes: readonly string[]): Promise<ReadonlyMap<string, number>>;
    /**
     * Whether this phone lacks any of these that its kept passages need: its guides' files, its source chapters, FIA's
     * files by address (review P3). Over a pipe, only such files bring the link that moves files up. Absent, none do.
     */
    neededLacking?(files: readonly LibraryFile[], urls: readonly string[]): Promise<boolean>;
    /**
     * Files documents name only by web address (FIA's), kept by address in the study folder. Their
     * bytes come on the teammate's word, and are fetched again from the address once online.
     * Absent, none move.
     */
    links?: {
      /** Of these addresses, the ones whose file is here. */
      held(urls: readonly string[]): Promise<string[]>;
      /** Of these addresses, the ones whose file is not here that a kept passage needs, or with `join` (as `lacking`'s) every one. */
      lacking(urls: readonly string[], o?: { join?: boolean }): Promise<string[]>;
      serve(url: string): Promise<{ uri: string; size: number } | null>;
      /** Of these addresses held here, each one's file's size on this phone, where known (`lib-held-sizes`). Absent, none is said. */
      sizes?(urls: readonly string[]): Promise<ReadonlyMap<string, number>>;
      /** Of these addresses, those not here whose source refused them, and when by this phone's clock (2026-12-01). */
      refused?(urls: readonly string[]): Promise<readonly { url: string; at: number }[]>;
      /** A teammate's phone said these addresses' source refused them: no teammate will bring them (2026-12-01). */
      noteRefused?(refused: readonly { url: string; at: number }[]): Promise<void>;
    };
  };
}

/** The files a session would take from its partner now, in order, and how to move one over its link. */
export interface NearbyFetchJob {
  list: readonly WantedFile[];
  /** One file over this session's link: rejects only when the link or the session ended. */
  fetch(file: WantedFile, stage: { stagingUri: string; maxBytes: number; minFreeBytes: number }): Promise<void>;
  linkUp(): boolean;
  /** Asked before each file: true stops the job (backups cut for a teammate waiting, section 5.11). */
  stop(file: WantedFile): boolean;
}

export interface NearbyGenerations {
  /** The generation of the key this session opened with. */
  sessionGen: number;
  /** This phone's entry for the language. */
  mine(): DiscoveryKey & { direct: boolean; certOrgSeq: number };
  orgSeqHere(): number;
  /** A hand-on that held: written at once. The session stays on the keys it opened with. */
  keep(handed: DiscoveryKey): Promise<void>;
}

export interface NearbyArrangeOptions {
  radio: Pick<NearbyRadio, 'host' | 'join'>;
  radios: Radios;
  /** Tried in this order, then the pipe. */
  order?: readonly Exclude<HostKind, 'bluetooth'>[];
}

/**
 * Why the ordinary steps did not follow a granted join's copy on its link (2026-11-24, review item
 * 14): `older`, the other phone's Hello named no `join-exchange`; `no-pieces`, the newcomer's own
 * pieces did not open or came short of what its Hello said; `left`, the newcomer's person left
 * first. Only the newcomer can tell the last two, and it says any of them only after a whole copy.
 * The inviter says `older` only once the newcomer has ended, with `bye` `done`, a copy the inviter
 * gave every state part of: never for a copy that dropped or one it gave short.
 */
export type NearbyJoinExchangeSkip = 'older' | 'no-pieces' | 'left';

export type NearbySessionEnd =
  | { how: 'done' }
  /** Before any message: an opening that did not check, on either side. Nothing was said. */
  | { how: 'silent' }
  /** The initiator's opening drew no reply by the deadline. */
  | { how: 'no-answer' }
  | { how: 'said'; reason: ByeReason; detail?: string }
  /** `why`: the newcomer's phone could not keep the starting copy (2026-12-23). */
  | { how: 'heard'; reason: ByeReason; why?: 'not-kept' }
  | { how: 'dropped' }
  | { how: 'stalled' }
  /**
   * This phone failed, not the teammate: its store, or a copy it could not keep. `error` says at which step, with the error's
   * class and any code, as `copy:CopyNotKept` or `events:Error:sqlite13` (2026-12-23), never its message: the class alone read `Error`.
   */
  | { how: 'failed'; error: string };

/**
 * Where a session's time went and how much crossed the radio, for diagnostics (2026-12-23): a session said only how long it
 * took in all, so why one of 26 files took three minutes could not be told. Measures alone, never what moved or with whom.
 */
export interface NearbySpent {
  /** Bringing up the link that moves files, every attempt together. */
  linkUpMs: number;
  /** Documents: a starting copy and the library documents, asked for and answered. */
  docsMs: number;
  /** Files, from the first list of what each holds to the last one in. */
  filesMs: number;
  /** This phone's own work, such as reading its library, however many at once. It falls inside the others and between them. */
  ownMs: number;
  /** Bytes of files that came, kept or not, and that went. */
  filesIn: number;
  filesOut: number;
  /** Bytes of everything else that came and went, as it crossed the radio: work, lists and documents. */
  textIn: number;
  textOut: number;
}

export const emptySpent = (): NearbySpent => ({ linkUpMs: 0, docsMs: 0, filesMs: 0, ownMs: 0, filesIn: 0, filesOut: 0, textIn: 0, textOut: 0 });

/** Plain data for the screen. */
export interface NearbySessionReport {
  role: NearbyRole;
  ended: NearbySessionEnd;
  /** Who was met; `name` only from a two-link chain, which names someone let in offline before the server knows them (14.1, 5, "Teammates"). */
  peer: { installKey: string; profileId: string; deviceId: string; tag: string; name?: string } | null;
  /**
   * The names checked chains gave people let in offline, from Hello, batches and holdings entries
   * (`chainNameOf`, 2026-11-24, review item 12): a teammate's work shows under their name on every
   * phone that carries it, not only on the one they met. At most `NEARBY_NAMES_REPORTED`, one each.
   */
  names: NearbyChainName[];
  /** The tag worked out from a chain that checked, when the read gate or the tag heard then refused it: the room does not pick that phone again. */
  refusedTag: string | null;
  /** Their hello said a range this build shares nothing with: get a newer app from a teammate or the store. */
  newerAppNeeded: boolean;
  /** Their clock and this phone's differ by over five minutes. */
  clockOff: boolean;
  /** The link that moved the work. */
  linkKind: NearbyLink['kind'] | null;
  /** Attempts in the plan moved past before the link that held, or before it ended (`arrangePlan`). */
  fallbacks: number;
  /** The nearby module's code on the error it ended on, for diagnostics; null for any other end. */
  code: NearbyDiagCode | null;
  /**
   * The nearby module's code of the last attempt at Wi-Fi Direct, a hotspot or awdl that would not come up while it was the
   * one tried, for diagnostics (2026-12-04): a session that fell back to Bluetooth says why. Null when none failed with a code.
   */
  upCode: NearbyDiagCode | null;
  signed: NearbySigned | null;
  got: { pages: number; events: number; refused: number; droppedPages: number; overBudget: number; counted: number };
  sent: { batches: number; claims: number; events: number; skipped: number };
  /** `wanted`: over a pipe with `files-when-wanted`, what each phone said it wanted (review P3); absent otherwise. */
  /**
   * `capped`: this phone stopped asking at its limit of file bytes for the session (`fileBytes`, 2026-11-25). `turn`: it stopped
   * with files still to ask for, so that a phone that waits could go next (`turnMs`).
   */
  /**
   * `waiting`, from 2026-12-08: files were wanted and no Wi-Fi link could carry them. About how many this phone would have
   * taken and given (`mine`) and the other (`theirs`), as each said in `wants`, and whose tap would bring a link up
   * (`tap`). `wifi`, from 2026-12-21: no tap alone brings one, and one of the two is an iPhone, which cannot tell that its
   * Wi-Fi is off. `limit`: the tier of `fileBytes` this session ran under, for diagnostics.
   */
  files: {
    got: number; served: number; answeredNo: number; toldNo: number; failed: number; noRoom: boolean; cutBackups: boolean; capped: boolean; turn?: true; wanted?: { mine: boolean; theirs: boolean };
    waiting?: { mine: number; theirs: number; tap: NearbyTapNeed; wifi?: true }; limit?: NearbyFileLimit;
    /** On a newcomer's join, the first backup is next: the files of the work it was given are in (2026-12-09). */
    backupsBegan?: true;
  };
  /** This phone made a hotspot under the switch for a partner whose person tapped (2026-12-08). */
  hostedForRun?: true;
  holdings: { taken: number; dropped: number; sent: number };
  /** A sender said it could not send all it knows of: older work will come from the server. */
  older: boolean;
  /** Every author whose newest stamp on a page was far ahead, as this phone's client has kept them since it opened, for the screen's line. */
  farAhead: readonly { actorId: string; hlc: string }[];
  /**
   * Of them, the authors this session took work from stamped far ahead: new to that list, or a newer stamp on it, for
   * diagnostics (2026-12-04). The list is the client's running total, which every later session repeated.
   */
  farAheadTaken: number;
  /** A newer generation came and held. The room restarts Find when this ends. */
  handedKey: DiscoveryKey | null;
  handedKeyRefused: number;
  revokedTaken: number | null;
  revokedDropped: number;
  /** Both final summaries, when it ended with `done`. */
  finals: { mine: string; theirs: string } | null;
  /** A verified session committed events or files: the room's idle clock restarts on this and nothing else. */
  changed: boolean;
  /**
   * On a QR link: the two pictures, whether the grant went or came, and why not. `exchange`: the
   * newcomer's copy was whole and the ordinary steps began on the link after it (2026-11-24), so a
   * drop from then on cut only work newer than the copy, which any teammate or the server brings;
   * `exchangeSkip`, why they did not, when it is known. `copyWhole`, the inviter's: the newcomer,
   * on a build that names `join-exchange` and so sets its person once the passages are filled,
   * asked for names or documents, so its copy was whole, and a drop from then on cut only those
   * and what follows them (2026-11-24, review item 3).
   */
  join: { pictures: [number, number] | null; granted: boolean; refused: string | null; exchange: boolean; exchangeSkip: NearbyJoinExchangeSkip | null; copyWhole?: true } | null;
  /** The two phones run another reducer or lines version: no starting copy moves, and the screen names the file needed. */
  versionsDiffer: boolean;
  /** What this phone took of a starting copy, and why a teammate gave no more. */
  copy: StartingCopyTaken | null;
  copyRefused: string | null;
  /**
   * This phone could not keep the copy a teammate was giving it (2026-12-23): no other teammate can finish it either, so the
   * new person's screen stops looking and says what to do, and `bye` tells the inviter.
   */
  copyNotKept?: true;
  /**
   * A phone was turned away `busy`, by this phone or the other, while the two talked (`final`'s `waiting`, 2026-12-23): the
   * room leaves this teammate alone for a moment, so that phone goes next.
   */
  someoneWaits?: true;
  /**
   * Parts of a starting copy this phone sent, asks it answered with `copy-no`, and why it gave no
   * organization or language, which leaves the copy short. `progress`, once the sender knows what a
   * newcomer with nothing asks for: how far the copy has gone, in characters (Let someone in's bar,
   * 2026-11-25).
   */
  copyServed: { parts: number; no: number; stateRefused: CopyNoReason | null; progress?: CopyProgress };
  /**
   * Parts of a starting copy this phone took: each `copy-part` answering one of its asks. The newcomer's screen counts
   * these, as the inviter's counts `copyServed.parts`, so the two say the same (2026-12-16). Before, it counted
   * everything that moved on the link, its own asks too, and showed about twice the inviter's number.
   */
  copyTaken: { parts: number };
  spent: NearbySpent;
  /** What this phone took of the library documents its language uses, as any member (`library`), or null when it asked for none. */
  topUp: LibraryDocsTaken | null;
  /** With `library-files` on both sides: library files this phone said it holds, how many of theirs it could use, and how many it got and served. */
  /** `short`: library files and files named by address the other held that waited for want of room on this phone. */
  libraryFiles: { held: number; theirs: number; got: number; served: number; short: number } | null;
  /** Between phones that both said `units-held` (2026-11-30): how many passages held whole this phone said, and heard. */
  unitsHeld?: { said: number; heard: number };
  /** Between phones that both said `doc-sizes` (2026-12-11): how many items' sizes this phone asked for and was answered. */
  sizesAsked?: number;
  /**
   * The documents this phone lacks were worked out again once the events were in, and they named one no ask before them
   * covered, or a top-up or copy stopped at a bound (2026-11-24, review item 15): the pair is not recorded as finished,
   * so the room picks it again and the next session asks for the rest, and then for their files.
   */
  docsAgain: boolean;
  /**
   * Every change and file either phone wanted came across, both ways, with none failed, capped, cut for a waiting teammate
   * or short of room; or neither phone wanted a file (2026-12-08). Since the rest of the documents come after the files
   * (2026-12-07), a session cut later still shared the work, and Share nearby says so rather than "Did not finish"
   * (docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md, amended). Absent until then.
   */
  workDone?: true;
}

/** Whose tap would bring up a Wi-Fi link two phones could not make by themselves (`files.waiting`, 2026-12-08). */
export type NearbyTapNeed = 'here' | 'there' | 'either' | null;

/** Which of the switch's limits on file bytes a session ran under (`fileBytes`, 2026-12-08): `mid` and `low` battery. */
export type NearbyFileLimit = 'mid' | 'low';

/** Who hosts what, in the order tried, ending with the pipe (5.12, The short Bluetooth exchange). Both sides work this out from `arrange`, so they agree. */
export interface NearbyAttempt {
  kind: HostKind;
  host: NearbyRole;
  band5: boolean;
  /** The other joins with a question to its person, an iPhone's, so the attempt has `askMs` (`ONE_ASK_ABILITY`). */
  asks?: true;
}

/**
 * Why an inviter's session refused a newcomer (`join.refused`) when its pass has let in `maxUses`
 * people already (2026-11-24, review item 7): teammates keep at most that many newcomers' keys
 * under one pass, and the server refuses the rest at first contact.
 */
export const NEARBY_PASS_USED_UP = 'pass used up';

/** The names one session reports at most (`names`): far above a team, so a flood of newcomers' chains costs a few bytes. */
export const NEARBY_NAMES_REPORTED = 64;

/** Hello's ability that says this phone's plan lets a phone that cannot host join a Wi-Fi Direct group as a plain client (phase 5). */
export const JOIN_DIRECT_ABILITY = 'join-direct';
/**
 * With an iPhone, this phone makes one Wi-Fi Direct group and not two, and gives each network the iPhone joins `askMs`
 * (2026-12-23). iOS asks "wants to join Wi-Fi network" for every network, and the time ran while the question stood on
 * the screen: in Carl's test two attempts ran out and a third worked, each with a question of its own. Both must say it,
 * since both work the attempts and their times out alike.
 */
export const ONE_ASK_ABILITY = 'one-ask';
/**
 * This phone answers `copy-ask` `held` and serves the library documents its language uses of every
 * format (2026-11-24): with `starting-copy` on the same versions, and with `library` on any.
 */
export const COPY_LIBRARY_ABILITY = 'copy-library';
/**
 * This phone answers `copy-ask` `labels` (2026-11-24, review item 13): the names its language's library items go by
 * in a language, from what it keeps. Asked only of a phone that names it, since an older one ends the session on a
 * part it does not know.
 */
export const COPY_LABELS_ABILITY = 'copy-labels';
/**
 * This phone answers `copy-ask` `shared` (2026-11-24, review item 9): the rows of the Bibles other organizations share
 * that its team reads, and serves their documents as the language's own. Asked only of a phone that names it.
 */
export const COPY_SHARED_ABILITY = 'copy-shared';
/**
 * This phone takes documents after the events over the Bluetooth pipe, and serves a teammate's asks until its `done`
 * (2026-11-24, review P4): on a slow link the events go first, and documents only within their share. When both name
 * it on a pipe, both do; else documents come before Have, as an older phone expects.
 */
export const DOCS_AFTER_EVENTS_ABILITY = 'docs-after-events';
/**
 * Over a Bluetooth pipe this phone brings the link that moves files up only when either phone wants files after the
 * events, or a starting copy now (`arrange`'s `soon`), and leaves holdings for that link (2026-11-24, review P3): before,
 * every session formed a Wi-Fi Direct group first, even one that moved a few KB of events. Both must say it.
 */
export const FILES_WHEN_WANTED_ABILITY = 'files-when-wanted';
/**
 * This phone asks for the few documents its language is set up with where it asked for every document before
 * (`docs-after-events` says where), and for the rest of its list after the files, and answers a teammate's asks until
 * both have said `done`, which then comes before the holding a link that moved files sends (2026-12-07, LAN-388): over
 * the Bluetooth pipe a language's guides and Bible books held a session for a minute before either phone said it wanted
 * files, and sessions cut by then never moved a recording; over Wi-Fi they went before the events, with no limit. Both
 * must say it; else the documents go where `docs-after-events` puts them, as an older phone expects.
 */
export const DOCS_AFTER_FILES_ABILITY = 'docs-after-files';
/**
 * After the rest of the documents, on a link that moves files, this phone says again whether it wants files (`wants`):
 * those the documents just named, of what the other's `lib-held` said it holds; and if either does, both ask and serve
 * once more before `done` (2026-12-23). Before, a guide's pictures and audio waited for the next session: on an iPhone,
 * another "wants to join Wi-Fi network". Only with `docs-after-files` and `library-files`, and both must say it.
 */
export const FILES_AFTER_DOCS_ABILITY = 'files-after-docs';
/**
 * This phone moves a few short recordings over the Bluetooth pipe itself (`short-ask`, 2026-12-29), where the only faster
 * link would ask an iPhone's owner to join a network, or none comes up. Both phones must say it, and both work out alike
 * whether these are few enough (`shortFilesBytes`): a build that changes that limit needs a new name for this.
 */
export const SHORT_FILES_ABILITY = 'short-files';
/**
 * This phone reads messages packed for the Bluetooth pipe (2026-12-11, nearbyPack.ts): the long ones come to about half
 * their size. Sent packed only over the pipe, and only when both phones name it; an older phone reads one as malformed.
 */
export const PACKED_ABILITY = 'packed';
/**
 * This phone answers `copy-ask` `sizes` (2026-12-11, docs/offline-content-plan.md section 6): for one item, the size
 * by type of each document below it that it holds, and what it holds of their files. A phone whose person left an
 * item out of what downloads holds none of its documents, and asks a teammate that names this, over a link that moves
 * files, so "Download from Sam's phone" can list the item with what Sam's phone has. Asked only of a phone that names
 * it, since an older one ends the session on a part it does not know.
 */
export const DOC_SIZES_ABILITY = 'doc-sizes';
/** The characters of documents one session takes over the Bluetooth pipe (20 to 70 KB/s), past which the rest waits for the next. */
export const NEARBY_TOP_UP_PIPE_CHARS = 256 * 1024;

/**
 * The most file bytes a session moves with one teammate while LangQuest is open, both ways together
 * (docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md): about 100 minutes of
 * recordings. Files go most wanted first, and the rest wait for the next meeting. Share nearby, which
 * the person opened to spend the time, and a join have no limit. Checked against what has moved,
 * never a file's size before it moves (mostly not known), so a session always moves at least one file
 * and can go past it by the few on their way at once (`NEARBY_WORKER.concurrency`).
 */
export const NEARBY_OPEN_FILE_BYTES = 100 * 1024 * 1024;
/**
 * This phone says in step 7 which library files it holds (`lib-held`), serves them, and asks for
 * those it lacks (2026-11-24). Only when both phones name it, and only on a link that moves files.
 */
export const LIBRARY_FILES_ABILITY = 'library-files';
/**
 * With `library-files`, this phone says on its first `lib-held` which addresses its documents name that their source
 * refused, and takes a teammate's word for the same (2026-12-01): a newcomer let in offline never asked the source, and
 * waited for those files on every passage. Only when both phones name it.
 */
export const LINKS_REFUSED_ABILITY = 'links-refused';
/**
 * With `library-files`, each `lib-held` says beside each file its size on this phone, and a phone keeps a teammate's
 * sizes with its list (2026-12-16). FIA's guides and key words name their files without a size, so a newcomer let in
 * offline, which never asked the server, could size none of what a teammate's phone would bring. Only when both phones
 * name it.
 */
export const LIB_HELD_SIZES_ABILITY = 'lib-held-sizes';
/**
 * After the events and before `wants`, on any link, each phone says which library files it holds and each one's size
 * (`lib-print`, `lib-list`, 2026-12-29), and only once its list changed since the other last heard it. `lib-held` goes only
 * over a link that moves files, so two phones that never needed one never learned what each other held: a book downloaded on
 * one was never offered on the other (docs/decisions/2026-12-29-phones-say-what-they-hold-over-bluetooth-too.md). Never on a
 * join. Only when both phones name it.
 */
export const LIBRARY_LIST_ABILITY = 'lib-list';
/**
 * After `done` and before `final`, each phone says which passages it holds whole (`units-held`, 2026-11-30), and keeps the
 * other's list under its install key, for the Map. Only when both phones name it; a phone that names it and meets one that
 * does not keeps an empty list for it, so the room does not meet it again only to ask.
 */
export const UNITS_HELD_ABILITY = 'units-held';
/**
 * On a QR link (2026-11-24, review item 2): after a whole starting copy the newcomer sends `have`,
 * and the two phones run the ordinary steps on the same link (have, holdings, events, files when
 * both say `files`, done), so the newcomer holds what the inviter's phone holds, not only its last
 * checkpoint. Only when both Hellos name it: an older inviter waits for `bye` after the copy, and an
 * older newcomer sends it. A newcomer names it, and `files` with it, before the grant.
 */
export const JOIN_EXCHANGE_ABILITY = 'join-exchange';
/**
 * On a QR link (Carl, 2026-12-09): the inviter's `lib-held` names only the library files of the
 * passages it gave the newcomer to work on (`NearbyJoinInviter.keptLibrary`) and key words' audio,
 * so the join brings that book's guides and no other's. A newcomer whose inviter names it takes all
 * of them, as its kept passages' (`reference.lacking`'s `join`), since its app has not yet worked out
 * what they need; with an older inviter it takes only what any phone takes. A newcomer's files then
 * bring its source chapters before backups, and its report says when backups begin
 * (`files.backupsBegan`), once its work's files are in.
 */
export const JOIN_WORK_SET_ABILITY = 'join-work-set';

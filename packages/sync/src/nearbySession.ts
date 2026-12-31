import { CLOCK_AHEAD_TOLERANCE_MS, LINES_VERSION, NEARBY_PROTOCOL, pickProtocol, REDUCER_VERSION } from '@langquest-next/core';
import {
  base64urlEncode, certificateSignedAt, checkChain, handedKeyHolds, holdingsFilesHash, holdingsText, isBase64url, issueInviteLink, joinPictures, mergeHoldings, NEARBY_BUDGET,
  NEARBY_HOLDINGS_MAX_FILES, NEARBY_HOLDINGS_MAX_KEYS, NEARBY_OPENING_I_BYTES, NEARBY_OPENING_R_BYTES, nearbyBytes, newcomerProfileId, parseRevocationList,
  proofText, signedBy, summaryOf, summaryText, withMyHolding,
  type ChainLink, type DiscoveryKey, type HoldingEntry, type Holdings, type InviteLink, type RevocationList, type WorkerLink
} from '@langquest-next/core/nearby';
import { arrangePlan, bringUp, mayHandOn } from './nearbyArrange';
import { libraryFilesNamed } from './nearbyCopy';
import { NearbyCopyStep } from './nearbyCopyStep';
import { nearbyCodeOf } from './nearbyDiagCodes';
import { NearbyFilesStep } from './nearbyFilesStep';
import { chainAsSigned, chainNameOf, type NearbyChainName, type NearbyIntake, type NearbyPage } from './nearbyIntake';
import { isJoinOnlyKeep, type NearbyJoinGranted, type NearbyJoinInviter, type NearbyJoinNewcomer, type NearbyJoinOwn } from './nearbyJoinPorts';
import { nearbyDayOf, nearbyFirstDayWithin } from './nearbyKeep';
import type { NearbyCrypto, NearbyLink } from './nearbyLink';
import { checkOpeningI, checkOpeningR, findTagOf, makeOpeningI, makeOpeningR, openingKeyOf, openingPinOf, sameBytes, sessionKeysOfI, sessionKeysOfR, type NearbySessionKeys } from './nearbyOpening';
import { packable, packMessage } from './nearbyPack';
import { NEARBY_HOST_FOR_RUN_MS, NEARBY_SESSION_DEFAULTS, type NearbySessionOptions, type NearbySessionTunables } from './nearbySessionOptions';
import {
  COPY_LABELS_ABILITY, COPY_LIBRARY_ABILITY, COPY_SHARED_ABILITY, DOC_SIZES_ABILITY, DOCS_AFTER_EVENTS_ABILITY, DOCS_AFTER_FILES_ABILITY, FILES_AFTER_DOCS_ABILITY, FILES_WHEN_WANTED_ABILITY,
  JOIN_DIRECT_ABILITY, JOIN_EXCHANGE_ABILITY, JOIN_WORK_SET_ABILITY, LIB_HELD_SIZES_ABILITY, LIBRARY_FILES_ABILITY, LIBRARY_LIST_ABILITY, LINKS_REFUSED_ABILITY, NEARBY_NAMES_REPORTED, NEARBY_PASS_USED_UP,
  ONE_ASK_ABILITY, PACKED_ABILITY, SHORT_FILES_ABILITY, UNITS_HELD_ABILITY,
  emptySpent, type ByeReason, type HaveMessage, type HelloMessage, type HoldingsMessage, type NearbyAttempt, type NearbyRole, type NearbySessionEnd, type NearbySessionReport,
  type NearbyTapNeed, type Radios
} from './nearbySessionTypes';
import { HeardBye, isDrop, SayBye, type NearbyStepWire } from './nearbyStep';
import { encodeMessage, NEARBY_GRANT_KEPT_MAX, NEARBY_HOLDINGS_MESSAGE_FILES, parseMessage, type Message } from './nearbyWire';
import { diagCodeOf, errorName } from './syncRecords';
import { OfflineError, passIdOfChain } from './types';

/**
 * One talk between two phones, over any `NearbyLink` (docs/nearby-sync-plan.md 5.3, 5.12).
 *
 * A nearby phone is not a server, so nothing here confirms anything or moves a cursor, and
 * everything off the link is hostile. Each direction streams at once and nothing waits for
 * an acknowledgement: what a side sends and what it reads are never one task, so two phones
 * that both fill their queues still drain each other. A page commits whole, one at a time,
 * through the port, and the link is never awaited inside the stream's turn because this file
 * cannot reach it. A dropped link anywhere is a clean end, and the next session resumes from
 * the vector. `run` never rejects: everything a screen needs comes back as plain data.
 */

/** The parts one holdings entry takes at most, and one more. */
const HOLDINGS_PARTS_MAX = Math.ceil(NEARBY_HOLDINGS_MAX_FILES / NEARBY_HOLDINGS_MESSAGE_FILES) + 1;

/** How many times within the stall limit the session looks whether anything moved: a phone that went is noticed at most a sixth past it (2026-12-23). */
const STALL_LOOKS = 6;

const emptyReport = (role: NearbyRole): NearbySessionReport => ({
  role, ended: { how: 'dropped' }, peer: null, names: [], refusedTag: null, newerAppNeeded: false, clockOff: false, linkKind: null, fallbacks: 0, code: null, upCode: null, signed: null,
  got: { pages: 0, events: 0, refused: 0, droppedPages: 0, overBudget: 0, counted: 0 },
  sent: { batches: 0, claims: 0, events: 0, skipped: 0 },
  files: { got: 0, served: 0, answeredNo: 0, toldNo: 0, failed: 0, noRoom: false, cutBackups: false, capped: false },
  holdings: { taken: 0, dropped: 0, sent: 0 },
  older: false, farAhead: [], farAheadTaken: 0, handedKey: null, handedKeyRefused: 0, revokedTaken: null, revokedDropped: 0, finals: null, changed: false,
  join: null, versionsDiffer: false, copy: null, copyRefused: null, copyServed: { parts: 0, no: 0, stateRefused: null }, copyTaken: { parts: 0 }, spent: emptySpent(), topUp: null,
  libraryFiles: null, docsAgain: false
});

/** Phase 6's messages, each read only by a phone in the part that uses it, and otherwise as a message it does not know. */
const JOIN_MESSAGES: ReadonlySet<Message['t']> = new Set<Message['t']>(['join-ask', 'join-grant']);
const COPY_ANSWERS: ReadonlySet<Message['t']> = new Set<Message['t']>(['copy-part', 'copy-no']);

/** The organization and language a grant's invite link names through its pass, before the chain is checked; null when it has none. */
function grantPassOf(chain: readonly ChainLink[]): { orgId: string; languageId: string } | null {
  const body = (chain[1] as { kind?: unknown; body?: { pass?: { body?: { orgId?: unknown; languageId?: unknown } } } } | undefined);
  const pass = body?.kind === 'invite@1' ? body.body?.pass?.body : undefined;
  return pass && typeof pass.orgId === 'string' && typeof pass.languageId === 'string' ? { orgId: pass.orgId, languageId: pass.languageId } : null;
}

/** The class of an error of this phone's own, with its code when it carries one, never its message: `Error:sqlite13`. */
const failureOf = (err: unknown): string => {
  const code = diagCodeOf(err);
  return `${errorName(err)}${code !== undefined ? `:${code}` : ''}`;
};

export class NearbySession {
  /** Replaced once, on a newcomer, by its own pieces after the grant and after a whole copy (`takeOwn`): never on any other phone. */
  private opt: NearbySessionOptions;
  /** What this phone's Hello said it can: both sides work out from the two Hellos what the session does. */
  private myCan: readonly string[] = [];
  private readonly tune: NearbySessionTunables;
  private readonly crypto: NearbyCrypto;
  private readonly report: NearbySessionReport;
  private link: NearbyLink;
  private keys: NearbySessionKeys | null = null;
  private secured = false;
  private over = false;
  private stopped = false;
  private stalled = false;
  private haveDone = false;
  private arranged = false;
  /** This phone makes a hotspot under the switch for a partner whose person tapped (`arrange`, 2026-12-08). */
  private hostsForRun = false;
  /** When `run` began, by the session's clock: a hotspot made for a tapped partner ends the session `hostForRunMs` after. */
  private startedAt = 0;
  private reading: Promise<Message> | null = null;
  private lastMoved = 0;
  /** Local work and files say nothing while they run, so the stall clock waits. */
  private localWork = 0;
  /**
   * The inviter of a join both Hellos say goes on after the copy, once the copy's state is all
   * given: the newcomer keeps its documents and opens its own language before its `have`, which the
   * link does not show, so its silence gets a file's time rather than a message's (2026-11-24).
   */
  private newcomerOpening = false;
  private revoked: { signed: { text: string; kid: string; sig: string }; list: RevocationList } | null = null;
  private holdings: Holdings = new Map();
  /** A message read while waiting on a copy's answer, kept for the step it belongs to. */
  private readonly stash: Message[] = [];
  /** Starting copies and library documents, both ways (`NearbyCopyStep`). */
  private readonly copyStep: NearbyCopyStep;
  /** Step 7 and the passages held whole (`NearbyFilesStep`). */
  private readonly filesStep: NearbyFilesStep;

  constructor(options: NearbySessionOptions) {
    this.opt = options;
    this.tune = { ...NEARBY_SESSION_DEFAULTS, ...options.tunables };
    this.crypto = options.crypto;
    this.link = options.link;
    this.report = emptyReport(options.role);
    if (options.fileLimit) this.report.files.limit = options.fileLimit;
    const wire: NearbyStepWire = {
      opt: () => this.opt, crypto: this.crypto, report: this.report, link: () => this.link, myCan: () => this.myCan, theirHello: () => this.theirHello,
      send: (m) => this.send(m), next: () => this.next(), took: () => { this.reading = null; }, take: () => this.take(), takeLink: () => this.takeLink(),
      expect: (t) => this.expect(t), stash: this.stash, local: (work) => this.local(work), moved: () => this.moved()
    };
    this.copyStep = new NearbyCopyStep(wire, () => this.heldPlan !== null || this.wantsAgain);
    this.filesStep = new NearbyFilesStep(wire, { holdings: () => this.holdings, linkUp: () => !this.over && !this.stopped && !this.stalled, tune: this.tune });
  }

  /** Ends with `bye` `stopped` where anything can be said, and the next session resumes from the vector. */
  stop(): void {
    if (this.over || this.stopped) return;
    this.stopped = true;
    void this.lastWords('stopped');
  }

  async run(): Promise<NearbySessionReport> {
    // The client's list of authors stamped far ahead as this session began: diagnostics count only what it adds (2026-12-04).
    const aheadBefore = new Map(this.opt.port.nearbyFarAhead.map((f) => [f.actorId, f.hlc]));
    this.startedAt = this.opt.time.now();
    try {
      if (await this.open()) {
        void this.watch();
        await this.steps();
        this.report.ended = { how: 'done' };
      }
    } catch (err) {
      await this.settle(err);
    } finally {
      this.over = true;
      if (this.hostsForRun && this.report.linkKind === 'hotspot') this.report.hostedForRun = true;
      this.report.farAhead = [...this.opt.port.nearbyFarAhead];
      this.report.farAheadTaken = this.report.farAhead.filter((f) => aheadBefore.get(f.actorId) !== f.hlc).length;
      await this.closeQuietly(this.link);
    }
    return this.report;
  }

  private async steps(): Promise<void> {
    if (this.opt.join) return this.joinSteps(this.opt.join);
    this.step = 'hello';
    await this.hello();
    this.step = 'prepare';
    await this.prepare();
    this.step = 'link';
    await this.arrange();
    this.step = 'copy';
    // Phase 6: a copy asked of a teammate after an ordinary Hello comes between steps 2 and 4, and so do documents any member lacks.
    this.report.linkKind = this.link.kind;
    await this.timed('docsMs', () => this.copyStep.askCopy());
    // Both say `docs-after-files` (2026-12-07): where every document went, only the few the language is set up with.
    const split = this.copyStep.docsAfterFiles();
    const asks = !this.report.copy;
    this.step = 'docs';
    if (asks && !this.copyStep.docsLater()) await this.timed('docsMs', () => this.copyStep.topUp(split ? 'setup' : 'whole'));
    let moveFiles = this.movesFiles();
    this.step = 'events';
    const them = await this.have();
    if (moveFiles) await this.holdingsStep(them);
    await this.eventsStep(them);
    this.step = 'docs';
    // On the Bluetooth pipe, documents after the events, within their share (review P4).
    if (asks && this.copyStep.docsLater()) await this.timed('docsMs', () => this.copyStep.topUp(split ? 'setup' : 'whole'));
    if (!split) await this.timed('docsMs', () => this.copyStep.docsAfterEvents());
    this.step = 'files';
    // What each phone holds of the library, before either says what it wants of the other (2026-12-29).
    if (this.filesStep.saysLists()) {
      const late = this.copyStep.docsServedLate();
      await this.filesStep.listStep(() => this.readUntil('lib-print', (m) => (late && m.t === 'copy-ask' ? this.copyStep.serveCopy(m) : Promise.reject(new SayBye('protocol', `${m.t} before lib-print`)))));
    }
    // The link that moves files, held back until now: up only if either phone wants files (review P3).
    if (this.heldPlan) {
      moveFiles = await this.linkIfWanted();
      if (moveFiles) await this.holdingsStep(them);
    }
    if (moveFiles) await this.timed('filesMs', () => this.filesStep.run());
    if (this.workAcross(moveFiles || this.shortDone)) this.report.workDone = true;
    // The rest of the language's documents last, over whatever link the files left (2026-12-07, LAN-388): guides and
    // Bible books for passages nobody here keeps never hold up the recordings.
    if (split) {
      this.step = 'docs';
      this.wantsAgain = moveFiles && this.filesStep.roundAfterDocs();
      await this.timed('docsMs', async () => {
        if (asks) await this.copyStep.topUp('rest');
        await this.copyStep.docsAfterEvents();
      });
      if (this.wantsAgain) await this.filesAfterDocs();
    }
    this.step = 'end';
    await this.doneStep(moveFiles);
  }

  /** Where the session stands, for the record of a failure of this phone's own (`ended.error`). */
  private step: 'open' | 'hello' | 'prepare' | 'link' | 'join' | 'copy' | 'docs' | 'events' | 'files' | 'end' = 'open';

  /** The other phone may say `wants` a second time while this one still asks for documents (`files-after-docs`). */
  private wantsAgain = false;

  /**
   * After the rest of the documents (`files-after-docs`, 2026-12-23): the files the documents of this session name move on
   * the same link, where they waited for the next session. Each phone says whether it wants any once it has asked for all
   * the documents it will, so by both `wants` neither has more to ask; a phone no document came to wants none.
   */
  private async filesAfterDocs(): Promise<void> {
    const came = (this.report.topUp?.kept ?? 0) > 0 || !!this.report.copy;
    const count = came ? await this.filesStep.afterDocs() : 0;
    const theirs = await this.sayWants(count > 0, count, true);
    this.wantsAgain = false;
    if (count > 0 || theirs.files) await this.timed('filesMs', () => this.filesStep.runAfterDocs());
  }

  /** Adds how long a step took to the report, cut short or not (`NearbySpent`). */
  private async timed<T>(step: 'linkUpMs' | 'docsMs' | 'filesMs', work: () => Promise<T>): Promise<T> {
    const began = this.opt.time.now();
    try {
      return await work();
    } finally {
      this.report.spent[step] += Math.max(0, this.opt.time.now() - began);
    }
  }

  /** Both say whether they want files; one still asking for documents is answered meanwhile, where `late`. */
  private async sayWants(files: boolean, count: number, late: boolean): Promise<Extract<Message, { t: 'wants' }>> {
    const [, theirs] = await Promise.all([
      this.send({ t: 'wants', files, count }),
      this.readUntil('wants', (m) => (late && m.t === 'copy-ask' ? this.copyStep.serveCopy(m) : Promise.reject(new SayBye('protocol', `${m.t} before wants`))))
    ]);
    return theirs;
  }

  /**
   * After the events and the files (2026-12-08): whether all the work went across. A session that moved files counts when
   * nothing was left over; one that moved none, only when both phones said they wanted none (`wants`), since a link that
   * could not move files leaves the recordings behind.
   */
  private workAcross(movedFiles: boolean): boolean {
    const { files } = this.report;
    if (!movedFiles) return files.wanted?.mine === false && files.wanted.theirs === false;
    return files.failed === 0 && !files.turn && !files.capped && !files.cutBackups && !files.noRoom;
  }

  /** Arranged and not yet brought up (review P3): the plan the two phones agreed on in `arrange`. */
  private heldPlan: readonly NearbyAttempt[] | null = null;

  /**
   * Each phone says whether it wants files; the link that moves them comes up only if either does (review P3). A
   * teammate still asking for documents (`docs-after-events`) is answered meanwhile. Answers whether files move.
   */
  private async linkIfWanted(): Promise<boolean> {
    const plan = this.heldPlan!;
    this.heldPlan = null;
    const { want: mine, count } = await this.local(() => this.wantsFiles()).catch(() => ({ want: true, count: 0 }));
    const theirs = await this.sayWants(mine, count, this.copyStep.docsServedLate());
    this.report.files.wanted = { mine, theirs: theirs.files };
    if (!mine && !theirs.files) return false;
    // A few short recordings go over Bluetooth before an iPhone's owner is asked to join a network for them, and where no
    // Wi-Fi link came up (2026-12-29). Two phones that make a Wi-Fi link by themselves do so, as before: it is quicker.
    const first = plan[0];
    const asksOrNone = !first || first.kind === 'bluetooth' || first.asks === true;
    if (asksOrNone && await this.shortFiles()) return false;
    this.link = await this.bringUp(this.link, plan);
    this.report.linkKind = this.link.kind;
    const moves = this.movesFiles();
    if (!moves && !asksOrNone && await this.shortFiles()) return false;
    // No Wi-Fi link could carry them: how many wait, and whose tap would bring one up, for the card that asks (2026-12-08).
    if (!moves) {
      const tap = this.tapWouldHelp();
      this.report.files.waiting = { mine: mine ? count : 0, theirs: theirs.files ? theirs.count ?? 0 : 0, tap, ...(tap === null && this.wifiMayBeOff() ? { wifi: true } : {}) };
    }
    return moves;
  }

  /** Whether short recordings over the pipe left nothing for Wi-Fi to bring (`NearbyFilesStep.runShort`). */
  private async shortFiles(): Promise<boolean> {
    if (!this.filesStep.shortFiles()) return false;
    const more = await this.local(() => this.wantsMore()).catch(() => true);
    this.shortDone = await this.timed('filesMs', () => this.filesStep.runShort(more));
    return this.shortDone;
  }

  /** Every recording either phone wanted and the other holds went over the pipe (`shortFiles`). */
  private shortDone = false;

  /** The radios both phones said in `arrange`, this phone's first. */
  private radiosSaid: { mine: Radios; theirs: Radios } | null = null;

  /**
   * After no Wi-Fi link came up (2026-12-08): whose tap would bring one, from what each phone said it could do once its
   * person taps (`joinsInRun`) and what the other makes for a partner that did (`hostsForRun`, or Wi-Fi Direct by name).
   * `here`, this phone's; `there`, the other's; `either`; null, no tap brings one, such as between two iPhones without
   * Apple's direct Wi-Fi, or when both already tapped.
   */
  private tapWouldHelp(): NearbyTapNeed {
    const said = this.radiosSaid;
    if (!said) return null;
    const hosts = (r: Radios) => r.hostsForRun === true || r.hotspot || r.directByName;
    const helps = (tapper: Radios, other: Radios) => tapper.run !== true && tapper.joinsInRun === true && hosts(other);
    const here = helps(said.mine, said.theirs);
    const there = helps(said.theirs, said.mine);
    return here && there ? 'either' : here ? 'here' : there ? 'there' : null;
  }

  /**
   * After no Wi-Fi link came up and no tap would bring one (2026-12-21): whether Wi-Fi may be off on one of the two with
   * neither able to say so. An app on an iPhone cannot read it; an Android can, and shares nothing until it is on. A phone
   * that makes no Wi-Fi Direct link by name is an iPhone, as `arrange` says it.
   */
  private wifiMayBeOff(): boolean {
    const said = this.radiosSaid;
    return said !== null && (!said.mine.directByName || !said.theirs.directByName);
  }

  /**
   * Whether files should move between the two now (review P3): this phone lacks a recording it needs or reviews, or a
   * teammate's backup the other is known to hold, or a library file its kept passages need; or it holds a file the
   * server lacks that the other is not known to hold, which is what a teammate keeps a backup of. Library files nobody's
   * kept passages need bring no link up by themselves.
   */
  private async wantsFiles(): Promise<{ want: boolean; count: number }> {
    const files = this.opt.files;
    if (!files) return { want: false, count: 0 };
    const peer = this.report.peer?.installKey ?? '';
    const theirs = new Set(this.holdings.get(peer)?.files ?? []);
    const wanted = await files.wanted(this.holdings);
    const held = await files.held();
    // About how many would move (2026-12-08): what this phone wants that the other is known to hold, and what it holds the
    // server lacks that the other is not known to hold. A want the other is not known to hold may be nobody's here.
    const count = wanted.filter((f) => theirs.has(f.hash)).length + held.filter((h) => !theirs.has(h)).length;
    if (count > 0 || wanted.some((f) => f.group !== 'backup')) return { want: true, count };
    return { want: await this.wantsMore(), count: 0 };
  }

  /** Whether this phone wants what only the link that moves files brings, beside recordings. */
  private async wantsMore(): Promise<boolean> {
    // Text it can bring that this phone's person switched on (2026-12-22): the documents come over that link too, after the files.
    const peer = this.report.peer?.installKey ?? '';
    if (peer && await this.opt.library?.wantsText?.(peer)) return true;
    const reference = this.opt.files?.reference;
    if (!reference?.neededLacking || !this.opt.library) return false;
    const named = await libraryFilesNamed(this.opt.library);
    // Only what the other's phone can bring, where it said what it holds: for a file nobody here has, Wi-Fi came up, or a
    // card asked for a tap, and nothing followed (2026-12-29).
    const { files, urls } = await this.filesStep.mayBring([...named.files.values()], named.links);
    return reference.neededLacking(files, urls);
  }

  /** Both sides work this out alike: the link, and what both said in `can`. */
  private movesFiles(): boolean {
    return this.link.canMoveFiles && !!this.opt.files && this.myCan.includes('files') && !!this.theirHello?.can.includes('files');
  }

  private async settle(err: unknown): Promise<void> {
    this.report.code = nearbyCodeOf(err) ?? null;
    if (err instanceof HeardBye) {
      // On a QR link the newcomer ends the copy with `bye` `done`: the inviter's side is done too.
      const joinDone = err.reason === 'done' && !!this.report.join?.granted;
      this.report.ended = joinDone ? { how: 'done' } : { how: 'heard', reason: err.reason, ...(err.why ? { why: err.why } : {}) };
      // An older newcomer ended a copy this phone gave whole, and nothing followed it because its app is older (2026-11-24,
      // review item 14). Not before: a copy that dropped, or one this phone gave short, says nothing of the steps after it.
      if (joinDone && this.opt.join?.as === 'inviter' && !this.joinExchange() && !this.report.copyServed.stateRefused) this.report.join!.exchangeSkip = 'older';
    } else if (err instanceof SayBye) {
      this.report.ended = { how: 'said', reason: err.reason, ...(err.detail ? { detail: err.detail } : {}) };
      await this.lastWords(err.reason);
    } else if (this.stalled) {
      this.report.ended = { how: 'stalled' };
    } else if (this.stopped) {
      this.report.ended = { how: 'said', reason: 'stopped' };
    } else if (isDrop(err)) {
      this.report.ended = (await this.lateBye()) ?? { how: 'dropped' };
    } else {
      this.report.ended = { how: 'failed', error: `${this.step}:${failureOf(err)}` };
      await this.lastWords('stopped', this.report.copyNotKept ? 'not-kept' : undefined);
    }
  }

  /** A link that went while this side was sending may still hold the other's last word, such as `busy`. */
  private async lateBye(): Promise<NearbySessionEnd | null> {
    if (!this.secured) return null;
    const heard = (async (): Promise<NearbySessionEnd | null> => {
      try {
        for (;;) await this.take();
      } catch (err) {
        return err instanceof HeardBye ? { how: 'heard', reason: err.reason, ...(err.why ? { why: err.why } : {}) } : null;
      }
    })();
    return Promise.race([heard, this.opt.time.sleep(this.tune.byeMs).then(() => null)]);
  }

  private async lastWords(reason: ByeReason, why?: 'not-kept'): Promise<void> {
    if (this.secured) {
      // A full queue must not hold the link open: the teammate's own stall deadline covers one who stops reading.
      await Promise.race([this.link.send(encodeMessage({ t: 'bye', reason, ...(why ? { why } : {}) })).catch(() => undefined), this.opt.time.sleep(this.tune.byeMs)]);
    }
    await this.closeQuietly(this.link);
  }

  private async closeQuietly(link: NearbyLink): Promise<void> {
    await link.close().catch(() => undefined);
  }

  /** While an iPhone's person may be reading the question to join, nothing moves for as long as an attempt has: the stall clock waits that much longer. */
  private askingMs = 0;

  private moved(): void {
    this.lastMoved = this.opt.time.now();
    this.opt.onProgress?.(this.report);
  }

  /** Looks more often than its limit, so a phone that went is noticed at about it. No timer of its own: only what `time` gives, so the fleet runs it on simulated time. */
  private async watch(): Promise<void> {
    this.lastMoved = this.opt.time.now();
    while (!this.over) {
      await this.opt.time.sleep(this.tune.stallMs / STALL_LOOKS);
      if (this.over) return;
      // A hotspot made under the switch for a tapped partner holds the session no longer than `hostForRunMs` (2026-12-08).
      if (this.hostsForRun && this.link.kind === 'hotspot' && this.opt.time.now() - this.startedAt >= (this.opt.hostForRunMs ?? NEARBY_HOST_FOR_RUN_MS)) {
        this.stop();
        await this.closeQuietly(this.link);
        return;
      }
      if (this.localWork > 0) continue;
      if (this.opt.time.now() - this.lastMoved >= (this.newcomerOpening ? this.tune.fileStallMs : this.filesStep.stallAfter() ?? this.tune.stallMs + this.askingMs)) {
        this.stalled = true;
        await this.closeQuietly(this.link);
        return;
      }
    }
  }

  /** When the own work under way began, the first of any at once. */
  private localSince = 0;

  private async local<T>(work: () => Promise<T>): Promise<T> {
    if (this.localWork === 0) this.localSince = this.opt.time.now();
    this.localWork += 1;
    try {
      return await work();
    } finally {
      this.localWork -= 1;
      if (this.localWork === 0) this.report.spent.ownMs += Math.max(0, this.opt.time.now() - this.localSince);
      this.moved();
    }
  }

  // ---- step 1: the opening -----------------------------------------------------

  /** True once both sides have proved they hold `kSess`. A phone that has not says nothing at all. */
  private async open(): Promise<boolean> {
    const opened = this.opt.role === 'i' ? await this.openAsInitiator() : await this.openAsResponder();
    if (!opened) return false;
    const { first } = opened;
    await this.link.secure(this.opt.role === 'i' ? { send: first.iToR, receive: first.rToI } : { send: first.rToI, receive: first.iToR });
    this.secured = true;
    this.keys = opened;
    if (this.opt.onOpened && !this.opt.onOpened()) throw new SayBye('busy');
    return true;
  }

  /** X25519MLKEM768, the only opening (docs/decisions/2026-12-10-nearby-opens-only-with-x25519mlkem768.md). A phone that cannot open it reads it as a stranger's and says nothing. */
  private async openAsInitiator(): Promise<NearbySessionKeys | null> {
    const { kSess, salt, pin } = this.opt.opening;
    const kOpen = openingKeyOf(this.crypto, kSess);
    const mine = makeOpeningI(this.crypto, kOpen, salt);
    await this.link.sendOpening(mine.bytes);
    const reply = await this.link.receiveOpening(NEARBY_OPENING_R_BYTES, this.tune.replyMs);
    if (reply === null) {
      this.report.ended = { how: 'no-answer' };
      return null;
    }
    const checked = checkOpeningR(this.crypto, kOpen, salt, mine.bytes, reply);
    // On a QR link, only the opening the code pinned: a rogue group that learned the secret from a photo of the code gets silence.
    const theirs = checked && (!pin || sameBytes(openingPinOf(this.crypto, checked.eph, checked.nonce), pin)) ? checked : null;
    const keys = theirs && sessionKeysOfI(this.crypto, kSess, mine, theirs);
    if (!keys) this.report.ended = { how: 'silent' };
    return keys;
  }

  private async openAsResponder(): Promise<NearbySessionKeys | null> {
    const { kSess, salt, seen, drawn } = this.opt.opening;
    const { openCloseMinMs: low, openCloseMaxMs: high } = this.tune;
    const started = this.opt.time.now();
    const [a, b] = this.crypto.randomBytes(2);
    const deadline = low + ((a! * 256 + b!) % (Math.max(high, low) - low + 1));
    const bytes = await this.link.receiveOpening(NEARBY_OPENING_I_BYTES, deadline);
    const kOpen = openingKeyOf(this.crypto, kSess);
    const theirs = bytes && checkOpeningI(this.crypto, kOpen, salt, bytes);
    const nonce = theirs ? base64urlEncode(theirs.nonce) : '';
    if (!bytes || !theirs || seen?.has(nonce)) return this.silence(started, deadline, bytes !== null);
    seen?.add(nonce);
    let mine: ReturnType<typeof makeOpeningR>;
    try {
      mine = makeOpeningR(this.crypto, kOpen, salt, bytes, theirs.ek, drawn);
    } catch {
      // An encapsulation key FIPS 203 refuses: the tag checked, so only a holder of `kSess` sent it, and still it gets silence.
      return this.silence(started, deadline, true);
    }
    const keys = sessionKeysOfR(this.crypto, kSess, mine, theirs);
    if (!keys) return this.silence(started, deadline, true);
    await this.link.sendOpening(mine.bytes);
    return keys;
  }

  /** The same close whatever was wrong: wrong bytes wait out the deadline a silent connection gets, and whatever else comes is read and dropped. */
  private async silence(started: number, deadline: number, heardBytes: boolean): Promise<null> {
    this.report.ended = { how: 'silent' };
    for (let more = heardBytes; more;) {
      const left = deadline - (this.opt.time.now() - started);
      if (left <= 0) break;
      more = (await this.link.receiveOpening(NEARBY_OPENING_I_BYTES, left)) !== null;
    }
    return null;
  }

  // ---- messages ----------------------------------------------------------------

  private async send(m: Message): Promise<void> {
    await this.sendBytes(m.t, encodeMessage(m));
  }

  /** The last send still being packed, which the next waits for: what one task sends stays in order with another's. */
  private packing: Promise<void> | null = null;

  /** Packed when it goes over the Bluetooth pipe to a phone that reads that: over Wi-Fi it would cost time, not save any. */
  private async sendBytes(t: Message['t'], bytes: Uint8Array): Promise<void> {
    const packs = !this.link.canMoveFiles && packable(t, bytes) && this.myCan.includes(PACKED_ABILITY) && !!this.theirHello?.can.includes(PACKED_ABILITY);
    if (!packs && !this.packing) {
      await this.link.send(bytes);
      this.report.spent.textOut += bytes.length;
      return this.moved();
    }
    const { link, packing: before } = this;
    const mine = (async () => {
      const packed = packs ? await packMessage(t, bytes, () => this.opt.time.sleep(0)) : bytes;
      await before;
      await link.send(packed);
      this.report.spent.textOut += packed.length;
    })();
    const settled = mine.then(() => undefined, () => undefined);
    this.packing = settled;
    void settled.then(() => { if (this.packing === settled) this.packing = null; });
    await mine;
    this.moved();
  }

  /** One message off a link. Nothing a teammate sends gets past here as anything but a `Message`, a `bye` from them, or this phone's own `bye`. */
  /**
   * The joiner's first message, on a link this phone hosts, or a drop after `replyMs`: the joiner sends `ready` at
   * once, so a connection that says nothing is a stranger's, and is closed (unproven, with no goodbye) to free its
   * place. Four silent connections from another app on this phone once held a hotspot's every place for the whole
   * attempt (security review, 2026-11-10).
   */
  private readyWithin(link: NearbyLink): Promise<Message> {
    const late = this.opt.time.sleep(this.tune.replyMs).then((): never => { throw new OfflineError('no ready in time'); });
    late.catch(() => undefined);
    return Promise.race([this.readOne(link), late]);
  }

  private async readOne(link: NearbyLink): Promise<Message> {
    for (;;) {
      const bytes = await link.receive();
      if (bytes === null) throw new OfflineError('the other side closed');
      this.report.spent.textIn += bytes.length;
      this.moved();
      const parsed = parseMessage(bytes);
      if (parsed.kind === 'unknown') continue;
      if (parsed.kind === 'malformed') throw new SayBye('protocol', parsed.reason);
      const m = parsed.message;
      if (m.t === 'bye') throw new HeardBye(m.reason, m.why);
      // The teammate's word that its side of an attempt was over, which crossed this phone's own move on to the pipe.
      if (m.t === 'no-link' && !this.bringingUp) continue;
      // The teammate's no to an ask this phone already gave up on says nothing new, whichever step this side is on: once
      // in step 8 it ended a session that had brought every file it could (2026-12-02, Carl's offline save of Matthew).
      if (m.t === 'file-no' && this.filesStep.gaveUp.delete(m.transferId)) continue;
      // Said beside the files, whatever step this side is on by the time it is read.
      if (m.t === 'waits') {
        this.filesStep.theyWait = true;
        continue;
      }
      if (JOIN_MESSAGES.has(m.t) && !this.opt.join) continue;
      if (m.t === 'copy-ask' && !this.opt.copy && !this.opt.library && !this.opt.join) continue;
      if (COPY_ANSWERS.has(m.t) && !this.opt.takeCopy && !this.opt.library && this.opt.join?.as !== 'newcomer') continue;
      // Step 4 says when, and it comes before whatever that side sends next, whichever step this side is on.
      if (m.t === 'revoked' && this.haveDone) {
        await this.takeRevoked(m);
        continue;
      }
      // The initiator sends it straight after the responder's `arrange`, before whatever comes next on that side.
      if (m.t === 'discovery-key' && this.arranged && !this.haveDone) {
        await this.takeHanded(m);
        continue;
      }
      return m;
    }
  }

  /**
   * The next message, which stays here until it is taken: a read stays open across steps,
   * because a link's `receive` cannot be taken back, and a race lost to something else must
   * not lose what it read.
   */
  private next(): Promise<Message> {
    if (!this.reading) {
      this.reading = this.readOne(this.link);
      this.reading.catch(() => undefined);
    }
    return this.reading;
  }

  private async take(): Promise<Message> {
    const held = this.stash.shift();
    if (held) return held;
    return this.takeLink();
  }

  private async takeLink(): Promise<Message> {
    const m = await this.next();
    this.reading = null;
    return m;
  }

  private async expect<T extends Message['t']>(t: T): Promise<Extract<Message, { t: T }>> {
    const m = await this.take();
    if (m.t !== t) throw new SayBye('protocol', `${m.t} in place of ${t}`);
    return m as Extract<Message, { t: T }>;
  }

  /** Read and handle each message until `end`. Anything the handler does not expect ends the session. */
  private async readUntil<T extends Message['t']>(end: T, on: (m: Message) => Promise<void>): Promise<Extract<Message, { t: T }>> {
    for (;;) {
      const m = await this.take();
      if (m.t === end) return m as Extract<Message, { t: T }>;
      await on(m);
    }
  }

  // ---- step 2: hello -----------------------------------------------------------

  private theirHello: HelloMessage | null = null;

  /**
   * What this phone says it can. On a QR link `files` and `library-files` speak for the ordinary
   * steps after the copy (`join-exchange`): the inviter's by its own options, and a newcomer's by
   * what its `exchange` promises, since its own pieces come only after the grant.
   */
  private abilities(): string[] {
    const { opt } = this;
    const join = opt.join;
    const newcomer = join?.as === 'newcomer' ? join : null;
    const exchange = !join ? false : newcomer ? !!newcomer.exchange : true;
    const files = !join ? !!opt.files : newcomer ? exchange : !!opt.files;
    const libraryFiles = !join ? !!(opt.files?.reference && opt.library) : newcomer ? !!newcomer.exchange?.library : !!(opt.files?.reference && opt.library);
    return [
      ...(files ? ['files'] : []), ...(join?.as === 'inviter' ? ['let-in'] : []), ...(opt.copy ? ['starting-copy'] : []), JOIN_DIRECT_ABILITY, ONE_ASK_ABILITY, PACKED_ABILITY,
      ...(opt.copy || (opt.library && !join) ? [COPY_LIBRARY_ABILITY] : []),
      ...(opt.copy?.labels || (opt.library?.labels && !join) ? [COPY_LABELS_ABILITY] : []),
      ...(opt.copy?.shared || (opt.library?.shared && !join) ? [COPY_SHARED_ABILITY] : []),
      ...(opt.library && !join ? [DOCS_AFTER_EVENTS_ABILITY, DOCS_AFTER_FILES_ABILITY] : []),
      ...(opt.library?.sizes && !join ? [DOC_SIZES_ABILITY] : []),
      ...(opt.files && opt.arrange && !join ? [FILES_WHEN_WANTED_ABILITY, SHORT_FILES_ABILITY] : []),
      ...(libraryFiles ? [LIBRARY_FILES_ABILITY, LINKS_REFUSED_ABILITY, LIB_HELD_SIZES_ABILITY] : []),
      ...(libraryFiles && !join ? [FILES_AFTER_DOCS_ABILITY] : []),
      ...(opt.files?.unitsHeld && opt.keep.noteUnitsHeld && !join ? [UNITS_HELD_ABILITY] : []),
      ...(libraryFiles && opt.keep.noteLibraryHeld && opt.keep.libraryHeld && !join ? [LIBRARY_LIST_ABILITY] : []),
      ...(exchange ? [JOIN_EXCHANGE_ABILITY] : []),
      ...(exchange && libraryFiles ? [JOIN_WORK_SET_ABILITY] : [])
    ];
  }

  private async myHello(): Promise<HelloMessage> {
    const { crypto, opt } = this;
    const can = this.abilities();
    this.myCan = can;
    const base = { t: 'hello' as const, protocol: { ...NEARBY_PROTOCOL }, can, reducerVersion: REDUCER_VERSION, linesVersion: LINES_VERSION, wallMs: opt.port.nearbyWallNow };
    // On a QR link a QR holder learns nothing of the inviter until the tap: no chain, proof or device id from either side.
    if (opt.join) return { ...base, deviceId: '', chain: [], proof: '' };
    const proof = await crypto.sign(nearbyBytes('proof', proofText(opt.role, this.keys!.th)));
    return { ...base, deviceId: opt.deviceId, chain: opt.chain, proof };
  }

  /** Who speaks first follows from the generation, so a refused phone gets no chain from the side that checks first. */
  private async hello(): Promise<void> {
    this.revoked = await this.opt.keep.revoked();
    if (this.opt.role === 'i') {
      if (this.opt.older) {
        await this.send({ t: 'you-first' });
        await this.checkHello(await this.expect('hello'));
        await this.send(await this.myHello());
      } else {
        await this.send(await this.myHello());
        await this.checkHello(await this.expect('hello'));
      }
      return;
    }
    const first = await this.take();
    if (first.t === 'you-first') {
      await this.send(await this.myHello());
      await this.checkHello(await this.expect('hello'));
    } else if (first.t === 'hello') {
      await this.checkHello(first);
      await this.send(await this.myHello());
    } else throw new SayBye('protocol', `${first.t} in place of hello`);
  }

  private async checkHello(hello: HelloMessage): Promise<void> {
    const { opt, crypto } = this;
    if (pickProtocol(NEARBY_PROTOCOL, hello.protocol) === null) {
      this.report.newerAppNeeded = true;
      throw new SayBye('protocol', 'no common version');
    }
    if (opt.join) return this.checkJoinHello(hello);
    const verdict = await checkChain(hello.chain, {
      rootKeys: opt.rootKeys, orgId: opt.orgId, languageId: opt.languageId, now: opt.port.nearbyHelloNow, verify: crypto.verify, sha256: crypto.sha256,
      ...(this.revoked ? { revoked: this.revoked.list } : {})
    });
    if (!verdict.ok) throw new SayBye('identity', verdict.reason);
    const { holder } = verdict;
    // A teammate the person tapped to share with now passes whatever its certificate's age, and its day is noted (2026-12-08).
    const tapped = opt.tappedFor?.(holder.installKey) === true;
    if (opt.freshWithinMs !== undefined && !tapped && !await this.recent(hello.chain, holder, opt.freshWithinMs)) throw new SayBye('identity', 'certificate not recent');
    if (holder.deviceId !== hello.deviceId) throw new SayBye('identity', 'another device');
    if (holder.installKey === crypto.publicKey) throw new SayBye('identity', 'this phone');
    const theirRole = opt.role === 'i' ? 'r' : 'i';
    if (!await signedBy(crypto.verify, holder.installKey, nearbyBytes('proof', proofText(theirRole, this.keys!.th)), hello.proof)) throw new SayBye('identity', 'bad proof');
    const tag = findTagOf(crypto, opt.opening.kFind, holder.installKey);
    this.report.refusedTag = tag;
    if (opt.heardTag !== undefined && opt.heardTag !== tag) throw new SayBye('identity', 'not the tag heard');
    // The read gate: Global Viewers hold no privileges in a language, so they are out.
    if (opt.gate.people(verdict).privilegesIn(holder.profileId, opt.languageId).size === 0) throw new SayBye('not-member');
    this.report.refusedTag = null;
    this.theirHello = hello;
    this.report.peer = { installKey: holder.installKey, profileId: holder.profileId, deviceId: holder.deviceId, tag, ...(holder.name ? { name: holder.name } : {}) };
    this.noteName(chainNameOf(verdict));
    this.report.clockOff = Math.abs(hello.wallMs - opt.port.nearbyWallNow) > CLOCK_AHEAD_TOLERANCE_MS;
    await opt.keep.noteName(holder.installKey, holder.profileId);
    if (opt.notesMetForMs !== undefined && (opt.freshWithinMs === undefined || tapped)) {
      const now = opt.port.nearbyHelloNow;
      await opt.keep.noteMet({ key: holder.installKey, profileId: holder.profileId, day: nearbyDayOf(now) }, nearbyFirstDayWithin(now, opt.notesMetForMs));
    }
  }

  /** While open: its certificate was signed within the window, or this phone met it on Share nearby on a day that began within it. */
  private async recent(chain: readonly unknown[], holder: { installKey: string; profileId: string }, withinMs: number): Promise<boolean> {
    const now = this.opt.port.nearbyHelloNow;
    const signed = certificateSignedAt(chain);
    if (signed !== null && now - signed <= withinMs) return true;
    const met = await this.opt.keep.met(nearbyFirstDayWithin(now, withinMs));
    return met.some((m) => m.key === holder.installKey && m.profileId === holder.profileId);
  }

  // ---- phase 6: letting someone in, and the starting copy (section 14.1) ---------

  /** Hello on a QR link: empty from both sides, clocks within five minutes, and the same versions, or no join. */
  private checkJoinHello(hello: HelloMessage): void {
    const { opt } = this;
    if (hello.chain.length !== 0 || hello.proof !== '' || hello.deviceId !== '') throw new SayBye('protocol', 'not a join');
    this.theirHello = hello;
    this.report.join = { pictures: null, granted: false, refused: null, exchange: false, exchangeSkip: null };
    this.report.clockOff = Math.abs(hello.wallMs - opt.port.nearbyWallNow) > CLOCK_AHEAD_TOLERANCE_MS;
    // A new phone's date is often wrong; a pass's expiry and every later check need it right.
    if (this.report.clockOff) throw new SayBye('protocol', 'clock');
    if (!this.copyStep.sameVersions()) {
      this.report.versionsDiffer = true;
      throw new SayBye('protocol', 'versions');
    }
    if (opt.join?.as === 'newcomer' && !hello.can.includes('let-in')) throw new SayBye('nothing', 'cannot let in');
  }

  private async joinSteps(join: NearbyJoinInviter | NearbyJoinNewcomer): Promise<void> {
    this.report.linkKind = this.link.kind;
    this.step = 'join';
    await this.hello();
    if (join.as === 'inviter') await this.letIn(join);
    else await this.askToJoin(join);
  }

  /** Until the grant neither side acts on anything but `join-ask`, `join-grant` or `bye`, and `copy-ask` gets `not-allowed`. */
  private async beforeGrant<T extends 'join-ask' | 'join-grant'>(t: T): Promise<Extract<Message, { t: T }>> {
    const waiting = (async () => {
      for (;;) {
        const m = await this.take();
        if (m.t === t) return m as Extract<Message, { t: T }>;
        if (m.t === 'copy-ask') await this.send({ t: 'copy-no', reason: 'not-allowed' });
      }
    })();
    const late = this.opt.time.sleep(this.tune.joinTapMs).then((): null => null);
    this.localWork += 1;
    try {
      const got = await Promise.race([waiting, late]);
      if (!got) throw new SayBye('stopped', 'no tap in time');
      return got;
    } finally {
      this.localWork -= 1;
      this.moved();
    }
  }

  /** The inviter: check the ask, show the pictures, take the one tap, sign the second link and send the grant, then serve the copy. */
  private async letIn(join: NearbyJoinInviter): Promise<void> {
    const { opt, crypto, report } = this;
    const theirRole = opt.role === 'i' ? 'r' : 'i';
    const first = opt.chain[0] as WorkerLink | undefined;
    // Its certificate for this organization and no other: a teammate learns of no other organization of the inviter's.
    if (!first || first.kind !== 'worker@1' || first.body.org.orgId !== opt.orgId || opt.chain.length !== 1) throw new SayBye('identity', 'no certificate for this organization');
    const ask = await this.beforeGrant('join-ask');
    const refused = (reason: string) => {
      report.join!.refused = reason;
      return new SayBye('identity', reason);
    };
    // Used up is no failed check: the newcomer hears it as not let in, and asks a teammate whose pass has room.
    const usedUp = () => {
      report.join!.refused = NEARBY_PASS_USED_UP;
      return new SayBye('stopped', NEARBY_PASS_USED_UP);
    };
    if (ask.installKey === crypto.publicKey) throw refused('this phone');
    if (ask.profileId !== await newcomerProfileId(ask.installKey, ask.idSalt, crypto.sha256)) throw refused('id does not follow from the key');
    if (!await signedBy(crypto.verify, ask.installKey, nearbyBytes('proof', proofText(theirRole, this.keys!.th)), ask.proof)) throw refused('bad proof');
    report.peer = { installKey: ask.installKey, profileId: ask.profileId, deviceId: ask.deviceId, tag: '' };
    // This phone is its pass's only user, so it counts exactly whom the pass let in (2026-11-24, review item 7): past
    // `maxUses` every teammate and the server would refuse the newcomer, so the person is told before any tap.
    const { passId, maxUses } = join.pass.body;
    const used = await this.local(() => opt.keep.letIn(passId));
    if (!used.includes(ask.profileId) && used.length >= maxUses) throw usedUp();
    const pictures = await joinPictures(this.keys!.th, crypto.sha256);
    report.join!.pictures = pictures;
    const roleId = await this.local(() => join.tap({ name: ask.name, profileId: ask.profileId, pictures }));
    if (roleId === null) {
      report.join!.refused = 'not let in';
      throw new SayBye('stopped', 'not let in');
    }
    const stopped = join.stop?.(roleId) ?? null;
    if (stopped !== null) throw refused(stopped);
    const issued = await issueInviteLink({
      inviterLink: first, pass: join.pass, ask, roleId, now: opt.port.nearbyHelloNow, sha256: crypto.sha256, sign: (m) => crypto.sign(m),
      ...(this.revoked ? { revoked: this.revoked.list } : {})
    });
    if (!issued.ok) throw refused(issued.reason);
    // Kept before the grant goes: a grant that never arrives costs a use here, never one past the pass's count.
    if (!(await this.local(() => opt.keep.noteLetIn(passId, ask.profileId, maxUses)))) throw usedUp();
    const proof = await crypto.sign(nearbyBytes('proof', proofText(opt.role, this.keys!.th)));
    const grant: Extract<Message, { t: 'join-grant' }> = {
      t: 'join-grant', chain: [first, issued.link], proof, discoveryKey: join.discovery.key, gen: join.discovery.gen, floor: join.discovery.floor,
      ...(join.features?.length ? { features: [...join.features] } : {}),
      // What the newcomer will work on, each once and at most what the wire takes (2026-11-25).
      ...(join.kept?.length ? { kept: [...new Set(join.kept)].slice(0, NEARBY_GRANT_KEPT_MAX) } : {})
    };
    // With the revocation list this phone holds, so the newcomer refuses a stolen phone from the start (2026-11-24, review
    // item 11); a list too long to ride in one message with the chain goes as before, after Have.
    await this.sendGrant(this.revoked ? { ...grant, revoked: { ...this.revoked.signed } } : grant, grant);
    report.join!.granted = true;
    // A newcomer on a build before 2026-11-24 ends with the copy; the report says so only once it has (`settle`).
    const goesOn = this.joinExchange();
    await this.local(() => this.noteJoined(ask.installKey, ask.profileId));
    // The link stays up for the starting copy, which the newcomer ends with `bye`; or, where both name `join-exchange`, with
    // its `have` once the copy is whole, and the ordinary steps follow on this link (2026-11-24, review item 2).
    for (;;) {
      const m = await this.take();
      this.newcomerOpening = false;
      if (m.t === 'copy-ask') {
        // Names and documents come after every state part and row: what the newcomer does next before its `have` is its own,
        // and its copy is whole, said as the ask comes, since a drop while answering it ends this loop (review item 3).
        const opening = goesOn && (m.part === 'names' || m.part === 'held' || m.part === 'doc');
        if (opening) report.join!.copyWhole = true;
        await this.copyStep.serveCopy(m);
        this.newcomerOpening = opening;
      } else if (m.t === 'have' && goesOn) {
        this.stash.push(m);
        return this.exchange();
      }
    }
  }

  /** The grant, or, when it would not fit in one message, the same grant without the revocation list. */
  private async sendGrant(grant: Extract<Message, { t: 'join-grant' }>, plain: Extract<Message, { t: 'join-grant' }>): Promise<void> {
    let bytes: Uint8Array;
    try {
      bytes = encodeMessage(grant);
    } catch (err) {
      if (!(err instanceof RangeError) || grant === plain) throw err;
      bytes = encodeMessage(plain);
    }
    await this.link.send(bytes);
    this.moved();
  }

  /** Both Hellos on a QR link named `join-exchange`: the ordinary steps follow a whole copy. */
  private joinExchange(): boolean {
    return this.myCan.includes(JOIN_EXCHANGE_ABILITY) && !!this.theirHello?.can.includes(JOIN_EXCHANGE_ABILITY);
  }

  /**
   * The other phone of a join is a teammate now, met on a screen with a tap (2026-11-24, review
   * item 8): its key noted as any Hello notes one, and, where this phone may share while LangQuest
   * is open (`notesMetForMs`), the day, so the quiet mode takes the two at once, whatever the age of
   * the inviter's certificate, which the newcomer's chain starts with.
   */
  private async noteJoined(key: string, profileId: string): Promise<void> {
    const { keep, notesMetForMs, freshWithinMs, port } = this.opt;
    // A newcomer whose `granted` answered no keep of the person's notes nothing: a join keeps nothing.
    if (!profileId || isJoinOnlyKeep(keep)) return;
    await keep.noteName(key, profileId);
    if (notesMetForMs === undefined || freshWithinMs !== undefined) return;
    const now = port.nearbyHelloNow;
    await keep.noteMet({ key, profileId, day: nearbyDayOf(now) }, nearbyFirstDayWithin(now, notesMetForMs));
  }

  /**
   * On a QR link after a whole copy (`join-exchange`): the ordinary steps 4 to 8 on the same link,
   * so the newcomer takes what the inviter's phone holds past the checkpoint its copy was, its
   * unsent work, the teammates' work it carries and their files (2026-11-24, review item 2).
   */
  private async exchange(): Promise<void> {
    this.report.join!.exchange = true;
    this.step = 'events';
    await this.prepare();
    const moveFiles = this.movesFiles();
    const them = await this.have();
    if (moveFiles) await this.holdingsStep(them);
    await this.eventsStep(them);
    this.step = 'files';
    await this.timed('docsMs', () => this.copyStep.docsAfterEvents());
    if (moveFiles) await this.timed('filesMs', () => this.filesStep.run());
    this.step = 'end';
    await this.doneStep(moveFiles);
  }

  /** The newcomer: ask with the new key, wait for the tap, check the grant, keep it, then take the copy over this link. */
  private async askToJoin(join: NearbyJoinNewcomer): Promise<void> {
    const { opt, crypto, report } = this;
    const theirRole = opt.role === 'i' ? 'r' : 'i';
    const proof = await crypto.sign(nearbyBytes('proof', proofText(opt.role, this.keys!.th)));
    await this.send({ t: 'join-ask', installKey: crypto.publicKey, idSalt: join.idSalt, profileId: join.profileId, deviceId: opt.deviceId, name: join.name, proof });
    const pictures = await joinPictures(this.keys!.th, crypto.sha256);
    report.join!.pictures = pictures;
    join.pictures?.(pictures);
    const grant = await this.beforeGrant('join-grant');
    const refused = (reason: string) => {
      report.join!.refused = reason;
      return new SayBye('identity', reason);
    };
    // A QR code names no organization: a newcomer that passed none takes the grant's pass's, and checks the chain against it as against any other.
    const pass = grantPassOf(grant.chain);
    const orgId = opt.orgId || pass?.orgId || '';
    const languageId = opt.languageId || pass?.languageId || '';
    if (!orgId || !languageId) throw refused('no pass in the grant');
    // The Worker's list the inviter held (2026-11-24, review item 11): checked against the Worker's keys, and the chain against it.
    const listed = await this.grantRevoked(grant, orgId);
    const verdict = await checkChain(grant.chain, {
      rootKeys: opt.rootKeys, orgId, languageId, now: opt.port.nearbyHelloNow, verify: crypto.verify, sha256: crypto.sha256,
      ...(listed ? { revoked: listed.list } : {})
    });
    if (!verdict.ok) throw refused(verdict.reason);
    const { holder } = verdict;
    // The link names the key, id, device and name this phone asked with, and nothing else.
    if (verdict.links !== 2 || holder.installKey !== crypto.publicKey || holder.profileId !== join.profileId || holder.deviceId !== opt.deviceId || holder.name !== join.name) {
      throw refused('the grant names someone else');
    }
    if (!verdict.inviterKey || !await signedBy(crypto.verify, verdict.inviterKey, nearbyBytes('proof', proofText(theirRole, this.keys!.th)), grant.proof)) throw refused('bad proof');
    report.peer = { installKey: verdict.inviterKey, profileId: verdict.inviter ?? '', deviceId: '', tag: '' };
    const answered: NearbyJoinGranted = (await this.local(() => join.granted({
      chain: grant.chain, verdict, discovery: { key: grant.discoveryKey, gen: grant.gen, floor: grant.floor }, orgId, languageId, features: grant.features ?? [],
      revoked: listed?.signed ?? null, kept: grant.kept ?? []
    }))) ?? {};
    report.join!.granted = true;
    // From here this phone is the person the grant names: its organization, language, chain and own keep.
    this.opt = {
      ...this.opt, orgId, languageId, chain: grant.chain,
      ...(answered.keep ? { keep: answered.keep } : {}), ...(answered.notesMetForMs !== undefined ? { notesMetForMs: answered.notesMetForMs } : {})
    };
    await this.local(async () => {
      await this.keepGrantRevoked(listed);
      await this.noteJoined(verdict.inviterKey!, verdict.inviter ?? '');
    });
    const target = answered.target ?? join.target;
    // Said once the passages are filled, before names, documents and the steps after the copy, which setting the person
    // waits on none of (2026-11-24, review items 2 and 3).
    if (target) {
      this.step = 'copy';
      await this.timed('docsMs', () => this.copyStep.takeCopyFrom(target, join.whole ? () => join.whole!() : undefined));
      this.step = 'join';
    }
    if (this.report.copy?.whole && join.exchange && await this.ownSteps(join.exchange)) return this.exchange();
    await this.send({ t: 'bye', reason: 'done' }).catch((err: unknown) => { if (!isDrop(err)) throw err; });
  }

  /**
   * After a whole copy: true once the newcomer's own pieces are in place for the ordinary steps on
   * this link; otherwise false, with why in the report (2026-11-24, review item 14), so the field
   * can tell an older inviter from pieces that would not open and from a person who left.
   */
  private async ownSteps(exchange: NonNullable<NearbyJoinNewcomer['exchange']>): Promise<boolean> {
    const join = this.report.join!;
    if (!this.joinExchange()) {
      if (this.myCan.includes(JOIN_EXCHANGE_ABILITY)) join.exchangeSkip = 'older';
      return false;
    }
    if (this.stopped) {
      join.exchangeSkip = 'left';
      return false;
    }
    const own = await this.local(() => exchange.open());
    if (own === 'left') {
      join.exchangeSkip = 'left';
      return false;
    }
    if (!own || !this.ownAsSaid(own)) {
      join.exchangeSkip = 'no-pieces';
      return false;
    }
    this.takeOwn(own);
    return true;
  }

  /** The grant's revocation list when it checks against the Worker's keys for this organization; one that does not is dropped and counted, as a `revoked` message's is. */
  private async grantRevoked(grant: Extract<Message, { t: 'join-grant' }>, orgId: string): Promise<{ signed: { text: string; kid: string; sig: string }; list: RevocationList } | null> {
    const m = grant.revoked;
    if (!m) return null;
    const root = this.opt.rootKeys.get(m.kid);
    const list = parseRevocationList(m.text, { orgId, kid: m.kid });
    if (root === undefined || !list || !await signedBy(this.crypto.verify, root, nearbyBytes('revoked', m.text), m.sig)) {
      this.report.revokedDropped += 1;
      return null;
    }
    return { signed: { text: m.text, kid: m.kid, sig: m.sig }, list };
  }

  /** Before the copy is asked for: the grant's list kept in this person's keep, unless the keep holds a newer one, and the session checks by the newer. */
  private async keepGrantRevoked(listed: { signed: { text: string; kid: string; sig: string }; list: RevocationList } | null): Promise<void> {
    const { keep } = this.opt;
    const held = await keep.revoked();
    const best = [held, this.revoked].reduce((a, b) => (b && (!a || b.list.seq > a.list.seq) ? b : a), null as typeof held);
    if (listed && listed.list.seq > (best?.list.seq ?? 0)) {
      // With no keep of the person's answered, the list is the session's alone: it still checks by it.
      if (!isJoinOnlyKeep(keep)) await keep.saveRevoked(listed.signed);
      this.revoked = listed;
      this.report.revokedTaken = listed.list.seq;
      return;
    }
    this.revoked = best;
  }

  /**
   * A newcomer's own pieces carry what its Hello said: `library-files` needs its library documents
   * and the files' library part; and the ordinary steps need a keep of the person's, from the pieces
   * or from `granted`, since a join's own keeps nothing.
   */
  private ownAsSaid(own: NearbyJoinOwn): boolean {
    if (!own.keep && isJoinOnlyKeep(this.opt.keep)) return false;
    return !this.myCan.includes(LIBRARY_FILES_ABILITY) || (!!own.library && !!own.files.reference);
  }

  /** A newcomer's own pieces, from its whole copy on: the ordinary steps run on its language, door, signer and files. */
  private takeOwn(own: NearbyJoinOwn): void {
    this.opt = {
      ...this.opt, port: own.port, gate: own.gate, signer: own.signer, files: own.files, ...(own.keep ? { keep: own.keep } : {}), ...(own.library ? { library: own.library } : {})
    };
  }

  /** Step 4's `have`, answering a newcomer's copy asks that come before it. */
  private async expectHave(): Promise<HaveMessage> {
    for (;;) {
      const m = await this.take();
      if (m.t === 'have') return m;
      if (m.t === 'copy-ask') await this.copyStep.serveCopy(m);
      else throw new SayBye('protocol', `${m.t} in place of have`);
    }
  }

  // ---- after hello: this phone's own house in order ----------------------------

  private async prepare(): Promise<void> {
    const { port, keep } = this.opt;
    await this.local(async () => {
      await port.startNearbyBudget();
      await port.nearbyDoorAgain({
        people: (verdict) => this.opt.gate.people(verdict), rootKeys: this.opt.rootKeys, verify: this.crypto.verify, sha256: this.crypto.sha256,
        ...(this.revoked ? { revoked: this.revoked.list } : {})
      });
      if (this.revoked) await port.nearbyApplyRevoked(this.revoked.list);
      this.holdings = await keep.holdings();
      await this.refreshMyHolding();
    });
  }

  /** Answers the entry when it changed. */
  private async refreshMyHolding(): Promise<HoldingEntry | null> {
    const { files, keep, orgId, languageId, chain } = this.opt;
    if (!files) return null;
    const { publicKey, sign, sha256 } = this.crypto;
    const after = await withMyHolding(this.holdings, await files.held(), { key: publicKey, orgId, streamId: languageId, chain, hold: files.holds?.() ?? false, sign: (m) => sign(m), sha256 });
    if (after === this.holdings) return null;
    this.holdings = after;
    const entry = after.get(publicKey)!;
    await keep.saveHoldings(new Map([[publicKey, entry]]));
    return entry;
  }

  /** `signUnsigned` runs before every summary goes out, so a summary can reach what a teammate holds of this phone. */
  private async summaryNow(): Promise<string> {
    const { port, signer } = this.opt;
    const signed = await this.local(() => port.signUnsigned(signer));
    const was = this.report.signed;
    this.report.signed = was ? { batches: was.batches + signed.batches, events: was.events + signed.events, unbound: signed.unbound, noCertificate: signed.noCertificate, unsafeNumber: signed.unsafeNumber } : signed;
    const { cursor, claimedSeq, vector } = await port.nearbyHave();
    return summaryOf(summaryText(Math.max(cursor, claimedSeq), vector, this.holdings, this.revoked?.list.seq ?? 0), this.crypto.sha256);
  }

  // ---- step 3: arrange, on a pipe only ------------------------------------------

  private async arrange(): Promise<void> {
    if (this.link.kind !== 'bluetooth') return;
    const { opt } = this;
    const none: Radios = { directByName: false, band5: false, hotspot: false, joinHotspot: false };
    // Said as no radio of its own, which both phones, on any version, work out as staying on the pipe.
    const mine = await this.copyStep.nothingForWifi() ? none : opt.arrange?.radios ?? none;
    const summary = await this.summaryNow();
    // Both say `files-when-wanted`: the link waits for the events unless a starting copy is to come now (review P3).
    const later = this.myCan.includes(FILES_WHEN_WANTED_ABILITY) && !!this.theirHello?.can.includes(FILES_WHEN_WANTED_ABILITY);
    const soon = later ? await this.copyStep.copySoon() : false;
    const [, theirs] = await Promise.all([this.send({ t: 'arrange', summary, radios: mine, ...(later ? { soon } : {}) }), this.expect('arrange')]);
    this.arranged = true;
    // Their `arrange` says they passed this phone's `hello`.
    const handed = opt.role === 'i' ? this.handOnNow() : null;
    if (handed) await this.send({ t: 'discovery-key', ...handed });
    // This phone's Hello always lists both, so theirs decides.
    const joinDirect = !!this.theirHello?.can.includes(JOIN_DIRECT_ABILITY);
    const oneAsk = !!this.theirHello?.can.includes(ONE_ASK_ABILITY);
    const plan = opt.role === 'i' ? arrangePlan(mine, theirs.radios, opt.arrange?.order, { joinDirect, oneAsk }) : arrangePlan(theirs.radios, mine, opt.arrange?.order, { joinDirect, oneAsk });
    this.radiosSaid = { mine, theirs: theirs.radios };
    // A hotspot this phone makes under the switch for a tapped partner, the only one it makes (2026-12-08): the session ends by `hostForRunMs`.
    this.hostsForRun = mine.hostsForRun === true && !mine.hotspot && plan.some((a) => a.kind === 'hotspot' && a.host === opt.role);
    if (later && !soon && theirs.soon !== true) {
      this.heldPlan = plan;
      return;
    }
    this.link = await this.bringUp(this.link, plan);
  }

  private handOnNow(): DiscoveryKey | null {
    const gens = this.opt.generations;
    if (!gens) return null;
    const mine = gens.mine();
    return mayHandOn(mine, gens.sessionGen, gens.orgSeqHere()) ? { gen: mine.gen, key: mine.key } : null;
  }

  /** A failure drops the message, ends nothing and counts for diagnostics. */
  private async takeHanded(m: Extract<Message, { t: 'discovery-key' }>): Promise<void> {
    const gens = this.opt.generations;
    const handed = { gen: m.gen, key: m.key };
    if (!gens || this.opt.role !== 'r' || !isBase64url(m.key, 32) || !await handedKeyHolds(gens.mine(), handed, this.crypto.sha256, this.tune.handOnMaxSteps)) {
      this.report.handedKeyRefused += 1;
      return;
    }
    await gens.keep(handed);
    this.report.handedKey = handed;
  }

  /** The attempts at a faster link are under way: only then does a `no-link` say anything. */
  private bringingUp = false;

  /** Brings up the plan's faster link over the pipe, or keeps the pipe (`bringUp` in nearbyArrange.ts). */
  private async bringUp(pipe: NearbyLink, plan: readonly NearbyAttempt[]): Promise<NearbyLink> {
    // What is still being packed goes first: nothing but the arrangement may reach a teammate that is arranging.
    await this.packing;
    this.askingMs = plan.some((a) => a.asks) ? this.tune.askMs : 0;
    this.bringingUp = true;
    const link = await this.timed('linkUpMs', () => bringUp({
      role: this.opt.role, crypto: this.crypto, wifi: this.keys!.wifi, arrange: this.opt.arrange, time: this.opt.time, attemptMs: this.tune.attemptMs, askMs: this.tune.askMs, report: this.report,
      readyWithin: (l) => this.readyWithin(l), readOne: (l) => this.readOne(l), closeQuietly: (l) => this.closeQuietly(l),
      next: () => this.next(), took: () => { this.reading = null; }, moved: () => this.moved(), noteUpFailed: (err) => this.noteUpFailed(err)
    }, pipe, plan)).finally(() => { this.askingMs = 0; this.bringingUp = false; });
    // A read still open on the pipe is the next step's while the pipe is the link, and nobody's once another link is.
    if (link !== pipe) this.reading = null;
    return link;
  }

  /** An attempt at a faster link failed: its module code, when it carries one, is the session's `upCode`, the last one kept. */
  private noteUpFailed(err: unknown): void {
    const code = nearbyCodeOf(err);
    if (code) this.report.upCode = code;
  }

  // ---- step 4: have ------------------------------------------------------------

  private async have(): Promise<HaveMessage> {
    const { opt } = this;
    await this.local(async () => { await this.summaryNow(); });
    const { cursor, claimedSeq, vector } = await opt.port.nearbyHave();
    const revokedSeq = this.revoked?.list.seq ?? 0;
    const counters = new Map([...this.holdings].map(([key, e]) => [key, e.counter]));
    const mine: HaveMessage = { t: 'have', orgId: opt.orgId, languageId: opt.languageId, cursor, claimedSeq, revokedSeq, vector, holdings: counters };
    const [, them] = await Promise.all([this.send(mine), this.expectHave()]);
    if (them.orgId !== opt.orgId || them.languageId !== opt.languageId) throw new SayBye('protocol', 'another language');
    this.haveDone = true;
    if (this.revoked && revokedSeq > them.revokedSeq) await this.send({ t: 'revoked', ...this.revoked.signed });
    return them;
  }

  /** Verified against the Worker's key. The highest `seq` wins. If it names this partner the session ends. */
  private async takeRevoked(m: Extract<Message, { t: 'revoked' }>): Promise<void> {
    const { opt, crypto } = this;
    const root = opt.rootKeys.get(m.kid);
    const list = parseRevocationList(m.text, { orgId: opt.orgId, kid: m.kid });
    if (root === undefined || !list || !await signedBy(crypto.verify, root, nearbyBytes('revoked', m.text), m.sig)) {
      this.report.revokedDropped += 1;
      return;
    }
    if (list.seq <= (this.revoked?.list.seq ?? 0)) return;
    const signed = { text: m.text, kid: m.kid, sig: m.sig };
    await this.local(async () => {
      await opt.keep.saveRevoked(signed);
      await opt.port.nearbyApplyRevoked(list);
    });
    this.revoked = { signed, list };
    this.report.revokedTaken = list.seq;
    const peer = this.report.peer!;
    if (list.keys.some(([key, profile]) => key === peer.installKey && profile === peer.profileId)) throw new SayBye('identity', 'listed');
  }

  // ---- step 5: holdings --------------------------------------------------------

  private async sendHolding(key: string, entry: HoldingEntry): Promise<void> {
    const { files, counter, hold, sig, chain } = entry;
    for (let at = 0; ;) {
      const part = files.slice(at, at + NEARBY_HOLDINGS_MESSAGE_FILES);
      at += part.length;
      const more = at < files.length;
      const m: HoldingsMessage = more ? { t: 'holdings', key, counter, files: [...part], more } : { t: 'holdings', key, counter, files: [...part], more, hold, sig, chain };
      await this.send(m);
      if (!more) break;
    }
    this.report.holdings.sent += 1;
  }

  /**
   * Parts of one entry as they come. A part that does not go on from the last starts over, and what it dropped counts.
   * A key not held yet is kept only under `NEARBY_HOLDINGS_MAX_KEYS` in all, and a newcomer's only while its pass has
   * fewer than `maxUses` keys here, as batches are: one pass can mint any number of newcomers offline, and their
   * entries, kept for good and spread, once grew Have past what a link carries (security review, 2026-11-10).
   */
  private holdingsReader(heard: Map<string, HoldingEntry>): (m: Message) => Promise<void> {
    let open: { key: string; counter: number; files: string[]; bad: boolean; parts: number } | null = null;
    // Bounds on what an honest phone sends, so endless parts or entries cannot hold the session open (security review, 2026-11-10).
    let entries = 0;
    const keys = new Set([...this.holdings.keys(), ...heard.keys()]);
    const underPass = new Map<string, number>();
    for (const e of [...this.holdings.values(), ...heard.values()]) {
      const passId = passIdOfChain(e.chain);
      if (passId) underPass.set(passId, (underPass.get(passId) ?? 0) + 1);
    }
    const room = (key: string, pass: { passId: string; maxUses: number } | null): boolean =>
      keys.has(key) || (keys.size < NEARBY_HOLDINGS_MAX_KEYS && (!pass || (underPass.get(pass.passId) ?? 0) < pass.maxUses));
    return async (m) => {
      if (m.t !== 'holdings') throw new SayBye('protocol', `${m.t} in holdings`);
      if (!open || open.key !== m.key || open.counter !== m.counter) {
        if (open) this.report.holdings.dropped += 1;
        if (++entries > NEARBY_HOLDINGS_MAX_KEYS + 1) throw new SayBye('protocol', 'more holdings entries than a phone keeps');
        open = { key: m.key, counter: m.counter, files: [], bad: false, parts: 0 };
      }
      const entry = open;
      if (++entry.parts > HOLDINGS_PARTS_MAX) throw new SayBye('protocol', 'more parts than one entry takes');
      for (const hash of m.files) {
        const last = entry.files[entry.files.length - 1];
        if (entry.bad || (last !== undefined && last >= hash) || entry.files.length >= NEARBY_HOLDINGS_MAX_FILES) { entry.bad = true; break; }
        entry.files.push(hash);
      }
      if (m.more) return;
      open = null;
      const held = heard.get(m.key);
      if (held && held.counter >= m.counter) return;
      const good = !entry.bad && m.hold !== undefined && m.sig !== undefined && m.chain !== undefined && m.key !== this.crypto.publicKey
        ? await this.holdingHolds(m.key, m.counter, entry.files, m.hold, m.sig, m.chain)
        : false;
      if (!good || !room(m.key, good.pass)) {
        this.report.holdings.dropped += 1;
        return;
      }
      if (!keys.has(m.key)) {
        keys.add(m.key);
        if (good.pass) underPass.set(good.pass.passId, (underPass.get(good.pass.passId) ?? 0) + 1);
      }
      heard.set(m.key, { counter: m.counter, files: entry.files, hold: m.hold!, sig: m.sig!, chain: chainAsSigned(m.chain!) });
      // An entry kept: the name its chain gives someone let in offline goes to the screen (review item 12).
      this.noteName(good.named);
    };
  }

  /** Outside any lock, before `mergeHoldings`, one entry at a time, and a failure never ends the session. Holds: the pass of a newcomer's chain, or null for a member's. */
  private async holdingHolds(key: string, counter: number, files: readonly string[], hold: boolean, sig: string, chain: ChainLink[]): Promise<false | { pass: { passId: string; maxUses: number } | null; named: NearbyChainName | null }> {
    const { opt, crypto } = this;
    const verdict = await checkChain(chain, {
      rootKeys: opt.rootKeys, orgId: opt.orgId, languageId: opt.languageId, now: null, verify: crypto.verify, sha256: crypto.sha256, ...(this.revoked ? { revoked: this.revoked.list } : {})
    });
    if (!verdict.ok || verdict.holder.installKey !== key) return false;
    // A person removed, or let in by an inviter since revoked or removed, holds nothing that counts as a copy: Hello's own read gate.
    if (opt.gate.people(verdict).privilegesIn(verdict.holder.profileId, opt.languageId).size === 0) return false;
    const filesHash = await holdingsFilesHash(files, crypto.sha256);
    if (!await signedBy(crypto.verify, key, nearbyBytes('holdings', holdingsText({ orgId: opt.orgId, streamId: opt.languageId, key, counter, filesHash, hold })), sig)) return false;
    const pass = verdict.links === 2 ? (chain[1] as InviteLink).body.pass.body : null;
    return { pass: pass ? { passId: pass.passId, maxUses: pass.maxUses } : null, named: chainNameOf(verdict) };
  }

  /** A name a checked chain gave, for the screen: one per person, the last heard, and no more than `NEARBY_NAMES_REPORTED`. */
  private noteName(named: NearbyChainName | null): void {
    if (!named) return;
    const names = this.report.names;
    const at = names.findIndex((n) => n.profileId === named.profileId);
    if (at >= 0) names[at] = named;
    else if (names.length < NEARBY_NAMES_REPORTED) names.push(named);
  }

  /** Written once for the step, and only what moved. */
  private async mergeHeard(heard: Map<string, HoldingEntry>): Promise<void> {
    if (heard.size === 0) return;
    const before = this.holdings;
    const merged = mergeHoldings(before, heard, this.crypto.publicKey);
    const changed = new Map([...merged].filter(([key, entry]) => before.get(key) !== entry));
    this.holdings = merged;
    this.report.holdings.taken += changed.size;
    await this.opt.keep.saveHoldings(changed);
  }

  private async holdingsStep(them: HaveMessage): Promise<void> {
    const heard = new Map<string, HoldingEntry>();
    const sending = async () => {
      for (const [key, entry] of this.holdings) {
        if (entry.counter > (them.holdings.get(key) ?? -1)) await this.sendHolding(key, entry);
      }
      await this.send({ t: 'holdings-end' });
    };
    await Promise.all([sending(), this.readUntil('holdings-end', this.holdingsReader(heard))]);
    await this.mergeHeard(heard);
  }

  // ---- step 6: events ----------------------------------------------------------

  private intake(): NearbyIntake {
    const { opt, crypto } = this;
    return {
      people: (verdict) => opt.gate.people(verdict),
      rootKeys: opt.rootKeys, verify: crypto.verify, sha256: crypto.sha256, budget: opt.budget ?? { ...NEARBY_BUDGET }, peerKey: this.report.peer!.installKey, ownKey: crypto.publicKey,
      ...(this.revoked ? { revoked: this.revoked.list } : {}),
      ...(opt.maxRanges !== undefined ? { maxRanges: opt.maxRanges } : {})
    };
  }

  /** A page the wire will not carry is one a teammate signed too big, and costs that page only. */
  private async sendPage(page: NearbyPage): Promise<boolean> {
    let bytes: Uint8Array;
    try {
      bytes = encodeMessage(page);
    } catch {
      this.report.sent.skipped += 1;
      return false;
    }
    await this.sendBytes(page.t, bytes);
    return true;
  }

  private async sendEvents(them: HaveMessage): Promise<void> {
    const { port } = this.opt;
    const { sent } = this.report;
    for (const { key, n } of await port.nearbyUncounted(them.vector)) {
      const page = await port.nearbyBatchPage(key, n);
      if (!page || !await this.sendPage(page)) continue;
      sent.batches += 1;
      sent.events += page.events.length;
    }
    let claimedSeq = them.claimedSeq;
    for (;;) {
      const next = await port.nearbyNextClaims({ cursor: them.cursor, claimedSeq });
      if (!next) break;
      claimedSeq = next.throughSeq;
      if (!await this.sendPage(next.page)) continue;
      sent.claims += 1;
      sent.events += next.page.events.length;
    }
    await this.send({ t: 'events-done', older: await port.nearbyHoldsLess({ cursor: them.cursor, claimedSeq: them.claimedSeq }) });
  }

  private async takePage(m: Message): Promise<void> {
    if (m.t !== 'batch' && m.t !== 'claims') throw new SayBye('protocol', `${m.t} in events`);
    const { got } = this.report;
    const receipt = await this.local(() => this.opt.port.receiveNearby(m, this.intake()));
    this.noteName(receipt.named ?? null);
    got.pages += 1;
    got.events += receipt.kept;
    got.refused += receipt.refused.length;
    if (receipt.counted) got.counted += 1;
    if (receipt.kept > 0) this.report.changed = true;
    if (receipt.overBudget) got.overBudget += 1;
    // A page already counted is ignored, and counts as a drop: an honest sender sends only what Have says is not, and
    // the same page sent again and again once held this phone's only session open (security review, 2026-11-10).
    if (receipt.outcome === 'taken') return;
    got.droppedPages += 1;
    if (got.droppedPages >= this.tune.busyAfterDrops) throw new SayBye('busy', 'too many dropped pages');
  }

  private async eventsStep(them: HaveMessage): Promise<void> {
    const [, done] = await Promise.all([this.sendEvents(them), this.readUntil('events-done', (m) => this.takePage(m))]);
    if (done.older) this.report.older = true;
  }

  // ---- step 8: done ------------------------------------------------------------

  private async doneStep(moveFiles: boolean): Promise<void> {
    const { opt, crypto, report } = this;
    const heard = new Map<string, HoldingEntry>();
    const shedAndSay = async () => {
      await opt.files!.shed?.(this.holdings);
      const entry = await this.refreshMyHolding();
      if (entry) await this.sendHolding(crypto.publicKey, entry);
    };
    if (this.copyStep.docsAfterFiles()) {
      // The rest of the documents after the files (2026-12-07): a teammate may still be asking, so each says `done` once
      // it has asked all it will, answers asks until the other's, and only then says its holding, ended by `holdings-end`.
      const serving = (m: Message) => (m.t === 'copy-ask' ? this.copyStep.serveCopy(m) : Promise.reject(new SayBye('protocol', `${m.t} before done`)));
      await Promise.all([this.send({ t: 'done' }), this.readUntil('done', serving)]);
      if (moveFiles) {
        const sending = async () => {
          await shedAndSay();
          await this.send({ t: 'holdings-end' });
        };
        await Promise.all([sending(), this.readUntil('holdings-end', this.holdingsReader(heard))]);
      }
    } else {
      // Documents after the events (review P4): a teammate may still be asking while this phone waits for its done.
      const late = this.copyStep.docsLater();
      const reader = moveFiles ? this.holdingsReader(heard)
        : (m: Message) => (late && m.t === 'copy-ask' ? this.copyStep.serveCopy(m) : Promise.reject(new SayBye('protocol', `${m.t} before done`)));
      const sending = async () => {
        if (moveFiles) await shedAndSay();
        await this.send({ t: 'done' });
      };
      await Promise.all([sending(), this.readUntil('done', reader)]);
    }
    await this.mergeHeard(heard);
    await this.filesStep.unitsHeldStep();
    const mine = await this.summaryNow();
    const waiting = opt.someoneWaits?.(report.peer?.tag || null) === true;
    const [, final] = await Promise.all([this.send({ t: 'final', summary: mine, ...(waiting ? { waiting } : {}) }), this.expect('final')]);
    report.finals = { mine, theirs: final.summary };
    if (waiting || final.waiting) report.someoneWaits = true;
    // A session that cut backups records none, so the pair can go on later; nor does a QR link's, which knows no find tag;
    // nor one whose events named documents no ask covered, or whose documents stopped at a bound (review item 15).
    if (!report.files.cutBackups && !report.files.capped && !report.files.turn && !report.docsAgain && report.peer!.tag !== '') {
      // With the files this phone holds as the two finish: one gained since makes them meet again (2026-11-25).
      const files = this.filesStep.filesToRecord(moveFiles || this.shortDone);
      await opt.keep.recordPeer({ tag: report.peer!.tag, gen: opt.generations?.sessionGen ?? 0, mine, theirs: final.summary, ...(files !== undefined ? { files } : {}) });
    }
    await this.send({ t: 'bye', reason: 'done' }).catch((err: unknown) => { if (!isDrop(err)) throw err; });
    // Both finals are here, so whatever comes now, or no bye at all, changes nothing.
    await this.take().catch(() => undefined);
  }
}

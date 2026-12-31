import { base64urlEncode } from '@langquest-next/core/nearby';
import type { HostDetails, HostOptions, NearbyCrypto, NearbyLink } from './nearbyLink';
import { attemptKeysOf, type NearbySessionKeys } from './nearbyOpening';
import type { HostKind, NearbyArrangeOptions, NearbyAttempt, NearbyRole, NearbySessionReport, Radios } from './nearbySessionTypes';
import { isDrop, SayBye } from './nearbyStep';
import { encodeMessage, type Message } from './nearbyWire';
import { OfflineError } from './types';

/**
 * How two phones on a Bluetooth pipe agree on a faster link and bring it up (docs/nearby-sync-plan.md 5.12, The short
 * Bluetooth exchange): the plan both work out from `arrange`, pure, so both sides agree attempt by attempt; the hand-on's
 * rule; the names a hosted group goes by; and `bringUp`, which tries the plan's attempts over the pipe in turn.
 */

/**
 * `joinDirect` is true only when both Hellos list `JOIN_DIRECT_ABILITY`: a phone on older
 * code works out the plan without it, and both sides must agree attempt by attempt. `oneAsk`, the same for
 * `ONE_ASK_ABILITY`: an iPhone, which alone says `joinDirect`, is asked to join one Wi-Fi Direct group, and each network
 * it joins has the longer time.
 */
export function arrangePlan(
  i: Radios, r: Radios, order: readonly Exclude<HostKind, 'bluetooth'>[] = ['wifi-direct', 'awdl', 'hotspot'], opts: { joinDirect?: boolean; oneAsk?: boolean } = {}
): NearbyAttempt[] {
  const plan: NearbyAttempt[] = [];
  const plain = opts.joinDirect === true;
  /** A network the iPhone of the two joins. */
  const asks = (host: NearbyRole) => (opts.oneAsk === true && (host === 'r' ? i : r).joinDirect === true ? { asks: true as const } : {});
  for (const kind of order) {
    if (kind === 'wifi-direct') {
      // Both host and join by name, or one hosts and the other joins as a plain client (an iPhone).
      const host: NearbyRole | null = i.directByName && r.directByName ? 'r' : plain && r.directByName && i.joinDirect ? 'r' : plain && i.directByName && r.joinDirect ? 'i' : null;
      if (!host) continue;
      if (asks(host).asks) {
        // The host falls to any band by itself, before anyone is asked (`bringUp`).
        plan.push({ kind, host, band5: i.band5 && r.band5, asks: true });
        continue;
      }
      // 5 GHz only when both report it, then any band.
      if (i.band5 && r.band5) plan.push({ kind, host, band5: true });
      plan.push({ kind, host, band5: false });
    } else if (kind === 'awdl') {
      // Two iPhones, over Apple's own direct Wi-Fi; a phone that does not name it never has it.
      if (i.awdl && r.awdl) plan.push({ kind, host: 'r', band5: false });
    } else if (r.hotspot && i.joinHotspot) plan.push({ kind, host: 'r', band5: false, ...asks('r') });
    else if (i.hotspot && r.joinHotspot) plan.push({ kind, host: 'i', band5: false, ...asks('i') });
    // Under the switch a phone makes a hotspot only for a partner whose person tapped, and never joins one (2026-12-08).
    else if (r.hostsForRun && i.run && i.joinHotspot) plan.push({ kind, host: 'r', band5: false, ...asks('r') });
    else if (i.hostsForRun && r.run && r.joinHotspot) plan.push({ kind, host: 'i', band5: false, ...asks('i') });
  }
  // The GATT server speaks last, so a pipe always carries on on both sides.
  plan.push({ kind: 'bluetooth', host: 'r', band5: false });
  return plan;
}

/** The hand-on's three conditions: from a key the server gave, above the session's, and from a phone that has seen what made it. */
export function mayHandOn(mine: { gen: number; direct: boolean; certOrgSeq: number }, sessionGen: number, orgSeqHere: number): boolean {
  return mine.direct && mine.gen > sessionGen && orgSeqHere >= mine.certOrgSeq;
}

/** Android's usual form, fresh for each group, so that a group's name does not stand out. */
export function wifiDirectOptions(crypto: Pick<NearbyCrypto, 'randomBytes'>, band5: boolean): HostOptions {
  const word = (size: number, letters: string) => [...crypto.randomBytes(size)].map((b) => letters[b % letters.length]!).join('');
  const alnum = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return { ssid: `DIRECT-${word(2, alnum)}-Android_${word(4, 'abcdef0123456789')}`, passphrase: base64urlEncode(crypto.randomBytes(16)), band5 };
}

/** A Bonjour service name used once, so nothing in it marks this phone or this app; the service type is `Info.plist`'s. */
export function awdlOptions(crypto: Pick<NearbyCrypto, 'randomBytes'>): HostOptions {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return { ssid: [...crypto.randomBytes(12)].map((b) => letters[b % letters.length]!).join(''), band5: false };
}

/** What a `host` message carries: the radio's answer without its link, or the message without its `t`. */
function hostDetailsOf(h: HostDetails): HostDetails {
  const out: HostDetails = { kind: h.kind };
  if (h.ssid !== undefined) out.ssid = h.ssid;
  if (h.passphrase !== undefined) out.passphrase = h.passphrase;
  if (h.port !== undefined) out.port = h.port;
  if (h.band !== undefined) out.band = h.band;
  if (h.security !== undefined) out.security = h.security;
  return out;
}

/** What the host's making its group takes of `askMs`, about: the iPhone's join has the rest, so it ends before the host moves on. */
const HOSTING_MS = 10_000;

/** What `bringUp` uses of its session. */
export interface NearbyBringUp {
  role: NearbyRole;
  crypto: NearbyCrypto;
  /** The session's Wi-Fi keys: each attempt's own come from them. */
  wifi: NearbySessionKeys['wifi'];
  arrange: NearbyArrangeOptions | undefined;
  time: { sleep(ms: number): Promise<void> };
  attemptMs: number;
  /** The same for an attempt that `asks`. */
  askMs: number;
  /** Its `fallbacks` is set however it ends. */
  report: Pick<NearbySessionReport, 'fallbacks'>;
  readyWithin(link: NearbyLink): Promise<Message>;
  /** One message off a link being brought up. The pipe is read only through `next`. */
  readOne(link: NearbyLink): Promise<Message>;
  /**
   * The pipe's next message, by the session's own open read, which stays the session's until `took`. When the pipe
   * carries on as the link, the next step takes what that read brings. A read of this function's own, left open there,
   * took the teammate's next message and nobody heard it: both phones then waited until one stalled (2026-12-21).
   */
  next(): Promise<Message>;
  took(): void;
  closeQuietly(link: NearbyLink): Promise<void>;
  /** Anything came: the stall clock restarts. */
  moved(): void;
  noteUpFailed(err: unknown): void;
}

/**
 * The next attempt's host moves on when the one before has had its time, or as soon as either phone's side of it is over
 * with no link, which the other says in `no-link` (2026-12-23): with no `ready` by the deadline it sends `host` with the next kind. The plan ends with the pipe, which
 * the GATT server always announces, so the two can only ever agree or drop.
 */
export async function bringUp(session: NearbyBringUp, pipe: NearbyLink, plan: readonly NearbyAttempt[]): Promise<NearbyLink> {
  const me = session.role;
  const wifi = session.wifi;
  /** Each attempt's own keys, so no two links of a session ever share a key and nonce. */
  const sealedFor = (attempt: number) => {
    const k = attemptKeysOf(session.crypto, wifi, attempt);
    return me === 'i' ? { send: k.iToR, receive: k.rToI } : { send: k.rToI, receive: k.iToR };
  };
  type Turn = { t: 'message'; m: Message } | { t: 'pipe-failed'; err: unknown } | { t: 'up'; at: number; link: NearbyLink } | { t: 'no-link'; at: number } | { t: 'time'; at: number };
  let at = 0;
  let finished = false;
  let pipeRead: Promise<Turn> | null = null;
  let pipeGone = false;
  let up: Promise<Turn> | null = null;
  let timer: Promise<Turn> | null = null;
  /** Groups this phone hosts, by attempt: each one an attempt moved past is taken down, and every one but the link's at the end. */
  const groups = new Map<number, { takeDown(): Promise<void> }>();
  let won = -1;
  const takeDownBefore = async (attempt: number) => {
    for (const [j, g] of [...groups]) {
      if (j >= attempt) continue;
      groups.delete(j);
      await g.takeDown().catch(() => undefined);
    }
  };

  /**
   * The joiner sends `ready` at once; the host, whose group may hand up several connections under
   * one attempt's keys, seals nothing until the joiner's `ready` has opened, so only the link that
   * proved the keys ever carries a frame under them and no nonce repeats on another.
   */
  const seal = async (attempt: number, made: Promise<NearbyLink>): Promise<Turn> => {
    let link: NearbyLink | null = null;
    try {
      link = await made;
      if (finished || attempt !== at) throw new OfflineError('a later attempt took over');
      await link.secure(sealedFor(attempt));
      const ready = encodeMessage({ t: 'ready' });
      const hosting = plan[attempt]!.host === me;
      const heard = hosting ? await session.readyWithin(link) : (await Promise.all([link.send(ready), session.readOne(link)]))[1];
      if (heard.t !== 'ready') throw new OfflineError('no ready');
      if (hosting && !finished && attempt === at) await link.send(ready);
      if (finished || attempt !== at) throw new OfflineError('a later attempt took over');
      return { t: 'up', at: attempt, link };
    } catch (err) {
      // Why it would not come up, while it was the attempt tried: not a group this phone took down for a later one (2026-12-04).
      if (!finished && attempt === at) session.noteUpFailed(err);
      if (link) await session.closeQuietly(link);
      return { t: 'no-link', at: attempt };
    }
  };
  /**
   * A hosted attempt whose group hands up every connection (`nextLink`, a hotspot): each one is
   * tried at once, the first to prove the attempt's keys is the link, and every other is
   * closed, so a stranger who connected first, or stays silent, holds nothing up.
   */
  const sealAny = (attempt: number, group: { link: Promise<NearbyLink>; nextLink(): Promise<NearbyLink> }): Promise<Turn> => new Promise<Turn>((resolve) => {
    const tried = new Set<NearbyLink>();
    let trying = 0;
    let more = true;
    let settled = false;
    const settle = (turn: Turn) => {
      if (settled) return;
      settled = true;
      resolve(turn);
      for (const l of tried) if (turn.t !== 'up' || l !== turn.link) void session.closeQuietly(l);
    };
    const tryOne = (made: Promise<NearbyLink>) => {
      trying += 1;
      void seal(attempt, made.then((l) => {
        if (settled) throw new OfflineError('another candidate is the link');
        tried.add(l);
        return l;
      })).then((turn) => {
        trying -= 1;
        if (turn.t === 'up' && settled) void session.closeQuietly(turn.link);
        else if (turn.t === 'up') settle(turn);
        else if (!more && trying === 0) settle(turn);
      });
    };
    tryOne(group.link);
    void (async () => {
      for (;;) {
        let next: NearbyLink;
        try {
          next = await group.nextLink();
        } catch {
          more = false;
          if (trying === 0) settle({ t: 'no-link', at: attempt });
          return;
        }
        if (settled || finished || attempt !== at) {
          more = false;
          await session.closeQuietly(next);
          return;
        }
        tryOne(Promise.resolve(next));
      }
    })();
  });
  /** This phone's next turn to host: nobody else will move on for it. */
  const myNext = (from: number) => {
    for (let j = from + 1; j < plan.length; j++) if (plan[j]!.host === me) return j;
    return -1;
  };
  const armTimer = () => {
    const turn = myNext(at);
    const armedAt = at;
    const ms = plan.slice(at, turn < 0 ? at : turn).reduce((sum, a) => sum + (a.asks ? session.askMs : session.attemptMs), 0);
    timer = turn < 0 ? null : session.time.sleep(ms).then((): Turn => ({ t: 'time', at: armedAt }));
  };
  /**
   * This phone's side of the attempt under way is over with no link: the next is begun at once, when it is this phone's to
   * host, and otherwise the other is told, who hosts it. A phone from before 2026-12-23 ignores that, and its time runs out.
   */
  const over = async (attempt: number): Promise<NearbyLink | null> => {
    if (plan[attempt + 1]?.host === me) return begin(attempt + 1);
    // The pipe may have gone, as when the other has the link already: the loop hears of that itself.
    if (!pipeGone) await pipe.send(encodeMessage({ t: 'no-link', attempt })).catch((err: unknown) => { if (!isDrop(err)) throw err; });
    return null;
  };
  /** Answers the link once the pipe is it. */
  const begin = async (attempt: number): Promise<NearbyLink | null> => {
    at = attempt;
    up = null;
    await takeDownBefore(attempt);
    const { kind, host, band5, asks } = plan[attempt]!;
    if (kind === 'bluetooth') {
      if (host === me) {
        await pipe.send(encodeMessage({ t: 'host', attempt, kind }));
        return pipe;
      }
      armTimer();
      return null;
    }
    armTimer();
    if (host !== me) return null;
    let hosted: Awaited<ReturnType<NearbyArrangeOptions['radio']['host']>> | null = null;
    try {
      const { radio } = session.arrange!;
      const direct = (at5: boolean) => radio.host('wifi-direct', wifiDirectOptions(session.crypto, at5));
      // One attempt for both bands where the other's person is asked: nobody has been, until the group is made (2026-12-23).
      hosted = kind === 'wifi-direct' ? await (asks && band5 ? direct(true).catch(() => direct(false)) : direct(band5))
        : await radio.host(kind, kind === 'awdl' ? awdlOptions(session.crypto) : { band5 });
    } catch (err) {
      // Its radio would not host.
      session.noteUpFailed(err);
      return over(attempt);
    }
    groups.set(attempt, hosted);
    await pipe.send(encodeMessage({ t: 'host', attempt, ...hostDetailsOf(hosted) }));
    const { nextLink } = hosted;
    up = nextLink ? sealAny(attempt, { link: hosted.link, nextLink: () => nextLink.call(hosted) }) : seal(attempt, hosted.link);
    return null;
  };
  try {
    const first = await begin(0);
    if (first) return first;
    for (;;) {
      pipeRead ??= pipeGone ? null : session.next().then((m): Turn => ({ t: 'message', m }), (err: unknown): Turn => ({ t: 'pipe-failed', err }));
      const waits = [pipeRead, up, timer].filter((w): w is Promise<Turn> => w !== null);
      if (waits.length === 0) throw new OfflineError('the pipe went and no link came');
      const turn: Turn = await Promise.race(waits);
      session.moved();
      if (turn.t === 'message') {
        pipeRead = null;
        session.took();
        const { m } = turn;
        if (m.t === 'host') {
          const other = me === 'i' ? 'r' : 'i';
          // The host names its attempt, since two attempts can be of one kind (Wi-Fi Direct at 5 GHz, then any band),
          // and the attempt picks the link's keys. One the plan does not hold is a broken phone; one behind
          // this phone's own move on crossed it, and is stale.
          const found = m.attempt;
          const planned = found === undefined ? undefined : plan[found];
          if (found === undefined || !planned || planned.host !== other || planned.kind !== m.kind) throw new SayBye('protocol', 'host off the plan');
          if (found < at) continue;
          at = found;
          await takeDownBefore(found);
          if (m.kind === 'bluetooth') return pipe;
          armTimer();
          up = seal(found, session.arrange ? session.arrange.radio.join(m.kind, hostDetailsOf(m), planned.asks ? session.askMs - HOSTING_MS : undefined) : Promise.reject(new OfflineError('no radio')));
        } else if (m.t === 'no-link') {
          // Of an attempt this phone moved on from already, it says nothing new. The one who hosts the next goes on.
          if (m.attempt !== at || plan[at + 1]?.host !== me) continue;
          const taken = await begin(at + 1);
          if (taken) return taken;
        } else throw new SayBye('protocol', `${m.t} while arranging`);
      } else if (turn.t === 'pipe-failed') {
        pipeRead = null;
        if (!isDrop(turn.err)) throw turn.err;
        // The other may have heard `ready` already and closed it.
        if (!up) throw turn.err;
        pipeGone = true;
      } else if (turn.t === 'up') {
        if (turn.at !== at) continue;
        won = turn.at;
        finished = true;
        await session.closeQuietly(pipe);
        return turn.link;
      } else if (turn.t === 'no-link') {
        if (turn.at !== at) continue;
        up = null;
        const taken = await over(at);
        if (taken) return taken;
      } else if (turn.at === at) {
        const next = myNext(at);
        timer = null;
        if (next >= 0) {
          const taken = await begin(next);
          if (taken) return taken;
        }
      }
    }
  } finally {
    finished = true;
    session.report.fallbacks = at;
    // The group whose link won stays until that link ends; every other one goes now.
    for (const [j, g] of groups) if (j !== won) await g.takeDown().catch(() => undefined);
  }
}

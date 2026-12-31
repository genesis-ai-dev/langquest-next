import { OfflineError } from '@langquest-next/sync';
import type { FindTunables, HeardAdvert, HostDetails, HostedGroup, HostOptions, NearbyCapabilities, NearbyLink, NearbyRadio, SeenPhone } from '@langquest-next/sync/nearby';
import {
  NEARBY_DROP_CODES, nearbyCodeOf, nearbyLinkNative, type NativeCapabilities, type NativeHeardAdvert, type NativeHosted, type NativeSeenPhone, type NearbyLinkEvents,
  type NearbyLinkNative, type NearbyNativeCode
} from '../../modules/nearby-link';

/**
 * The nearby module on an Android phone or an iPhone as sync's `NearbyRadio` and `NearbyLink`
 * (docs/nearby-sync-plan.md 5.9, 5.12, and section 7's phase 5). Mechanism only: what to trust and when to connect is
 * the room's and the session's. Every call that fails with a code saying the link went
 * (`NEARBY_DROP_CODES`) rejects with sync's `OfflineError`, as the contract says; any other
 * code rejects with a `NearbyNativeError` naming it, so diagnostics and the screen can tell a
 * refused group from a full disk. Events come up field for field. Links are kept by id with
 * what `onLinkDown` said of them, so a call on a link that went rejects at once and never
 * reaches native, but for `receive`: what the other phone said before it left is still read.
 * Nothing here logs a key, salt or address.
 */

/** A native rejection that is not a drop, by its code (`modules/nearby-link/src/codes.ts`). */
export class NearbyNativeError extends Error {
  override name = 'NearbyNativeError';
  constructor(readonly code: NearbyNativeCode) {
    super(code);
  }
}

/** How long `host` and `join` may take natively; arguments from JavaScript, because a Kotlin edit needs a store review. */
interface NearbyRadioOptions {
  hostDeadlineMs: number;
  /** Where sync gives no time of its own: an iPhone's question has longer (`askMs`, 2026-12-23). */
  joinDeadlineMs: number;
  /**
   * How long an iPhone whose person said no to "wants to join Wi-Fi network" is not asked again. A session tries a
   * teammate's Wi-Fi Direct group (twice with one from before 2026-12-23), then their hotspot, and each asks; and the
   * next session asks again. Until this has passed, or the person taps a card's button (`forgetDeclined`), a join that would ask ends
   * at once as the no it was, and the session goes on over Bluetooth.
   */
  joinDeclinedMs: number;
  /** How long after a join ends the app waits before it reads whether it is still in the background (`whenJoinsEnd`). */
  joinSettleMs: number;
  now: () => number;
}

const NEARBY_RADIO_DEFAULTS: NearbyRadioOptions = {
  hostDeadlineMs: 20_000, joinDeadlineMs: 25_000, joinDeclinedMs: 600_000, joinSettleMs: 2_000, now: () => Date.now()
};

/**
 * How a Bluetooth pipe sends (docs/nearby-sync-plan.md 5.12), from the store build that reads these on: with the short
 * connection interval, and asking for an acknowledgement once each 16 KB, not of every 512 bytes. A phone that loses a
 * write nobody acknowledges loses the whole session (`TAG_FAILED`). Should phones turn out to, `pipeAckBytes` 0 in an
 * app update asks for every one again (docs/decisions/2026-12-11-share-nearby-moves-more-at-once.md).
 */
export const NEARBY_PIPE = { pipeLowLatency: true, pipeAckBytes: 16 * 1024 };

/**
 * What every link is told, from the store build that reads these on (docs/nearby-sync-plan.md 5.12): how a pipe sends,
 * and two for Wi-Fi. `deadAfterMs`: a teammate who walked away or whose phone went off ends the link within about half
 * a minute, where the system's own times left a file waiting out `fileStallMs`, ten minutes. An Android that is sending
 * to a phone that went still waits on the system (a link sending is not asked whether the other is alive), and for it
 * the stall clock is the limit: about a minute and the file's own time (`stallAfter`, 2026-12-23). `freeCheckBytes`: a file being received asks the disk what it has free once
 * each 4 MB, since on an iPhone the question costs more than the write (`PartWriter.swift`).
 */
export const NEARBY_LINKS = { ...NEARBY_PIPE, deadAfterMs: 30_000, freeCheckBytes: 4 * 1024 * 1024 };

/** What the app reads beside sync's radio: the module's own facts and Find's errors. */
export interface PhoneRadio extends NearbyRadio {
  /** Everything `capabilities()` says, with the two facts the screen's disabled row needs (`bluetoothLe`, `granted`). */
  facts(): Promise<NativeCapabilities>;
  /** Find failed natively (Bluetooth off, advertising refused): the code, never a key or address. */
  onFindError(hear: (code: NearbyNativeCode) => void): () => void;
  /** A join with a system dialog is under way (a hotspot, or any network on an iPhone): the dialog takes the app to the background, which is not leaving (5.8). */
  joiningHotspot(): boolean;
  /**
   * Once no such join is under way and the dialog has had time to go: the caller then reads whether the app is still in
   * the background, which this time is leaving. Without it a person who left during a join was never seen to leave.
   */
  whenJoinsEnd(): Promise<void>;
  /** The person asked for a share themself: an iPhone that said no to joining a network may be asked again (`joinDeclinedMs`). */
  forgetDeclined(): void;
  // Give the app's group (docs/nearby-sync-plan.md 14.5), Android only, so a new phone that installed from it joins with
  // no third code. Each answers "none" in a build without it (an older binary under a newer update): Let someone in then
  // hosts a group of its own, as before.
  /** Whether Let someone in can run on Give the app's group now: a session serves, and this build hosts there. */
  giveGroupServing(): Promise<boolean>;
  /** A let-in listener on Give the app's running group, as `host('wifi-direct')` answers; NOT_AVAILABLE in a build without it. */
  hostOnGiveGroup(): Promise<HostDetails & HostedGroup>;
  /** What Give the app's server answers at `/join`: this join link, or null for nothing. */
  setGiveJoin(link: string | null): Promise<void>;
  /** Ends Give the app's session: its server, and its group once no let-in listener holds it. */
  stopGiveApp(): Promise<void>;
  /** The new phone: the join link a Give the app server on the Wi-Fi it is on offers, or null. */
  findGiveJoin(): Promise<string | null>;
}

/**
 * The binding with its listeners. Expo's `NativeModule` type names the class's constructor, so an
 * interface extending it carries none of `EventEmitter`'s methods; the module object has them.
 */
export type NearbyBinding = NearbyLinkNative & {
  addListener<K extends keyof NearbyLinkEvents>(name: K, listener: NearbyLinkEvents[K]): { remove(): void };
};

const DROPS: ReadonlySet<string> = new Set(NEARBY_DROP_CODES);
const KEY_BYTES = 32;

/** A rejection as the contract says it: `OfflineError` on a drop, the code otherwise. */
function failure(error: unknown): Error {
  const code = nearbyCodeOf(error) ?? 'INTERNAL';
  return DROPS.has(code) ? new OfflineError(code) : new NearbyNativeError(code);
}

async function call<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    throw failure(error);
  }
}

/** Bytes as the binding takes them: one whole buffer, so no view's offset is lost on the way down. */
function bytes(view: Uint8Array): Uint8Array {
  return view.byteOffset === 0 && view.byteLength === view.buffer.byteLength ? view : view.slice();
}

/** Bytes as they come up: a `ByteArray` arrives as a `Uint8Array`, and anything else is read as one. */
function received(value: unknown): Uint8Array | null {
  if (value === null || value === undefined) return null;
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value as number[]);
  throw new NearbyNativeError('INTERNAL');
}

function seenOf(e: NativeSeenPhone): SeenPhone {
  const seen: SeenPhone = { peer: e.peer, salt: e.salt, r: e.r, tag: e.tag, summary: e.summary, echo: e.echo, connectable: e.connectable, scan: e.scan };
  if (typeof e.rssi === 'number') seen.rssi = e.rssi;
  if (e.viaName === true) seen.viaName = true;
  return seen;
}

function advertOf(e: NativeHeardAdvert): HeardAdvert {
  const heard: HeardAdvert = { peer: e.peer, salt: e.salt, connectable: e.connectable, scan: e.scan };
  if (typeof e.rssi === 'number') heard.rssi = e.rssi;
  return heard;
}

function capabilitiesOf(c: NativeCapabilities): NearbyCapabilities {
  return {
    sdk: c.sdk, advertise: c.advertise, directByName: c.directByName, band5: c.band5, hotspot: c.hotspot, joinHotspot: c.joinHotspot,
    bluetoothOn: c.bluetoothOn, wifiOn: c.wifiOn, locationOn: c.locationOn,
    ...(typeof c.scanResponse === 'boolean' ? { scanResponse: c.scanResponse } : {}),
    ...(typeof c.awdl === 'boolean' ? { awdl: c.awdl } : {}),
    ...(typeof c.joinDirect === 'boolean' ? { joinDirect: c.joinDirect } : {})
  };
}

/**
 * A join that shows a system dialog: a hotspot on any phone, and any network on an iPhone
 * (`NEHotspotConfiguration`), which alone says `joinDirect`; awdl asks nothing.
 */
function asksToJoin(kind: 'wifi-direct' | 'hotspot' | 'awdl', iphone: boolean): boolean {
  return kind === 'hotspot' || (kind === 'wifi-direct' && iphone);
}

function hostDetailsOf(h: NativeHosted): HostDetails {
  const out: HostDetails = { kind: h.kind, port: h.port };
  if (h.ssid !== undefined) out.ssid = h.ssid;
  if (h.passphrase !== undefined) out.passphrase = h.passphrase;
  if (h.band !== undefined) out.band = h.band;
  if (h.security !== undefined) out.security = h.security;
  return out;
}

function joinDetailsOf(d: HostDetails): { ssid?: string; passphrase?: string; port?: number; band?: string; security?: string } {
  const out: { ssid?: string; passphrase?: string; port?: number; band?: string; security?: string } = {};
  if (d.ssid !== undefined) out.ssid = d.ssid;
  if (d.passphrase !== undefined) out.passphrase = d.passphrase;
  if (d.port !== undefined) out.port = d.port;
  if (d.band !== undefined) out.band = d.band;
  if (d.security !== undefined) out.security = d.security;
  return out;
}

function hostOptionsOf(o: HostOptions): { ssid?: string; passphrase?: string; band5: boolean } {
  const out: { ssid?: string; passphrase?: string; band5: boolean } = { band5: o.band5 };
  if (o.ssid !== undefined) out.ssid = o.ssid;
  if (o.passphrase !== undefined) out.passphrase = o.passphrase;
  return out;
}

/** Every key's 32 bytes end to end, newest first, as `startFind` takes them. */
function joinedKeys(keys: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(keys.length * KEY_BYTES);
  keys.forEach((key, i) => {
    if (key.length !== KEY_BYTES) throw new NearbyNativeError('BAD_ARGUMENT');
    out.set(key, i * KEY_BYTES);
  });
  return out;
}

/** The radio over one binding. Tests pass a fake one; the app passes the module (`nearbyRadio`). */
export function nearbyRadioOver(native: NearbyBinding, options: Partial<NearbyRadioOptions> = {}): PhoneRadio {
  const o = { ...NEARBY_RADIO_DEFAULTS, ...options };
  /** Each link this phone holds, and the code it went down with, if it did. */
  const links = new Map<string, { down: NearbyNativeCode | null }>();
  let joining = 0;
  /** What waits for every join with a dialog to end (`whenJoinsEnd`). */
  let joinsEnded: (() => void)[] = [];
  /** When this iPhone's person last said no to joining a network, or null. */
  let declinedAt: number | null = null;
  /** Only an iPhone's module says `joinDirect`; the room reads the capabilities before any join. */
  let iphone = false;
  const read = async (): Promise<NativeCapabilities> => {
    const c = await native.capabilities();
    iphone = c.joinDirect === true;
    return c;
  };

  native.addListener('onLinkDown', (e) => {
    const held = links.get(e.linkId);
    if (held) held.down = e.code;
  });

  function linkOf(linkId: string, kind: NearbyLink['kind']): NearbyLink {
    const held = { down: null as NearbyNativeCode | null };
    links.set(linkId, held);
    const gone = () => held.down !== null || links.get(linkId) !== held;
    /**
     * A link that went, or that this phone closed, takes no more calls: they reject at once as a
     * drop. A call that fails once it has gone is a drop too, whatever its code (a reader that
     * failed ends the link `INTERNAL`), named by how the link went.
     */
    const on = async <T>(work: () => Promise<T>): Promise<T> => {
      if (gone()) throw new OfflineError(held.down ?? 'LINK_CLOSED');
      try {
        return await call(work);
      } catch (error) {
        if (!(error instanceof OfflineError) && gone()) throw new OfflineError(held.down ?? 'LINK_CLOSED');
        throw error;
      }
    };
    return {
      kind,
      canMoveFiles: kind !== 'bluetooth',
      send: (message) => on(() => native.send(linkId, bytes(message))),
      receive: async () => {
        const { down } = held;
        if (down === null || links.get(linkId) !== held) return on(async () => received(await native.receive(linkId)));
        // Native keeps what came before the other phone ended the link, such as its `busy`, until this phone closes it (2026-12-29).
        try {
          return received(await native.receive(linkId));
        } catch {
          throw new OfflineError(down);
        }
      },
      sendOpening: (b) => on(() => native.sendOpening(linkId, bytes(b))),
      receiveOpening: (size, deadlineMs) => on(async () => received(await native.receiveOpening(linkId, size, deadlineMs))),
      // Copies, because native zeroes what it is given once the keys are in.
      secure: (keys) => on(() => native.secure(linkId, keys.send.slice(), keys.receive.slice())),
      sendFile: (f) => on(() => native.sendFile(linkId, f.transferId, f.uri, f.size)),
      receiveFile: (f) => on(async () => {
        const r = await native.receiveFile(linkId, f.transferId, f.stagingUri, f.maxBytes, f.minFreeBytes);
        return { size: r.size, sha256: r.sha256 };
      }),
      cancelFile: (transferId) => on(() => native.cancelFile(linkId, transferId)),
      close: async () => {
        if (links.get(linkId) !== held) return;
        links.delete(linkId);
        await native.closeLink(linkId).catch(() => undefined);
      }
    };
  }

  const listen = <A extends unknown[]>(subscribe: (hear: (...a: A) => void) => { remove(): void }, hear: (...a: A) => void): (() => void) => {
    const sub = subscribe(hear);
    return () => sub.remove();
  };

  /** A group hosted, as sync's radio answers `host`: its details, its first link, refusals for it alone, and take down. */
  function hostedOf(hosted: NativeHosted, kind: 'wifi-direct' | 'hotspot' | 'awdl'): HostDetails & HostedGroup {
    const nextLink = () => call(async () => linkOf(await native.hostLink(hosted.hostId), kind));
    const link = nextLink();
    // Nobody may ever come: an abandoned attempt's link is not an unhandled rejection.
    link.catch(() => undefined);
    return {
      ...hostDetailsOf(hosted),
      link,
      // Neither a hotspot's server nor awdl's is bound to a network of its own, so native hands up every connection in turn (Hosted.kt).
      ...(kind !== 'wifi-direct' ? { nextLink } : {}),
      onRefused: (hear) => listen((h) => native.addListener('onRefused', (e) => { if (e.hostId === hosted.hostId) h(); }), hear),
      takeDown: () => call(() => native.takeDown(hosted.hostId))
    };
  }

  return {
    capabilities: () => call(async () => capabilitiesOf(await read())),
    facts: () => call(read),
    startFind: (args: { kFind: Uint8Array; scanKeys: Uint8Array[]; payload: Uint8Array; r: Uint8Array; tunables: FindTunables }) =>
      call(() => {
        // Every pipe comes of finding, so this comes before any. A phone that will not take it sends as before.
        native.configureLinks({ ...NEARBY_LINKS }).catch(() => undefined);
        return native.startFind(bytes(args.kFind), joinedKeys(args.scanKeys), bytes(args.payload), bytes(args.r), { ...args.tunables });
      }),
    updateFind: (args) => call(() => native.updateFind(bytes(args.payload), bytes(args.r))),
    stopFind: () => call(() => native.stopFind()),
    holdScan: (held) => call(() => native.holdScan(held)),
    holdSalt: (held) => call(() => native.holdSalt(held)),
    onFound: (hear) => listen((h) => native.addListener('onFound', (e) => h(seenOf(e))), hear),
    onAdvert: (hear) => listen((h) => native.addListener('onAdvert', (e) => h(advertOf(e))), hear),
    onFormSalt: (hear) => listen((h) => native.addListener('onFormSalt', (e) => (typeof e.rssi === 'number' ? h(e.salt, e.rssi) : h(e.salt))), hear),
    onSalt: (hear) => listen((h) => native.addListener('onSalt', (e) => h(e.salt)), hear),
    onPipe: (hear) => listen((h) => native.addListener('onPipe', (e) => h(linkOf(e.linkId, 'bluetooth'), e.salt)), hear),
    onFindError: (hear) => listen((h) => native.addListener('onFindError', (e) => h(e.code)), hear),
    openPipe: (peer, salt, scan) => call(async () => linkOf(await native.openPipe(peer, salt, scan), 'bluetooth')),
    host: async (kind, opts) => hostedOf(await call(() => native.host(kind, hostOptionsOf(opts), o.hostDeadlineMs)), kind),
    join: async (kind, details, deadlineMs) => {
      const asks = asksToJoin(kind, iphone);
      // An iPhone answers its own person's no as NO_PERMISSION (`WifiJoin.swift`); an Android's hotspot dialog does not say.
      const mayDecline = asks && iphone;
      if (mayDecline && declinedAt !== null && o.now() - declinedAt < o.joinDeclinedMs) throw new NearbyNativeError('NO_PERMISSION');
      if (asks) joining += 1;
      try {
        const link = linkOf(await call(() => native.join(kind, joinDetailsOf(details), deadlineMs ?? o.joinDeadlineMs)), kind);
        if (mayDecline) declinedAt = null;
        return link;
      } catch (error) {
        if (mayDecline && error instanceof NearbyNativeError && error.code === 'NO_PERMISSION') declinedAt = o.now();
        throw error;
      } finally {
        if (asks) joining -= 1;
        if (joining === 0 && joinsEnded.length > 0) {
          const waiting = joinsEnded;
          joinsEnded = [];
          for (const done of waiting) done();
        }
      }
    },
    joiningHotspot: () => joining > 0,
    whenJoinsEnd: async () => {
      if (joining > 0) await new Promise<void>((done) => { joinsEnded.push(done); });
      await new Promise<void>((done) => { setTimeout(done, o.joinSettleMs); });
    },
    forgetDeclined: () => { declinedAt = null; },
    stopAll: async () => {
      // Native closes every link; none of them takes another call.
      for (const held of links.values()) held.down ??= 'STOPPED';
      links.clear();
      await call(() => native.stopAll());
    },
    giveGroupServing: async () => {
      if (!givesGroup(native) || typeof native.giveAppStatus !== 'function') return false;
      return (await call(() => native.giveAppStatus())).serving === true;
    },
    hostOnGiveGroup: async () => {
      if (!givesGroup(native)) throw new NearbyNativeError('NOT_AVAILABLE');
      // Give the app's group is Wi-Fi Direct: one link, and the group's own name and passphrase in the details.
      return hostedOf(await call(() => native.hostOnGiveGroup(o.hostDeadlineMs)), 'wifi-direct');
    },
    setGiveJoin: async (link) => {
      if (typeof native.setGiveJoin === 'function') await call(() => native.setGiveJoin(link));
    },
    stopGiveApp: async () => {
      if (typeof native.stopGiveApp === 'function') await call(() => native.stopGiveApp());
    },
    findGiveJoin: async () => {
      if (typeof native.findGiveJoin !== 'function') return null;
      const found: unknown = await call(() => native.findGiveJoin());
      return typeof found === 'string' ? found : null;
    }
  };
}

/** Whether this build can run Let someone in on Give the app's group: hosting there and publishing the link both. */
function givesGroup(native: NearbyBinding): boolean {
  return typeof native.hostOnGiveGroup === 'function' && typeof native.setGiveJoin === 'function';
}

let radio: PhoneRadio | null | undefined;

/** The phone's radio, or null where the build has no module (an older binary under a newer update, a development client made before it). */
export function nearbyRadio(): PhoneRadio | null {
  if (radio === undefined) {
    const native = nearbyLinkNative();
    radio = native ? nearbyRadioOver(native as NearbyBinding) : null;
  }
  return radio;
}

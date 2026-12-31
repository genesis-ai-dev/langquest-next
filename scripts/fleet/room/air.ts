import { OfflineError } from '@langquest-next/sync';
import type { NearbyLink, NearbyRadio } from '@langquest-next/sync/nearby';
import { LinkPipe, memoryNearbyAir, type MemoryFiles, type MemoryNearbyAir, type MemoryNearbyPair, type Random, type VirtualTime } from '@langquest-next/sync/src/testing';
import { around, type FieldModel } from './field';

/**
 * One room's air, as real radios are (docs/fleet-simulation.md, Rooms): the memory radios of the tests, with what the
 * tests leave out. An advert is missed; a scan starts again only six seconds after the last; a Bluetooth connection takes
 * time and can hang; a Wi-Fi group takes time to make and to join, an iPhone's join waits for its person, and some fail;
 * every link has a speed, and all the room's Wi-Fi shares one air; a link dies now and then, and each side notices late.
 */

/** Android allows five scan starts in thirty seconds; both platforms' modules leave this between two. */
const SCAN_START_GAP_MS = 6_000;
const ROTATE_MS: [number, number] = [240_000, 360_000];
/** A native frame's sealed header and tag, beside its body. */
const FRAME_OVERHEAD = 37;
/** A link that hears nothing this long ends (`NEARBY_LINKS.deadAfterMs`), but not on a phone in the middle of sending a file. */
const DEAD_AFTER_MS = 30_000;
/** The module's own limit on a join, where the session gives none. */
const JOIN_MS = 25_000;
const IPHONE_CAPS = { scanResponse: false, directByName: false, hotspot: false, joinHotspot: true, awdl: true, joinDirect: true };

/** A radio's refusal, with the code a phone's module gives. */
export class RadioError extends OfflineError {
  constructor(readonly code: string) {
    super(code);
  }
}

export interface AirPhone {
  id: string;
  os: 'android' | 'iphone';
  /** The person answers iOS's question to join a phone's Wi-Fi: false when they refuse or miss it. */
  answersJoin(): Promise<boolean>;
}

/** What the air counted. */
export interface AirCounts {
  pipes: number;
  pipeFails: number;
  joinsAsked: number;
  joinFails: number;
  linksUp: number;
  linksDied: number;
  bytes: { bluetooth: number; wifi: number };
}

interface Listening { from: number; lastStart: number; held: boolean }

export class RoomAir {
  readonly shelf: MemoryFiles = new Map();
  readonly counts: AirCounts = { pipes: 0, pipeFails: 0, joinsAsked: 0, joinFails: 0, linksUp: 0, linksDied: 0, bytes: { bluetooth: 0, wifi: 0 } };
  private readonly air: MemoryNearbyAir;
  private readonly wifi = new LinkPipe();
  private readonly listening = new Map<string, Listening>();
  private readonly phones = new Map<string, AirPhone>();
  /** The links each phone has up, to end them when its radios stop. */
  private readonly up = new Map<string, Set<() => void>>();
  /** Phones out of range or switched off, with nothing said (`leave`). */
  private readonly gone = new Set<string>();
  /** Who holds each link, and how many files each of them is sending on it. */
  private readonly holders = new Map<MemoryNearbyPair, Map<string, number>>();
  private readonly random: Random;

  constructor(private readonly time: VirtualTime, random: Random, private readonly field: FieldModel) {
    this.random = random.fork('air');
    this.air = memoryNearbyAir({ time, files: this.shelf, hears: (listener, advertiser) => this.hears(listener, advertiser) });
    const scan = () => {
      this.air.scan();
      time.setTimeout(scan, 1_000);
    };
    time.setTimeout(scan, 500);
  }

  /**
   * A phone goes out of range, or off, with nothing said. The emulators' own radios showed what the other sees
   * (2026-12-23 and 24, docs/nearby-stability-plan.md, section 5): one that receives hears of it within half a minute, and one in the middle of
   * sending a file never does.
   */
  leave(id: string): void {
    this.gone.add(id);
    for (const [pair, holders] of this.holders) {
      const other = [...holders.keys()].find((h) => h !== id);
      if (!holders.has(id) || other === undefined) continue;
      const look = () => {
        if (pair.closedBy.a || pair.closedBy.b) return;
        if (holders.get(other) === 0) pair.drop();
        else this.time.setTimeout(look, 1_000);
      };
      this.time.setTimeout(look, DEAD_AFTER_MS);
    }
  }

  private pairOf(link: NearbyLink): MemoryNearbyPair | undefined {
    return [...this.air.pipes, ...this.air.links, ...this.air.strangers].map((l) => l.pair).reverse().find((p) => p.a === link || p.b === link);
  }

  private hears(listener: string, advertiser: string): boolean {
    if (this.gone.has(listener) || this.gone.has(advertiser)) return false;
    const l = this.listening.get(listener);
    if (!l || l.held || this.time.now() < l.from) return false;
    return this.random.chance(this.phones.get(advertiser)!.os === 'iphone' ? this.field.hearsIphone : this.field.hearsAndroid);
  }

  /** A scan starts: now, or once the gap since the last start has passed. */
  private scanStarts(id: string): void {
    const now = this.time.now();
    const before = this.listening.get(id);
    const from = Math.max(now, (before?.lastStart ?? -Infinity) + SCAN_START_GAP_MS);
    this.listening.set(id, { from, lastStart: from, held: false });
  }

  radio(phone: AirPhone): NearbyRadio {
    const { time, field, random } = this;
    const { id } = phone;
    this.phones.set(id, phone);
    this.up.set(id, new Set());
    const inner = phone.os === 'iphone' ? this.air.radio(id, IPHONE_CAPS) : this.air.radio(id);
    // One Bluetooth radio, whatever it is connected to.
    const bluetooth = new LinkPipe();
    let finding = 0;
    const rotates = (find: number) => {
      time.setTimeout(() => {
        if (find !== finding) return;
        this.air.rotate(id);
        rotates(find);
      }, ROTATE_MS[0] + random() * (ROTATE_MS[1] - ROTATE_MS[0]));
    };
    const wrap = (link: NearbyLink) => this.shaped(id, link, bluetooth);
    return {
      capabilities: () => inner.capabilities(),
      startFind: async (a) => {
        await inner.startFind(a);
        finding += 1;
        this.scanStarts(id);
        rotates(finding);
      },
      updateFind: (a) => inner.updateFind(a),
      stopFind: async () => {
        finding += 1;
        await inner.stopFind();
      },
      holdScan: async (held) => {
        await inner.holdScan(held);
        if (held) this.listening.set(id, { ...this.listening.get(id)!, held: true });
        else this.scanStarts(id);
      },
      holdSalt: (held) => inner.holdSalt(held),
      onFound: (h) => inner.onFound(h),
      onAdvert: (h) => inner.onAdvert!(h),
      onFormSalt: (h) => inner.onFormSalt(h),
      onSalt: (h) => inner.onSalt(h),
      onPipe: (h) => inner.onPipe((pipe, salt) => h(wrap(pipe), salt)),
      openPipe: async (peer, salt, scan) => {
        for (let tries = 1; ; tries++) {
          if (!random.chance(field.pipeFails) && !this.gone.has(peer) && !this.gone.has(id)) break;
          await time.sleep(field.pipeTimeoutMs);
          if (tries >= field.pipeTries) {
            this.counts.pipeFails += 1;
            throw new RadioError('PIPE_TIMEOUT');
          }
        }
        await time.sleep(around(random, field.pipeMs));
        let link: NearbyLink;
        try {
          link = await inner.openPipe(peer, salt, scan);
        } catch {
          this.counts.pipeFails += 1;
          throw new RadioError('PEER_GONE');
        }
        this.counts.pipes += 1;
        return wrap(link);
      },
      host: async (kind, opts) => {
        await time.sleep(around(random, field.groupMs));
        const hosted = await inner.host(kind, opts);
        const { nextLink } = hosted;
        const link = hosted.link.then(wrap);
        link.catch(() => undefined);
        return { ...hosted, link, ...(nextLink ? { nextLink: () => nextLink.call(hosted).then(wrap) } : {}) };
      },
      join: async (kind, details, deadlineMs = JOIN_MS) => {
        const until = time.now() + deadlineMs;
        const late = async (code: string): Promise<never> => {
          this.counts.joinFails += 1;
          if (code === 'JOIN_TIMEOUT') await time.sleep(Math.max(0, until - time.now()));
          throw new RadioError(code);
        };
        const asks = phone.os === 'iphone' && kind !== 'awdl';
        if (asks) {
          this.counts.joinsAsked += 1;
          if (!await phone.answersJoin()) return late('NO_PERMISSION');
          if (time.now() > until) return late('JOIN_TIMEOUT');
        }
        const fails = asks ? field.iphoneJoinFails : kind === 'awdl' ? field.awdlFails : field.joinFails;
        if (random.chance(fails)) return late(random.chance(0.5) ? 'JOIN_TIMEOUT' : 'JOIN_FAILED');
        await time.sleep(around(random, asks ? field.iphoneJoinMs : kind === 'awdl' ? field.awdlMs : field.joinMs));
        if (time.now() > until) return late('JOIN_TIMEOUT');
        const link = await inner.join(kind, details, deadlineMs);
        this.counts.linksUp += 1;
        const { pair } = this.air.links[this.air.links.length - 1]!;
        // It dies one day: both sides find out only once it has been quiet a while.
        time.setTimeout(() => {
          if (pair.closedBy.a || pair.closedBy.b) return;
          this.counts.linksDied += 1;
          pair.drop();
        }, around(random, field.linkLastsMs, 1) + field.noticeMs);
        return wrap(link);
      },
      stopAll: async () => {
        finding += 1;
        await inner.stopAll();
        for (const end of [...this.up.get(id)!]) end();
      }
    };
  }

  private shaped(id: string, inner: NearbyLink, bluetooth: LinkPipe): NearbyLink {
    const { time, field, counts, shelf } = this;
    const { now, sleep } = time;
    const slow = inner.kind === 'bluetooth';
    const mine = slow ? bluetooth : new LinkPipe();
    const mineUp = this.up.get(id)!;
    const pair = this.pairOf(inner);
    if (!pair) throw new Error('a link with no pair');
    const holders = this.holders.get(pair) ?? new Map<string, number>();
    this.holders.set(pair, holders.set(id, 0));
    const silent = () => [...holders.keys()].some((h) => this.gone.has(h));
    /** Never ends, until this side closes the link or the link ends. */
    let hung: ((e: Error) => void)[] = [];
    const hangs = async () => {
      while (silent()) {
        if (pair.closedBy.a || pair.closedBy.b) throw new RadioError('LINK_CLOSED');
        await Promise.race([sleep(1_000), new Promise<never>((_, no) => { hung.push(no); })]);
      }
    };
    const close = async () => {
      mineUp.delete(end);
      for (const no of hung.splice(0)) no(new RadioError('LINK_CLOSED'));
      // Out of range, its goodbye is heard by nobody.
      if (this.gone.has(id)) return;
      await inner.close();
    };
    const end = () => { void close().catch(() => undefined); };
    mineUp.add(end);
    const carry = async (bytes: number) => {
      counts.bytes[slow ? 'bluetooth' : 'wifi'] += bytes;
      if (slow) return mine.carry(bytes, { ...field.bluetooth, dropRate: 0 }, now, sleep);
      const { latencyMs, bytesPerSecond, roomBytesPerSecond } = field.wifi;
      await Promise.all([
        mine.carry(bytes, { latencyMs, bytesPerSecond, dropRate: 0 }, now, sleep),
        this.wifi.carry(bytes, { latencyMs, bytesPerSecond: roomBytesPerSecond, dropRate: 0 }, now, sleep)
      ]);
    };
    return {
      kind: inner.kind,
      canMoveFiles: inner.canMoveFiles,
      async send(message) {
        await carry(message.length + FRAME_OVERHEAD);
        // Behind a file that goes nowhere it waits as the file does (emulators, 2026-12-24); else into the system's buffer, and nobody reads it.
        if (silent() && holders.get(id)! > 0) await hangs();
        if (silent()) return;
        return inner.send(message);
      },
      receive: () => inner.receive(),
      async sendOpening(bytes) {
        await carry(bytes.length);
        return inner.sendOpening(bytes);
      },
      receiveOpening: (size, deadlineMs) => inner.receiveOpening(size, deadlineMs),
      secure: (keys) => inner.secure(keys),
      async sendFile(file) {
        holders.set(id, holders.get(id)! + 1);
        try {
          await carry(file.size);
          await hangs();
          return await inner.sendFile(file);
        } finally {
          holders.set(id, holders.get(id)! - 1);
        }
      },
      receiveFile: async (file) => {
        const moved = await inner.receiveFile(file);
        // A file has no bytes here, only its hash and size (`shelved`).
        const [hash, size] = new TextDecoder().decode(shelf.get(file.stagingUri) ?? new Uint8Array()).split(':');
        return hash && size !== undefined ? { size: Number(size), sha256: hash } : moved;
      },
      cancelFile: (transferId) => inner.cancelFile(transferId),
      close
    };
  }

  /** A file this phone serves, as its uri: on the air it is the text `<hash>:<size>`. */
  shelved(id: string, hash: string, size: number): string {
    const uri = `${id}/${hash}`;
    if (!this.shelf.has(uri)) this.shelf.set(uri, new TextEncoder().encode(`${hash}:${size}`));
    return uri;
  }
}

import { canonicalJson, privilegesOfFixedRole, type LanguageState, type LibraryDoc, type OrgState } from '@langquest-next/core';
import { base64urlEncode, bytesToHex, utf8Encode, type NearbyPeople } from '@langquest-next/core/nearby';
import { LanguageSession, MemoryStore } from '@langquest-next/sync';
import type { NearbyRoomOptions, NearbySessionTunables, NearbySessionReport } from '@langquest-next/sync/nearby';
import { FakeServer, fakeSha256, fakeWorker, seededRandom, VirtualTime, type Random } from '@langquest-next/sync/src/testing';
import { RoomAir, type AirCounts } from './air';
import { FIELD, type FieldModel } from './field';
import { RoomPhone, type PhoneCounts, type PhoneSpec } from './phone';

/** A team in one place with no internet (docs/fleet-simulation.md, Rooms): what the language's guides name, who holds what, and what came of it. */

export const ORG = 'org1';
export const LANG = 'luke';
export const START = Date.UTC(2026, 11, 24, 2, 17);
const LOOK_MS = 5_000;

export interface WorldOptions {
  seed: number;
  /** Guide files the book's documents name, their sizes in bytes. */
  files: readonly number[];
  /** Files each guide names. */
  filesPerDoc: number;
  /** Text in each guide, KB. */
  docKb: number;
  /** Documents the organization's library names and nobody here holds. */
  docsNobodyHas: number;
  recordingBytes: number;
  phones: readonly PhoneSpec[];
  field?: Partial<FieldModel>;
  /** More for every room: another tunable, to try a change before making it. */
  room?: Partial<NearbyRoomOptions>;
  session?: Partial<NearbySessionTunables>;
  /** From then on, the first phone seen taking files (never the room's first) goes out of range with nothing said. */
  oneLeavesAtMs?: number;
  /** It may be in any session then, not only one that brings it files: over Bluetooth none does. */
  leavesInAnySession?: boolean;
  /** Give up after this long. */
  limitMs: number;
  /** Real radios and the clock on the wall in place of the models (docs/fleet-simulation.md, Real radios). */
  real?: { time: RoomClock; air: RadiosOfRoom };
  /** Told of each session that ended past Hello, for a replay's timeline. */
  onSession?: (line: SessionSeen) => void;
}

/** What a room needs of its time: `VirtualTime`, or the clock on the wall. */
export type RoomClock = Pick<VirtualTime, 'now' | 'setTimeout' | 'clearTimeout' | 'sleep' | 'runFor' | 'errors'>;
/** What a room needs of its air: the model, or real phones' radios. */
export type RadiosOfRoom = Pick<RoomAir, 'radio' | 'leave' | 'shelved' | 'counts'> & { shelf: Pick<RoomAir['shelf'], 'delete'> };

export interface SessionSeen {
  atMs: number;
  phone: string;
  with: string | null;
  how: string;
  link: string | null;
  ms: number;
  filesGot: number;
  docsGot: number;
  recordingsGot: number;
}

interface GuideDoc { hash: string; doc: LibraryDoc; text: string; urls: string[] }

export interface PhoneResult extends PhoneCounts {
  id: string;
  os: string;
  /** When it first held everything the others could give, ms from the start; null when it never did. */
  completeMs: number | null;
  /** The least this phone could have taken: every byte it lacked at the start at one link's speed, and what each file costs it. */
  boundMs: number;
}

export interface RoomResult {
  seed: number;
  ms: number;
  complete: boolean;
  phones: PhoneResult[];
  air: AirCounts;
  errors: string[];
  realMs: number;
}

const reg = <V>(value: V) => ({ value, hlc: '001800000000000:000000:dA', eventId: 'e' });

export class World {
  readonly startedAt = START;
  readonly time: RoomClock;
  readonly random: Random;
  readonly seed: number;
  readonly server = new FakeServer();
  readonly worker = fakeWorker('room', { now: () => this.time.now() });
  readonly privileges = [...privilegesOfFixedRole('coordinator')];
  readonly people: NearbyPeople = { privilegesIn: () => privilegesOfFixedRole('coordinator'), languageListed: () => true };
  readonly discovery = { gen: 1, key: base64urlEncode(new Uint8Array(32).fill(7)), floor: 1 };
  readonly files: { url: string; size: number }[];
  readonly docs: GuideDoc[] = [];
  readonly units = Array.from({ length: 80 }, (_, i) => `Exodus ${i + 1}`);
  readonly recordings = new Map<string, number>();
  readonly recordingBytes: number;
  readonly org: Pick<OrgState, 'library' | 'recommendations'>;
  readonly passageLinks: LanguageState['passageLinks'];
  private readonly air: RadiosOfRoom;
  private readonly byUrl = new Map<string, { size: number; key: string }>();
  private readonly byHash = new Map<string, GuideDoc>();
  private readonly phones: RoomPhone[];
  private here: RoomPhone[] = [];
  private lacking = new Set<RoomPhone>();

  constructor(readonly o: WorldOptions) {
    this.seed = o.seed;
    const time = new VirtualTime(START);
    this.time = o.real?.time ?? time;
    this.random = seededRandom(o.seed);
    this.recordingBytes = o.recordingBytes;
    this.files = o.files.map((size, i) => ({ url: `https://guides.example/exodus/${i}.mp3`, size }));
    for (const f of this.files) this.byUrl.set(f.url, { size: f.size, key: bytesToHex(fakeSha256(utf8Encode(f.url))) });
    for (let i = 0; i < this.files.length; i += o.filesPerDoc) {
      const urls = this.files.slice(i, i + o.filesPerDoc).map((f) => f.url);
      const doc = {
        format: 'study@1', title: `Exodus ${i}`, pattern: 'FIA', about: '', source: 'fia.bible', language: 'eng', ref: 'EXO 1:1-8', versification: 'ab'.repeat(32), deps: ['ab'.repeat(32)],
        steps: urls.map((url, k) => ({ id: `s${k}`, title: 'Listen', text: 'Water. '.repeat(Math.ceil((o.docKb * 1024) / 7 / urls.length)), audio: { url } })), resources: [], terms: []
      } as unknown as LibraryDoc;
      const text = canonicalJson(doc);
      const guide = { hash: bytesToHex(fakeSha256(utf8Encode(text))), doc, text, urls };
      this.docs.push(guide);
      this.byHash.set(guide.hash, guide);
    }
    const items: Record<string, unknown> = {};
    const links: Record<string, Record<string, unknown>> = {};
    const item = (docHash: string) => ({
      kind: reg('material'), name: reg('Guide'), description: reg(''), copiedFrom: reg(null), versions: { [docHash]: { docHash, hlc: 'x', eventId: 'e', actorId: 'a' } },
      sharing: reg({ shared: false, subscribable: false }), archived: reg(false), subscription: reg(null), pinned: reg(null)
    });
    this.docs.forEach((d, i) => {
      items[`guide${i}`] = item(d.hash);
      (links[this.units[i % this.units.length]!] ??= {})[`guide${i}`] = reg(true);
    });
    for (let i = 0; i < o.docsNobodyHas; i++) items[`other${i}`] = item(this.random.hash());
    this.org = { library: items, recommendations: {} } as unknown as World['org'];
    this.passageLinks = links as unknown as LanguageState['passageLinks'];
    this.air = o.real?.air ?? new RoomAir(time, this.random, { ...FIELD, ...o.field });
    this.phones = o.phones.map((p) => new RoomPhone(p, this, this.air));
  }

  docOf(hash: string): GuideDoc | undefined { return this.byHash.get(hash); }
  keyOf(url: string): string { return this.byUrl.get(url)!.key; }
  sizeOf(url: string): number { return this.byUrl.get(url)!.size; }
  urlsOf(docs: ReadonlySet<string>): Set<string> { return new Set([...docs].flatMap((h) => this.byHash.get(h)?.urls ?? [])); }

  /** Whether someone here holds something this phone wants, as last looked. */
  lacks(phone: RoomPhone): boolean { return this.lacking.has(phone); }

  ended(phone: RoomPhone, r: NearbySessionReport, how: string, ms: number): void {
    const now = this.time.now();
    if (!r.peer?.profileId) return;
    this.o.onSession?.({
      atMs: now - START, phone: phone.spec.id, with: r.peer.profileId.replace('person-', ''), how, link: r.linkKind, ms,
      filesGot: r.libraryFiles?.got ?? 0, docsGot: r.topUp?.kept ?? 0, recordingsGot: r.files.got
    });
  }

  private look(): void {
    this.lacking = new Set(this.here.filter((p) => p.lacksHere(this.here.filter((o) => o !== p)) > 0));
    for (const p of this.here) {
      if (this.lacking.has(p)) p.completeAt = null;
      else p.completeAt ??= this.time.now();
    }
  }

  /** The least a phone could take: what it lacks over one link at full speed, and its own cost for each. */
  private bound(phone: RoomPhone): number {
    const others = this.phones.filter((p) => p !== phone);
    const { bytesPerSecond } = { ...FIELD, ...this.o.field }.wifi;
    let bytes = 0;
    let n = 0;
    for (const { url, size } of this.files) if (!phone.study.has(url) && others.some((o) => o.study.has(url))) { bytes += size; n += 1; }
    for (const [hash, size] of this.recordings) if (!phone.disk.has(hash)) { bytes += size; n += 1; }
    return (bytes / bytesPerSecond) * 1000 + n * phone.spec.model.fileMs;
  }

  async run(): Promise<RoomResult> {
    const real = performance.now();
    const { time } = this;
    const lead = await LanguageSession.open({
      orgId: ORG, languageId: LANG, actorId: 'lead', deviceId: 'lead', store: new MemoryStore(), transport: this.server.transportFor(),
      files: { snapshot: () => new Set(), sizes: () => new Map(), sizeOf: () => undefined, formatOf: () => undefined, reclaim: () => [], onChange: () => () => undefined },
      upload: async () => undefined, download: async () => undefined, limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER },
      timers: { now: time.now, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, random: this.random },
      client: { newId: () => this.random.uuid(), now: () => Math.floor(time.now()) }
    });
    await lead.appendMany(this.units.map((unitId, i) => ({ type: 'v1.UnitAdded' as const, payload: { unitId, parentUnitId: null, kind: 'passage', label: unitId, order: String(i).padStart(3, '0') } })));
    await lead.sync();
    lead.close();
    for (const p of this.phones) await p.prepare();
    const bounds = new Map(this.phones.map((p) => [p, this.bound(p)]));
    const started = time.now();
    for (const p of this.phones) {
      time.setTimeout(() => {
        this.here.push(p);
        p.open();
        this.look();
      }, p.spec.comesAtMs ?? 0);
    }
    // Everyone is here, and everything anyone will ask for has been asked for.
    const lastComes = Math.max(...this.phones.flatMap((p) => [p.spec.comesAtMs ?? 0, ...(p.spec.wantsLater && Number.isFinite(p.spec.wantsLater.atMs) ? [p.spec.wantsLater.atMs] : [])]));
    // The one then taking files from another walks off, nothing said.
    const walksOff = () => {
      const p = this.here.find((x) => x !== this.phones[0] && (x.taking || (this.o.leavesInAnySession && x.inSession)));
      if (!p) { time.setTimeout(walksOff, 1_000); return; }
      this.here = this.here.filter((x) => x !== p);
      p.leave();
      p.completeAt = null;
      this.look();
    };
    if (this.o.oneLeavesAtMs !== undefined) time.setTimeout(walksOff, this.o.oneLeavesAtMs);
    let level = 0;
    while (time.now() - started < this.o.limitMs) {
      await time.runFor(LOOK_MS);
      this.look();
      // Over once every phone has held everything for a while, so a phone still finishing a session is not cut short.
      level = this.lacking.size === 0 && time.now() - started > lastComes ? level + 1 : 0;
      if (level >= 4) break;
    }
    const complete = this.lacking.size === 0;
    const ends = this.phones.map((p) => (p.completeAt === null ? null : p.completeAt - started));
    return {
      seed: this.seed, complete, ms: complete ? Math.max(...ends.map((e) => e ?? 0)) : time.now() - started,
      phones: this.phones.map((p, i) => ({ ...p.counts, id: p.spec.id, os: p.spec.model.os, completeMs: ends[i]!, boundMs: bounds.get(p)! })),
      air: this.air.counts, errors: time.errors.map((e) => (e instanceof Error ? e.stack ?? e.message : String(e))), realMs: Math.round(performance.now() - real)
    };
  }
}

import { newCommandId, type LanguageState } from '@langquest-next/core';
import { nearbyDocHeadOf, type ChainLink } from '@langquest-next/core/nearby';
import { LanguageSession, MemoryStore, OfflineError, type LocalFiles, type Transport } from '@langquest-next/sync';
import {
  MemoryLibraryFileOrigins, MemoryNearbyMarks, filesFingerprint, nearbyClient, nearbyFiles, nearbyKeepOf, NEARBY_OPEN_FILE_BYTES, NearbyRoom, NearbySession,
  type NearbyFetchFile, type NearbyGenerations, type NearbyLibrary, type NearbyRadio, type NearbyRoomEvent, type NearbySessionReport, type NearbyStudyLinks
} from '@langquest-next/sync/nearby';
import { fakeSha256, fakeSigner, type Random } from '@langquest-next/sync/src/testing';
import { cardKeys, cardsAfterEnded, cardsAfterHeard, cardsOf, NO_CARDS_STATE, type NearbyCard } from '../../../apps/mobile/src/nearby/nearbyCardsModel';
import { roomFactsOf } from '../../../apps/mobile/src/nearby/nearbyRoomFacts.native';
import {
  namesOf, NEARBY_OPEN_FRESH_MS, NEARBY_OPEN_REST_MS, NEARBY_RADIO_TUNABLES, NEARBY_RUN_START, NEARBY_TICK_MS, nearbyRunReducer, openFilesOf, radiosFor, roomLimitsFor, turnedAwayUnwelcome,
  type NearbyRunAction, type NearbyRunState, type SharingMode
} from '../../../apps/mobile/src/nearby/nearbyRunModel';
import { movedAnything, runAfter, runOver, runStarted, runTakes, type ShareRun, type ShareRunHeard } from '../../../apps/mobile/src/nearby/shareRunModel';
import { teammateRowsOf } from '../../../apps/mobile/src/nearby/shareNearbyModel';
import { between, type PersonModel, type PhoneModel } from './field';
import { LANG, ORG, type RadiosOfRoom, type World } from './world';

/**
 * One phone in the room (docs/fleet-simulation.md, Rooms): the app's own language session, file moves, room and nearby
 * sessions, its own rules for who is worth a session, what the radios may do, its cards, its tapped shares and what its
 * screen says, on simulated time. What is modelled is what a simulator cannot run: the hook that starts, swaps and rests
 * the room (`useNearbyWhileOpen`, `turn` here), the disk, the time a file and a document cost, and the person.
 */

const FIND = { rotateMinMs: 240_000, rotateMaxMs: 360_000, scanStartGapMs: 6_000, scanRestartMs: 1_500_000, connectRetries: 2, connectable: 'always' as const };
const GB = 1024 * 1024 * 1024;

export interface PhoneSpec {
  id: string;
  model: PhoneModel;
  person: PersonModel;
  /** Guide files here at the start, by index. */
  files: Iterable<number>;
  /** Guide documents here at the start, by index. */
  docs: Iterable<number>;
  /** Recordings this person made offline before the room opens. */
  records?: number;
  /** When this phone opens LangQuest in the room, ms after the first. */
  comesAtMs?: number;
  /** When this person taps a share at full speed for whoever is there, ms after the first phone: a replay's taps. */
  sharesAtMs?: readonly number[];
  /** Guide files this person asks for only later (a book downloaded, a type switched on), ms after the first phone; never with Infinity. */
  wantsLater?: { files: Iterable<number>; atMs: number };
}

/** What one phone did, counted. */
export interface PhoneCounts {
  sessions: Record<string, number>;
  busyHeard: number;
  cardTaps: number;
  connectTaps: number;
  restarts: number;
  filesGot: number;
  bytesGot: number;
  recordingsGot: number;
  docsGot: number;
  /** Time in a session of its own, and time it lacked something here with nothing arriving. */
  inSessionMs: number;
  waitingMs: number;
  longestWaitMs: number;
  /** Of `waitingMs`: its screen said "Up to date", said a teammate is busy, or gave no reason. */
  saidUpToDateMs: number;
  saidBusyMs: number;
  saidNothingMs: number;
}

interface Holding { room: NearbyRoom; mode: SharingMode; stopped: boolean }

export class RoomPhone {
  readonly counts: PhoneCounts = {
    sessions: {}, busyHeard: 0, cardTaps: 0, connectTaps: 0, restarts: 0, filesGot: 0, bytesGot: 0, recordingsGot: 0, docsGot: 0,
    inSessionMs: 0, waitingMs: 0, longestWaitMs: 0, saidUpToDateMs: 0, saidBusyMs: 0, saidNothingMs: 0
  };
  /** Guide files here, by address; recordings, by hash. */
  readonly study = new Set<string>();
  readonly disk = new Map<string, number>();
  readonly docsHere = new Set<string>();
  /** When it last held everything someone in the room could give it. */
  completeAt: number | null = null;
  view: NearbyRunState = NEARBY_RUN_START;
  private session!: LanguageSession;
  private radio!: NearbyRadio;
  private readonly crypto;
  private chain: ChainLink[] = [];
  private readonly random: Random;
  private holding: Holding | null = null;
  private starting = false;
  private run: ShareRun | null = null;
  private restUntil = 0;
  private timing: NearbyRoom['cadenceState'] = null;
  private sessionSince = 0;
  private cards = NO_CARDS_STATE;
  private names: ReadonlyMap<string, string> = new Map();
  /** A card or a question the person has seen and will act on, by its identity. */
  private readonly acting = new Set<string>();
  private lastArrival = 0;
  private shared = 0;
  private lastTurn = 0;
  private patience = Infinity;
  left = false;
  private neededUrls: ReadonlySet<string> = new Set();
  private notYet: ReadonlySet<string> = new Set();
  /** The phone's one JavaScript thread, as far as files and documents take it. */
  private cpuFree = 0;
  private docsCameAt = -Infinity;
  private online = true;
  private readonly changedFiles = new Set<() => void>();
  private diskVersion = 0;

  constructor(readonly spec: PhoneSpec, private readonly world: World, private readonly air: RadiosOfRoom) {
    this.random = world.random.fork(`phone:${spec.id}`);
    this.crypto = fakeSigner(`room:${world.seed}:${spec.id}`);
  }

  get profileId(): string { return `person-${this.spec.id}`; }
  get inSession(): boolean { return this.view.current !== null; }
  /** Files are coming to it now. */
  get taking(): boolean { return (this.view.current?.guideFilesIn ?? 0) > 0; }

  private async cpu(ms: number): Promise<void> {
    const { time } = this.world;
    this.cpuFree = Math.max(this.cpuFree, time.now()) + ms;
    await time.sleep(this.cpuFree - time.now());
  }

  /** The app while online, before the room: the language as the server has it, and a certificate. */
  async prepare(): Promise<void> {
    const { world, spec } = this;
    const { time } = world;
    this.chain = await world.worker.certify({ installKey: this.crypto.publicKey, profileId: this.profileId, deviceId: spec.id }, { orgId: ORG, privileges: world.privileges });
    for (const i of spec.files) this.study.add(world.files[i]!.url);
    for (const i of spec.docs) this.docsHere.add(world.docs[i]!.hash);
    this.notYet = new Set([...(spec.wantsLater?.files ?? [])].map((i) => world.files[i]!.url));
    this.needs();
    const inner = world.server.transportFor();
    const transport = new Proxy(inner, {
      get: (t, k) => {
        const v = Reflect.get(t, k, t) as unknown;
        return typeof v === 'function' ? (...a: unknown[]) => (this.online ? (v as (...x: unknown[]) => unknown).apply(t, a) : Promise.reject(new OfflineError('no signal'))) : v;
      }
    }) as Transport;
    const files = this.localFiles();
    this.session = await LanguageSession.open({
      orgId: ORG, languageId: LANG, actorId: this.profileId, deviceId: spec.id, store: new MemoryStore(), transport, files,
      upload: async () => { throw new OfflineError('no signal'); }, download: async () => { throw new OfflineError('no signal'); },
      limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER },
      timers: { now: time.now, setTimeout: time.setTimeout, clearTimeout: time.clearTimeout, random: this.random },
      // Whole milliseconds, as a phone's clock says them: a hello with a fraction is malformed.
      client: { newId: () => this.random.uuid(), now: () => Math.floor(time.now()), nearby: nearbyClient({ sha256: fakeSha256, holdsCertificate: () => true }) },
      fetchFile: this.fetchFile(),
      nearbyFiles: nearbyFiles({
        marks: new MemoryNearbyMarks(), installKey: () => this.crypto.publicKey, canReview: () => false, org: () => null, studyLinks: this.studyLinks(),
        needsSettled: (waited) => waited >= 30_000 || time.now() - this.docsCameAt >= spec.model.settleMs, libraryOrigins: new MemoryLibraryFileOrigins()
      }),
      holdChoice: () => ({ hold: true })
    });
    await this.session.sync();
    this.online = false;
    this.radio = this.air.radio({ id: spec.id, os: spec.model.os, answersJoin: () => this.answersJoin() });
    for (let i = 0; i < (spec.records ?? 0); i++) await this.record(i);
  }

  private async record(i: number): Promise<void> {
    const { world } = this;
    const hash = this.random.hash();
    const size = Math.round(world.recordingBytes * (0.5 + this.random()));
    world.recordings.set(hash, size);
    this.disk.set(hash, size);
    this.filesChanged();
    await this.session.append('v1.RecordingAdded', {
      recordingId: newCommandId(this.profileId, `r${i}`), unitId: world.units[this.random.int(0, world.units.length - 1)]!, kind: 'target', cards: [{ hash, durationMs: 30_000, format: 'm4a' }]
    });
  }

  // ---- what it lacks ----------------------------------------------------------------

  /** Every file its guides name: this phone keeps the whole book. Worked out again once documents came. */
  private needs(): void {
    const all = this.world.urlsOf(this.docsHere);
    this.neededUrls = this.notYet.size > 0 ? new Set([...all].filter((u) => !this.notYet.has(u))) : all;
  }

  /** What the others here hold that this phone wants: files, documents and recordings, counted. */
  lacksHere(others: readonly RoomPhone[]): number {
    let n = 0;
    for (const { url } of this.world.files) if (!this.study.has(url) && !this.notYet.has(url) && others.some((o) => o.study.has(url))) n += 1;
    for (const { hash } of this.world.docs) if (!this.docsHere.has(hash) && others.some((o) => o.docsHere.has(hash))) n += 1;
    for (const hash of this.world.recordings.keys()) if (!this.disk.has(hash) && others.some((o) => o.disk.has(hash))) n += 1;
    return n;
  }

  private arrived(): void {
    this.lastArrival = this.world.time.now();
    this.patience = Infinity;
  }

  // ---- the phone's own pieces ---------------------------------------------------------

  private filesChanged(): void {
    this.diskVersion += 1;
    for (const l of this.changedFiles) l();
  }

  private localFiles(): LocalFiles {
    const phone = this;
    return {
      snapshot: () => new Set(this.disk.keys()),
      get version() { return phone.diskVersion; },
      sizes: () => this.disk,
      sizeOf: (hash) => this.disk.get(hash),
      formatOf: (hash) => (this.disk.has(hash) ? 'm4a' : undefined),
      reclaim: () => [],
      onChange: (l) => { this.changedFiles.add(l); return () => { this.changedFiles.delete(l); }; }
    };
  }

  private fetchFile(): NearbyFetchFile {
    return {
      stagingUri: (f) => `${this.spec.id}/${f.hash}.${f.format}.nearby.part`,
      commit: async (f, uri, size) => {
        await this.cpu(this.spec.model.fileMs);
        this.air.shelf.delete(uri);
        this.disk.set(f.hash, size);
        this.counts.recordingsGot += 1;
        this.counts.bytesGot += size;
        this.arrived();
        this.filesChanged();
      },
      discard: async (uri) => { this.air.shelf.delete(uri); },
      uriOf: (f) => (this.disk.has(f.hash) ? this.air.shelved(this.spec.id, f.hash, this.disk.get(f.hash)!) : null),
      freeBytes: () => 60 * GB,
      remove: () => []
    };
  }

  private studyLinks(): NearbyStudyLinks {
    const { world, study } = this;
    return {
      held: (urls) => urls.filter((u) => study.has(u)),
      fingerprint: () => filesFingerprint([...study].map((u) => world.keyOf(u))),
      lacking: (urls) => urls.filter((u) => !study.has(u) && this.neededUrls.has(u)),
      serve: (url) => (study.has(url) ? { uri: this.air.shelved(this.spec.id, world.keyOf(url), world.sizeOf(url)), size: world.sizeOf(url) } : null),
      sizeOf: (url) => (study.has(url) ? world.sizeOf(url) : undefined),
      stage: (url) => ({ stagingUri: `${this.spec.id}/${world.keyOf(url)}.nearby.part`, maxBytes: 50 * 1024 * 1024, minFreeBytes: 0 }),
      adopt: async (url, uri, size) => {
        await this.cpu(this.spec.model.fileMs);
        this.air.shelf.delete(uri);
        study.add(url);
        this.counts.filesGot += 1;
        this.counts.bytesGot += size;
        this.arrived();
      },
      neededLacking: (urls) => urls.some((u) => !study.has(u) && this.neededUrls.has(u)),
      neededMissing: () => [...this.neededUrls].filter((u) => !study.has(u))
    };
  }

  private library(): NearbyLibrary {
    const { world, docsHere } = this;
    return {
      org: () => world.org,
      language: () => ({ ...(this.session.client.getState() as LanguageState), passageLinks: world.passageLinks }),
      docs: {
        head: async (hash) => (docsHere.has(hash) ? nearbyDocHeadOf(world.docOf(hash)!.doc) : null),
        text: async (hash) => (docsHere.has(hash) ? world.docOf(hash)!.text : null),
        keep: async (hash, text) => {
          await this.cpu((text.length / 1024) * this.spec.model.docMsPerKb);
          docsHere.add(hash);
          this.counts.docsGot += 1;
          this.docsCameAt = world.time.now();
          this.arrived();
          this.needs();
          return true;
        }
      }
    };
  }

  // ---- the shared room, as `useNearbyWhileOpen` runs it --------------------------------

  /** Walked off: nothing it does is heard here any more. */
  leave(): void {
    this.left = true;
    this.air.leave(this.spec.id);
    void this.stop();
  }

  /** LangQuest opens here, in the room, with Share nearby on. */
  open(): void {
    const { time } = this.world;
    this.lastArrival = this.lastTurn = time.now();
    const turn = () => {
      if (this.left) return;
      time.setTimeout(turn, NEARBY_TICK_MS);
      this.turn();
    };
    time.setTimeout(turn, this.random() * NEARBY_TICK_MS);
    const later = this.spec.wantsLater;
    if (later && Number.isFinite(later.atMs)) time.setTimeout(() => { this.notYet = new Set(); this.needs(); this.lastArrival = time.now(); }, Math.max(0, this.world.startedAt + later.atMs - time.now()));
  }

  private turn(): void {
    const { time } = this.world;
    const now = time.now();
    this.measure(now);
    const h = this.holding;
    if (h) void h.room.tick(now).catch((e: unknown) => { if (!h.stopped) time.errors.push(e); });
    this.person(now);
    if (runOver(this.run, now)) this.run = null;
    const wanted: SharingMode = this.run ? 'run' : 'open';
    if (h && !this.inSession && h.mode !== wanted) void this.stop().then(() => this.start(wanted));
    else if (!h && now >= this.restUntil) void this.start(wanted);
  }

  private async stop(): Promise<void> {
    const h = this.holding;
    if (!h) return;
    this.holding = null;
    h.stopped = true;
    this.heard({ t: 'stopped' });
    this.timing = h.room.cadenceState;
    this.see({ t: 'room', report: { t: 'stopped', why: 'asked' }, worn: false });
    await h.room.stop();
  }

  private async start(mode: SharingMode): Promise<void> {
    if (this.starting || this.holding) return;
    this.starting = true;
    const { time } = this.world;
    try {
      this.names = await this.readNames();
      const held: Holding = { room: null as unknown as NearbyRoom, mode, stopped: false };
      held.room = this.roomOf(mode, (e) => this.reported(held, e));
      this.holding = held;
      await held.room.start(time.now(), this.timing ?? undefined);
      this.timing = null;
      if (!held.stopped) this.see({ t: 'started' });
    } catch (e) {
      time.errors.push(e);
      this.holding = null;
    } finally {
      this.starting = false;
    }
  }

  private readonly readNames = async () => namesOf(await this.session.client.nearbyMeta(`nearbyNames:${ORG}`));

  private see(a: NearbyRunAction): void {
    this.view = nearbyRunReducer(this.view, a);
  }

  private heard(e: ShareRunHeard): void {
    const now = this.world.time.now();
    if (this.run) this.run = runAfter(this.run, e, now);
    if (runOver(this.run, now)) this.run = null;
  }

  private reported(held: Holding, e: NearbyRoomEvent): void {
    if (held.stopped) return;
    const now = this.world.time.now();
    if (e.t === 'session') {
      this.sessionSince = now;
      this.heard({ t: 'session' });
    }
    if (e.t === 'level') this.heard({ t: 'level' });
    if (e.t === 'teammates') this.cards = cardsAfterHeard(this.cards, e.seen.flatMap((x) => (x.key ? [x.key] : [])), now);
    if (e.t === 'ended') {
      this.ended(e.report);
      this.heard({ t: 'ended', key: e.report.peer?.installKey ?? null, moved: movedAnything(e.report), workDone: e.report.workDone === true });
      this.cards = cardsAfterEnded(this.cards, e.report, now);
      void this.readNames().then((n) => { this.names = n; });
      if (turnedAwayUnwelcome(e.report)) this.rest();
    }
    this.see({ t: 'room', report: e, worn: false, names: this.names });
    if (e.t === 'stopped' && e.why !== 'asked' && e.why !== 'rest') this.rest();
  }

  private rest(): void {
    this.restUntil = this.world.time.now() + NEARBY_OPEN_REST_MS;
    void this.stop();
  }

  private ended(r: NearbySessionReport): void {
    const { ended } = r;
    const how = ended.how === 'said' ? `said:${ended.reason}${ended.detail ? ` (${ended.detail})` : ''}` : ended.how === 'heard' ? `heard:${ended.reason}` : ended.how;
    this.counts.sessions[how] = (this.counts.sessions[how] ?? 0) + 1;
    if (how === 'heard:busy') this.counts.busyHeard += 1;
    this.world.ended(this, r, how, this.world.time.now() - this.sessionSince);
  }

  private roomOf(mode: SharingMode, report: (e: NearbyRoomEvent) => void): NearbyRoom {
    const { world, crypto, spec } = this;
    const { client } = this.session;
    const moves = this.session.nearbyMoves()!;
    const keep = nearbyKeepOf(client, { orgId: ORG, streamId: LANG });
    const signer = { publicKey: crypto.publicKey, sign: crypto.sign, sha256: crypto.sha256, chainFor: (actorId: string) => (actorId === this.profileId ? this.chain : null) };
    const tappedFor = mode === 'run' ? (key: string) => runTakes(this.run, key) : undefined;
    const notesMetForMs = mode === 'run' ? NEARBY_OPEN_FRESH_MS : undefined;
    const library = this.library();
    const battery = { level: spec.model.battery, plugged: false };
    // Whole milliseconds, as `Date.now` says them: what a teammate said it holds, kept under a time with a fraction, is not read back.
    const time = { now: () => Math.floor(world.time.now()), sleep: world.time.sleep };
    return new NearbyRoom({
      radio: this.radio, crypto, keys: () => world.discovery,
      facts: { ...roomFactsOf({ client, moves, keep, crypto, signer, revoked: null, names: this.readNames, notesMetForMs, tappedFor, docsWanted: null, now: time.now }), filesFingerprint: () => moves.fingerprint?.() ?? null },
      ...roomLimitsFor(false, mode), mode,
      radios: (caps) => radiosFor(caps, false, NEARBY_RADIO_TUNABLES, mode === 'open' ? { directWifi: true } : null, mode === 'run'),
      ...(tappedFor ? { callFor: tappedFor } : {}),
      find: FIND, report, ...world.o.room,
      openSession: (args) => {
        const generations: NearbyGenerations = { sessionGen: args.gen, mine: () => ({ ...world.discovery, direct: true, certOrgSeq: 0 }), orgSeqHere: () => 0, keep: async () => undefined };
        const limits = mode === 'open' ? openFilesOf(NEARBY_OPEN_FILE_BYTES, battery) : null;
        return new NearbySession({
          role: args.role, link: args.link, crypto, orgId: ORG, languageId: LANG, deviceId: spec.id, chain: this.chain, signer, rootKeys: world.worker.rootKeys,
          gate: { people: () => world.people }, port: client, keep,
          opening: { kSess: args.kSess, salt: args.salt, kFind: args.kFind, ...(args.seen ? { seen: args.seen } : {}) },
          generations, older: args.older, ...(args.heardTag !== undefined ? { heardTag: args.heardTag } : {}),
          ...(args.onOpened ? { onOpened: args.onOpened } : {}), otherWaiting: args.otherWaiting, someoneWaits: args.someoneWaits,
          arrange: { radio: this.radio, radios: args.radios }, time, onProgress: (r) => this.see({ t: 'progress', report: r }), library,
          freshWithinMs: NEARBY_OPEN_FRESH_MS, ...(notesMetForMs !== undefined ? { notesMetForMs } : {}), ...(tappedFor ? { tappedFor } : {}),
          ...(world.o.session ? { tunables: world.o.session } : {}),
          ...(limits?.fileBytes !== undefined ? { fileBytes: limits.fileBytes } : {}), ...(limits?.limit ? { fileLimit: limits.limit } : {}), files: moves
        });
      }
    });
  }

  // ---- the person ---------------------------------------------------------------------

  private async answersJoin(): Promise<boolean> {
    const { person } = this.spec;
    if (this.random.chance(person.joinMissed)) return false;
    await this.world.time.sleep(between(this.random, person.joinMs));
    return true;
  }

  private person(now: number): void {
    const { person } = this.spec;
    const due = (this.spec.sharesAtMs ?? []).filter((at) => now >= this.world.startedAt + at).length;
    if (due > this.shared) {
      this.shared = due;
      const keys = this.view.teammates.flatMap((m) => (m.key ? [m.key] : []));
      if (keys.length > 0) {
        this.counts.cardTaps += 1;
        this.run = { ...runStarted('recordings', keys, now), sharing: this.inSession };
      }
    }
    const cards = cardsOf({ state: this.cards, now, teammates: this.view.teammates, quiet: null, localNet: this.spec.model.os === 'iphone' ? 'granted' : null, run: this.run, tapCoversAll: this.spec.model.os === 'iphone' });
    for (const card of cards) {
      const id = card.t === 'connect' ? 'connect' : card.t === 'recordings' ? `recordings:${card.key}` : card.t;
      if (this.acting.has(id) || (card.t === 'recordings' && card.who !== 'here')) continue;
      this.acting.add(id);
      this.world.time.setTimeout(() => {
        this.acting.delete(id);
        this.press(card);
      }, between(this.random, person.cardMs));
    }
    // Something is here for them, nothing comes, and nothing says why: sharing off, and on again.
    if (this.inSession || now - this.lastArrival < person.patienceMs[0] || !this.world.lacks(this)) {
      if (this.inSession) this.patience = Infinity;
      return;
    }
    if (this.patience === Infinity) this.patience = now + between(this.random, person.patienceMs) - person.patienceMs[0];
    if (now < this.patience) return;
    this.patience = now + between(this.random, person.patienceMs);
    this.counts.restarts += 1;
    void this.stop();
  }

  private press(card: NearbyCard): void {
    const now = this.world.time.now();
    if (card.t === 'connect') {
      // Gone from the screen by now: nothing to press.
      if (!this.view.teammates.some((m) => m.state === 'maybe')) return;
      this.counts.connectTaps += 1;
      this.holding?.room.tap(card.tag);
      this.see({ t: 'tapped', tag: card.tag, all: this.spec.model.os === 'iphone' });
      return;
    }
    if (card.t !== 'recordings' || !this.cards.waiting.has(card.key)) return;
    this.counts.cardTaps += 1;
    const keys = cardKeys(card);
    this.run = this.run
      ? { ...runStarted(card.t, [...this.run.keys, ...keys], now), sharing: this.run.sharing, done: this.run.done.filter((k) => !keys.includes(k)) }
      : { ...runStarted(card.t, keys, now), sharing: this.inSession };
  }

  // ---- what it was like ---------------------------------------------------------------

  private measure(now: number): void {
    const passed = now - this.lastTurn;
    this.lastTurn = now;
    const c = this.counts;
    if (this.inSession) c.inSessionMs += passed;
    if (!this.world.lacks(this)) {
      this.lastArrival = now;
      return;
    }
    const quiet = now - this.lastArrival;
    if (quiet < 10_000) return;
    c.waitingMs += passed;
    c.longestWaitMs = Math.max(c.longestWaitMs, quiet);
    if (this.inSession) return;
    const { teammates, sessions, current, level, met } = this.view;
    const rows = teammateRowsOf(teammates, [], this.spec.model.os === 'iphone', { sessions, current, level: level && met, waiting: new Set([...this.cards.waiting.values()].flatMap((w) => (w.profileId ? [w.profileId] : []))) });
    if (rows.some((r) => r.state === 'busy')) c.saidBusyMs += passed;
    else if (level && met) c.saidUpToDateMs += passed;
    else c.saidNothingMs += passed;
  }
}

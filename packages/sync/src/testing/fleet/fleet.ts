import { createHash } from 'node:crypto';
import {
  CLOCK_AHEAD_TOLERANCE_MS, decodeHlc, emptyLanguageState, foldLanguage, foldOrg, isHlc, ORG_STREAM, SEED_ROLES,
  type AnyEvent, type Role
} from '@langquest-next/core';
import { SNAPSHOT_SCHEDULE } from '../../snapshotWorker';
import { FakeServer } from '../fakeServer';
import { fakeSha256, fakeSigner } from '../memoryNearbyLink';
import { base64urlEncode, newcomerProfileId } from '@langquest-next/core/nearby';
import { seededRandom, type Random } from '../random';
import { VirtualTime } from '../virtualTime';
import { OFFICE_HOURS, SimDevice, type FleetContext, type StorageShape, type WorkPattern } from './device';
import { always, NETWORKS, TIME, type Link } from './links';
import { FleetNearby, type FleetNearbyOptions, type NearbyStats } from './nearby';
import { coordinator, REVIEW_KINDS, reviewer, translator, type Persona } from './personas';

/** Monday 5 January 2026, 00:00 UTC: weekdays line up with work patterns. */
export const FLEET_EPOCH = Date.UTC(2026, 0, 5);

export interface CrewOptions {
  passages: number;
  translators: number;
  reviewers: number;
  /** Each translator's and reviewer's link, by role and index. The coordinator is on Wi-Fi. */
  link: (role: 'translator' | 'reviewer', index: number, random: Random) => Link;
  work?: WorkPattern;
  /** The coordinator moderates: on this share of its turns it redacts a note. */
  redactShare?: number;
  /**
   * With more than one language: the first this many translators work in two, their own and the
   * next one, opening one at a time as the app does. The rest, and every reviewer, work in one.
   */
  bilingual?: number;
}

export interface FleetOptions {
  seed: number;
  crew: CrewOptions;
  /**
   * The server's projection pass: how often it runs, and when it writes a new
   * snapshot (after `minNewEvents`, or `maxAgeMs` once the stream moved) and
   * how long a replaced one stays downloadable. Defaults to the server's own
   * rule (SNAPSHOT_SCHEDULE, decisions.md 88). The rule before it was
   * `{ minNewEvents: 1, maxAgeMs: 0, retainMs: 0 }`.
   */
  snapshots?: { everyMs: number; minNewEvents: number; maxAgeMs?: number; retainMs?: number } | null;
  /** Characters per snapshot piece; the server's is 256 KB. */
  chunkChars?: number;
  realtime?: { on: boolean; delayMs: number };
  /**
   * Move the audio too: each card is a file of this many bytes per second
   * of recording (the app's AAC is about 16,000), uploaded and downloaded
   * by the app's transfer workers over the same link as sync. Off by
   * default, so runs without it count exactly what they always did.
   */
  audio?: { bytesPerSecond: number } | null;
  /**
   * The organization lists its languages only at this simulated time: until then the server
   * refuses their events as not listed (`language not listed yet`), as it does when a phone pushes
   * a new language's events before the organization stream lists it, and phones queue them again.
   */
  unlistedUntil?: number;
  /**
   * Phones that keep the language on disk (decisions.md 143): every one, or
   * every other one, so the fleet's agreement covers both kinds of phone.
   */
  keepOnDisk?: boolean | 'half';
  /** Each phone's `checkpointEvery` (the app's is 2000), so a short run checkpoints and prunes. */
  checkpointEvery?: number;
  /**
   * The pass cuts each snapshot by passage and writes every line each run
   * (decisions.md 147), so phones that keep the language on disk take a
   * first download by fill. Off, the server is one from before.
   */
  serverCut?: boolean;
  /**
   * Phones can share nearby (docs/nearby-sync-plan.md): each SyncClient takes the nearby
   * platform, holds a fake-worker certificate, and the server attests what a phone pulled.
   * Off, a fleet runs exactly as it did before nearby existed.
   */
  nearby?: FleetNearbyOptions | null;
  /** The server refuses a clock over 5 minutes ahead of it, as `append_events` does; the phone re-stamps. Off by default, so runs without it count what they always did. */
  clockAhead?: boolean;
  /** Languages the organization has, each its own stream (decision 37). One by default. */
  languages?: number;
  /**
   * The server holds every write and read to the organization's memberships and roles
   * (FakeServer `rules`): on by default. Off, it accepts everything, as before 2026-12-15.
   */
  rules?: boolean;
  /** When apps are open: every one all day (the default), or while their person works (`SimDevice`). */
  appOpen?: FleetContext['appOpen'];
  /** Each phone's storage, or a function of its place in the fleet; null (the default): room for everything. */
  storage?: StorageShape | ((index: number) => StorageShape | null) | null;
  /**
   * People take things back: on this share of their turns a translator archives an older
   * version, a reviewer withdraws a review or a note, the coordinator hides or shows a passage
   * (personas.ts). 0 by default.
   */
  churn?: number;
  /**
   * The reconciler finds this share of stored files gone from the server, each once, a few hours
   * after it landed (`v1.BlobInvalidated`): a phone that holds the file sends it again. 0 by default.
   */
  lostOnServer?: number;
}

/** The organization's name and each language's code in a fleet. */
const ORG_NAME = 'Fleet';
const languageCode = (i: number) => `qa${'abcdefghijklmnopqrstuvwxyz'[i % 26]}`;

/** The seed role a persona holds in its languages. */
const ROLE_OF: Record<Persona['role'], string> = { coordinator: 'coordinator', translator: 'translator', reviewer: 'reviewer' };

/**
 * Many phones and one server in one process, on simulated time
 * (docs/fleet-simulation.md). Every phone runs the app's own sessions;
 * the people on them are personas; the server is the in-memory fake, so
 * this measures the clients and the protocol, not Postgres.
 */
export class Fleet {
  readonly time = new VirtualTime(FLEET_EPOCH);
  readonly server = new FakeServer();
  readonly devices: SimDevice[] = [];
  /** Phones lost or broken (`lose`): out of the run, their unsent work with them. */
  readonly lost: SimDevice[] = [];
  /** Sharing between phones, when `FleetOptions.nearby` turns it on. */
  readonly nearby: FleetNearby | null = null;
  readonly orgId = 'org-fleet';
  /** The organization's languages, each its own stream; the first is `streamId`. */
  readonly languages: readonly string[];
  readonly streamId: string;
  /** Does the server hold the organization's rules (FakeServer `rules`)? */
  readonly rules: boolean;
  snapshotsTaken = 0;
  /** Files the reconciler found gone (`lostOnServer`). */
  invalidated = 0;
  private readonly random: Random;
  private readonly appendedAt = new Map<string, number>();
  private working = true;
  /** Per language stream: where the last snapshot was taken, and when. */
  private readonly lastSnapshot = new Map<string, { seq: number; at: number }>();
  private readonly context: FleetContext;

  constructor(readonly options: FleetOptions) {
    this.random = seededRandom(options.seed);
    this.server.chunkChars = options.chunkChars ?? 256 * 1024;
    this.server.serverCut = options.serverCut ?? false;
    const count = Math.max(1, options.languages ?? 1);
    this.languages = Array.from({ length: count }, (_, i) => (i === 0 ? 'lang-fleet' : `lang-fleet-${i + 1}`));
    this.streamId = this.languages[0]!;
    this.rules = options.rules ?? true;
    const storage = options.storage ?? null;
    this.context = {
      time: this.time,
      server: this.server,
      orgId: this.orgId,
      streamId: this.streamId,
      languages: this.languages,
      appendedAt: this.appendedAt,
      realtime: options.realtime ?? { on: true, delayMs: 1_000 },
      working: () => this.working,
      audio: options.audio ?? null,
      recordedAt: new Map(),
      keepsOnDisk: (index) => options.keepOnDisk === true || (options.keepOnDisk === 'half' && index % 2 === 1),
      ...(options.checkpointEvery !== undefined ? { checkpointEvery: options.checkpointEvery } : {}),
      ...(options.nearby ? { nearbyPlatform: { sha256: fakeSha256, holdsCertificate: () => true } } : {}),
      rules: this.rules,
      appOpen: options.appOpen ?? { mode: 'always' },
      storage: typeof storage === 'function' ? storage : () => storage
    };
    if (options.nearby) {
      const roles = new Map<string, Role>();
      this.nearby = new FleetNearby({
        time: this.time, orgId: this.orgId, streamId: this.streamId,
        roleOf: (actorId) => roles.get(actorId) ?? 'viewer'
      }, options.nearby);
      this.server.attester = (orgId, streamId, rows) => this.nearby!.worker.attestRows(orgId, streamId, rows);
      this.server.relaying = options.nearby.delivery === true;
      this.roles = roles;
    }
    const { crew } = options;
    const work = crew.work ?? OFFICE_HOURS;
    const churn = options.churn ?? 0;
    const langs = this.languages;
    this.add('coord', 'coordinator', new Map(langs.map((l, i) => [l, coordinator(crew.passages, {
      redactShare: crew.redactShare ?? 0, churn, random: this.random.fork(i === 0 ? 'coord' : `coord:${l}`)
    })])), work, always(NETWORKS.wifi, 'wifi'));
    // Which languages each translator works in, and their place among that language's translators.
    const bilingual = langs.length > 1 ? crew.bilingual ?? 0 : 0;
    const worksIn = (i: number) => (i < bilingual ? [langs[i % langs.length]!, langs[(i + 1) % langs.length]!] : [langs[i % langs.length]!]);
    const team = new Map(langs.map((l) => [l, [] as number[]]));
    for (let i = 0; i < crew.translators; i++) for (const l of worksIn(i)) team.get(l)!.push(i);
    for (let i = 0; i < crew.translators; i++) {
      const r = this.random.fork(`t${i}`);
      const actorId = `translator-${i}`;
      this.add(`t${i}`, actorId, new Map(worksIn(i).map((l, k) => [l, translator({
        actorId, index: team.get(l)!.indexOf(i), of: team.get(l)!.length, churn, random: k === 0 ? r : r.fork(l)
      })])), work, crew.link('translator', i, r));
    }
    for (let i = 0; i < crew.reviewers; i++) {
      const r = this.random.fork(`r${i}`);
      const kindId = REVIEW_KINDS[i % REVIEW_KINDS.length]!;
      this.add(`r${i}`, `reviewer-${i}`, new Map([[langs[i % langs.length]!, reviewer({ actorId: `reviewer-${i}`, kindId, churn, random: r })]]), work, crew.link('reviewer', i, r));
    }
  }

  private roles: Map<string, Role> | null = null;

  private add(id: string, actorId: string, personas: Map<string, Persona>, work: WorkPattern, link: Link, index = this.devices.length): SimDevice {
    this.roles?.set(actorId, [...personas.values()][0]!.role);
    const device = new SimDevice(id, actorId, personas, work, link, this.context, this.random.fork(`device:${id}`), index);
    this.devices.push(device);
    return device;
  }

  /** The phone with this id (`coord`, `t0`, `r2`). */
  device(id: string): SimDevice {
    const d = this.devices.find((x) => x.id === id);
    if (!d) throw new Error(`no phone ${id}`);
    return d;
  }

  /** The coordinator's phone: it made the organization and runs it. */
  get coordinator(): SimDevice {
    return this.devices[0]!;
  }

  /**
   * A new person's phone with nobody on it (docs/nearby-sync-plan.md 14.1, phase 6): a new install
   * key and salt, an id that follows from them, a translator's work, and no server until its link
   * says so. Installed, with nothing to work on until a starting copy arrives (`FleetNearby.letIn`).
   * `kept` puts it where the fleet keeps the language on disk, or not. The server makes them a
   * member as it does when their pass is redeemed (`invitemember:`, written as `service`).
   */
  async addNewcomer(id: string, link: Link, o: { kept: boolean }): Promise<{ device: SimDevice; crypto: ReturnType<typeof fakeSigner>; idSalt: string }> {
    const crypto = fakeSigner(`fleet:${id}`);
    const idSalt = base64urlEncode(fakeSha256(new TextEncoder().encode(`salt:${id}`)).slice(0, 16));
    const actorId = (await newcomerProfileId(crypto.publicKey, idSalt, fakeSha256))!;
    let index = this.devices.length;
    if (this.context.keepsOnDisk(index) !== o.kept) index += 1;
    const translators = this.options.crew.translators;
    const persona = translator({ actorId, index: translators, of: translators + 1, churn: this.options.churn ?? 0, random: this.random.fork(`t:${id}`) });
    const device = this.add(id, actorId, new Map([[this.streamId, persona]]), this.options.crew.work ?? OFFICE_HOURS, link, index);
    this.server.appendAsServer(this.orgId, ORG_STREAM, `invitemember:fleet-${id}`, 'v1.MemberAdded', { profileId: actorId, roleId: 'translator', scope: { level: 'language', languageId: this.streamId } });
    await device.install();
    return { device, crypto, idSalt };
  }

  /**
   * The organization made on the coordinator's phone, as the app makes one (`createOrg.ts`): the
   * organization, the seed roles, the coordinator as Organization Admin; then its languages (at
   * `unlistedUntil` when set) and the team, each person in the languages they work in.
   */
  private async createOrg(): Promise<void> {
    const coord = this.coordinator;
    const org = coord.org!;
    await org.append('v1.OrgCreated', { name: ORG_NAME });
    for (const r of SEED_ROLES) await org.append('v1.RoleDefined', { roleId: r.roleId, name: r.name, privileges: r.privileges });
    await org.append('v1.MemberAdded', { profileId: coord.actorId, roleId: 'org_admin', scope: { level: 'org' } });
    const list = async () => {
      for (const [i, languageId] of this.languages.entries()) {
        await this.coordinator.org?.append('v1.LanguageAdded', { languageId, name: `Language ${i + 1}`, code: languageCode(i), sourceCode: 'eng' });
      }
    };
    const unlisted = this.options.unlistedUntil;
    if (unlisted === undefined) await list();
    else this.at(unlisted - FLEET_EPOCH, list);
    for (const d of this.devices.slice(1)) {
      for (const [languageId, persona] of d.personas) await org.append('v1.MemberAdded', { profileId: d.actorId, roleId: ROLE_OF[persona.role], scope: { level: 'language', languageId } });
    }
    await this.until(async () => (await org.inspect()).pending.length === 0, 10 * TIME.MINUTE);
  }

  /** Run the clock a second at a time until `done`, or `maxMs`. */
  private async until(done: () => Promise<boolean>, maxMs: number): Promise<boolean> {
    const end = this.time.now() + maxMs;
    while (this.time.now() < end) {
      if (await done()) return true;
      await this.time.runFor(1_000);
    }
    return done();
  }

  /**
   * Install the coordinator's app and make the organization, then everyone else's apps; the
   * coordinator then sets each language up, opening one at a time.
   */
  async start(): Promise<void> {
    const { realtime } = this.context;
    this.server.rules = this.rules;
    const unlisted = this.options.unlistedUntil;
    // Without the rules nothing reads the organization stream: the server refuses the language's events itself until then.
    if (unlisted !== undefined && !this.rules) this.server.authorize = () => (this.time.now() < unlisted ? 'language not listed yet' : null);
    if (this.options.clockAhead) {
      const before = this.server.authorize;
      this.server.authorize = (e: AnyEvent) => {
        const now = this.time.now();
        if (isHlc(e.hlc) && decodeHlc(e.hlc).wallMs > now + CLOCK_AHEAD_TOLERANCE_MS) return `clock ahead: server time ${now}`;
        return before(e);
      };
    }
    // Realtime: a poke per stream that moved, to every phone, which the session watching that stream hears.
    this.server.appended.add((events) => {
      const streams = new Set(events.map((e) => e.streamId));
      const lostShare = this.options.lostOnServer ?? 0;
      if (lostShare > 0) {
        for (const e of events) {
          if (e.type !== 'v1.BlobStored' || !this.random.chance(lostShare)) continue;
          const hash = (e.payload as { hash: string }).hash;
          this.time.setTimeout(() => {
            if (!this.server.blobs.has(hash)) return;
            this.invalidated += 1;
            this.server.invalidateBlob(this.orgId, e.streamId, hash);
          }, this.random.int(1, 6) * TIME.HOUR);
        }
      }
      if (!realtime.on) return;
      for (const streamId of streams) for (const d of this.devices) this.time.setTimeout(() => d.poke(streamId), realtime.delayMs);
    });
    const coord = this.coordinator;
    await coord.install();
    await this.createOrg();
    for (const d of this.devices.slice(1)) await d.install();
    if (this.nearby) for (const d of this.devices) await this.nearby.enrol(d);
    // The primary language last, so it is the one left open.
    for (const languageId of [...this.languages].reverse()) {
      await coord.switchLanguage(languageId);
      const setup = coord.persona.next();
      if (!setup) continue;
      const events = await coord.session!.appendMany(setup);
      coord.metrics.appended += events.length;
      for (const e of events) this.appendedAt.set(e.id, this.time.now());
      if (this.languages.length > 1) await this.until(async () => (await coord.client.pendingCount()) === 0, 10 * TIME.MINUTE);
    }
    const snapshots = this.options.snapshots === undefined ? { everyMs: 5 * TIME.MINUTE, minNewEvents: SNAPSHOT_SCHEDULE.minNewEvents } : this.options.snapshots;
    if (snapshots) {
      this.server.now = this.time.now;
      this.server.retainMs = snapshots.retainMs ?? 6 * TIME.HOUR;
      this.snapshotPass({ ...snapshots, maxAgeMs: snapshots.maxAgeMs ?? SNAPSHOT_SCHEDULE.maxAgeMs });
    } else {
      this.server.now = this.time.now;
    }
  }

  /** What the projection pass does to each language's snapshots (server/projectionWorker.ts, every 5 minutes; snapshotWorker shouldWriteSnapshot). */
  private snapshotPass(o: { everyMs: number; minNewEvents: number; maxAgeMs: number }): void {
    this.time.setTimeout(() => {
      for (const streamId of this.languages) {
        const last = this.lastSnapshot.get(streamId) ?? { seq: 0, at: 0 };
        const head = this.server.head(this.orgId, streamId);
        const moved = head - last.seq;
        // As the server: write at once when there is no snapshot for the reducer it runs.
        const first = head > 0 && this.server.snapshots.get(`${this.orgId}/${streamId}`)?.reducerVersion !== this.server.reducerVersion;
        const redaction = !first && this.server.stream(this.orgId, streamId).slice(last.seq).some((e) => e.type === 'v1.Redacted');
        if (first || redaction || moved >= o.minNewEvents || (moved > 0 && this.time.now() - last.at >= o.maxAgeMs)) {
          this.server.makeSnapshot(this.orgId, streamId);
          this.lastSnapshot.set(streamId, { seq: head, at: this.time.now() });
          this.snapshotsTaken += 1;
        } else if (this.server.serverCut && head > (this.server.lines.get(`${this.orgId}/${streamId}`)?.seq ?? 0)) {
          // The pass folds every changed language and writes its lines, with or without a snapshot.
          this.server.writeLines(this.orgId, streamId);
        }
      }
      this.snapshotPass(o);
    }, o.everyMs);
  }

  /**
   * A release that changes REDUCER_VERSION reaches the server: from its next
   * pass the snapshot worker writes snapshots for `version`, and until then
   * there is none for it. Phones get it later, with `SimDevice.update`.
   */
  deployReducer(version: number): void {
    this.server.reducerVersion = version;
  }

  /**
   * The coordinator changes a person's place in every language they work in, from its own phone:
   * `null` takes them out (`v1.MemberRemoved`), a role id puts them (back) in with that role.
   * Their phone hears of it when its organization session next pulls.
   */
  async setMember(device: SimDevice, roleId: string | null): Promise<void> {
    const org = this.coordinator.org;
    if (!org) throw new Error('the coordinator\'s app is closed');
    for (const languageId of device.personas.keys()) {
      const scope = { level: 'language' as const, languageId };
      if (roleId === null) await org.append('v1.MemberRemoved', { profileId: device.actorId, scope });
      else await org.append('v1.MemberAdded', { profileId: device.actorId, roleId, scope });
    }
  }

  /** Audio recorded on phones that the server does not hold yet. */
  audioBacklog(): number {
    let n = 0;
    for (const hash of this.context.recordedAt.keys()) if (!this.server.blobs.has(hash)) n += 1;
    return n;
  }

  runFor(ms: number): Promise<void> {
    return this.time.runFor(ms);
  }

  /** People stop working (their personas act no more), as `settle` does, while phones stay as they are. */
  stopWork(): void {
    this.working = false;
  }

  /** A phone lost or broken: it stops, and what it never sent goes with it. */
  async lose(device: SimDevice): Promise<void> {
    const at = this.devices.indexOf(device);
    if (at < 0) return;
    await this.nearby?.leave([device]);
    device.stop();
    this.devices.splice(at, 1);
    this.lost.push(device);
  }

  /** Run `fn` at simulated time `at` (ms since FLEET_EPOCH). */
  at(at: number, fn: () => void | Promise<void>): void {
    this.time.setTimeout(() => {
      void Promise.resolve(fn()).catch((err) => this.time.errors.push(err));
    }, FLEET_EPOCH + at - this.time.now());
  }

  /**
   * End of the run: people stop working, every phone gets a good signal and its app open, and
   * each language in turn is opened on every phone that works in it, until each has sent
   * everything and has everything there, or `maxMs` passes. Then every phone's fold of each
   * language and of the organization is compared with the server's log folded from scratch.
   */
  async settle(maxMs = 12 * TIME.HOUR, o: { unsentBy?: ReadonlySet<string> } = {}): Promise<Agreement> {
    this.working = false;
    const started = this.time.now();
    for (const d of this.devices) {
      d.setLink(always(NETWORKS.wifi, 'wifi'));
      await d.openApp();
    }
    let caughtUp = true;
    const disagree: string[] = [];
    const digests: string[] = [];
    for (const languageId of this.languages) {
      const team = this.devices.filter((d) => d.personas.has(languageId));
      for (const d of team) await d.switchLanguage(languageId);
      let done = false;
      while (this.time.now() - started < maxMs) {
        await this.time.runFor(TIME.MINUTE);
        const all = await Promise.all(team.map((d) => d.caughtUp(o)));
        if (all.every(Boolean)) { done = true; break; }
      }
      caughtUp &&= done;
      const log = this.server.stream(this.orgId, languageId);
      const expected = foldDigest(foldLanguage(log, emptyLanguageState()));
      // Work only a lost author could send stays nearby without delivery (phase 4). A phone holding any of it must hold all
      // that any phone holds, and agree on the server's log plus it; a phone that never met the team agrees on the log.
      const unsent = new Map<string, AnyEvent>();
      const held = new Map<SimDevice, number>();
      if (o.unsentBy) {
        for (const d of team) {
          const mine = (await d.nearbyRows()).filter((e) => o.unsentBy!.has(e.actorId));
          held.set(d, mine.length);
          for (const e of mine) unsent.set(e.id, e);
        }
      }
      const withUnsent = unsent.size === 0 ? expected : foldDigest(foldLanguage([...log, ...unsent.values()], emptyLanguageState()));
      for (const d of team) {
        if (foldDigest(await d.wholeState()) !== ((held.get(d) ?? 0) > 0 ? withUnsent : expected)) disagree.push(languageId === this.streamId ? d.id : `${d.id}@${languageId}`);
      }
      digests.push(withUnsent);
    }
    // The organization stream: every phone's fold is the server's.
    const orgExpected = foldDigest(foldOrg(this.server.stream(this.orgId, ORG_STREAM)));
    for (const d of this.devices) if (!d.org || foldDigest(d.org.state) !== orgExpected) disagree.push(`${d.id}@org`);
    digests.push(orgExpected);
    const settleMs = this.time.now() - started;
    for (const d of this.devices) d.stop();
    const digest = digests.length === 2 ? digests[0]! : createHash('sha256').update(digests.join(':')).digest('hex').slice(0, 16);
    return { caughtUp, settleMs, agree: caughtUp && disagree.length === 0, disagree, digest, orgDigest: orgExpected };
  }

  report(agreement: Agreement | null, realMs: number): FleetReport {
    const all = this.devices;
    const flat = (pick: (d: SimDevice) => number[]) => all.flatMap(pick);
    const sum = (pick: (d: SimDevice) => number) => all.reduce((n, d) => n + pick(d), 0);
    const diag = all.flatMap((d) => d.diag.records);
    const snapshotOutcomes: Record<string, number> = {};
    for (const r of diag) if (r.kind === 'snapshot') snapshotOutcomes[r.t.outcome ?? '?'] = (snapshotOutcomes[r.t.outcome ?? '?'] ?? 0) + 1;
    const colds = all.flatMap((d) => d.metrics.coldStarts.map((c) => ({ device: d.id, link: d.link.name, minutes: c.ms === null ? null : round(c.ms / TIME.MINUTE) })));
    const refused: Record<string, number> = {};
    for (const d of all) for (const [why, n] of Object.entries(d.metrics.refused)) refused[why] = (refused[why] ?? 0) + n;
    const onServer = this.languages.reduce((n, l) => n + this.server.head(this.orgId, l), 0);
    return {
      simulated: {
        days: round((this.time.now() - FLEET_EPOCH) / TIME.DAY),
        devices: all.length,
        passages: this.options.crew.passages,
        seed: this.options.seed,
        languages: this.languages.length
      },
      realSeconds: round(realMs / 1000),
      heapMb: round(process.memoryUsage().heapUsed / 1e6),
      events: { appended: sum((d) => d.metrics.appended), onServer },
      server: {
        appendCalls: this.server.appendCalls,
        pullCalls: this.server.pullCalls,
        snapshotChunkCalls: this.server.chunkCalls,
        snapshotsTaken: this.snapshotsTaken,
        snapshotRowsCalls: this.server.rowsCalls
      },
      org: {
        events: this.server.head(this.orgId, ORG_STREAM),
        syncs: sum((d) => d.metrics.orgSyncs),
        notMemberReads: this.server.notMemberReads
      },
      phones: {
        syncs: sum((d) => d.metrics.syncs),
        offlineSyncs: sum((d) => d.metrics.offlineSyncs),
        // Passages filled in from the server's cut, as each first download by fill recorded when done.
        fills: diag.filter((r) => r.kind === 'fill' && r.t.event === 'done').reduce((n, r) => n + (r.n.passages ?? 0), 0),
        syncErrors: sum((d) => d.metrics.syncErrors),
        refused,
        delivered: sum((d) => d.metrics.delivered),
        syncCpuMs: stats(flat((d) => d.metrics.syncCpuMs)),
        appendCpuMs: stats(flat((d) => d.metrics.appendCpuMs)),
        // Loads beyond the app opening a language and adopting a server snapshot: full refolds of the log.
        refolds: diag.filter((r) => r.kind === 'load' && r.t.reason !== 'open' && r.t.reason !== 'snapshot').length,
        snapshotOutcomes,
        pulled: sum((d) => d.metrics.pulled),
        mbDown: round(sum((d) => d.metrics.bytesDown) / 1e6),
        pushedDuplicates: sum((d) => d.metrics.pushedDuplicates),
        maxPending: Math.max(0, ...all.map((d) => d.metrics.maxPending)),
        propagationMinutes: stats(flat((d) => d.metrics.propagationMs).map((ms) => ms / TIME.MINUTE)),
        pushDelayMinutes: stats(flat((d) => d.metrics.pushDelayMs).map((ms) => ms / TIME.MINUTE)),
        // The app's transfer workers run whether or not the fleet moves audio: a pass each minute and after each sync.
        workLists: sum((d) => d.metrics.workLists),
        workListCpuSeconds: round(sum((d) => d.metrics.workListCpuMs) / 1000),
        offlineCounts: sum((d) => d.metrics.offlineCounts),
        offlineCountCpuSeconds: round(sum((d) => d.metrics.offlineCountCpuMs) / 1000),
        opens: sum((d) => d.metrics.opens),
        openHoursPerPhonePerDay: round(sum((d) => d.openMsNow()) / TIME.HOUR / Math.max(1, all.length) / Math.max(1e-9, (this.time.now() - FLEET_EPOCH) / TIME.DAY))
      },
      coldStarts: colds,
      audio: this.context.audio ? {
        recorded: this.context.recordedAt.size,
        onServer: this.server.blobs.size,
        lost: all.reduce((n, d) => n + d.unsentAudio(), 0),
        uploads: sum((d) => d.metrics.uploads),
        uploadFailures: sum((d) => d.metrics.uploadFailures),
        mbUp: round(sum((d) => d.metrics.uploadBytes) / 1e6),
        downloads: sum((d) => d.metrics.downloads),
        downloadFailures: sum((d) => d.metrics.downloadFailures),
        downloadsNoRoom: sum((d) => d.metrics.downloadsNoRoom),
        mbDown: round(sum((d) => d.metrics.downloadBytes) / 1e6),
        toServerMinutes: stats(flat((d) => d.metrics.uploadDelayMs).map((ms) => ms / TIME.MINUTE)),
        playableElsewhereMinutes: stats(flat((d) => d.metrics.playableMs).map((ms) => ms / TIME.MINUTE)),
        evicted: sum((d) => d.metrics.evicted),
        mbEvicted: round(sum((d) => d.metrics.evictedBytes) / 1e6),
        redownloads: sum((d) => d.metrics.redownloads),
        invalidated: this.invalidated
      } : null,
      agreement,
      ...(this.nearby ? { nearby: this.nearbyReport(this.nearby.stats) } : {}),
      errors: this.time.errors.map((e) => (e instanceof Error ? e.message : String(e)))
    };
  }

  private nearbyReport(n: NearbyStats): NearbyReport {
    return {
      pairings: n.pairings, ended: n.ended, eventsSent: n.eventsSent, eventsTaken: n.eventsTaken, refused: n.refused, overBudget: n.overBudget,
      filesGot: n.filesGot, mbBluetooth: round((n.bytes['bluetooth'] ?? 0) / 1e6), mbWifi: round((n.bytes['wifi'] ?? 0) / 1e6),
      farAhead: n.farAhead, clockOff: n.clockOff,
      propagationMinutes: stats([...this.devices, ...this.lost].flatMap((d) => d.metrics.nearbyPropagationMs).map((ms) => ms / TIME.MINUTE))
    };
  }
}

/** What nearby sharing did over a run. */
export interface NearbyReport {
  /** Sessions a phone opened (each pairing once). */
  pairings: number;
  /** Sessions on either side, by how they ended. */
  ended: Record<string, number>;
  eventsSent: number;
  eventsTaken: number;
  refused: number;
  overBudget: number;
  filesGot: number;
  mbBluetooth: number;
  mbWifi: number;
  farAhead: number;
  clockOff: number;
  /** From an append on one phone to its arrival on another from a teammate. */
  propagationMinutes: Stats;
}

export interface Agreement {
  /** Every phone sent everything and has everything. */
  caughtUp: boolean;
  /** Simulated ms settling took. */
  settleMs: number;
  /** Every phone's fold equals the server log folded from scratch (invariant 2, across a fleet). */
  agree: boolean;
  /** Phones that do not, as `<device>` for the first language, `<device>@<language>` for another, `<device>@org` for the organization. */
  disagree: string[];
  /** A fingerprint of the server's folds: the first language's alone in a fleet of one language. */
  digest: string;
  /** The organization stream's. */
  orgDigest: string;
}

export interface Stats {
  n: number;
  p50: number;
  p95: number;
  max: number;
  total: number;
}

export interface FleetReport {
  simulated: { days: number; devices: number; passages: number; seed: number; languages: number };
  realSeconds: number;
  heapMb: number;
  events: { appended: number; onServer: number };
  server: { appendCalls: number; pullCalls: number; snapshotChunkCalls: number; snapshotsTaken: number; snapshotRowsCalls: number };
  /** The organization stream: its events, the phones' syncs of it, and reads the server refused as not a member (any stream). */
  org: { events: number; syncs: number; notMemberReads: number };
  phones: {
    syncs: number;
    offlineSyncs: number;
    /** Passages filled in from the server's cut. */
    fills: number;
    syncErrors: number;
    /** Their people's events the server refused, by reason, counted each time it refused one. */
    refused: Record<string, number>;
    /** Teammates' events phones delivered that the server took as new (docs/nearby-sync-plan.md section 6). */
    delivered: number;
    syncCpuMs: Stats;
    appendCpuMs: Stats;
    /** Full refolds of the local log, beyond the load at install and after adopting a snapshot. */
    refolds: number;
    snapshotOutcomes: Record<string, number>;
    pulled: number;
    mbDown: number;
    pushedDuplicates: number;
    maxPending: number;
    propagationMinutes: Stats;
    pushDelayMinutes: Stats;
    /** How often the transfer workers worked out what to move, and the real CPU it cost. */
    workLists: number;
    workListCpuSeconds: number;
    /** How often the sessions counted what each phone keeps offline, and the real CPU it cost. */
    offlineCounts: number;
    offlineCountCpuSeconds: number;
    /** Times an app was opened after its install, and the hours each phone's app was open a day. */
    opens: number;
    openHoursPerPhonePerDay: number;
  };
  coldStarts: { device: string; link: string; minutes: number | null }[];
  /** Audio, when the run moved it (FleetOptions.audio). */
  audio: {
    /** Files recorded on phones, and how many the server holds. */
    recorded: number;
    onServer: number;
    /** Recorded but still only on a phone when the run ended: work a lost phone would take with it. */
    lost: number;
    uploads: number;
    uploadFailures: number;
    mbUp: number;
    downloads: number;
    downloadFailures: number;
    mbDown: number;
    /** From recording to the server holding the file. */
    toServerMinutes: Stats;
    /** From recording on one phone to the file being playable on another. */
    playableElsewhereMinutes: Stats;
    /** Downloads refused for want of room on the phone (counted in `downloadFailures` too). */
    downloadsNoRoom: number;
    /** Files phones freed when their storage ran short, the megabytes, and files fetched again after being freed. */
    evicted: number;
    mbEvicted: number;
    redownloads: number;
    /** Stored files the reconciler found gone (`lostOnServer`), which their phones sent again. */
    invalidated: number;
  } | null;
  agreement: Agreement | null;
  /** When the run shared nearby (FleetOptions.nearby). */
  nearby?: NearbyReport;
  errors: string[];
}

export function stats(values: number[]): Stats {
  if (values.length === 0) return { n: 0, p50: 0, p95: 0, max: 0, total: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  return { n: sorted.length, p50: round(at(0.5)), p95: round(at(0.95)), max: round(sorted[sorted.length - 1]!), total: round(sorted.reduce((a, b) => a + b, 0)) };
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * A fingerprint of a fold, leaving out `appliedEventIds` (an idempotency
 * guard that snapshots compact away). Keys are sorted, because two folds
 * of the same events in different orders insert keys in different orders.
 */
export function foldDigest(state: object): string {
  const { appliedEventIds: _ignored, ...rest } = state as { appliedEventIds?: unknown };
  return createHash('sha256').update(canonical(rest)).digest('hex').slice(0, 16);
}

function canonical(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort()
      .map((k) => `${JSON.stringify(k)}:${canonical((v as Record<string, unknown>)[k])}`).join(',')}}`;
  }
  return JSON.stringify(v) ?? 'null';
}

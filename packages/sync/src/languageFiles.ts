import {
  askedOf, askedOfLines, defaultOfflineScope, downloadWorkOf, evictableOf, filePlan, filesHereOf, filePlanOf, finishedEvictableOf, finishedOf, keptTake, neededBeside, keptVerdict, lostFilesOf, offlineCountsOf,
  offlineSummaryOf, referencedBlobs, removableOf, replacedParts, unboundId, unitsAskedOf, uploadWorkOf, playedParts, voiceFormat, workedBy,
  type BlobRef, type FilePlan, type LanguageState, type LostFilesView, type OfflineReasons, type OfflineSummary, type Removable, type UnitOffline
} from '@langquest-next/core';
import { AUDIO, FILE, type AudioRow } from './keptLanguage';
import type { SyncClient } from './syncClient';
import type { EventStore } from './types';

type Take = LanguageState['takes'][string];

type Verdict = LanguageState['blobs'][string];

/**
 * Which audio files to send, fetch or free, and how much of each passage
 * is on the phone (decisions.md 143). Each answer is core's own
 * (`uploadWorkOf` and the rest), worked out from a plan of the files in
 * question: those memory names, and, for a language kept on disk, those
 * its table lists for the passages or files a question is about. The
 * table says which record names each file and in which passage (`audio`
 * rows) and what the server said of it (`file` rows), so planning never
 * reads the records themselves, however many passages a person keeps
 * offline. A language held whole in memory answers from memory.
 */
export class LanguageFiles {
  /** Sizes the server gave for files in the last download list, for the transfer budget. */
  private sizes = new Map<string, number>();

  constructor(
    private readonly client: SyncClient<LanguageState>,
    private readonly store: EventStore,
    private readonly orgId: string,
    private readonly streamId: string
  ) {}

  /** Passages the person removed from this phone by hand (offlineSpace.ts), each with the requests to them open then. A new Map at every change. */
  letGo: ReadonlyMap<string, readonly string[]> = new Map();
  /** The last scope less what was removed, and what it was made of: the same Set while it holds (`forScope`). */
  private lastLess: { base: ReadonlySet<string>; gone: string; scope: ReadonlySet<string> } | null = null;

  /**
   * The passages a person keeps offline by default: asked of them, or worked in (core `defaultOfflineScope`), less those
   * they removed from this phone, so they do not download again by themselves. A request made since brings one back.
   */
  async scope(actorId: string): Promise<ReadonlySet<string>> {
    const base = await this.defaultScope(actorId);
    const gone = this.removedByHand(base, actorId);
    if (gone.length === 0) return base;
    const key = gone.join('\n');
    const last = this.lastLess;
    if (last && last.base === base && last.gone === key) return last.scope;
    const scope = without(base, gone);
    this.lastLess = { base, gone: key, scope };
    return scope;
  }

  /** The passages of `base` the person removed and has not been asked about since. */
  private removedByHand(base: ReadonlySet<string>, actorId: string): string[] {
    if (this.letGo.size === 0) return [];
    const lines = this.client.passageLines();
    return [...this.letGo].flatMap(([u, then]) => (base.has(u) && !lines.get(u).openRequests.some((r) => askedOf(r, actorId) && !then.includes(r.id)) ? [u] : []));
  }

  /** The requests to this person open on a passage now. */
  requestsTo(unitId: string, actorId: string): string[] {
    return this.client.passageLines().get(unitId).openRequests.filter((r) => askedOf(r, actorId)).map((r) => r.id);
  }

  /** The scope with nothing taken away: what the person was asked and worked in. */
  async defaultScope(actorId: string): Promise<ReadonlySet<string>> {
    const live = this.client.getState();
    if (!this.client.keptRecords()) return defaultOfflineScope(live, actorId);
    const scope = askedOfLines(this.client.passageLines(), live, actorId);
    for (const u of workedBy(live, actorId)) scope.add(u);
    for (const u of await this.store.keptUnits(this.orgId, this.streamId, ['recording', 'take'], actorId)) scope.add(u);
    return scope;
  }

  /** Why a person keeps passages, for the offline marks: asked of them, or kept by default. */
  async reasons(actorId: string): Promise<OfflineReasons> {
    const live = this.client.getState();
    const asked = this.client.keptRecords() ? askedOfLines(this.client.passageLines(), live, actorId) : unitsAskedOf(live, actorId);
    const mine = await this.scope(actorId);
    return { mine, asked: without(asked, [...asked].filter((u) => !mine.has(u))) };
  }

  /** Files on this phone that have not reached the server intact. */
  async upload(present: ReadonlySet<string>, localSizes?: ReadonlyMap<string, number>): Promise<BlobRef[]> {
    return uploadWorkOf(await this.plan({ hashes: present }), present, localSizes);
  }

  /** Which of these files nothing here names, and the server is not said to have: what this phone holds of the language may not be all of it yet. */
  async unnamed(hashes: readonly string[]): Promise<ReadonlySet<string>> {
    const plan = await this.plan({ hashes });
    return new Set(hashes.filter((h) => !plan.refs.has(h) && !plan.verdict(h)?.stored));
  }

  /**
   * Files the server has that these passages need and this phone does not. When they come to more than `room`,
   * the person's finished passages wait (`finished`): the phone cleared their files to make room, or would next.
   */
  async download(present: ReadonlySet<string>, scope: ReadonlySet<string>, chosen: ReadonlySet<string> = new Set(), room = Infinity): Promise<BlobRef[]> {
    const plan = await this.plan({ units: scope });
    const list = downloadWorkOf(plan, present, scope);
    this.sizes = new Map(list.map((r) => [r.hash, plan.verdict(r.hash)?.size ?? 0]));
    let bytes = 0;
    for (const size of this.sizes.values()) bytes += size;
    if (bytes <= room) return list;
    const finished = this.finished(scope, chosen);
    if (finished.length === 0) return list;
    const waits = new Set(finished);
    const needed = neededBeside(plan, scope, finished);
    return list.filter((ref) => !waits.has(ref.unitId) || needed.has(ref.hash));
  }

  /** The passages of `scope` that are finished and that the person did not choose to keep, oldest first (core `finishedOf`). */
  private finished(scope: ReadonlySet<string>, chosen: ReadonlySet<string>): string[] {
    return finishedOf(this.client.passageLines(), [...scope].filter((u) => !chosen.has(u)));
  }

  /** Files this phone may delete to make room: the server has them and no kept passage needs them. */
  async evictable(present: ReadonlySet<string>, scope: ReadonlySet<string>, localSizes?: ReadonlyMap<string, number>): Promise<BlobRef[]> {
    return evictableOf(await this.plan({ units: scope, hashes: present }), present, scope, localSizes);
  }

  /** After those, and only for want of free space: the files of the person's own finished passages, confirmed at the size they have here (core `finishedEvictableOf`). */
  async clearable(present: ReadonlySet<string>, scope: ReadonlySet<string>, chosen: ReadonlySet<string>, localSizes: ReadonlyMap<string, number>): Promise<BlobRef[]> {
    const finished = this.finished(scope, chosen);
    if (finished.length === 0) return [];
    return finishedEvictableOf(await this.plan({ units: scope, hashes: present }), present, scope, finished, localSizes);
  }

  /** What a person's removal of these passages, or the whole language, may delete here (core `removableOf`): never work the server has not confirmed. */
  async removable(units: readonly string[] | 'all', present: ReadonlySet<string>, scope: ReadonlySet<string>, localSizes: ReadonlyMap<string, number>): Promise<Removable> {
    const plan = await this.plan({ units: [...scope, ...(units === 'all' ? [] : units)], hashes: present });
    return removableOf(plan, present, scope, units, localSizes);
  }

  /** How much of each of these passages' audio is on this phone. */
  async byUnit(unitIds: readonly string[], present: ReadonlySet<string>, actorId: string, chosen: ReadonlySet<string>): Promise<Map<string, UnitOffline>> {
    return offlineCountsOf(await this.plan({ units: unitIds }), unitIds, present, chosen, await this.reasons(actorId));
  }

  /**
   * What a person keeps, counted from one plan: why, each kept passage's audio, and the whole at a glance. A finished
   * passage they chose is kept by that choice, so they can take it back. One they only worked on, with recordings
   * missing that wait for room (`download`), is not kept: nothing brings them, so its button offers the download.
   */
  async offline(present: ReadonlySet<string>, actorId: string, chosen: ReadonlySet<string>, room = Infinity): Promise<{ mine: ReadonlySet<string>; counted: Map<string, UnitOffline>; summary: OfflineSummary }> {
    const { mine: own, asked } = await this.reasons(actorId);
    const units = new Set(own);
    for (const u of chosen) units.add(u);
    const plan = await this.plan({ units });
    const count = (mine: ReadonlySet<string>) => ({
      mine, counted: offlineCountsOf(plan, new Set([...mine, ...chosen]), present, chosen, { mine, asked }), summary: offlineSummaryOf(plan, present, chosen, { mine, asked })
    });
    const byChoice = finishedOf(this.client.passageLines(), [...chosen].filter((u) => own.has(u)));
    const all = count(without(own, byChoice));
    if (all.summary.bytesToFetch <= room) return all;
    const away = this.finished(own, chosen).filter((u) => {
      const c = all.counted.get(u);
      return !!c && c.toFetch > (c.shared?.toFetch.length ?? 0);
    });
    return away.length ? count(without(all.mine, away)) : all;
  }

  /**
   * What keeping these passages would bring down: the files the server has
   * that they play and this phone lacks, counted by file, so one that two of
   * them share is counted once. Asked of nobody's reasons: it is the cost of
   * the passages themselves.
   */
  async cost(unitIds: readonly string[], present: ReadonlySet<string>): Promise<{ files: number; bytes: number; here: number }> {
    const units = new Set(unitIds);
    const none: ReadonlySet<string> = new Set();
    const s = offlineSummaryOf(await this.plan({ units }), present, units, { mine: none, asked: none });
    return { files: s.filesToFetch, bytes: s.bytesToFetch, here: s.filesHere };
  }

  /** Each of these passages' audio files on this phone, by hash (core `filesHereOf`). */
  async filesHere(unitIds: readonly string[], present: ReadonlySet<string>): Promise<Map<string, string[]>> {
    return filesHereOf(await this.plan({ units: unitIds }), unitIds, present);
  }

  /** What the files a phone lost behind the app's back were (decisions.md 92). `nearby`: teammates' files, which count in neither total. */
  async lost(hashes: readonly string[], nearby?: ReadonlySet<string>): Promise<LostFilesView> {
    return lostFilesOf(await this.plan({ hashes }), hashes, nearby);
  }

  /**
   * Does the language hold this recording, in memory or on disk, under any author's name?
   * The journal's id names nobody, and whoever was signed in when the event was written may
   * not be who asks now. `unitId` keeps the read on disk to one passage's rows.
   */
  async hasRecording(id: string, unitId: string): Promise<boolean> {
    const wanted = unboundId(id);
    const named = (key: string) => unboundId(key) === wanted;
    if (Object.keys(this.client.getState().recordings).some(named)) return true;
    if (!this.client.keptRecords()) return false;
    return (await this.store.keptByUnit(this.orgId, this.streamId, ['recording'], [unitId])).some((r) => named(r.id));
  }

  /** A file's size as the server confirmed it, from memory or the last download list. */
  sizeOf(hash: string): number | undefined {
    return this.client.getState().blobs[hash]?.size ?? this.sizes.get(hash);
  }

  /**
   * What was read from disk, kept until the rows there change (a checkpoint,
   * a fresh snapshot): the transfer workers ask after every sync and every
   * file, and a work list that waited on the database each time (behind the
   * sync's own writes, on the web) kept missing the moments between syncs
   * when uploads may run, so a recording made offline could wait minutes.
   * Each audio row and verdict is a few dozen bytes: a person who keeps a
   * whole language offline holds its file list, never its records.
   */
  private cache = {
    version: -1,
    unitFiles: new Map<string, string[]>(),
    audio: new Map<string, (AudioRow & { unitId: string }) | null>(),
    verdicts: new Map<string, Verdict | null>(),
    /** The versions and drafts on disk of passages with a cleaned part, by id: whether one still plays a part as recorded (decisions.md 176). */
    unitTakes: new Map<string, Map<string, Take>>()
  };

  /** The files memory names, and, from disk, those of these passages and these files, with the server's verdict on each. */
  async plan(about: { units?: Iterable<string>; hashes?: Iterable<string> }): Promise<FilePlan> {
    const live = this.client.getState();
    const kept = this.client.keptRecords();
    if (!kept) return filePlanOf(live);
    const { orgId, streamId } = this;
    let c = this.cache;
    if (c.version !== kept.version) {
      c = this.cache = { version: kept.version, unitFiles: new Map(), audio: new Map(), verdicts: new Map(), unitTakes: new Map() };
    }
    const hold = (hash: string, unitId: string, json: string) => { c.audio.set(hash, { ...(JSON.parse(json) as AudioRow), unitId }); };

    const units = [...(about.units ?? [])];
    const newUnits = units.filter((u) => !c.unitFiles.has(u));
    if (newUnits.length) {
      for (const u of newUnits) c.unitFiles.set(u, []);
      for (const r of await this.store.keptByUnit(orgId, streamId, [AUDIO], newUnits)) {
        hold(r.id, r.unitId, r.json);
        c.unitFiles.get(r.unitId)?.push(r.id);
      }
    }
    const hashes = [...(about.hashes ?? [])];
    const newHashes = hashes.filter((h) => !c.audio.has(h));
    if (newHashes.length) {
      for (const h of newHashes) c.audio.set(h, null);
      for (const r of await this.store.keptById(orgId, streamId, AUDIO, newHashes)) hold(r.id, r.unitId, r.json);
    }

    const refs = new Map(referencedBlobs(live));
    const add = (hash: string) => {
      if (refs.has(hash)) return;
      const a = c.audio.get(hash);
      if (a) refs.set(hash, { hash, format: a.f ?? voiceFormat(live, hash), unitId: a.unitId, ...(a.r ? { replaces: a.r } : {}) });
    };
    for (const u of units) for (const h of c.unitFiles.get(u) ?? []) add(h);
    for (const h of hashes) add(h);

    const files = new Set([...refs.keys(), ...hashes]);
    const newFiles = [...files].filter((h) => !c.verdicts.has(h));
    if (newFiles.length) {
      for (const h of newFiles) c.verdicts.set(h, null);
      for (const v of await this.store.keptById(orgId, streamId, FILE, newFiles)) c.verdicts.set(v.id, JSON.parse(v.json) as Verdict);
    }
    // A part as recorded that a cleaned sound plays instead of stays off phones unless a version or draft not deleted
    // still plays it (decisions.md 176, amended 2026-11-23): the takes of those passages, from memory and from disk.
    const replaced = replacedParts(refs);
    let played: Set<string> = new Set();
    if (replaced.size) {
      const cleanedUnits = [...new Set([...refs.values()].filter((r) => r.replaces).map((r) => r.unitId))];
      const newTakeUnits = cleanedUnits.filter((u) => !c.unitTakes.has(u));
      if (newTakeUnits.length) {
        for (const u of newTakeUnits) c.unitTakes.set(u, new Map());
        for (const r of await this.store.keptByUnit(orgId, streamId, ['take'], newTakeUnits)) c.unitTakes.get(r.unitId)?.set(r.id, JSON.parse(r.json) as Take);
      }
      const takes = new Map<string, Take>();
      for (const u of cleanedUnits) for (const [id, t] of c.unitTakes.get(u) ?? []) takes.set(id, t);
      for (const [id, t] of Object.entries(live.takes)) { const disk = takes.get(id); takes.set(id, disk ? keptTake(disk, t) : t); }
      played = playedParts(takes.values(), replaced);
    }
    return filePlan(live, refs, (hash) => {
      const here = live.blobs[hash];
      const keptCopy = c.verdicts.get(hash);
      return here && keptCopy ? keptVerdict(keptCopy, here) : here ?? keptCopy ?? undefined;
    }, played);
  }
}

/** A set less some of its members: the same set when there are none to take away. */
function without(set: ReadonlySet<string>, gone: readonly string[]): ReadonlySet<string> {
  if (gone.length === 0) return set;
  const out = new Set(set);
  for (const x of gone) out.delete(x);
  return out;
}

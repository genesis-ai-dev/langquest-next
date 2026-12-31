import { HlcClock, type BlobRef, type OrgState } from '@langquest-next/core';
import { revocationText, type ChainLink, type HoldChoice, type HoldingEntry, type NearbyMark, type WantedFile } from '@langquest-next/core/nearby';
import { LanguageSession, type LanguageSessionOptions, type LocalFiles } from '../src/languageSession';
import { MemoryStore } from '../src/memoryStore';
import { nearbyClient } from '../src/nearbyClient';
import { LIBRARY_SPARE_BYTES, nearbyFiles, type NearbyFetchFile, type NearbyStudyLinks } from '../src/nearbyFiles';
import { nearbyKeepOf } from '../src/nearbyKeep';
import { MemoryLibraryFileOrigins } from '../src/libraryFileOrigins';
import { MemoryNearbyMarks } from '../src/nearbyMarks';
import { FakeServer } from '../src/testing/fakeServer';
import type { Transport } from '../src/types';

// A language session's nearby files (docs/nearby-sync-plan.md 5.6; section 8's freeing-space,
// hold and Teams rows): marks, own-file counts, level 2, a confirmed backup going, shedding and
// the third worker, over memory stores and a FakeServer.

const H = (c: string) => c.repeat(64);
const MINE = H('a');
const SAMS = H('b');
const CYS = H('c');
const KEY = (c: string) => `${c.repeat(42)}A`;
const ME_KEY = KEY('m');
const SIG = 'A'.repeat(86);
const MB = 1024 * 1024;
/** Nothing reaches the server from here, so a teammate's file is not confirmed by this phone's own upload. */
const NO_UPLOAD = async (): Promise<void> => { throw new Error('offline'); };

interface Reclaim { lists: string[][]; limits: { minFreeBytes: number; maxTotalBytes: number; uncapped?: ReadonlySet<string> } }

/** A phone's files: sizes, a free-space figure, and a reclaim that frees as the app's store does (cap from the first list only, uncapped left out). */
function phoneFiles() {
  const sizes = new Map<string, number>();
  const listeners = new Set<() => void>();
  const disk = { free: 10_000 * MB };
  const reclaims: Reclaim[] = [];
  const removed: string[] = [];
  let version = 0;
  const changed = () => { version++; for (const l of listeners) l(); };
  const drop = (hash: string) => { if (sizes.delete(hash)) disk.free += 0; };
  const files: LocalFiles & { put(hash: string, size: number): void } = {
    put(hash, size) { sizes.set(hash, size); changed(); },
    snapshot: () => new Set(sizes.keys()),
    get version() { return version; },
    sizes: () => sizes,
    sizeOf: (hash) => sizes.get(hash),
    formatOf: (hash) => (sizes.has(hash) ? 'm4a' : undefined),
    reclaim: (lists, limits) => {
      reclaims.push({ lists: lists.map((l) => l.map((r) => r.hash)), limits });
      let total = 0;
      for (const [h, n] of sizes) if (!limits.uncapped?.has(h)) total += n;
      let short = limits.minFreeBytes - disk.free;
      let over = total - limits.maxTotalBytes;
      const gone: string[] = [];
      lists.forEach((list, i) => {
        for (const { hash } of list) {
          if ((short <= 0 && (i > 0 || over <= 0)) || !sizes.has(hash) || gone.includes(hash)) continue;
          const n = sizes.get(hash)!;
          gone.push(hash);
          short -= n;
          if (i === 0) over -= n;
        }
      });
      for (const h of gone) { drop(h); disk.free += 0; }
      if (gone.length) changed();
      return gone;
    },
    onChange: (l) => { listeners.add(l); return () => { listeners.delete(l); }; }
  };
  const fetchFile: NearbyFetchFile = {
    stagingUri: (f) => `${f.hash}.${f.format}.nearby.part`,
    commit: async (f, _uri, size) => { files.put(f.hash, size); },
    discard: async () => {},
    uriOf: (f) => (sizes.has(f.hash) ? `file:${f.hash}` : null),
    freeBytes: () => disk.free,
    remove: (refs) => {
      const out = refs.map((r) => r.hash).filter((h) => sizes.has(h));
      for (const h of out) { sizes.delete(h); removed.push(h); }
      if (out.length) changed();
      return out;
    }
  };
  return { files, fetchFile, disk, reclaims, removed, sizes };
}

const unit = (label: string) => ({ unitId: label, parentUnitId: null, kind: 'passage', label, order: label });
const recording = (id: string, unitId: string, hash: string) => ({ recordingId: id, unitId, kind: 'target' as const, cards: [{ hash, durationMs: 1000, format: 'm4a' as const }] });

async function until(ok: () => boolean | Promise<boolean>, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await ok())) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
}

async function setUp(over: { joinIncludes?: () => (type: string) => boolean; asked?: (orgId: string, languageId: string) => ReadonlySet<string>; askedLibrary?: (orgId: string, languageId: string) => ReadonlySet<string>; studyLinks?: NearbyStudyLinks; origins?: MemoryLibraryFileOrigins; worn?: () => boolean; sourceAudioWanted?: () => ReadonlySet<string>; guideFilesWanted?: () => ReadonlySet<string>; libraryFilesKept?: () => ReadonlySet<string> | null; choice?: HoldChoice | null; org?: OrgState; mayUpload?: boolean; limits?: LanguageSessionOptions['limits']; preset?: NearbyMark[]; upload?: LanguageSessionOptions['upload']; transport?: (t: Transport) => Transport } = {}) {
  const server = new FakeServer();
  const marks = new MemoryNearbyMarks();
  const origins = over.origins ?? new MemoryLibraryFileOrigins();
  await marks.put(over.preset ?? []);
  const f = phoneFiles();
  const wall = { t: 0 };
  const choice = { now: over.choice === undefined ? ({ hold: true } as HoldChoice | null) : over.choice };
  const store = new MemoryStore();
  const openAkol = () => LanguageSession.open({
    orgId: 'org1', languageId: 'luke', actorId: 'akol', deviceId: 'phone', store, transport: (over.transport ?? ((t) => t))(server.transportFor()), files: f.files,
    upload: over.upload ?? (async (ref: BlobRef) => { server.storeBlob('org1', 'luke', ref.hash, f.sizes.get(ref.hash) ?? 0); }),
    download: async () => {},
    limits: over.limits ?? { minFreeBytes: 500 * MB, maxTotalBytes: 2048 * MB },
    client: { clock: new HlcClock('phone', () => (wall.t += 1)), newId: () => `e${(wall.t += 1)}`, nearby: nearbyClient() },
    fetchFile: f.fetchFile,
    nearbyFiles: nearbyFiles({ marks, installKey: () => ME_KEY, canReview: () => false, org: () => over.org ?? null, ...(over.worn ? { worn: over.worn } : {}), ...(over.sourceAudioWanted ? { sourceAudioWanted: over.sourceAudioWanted } : {}),
      ...(over.guideFilesWanted ? { guideFilesWanted: over.guideFilesWanted } : {}), ...(over.libraryFilesKept ? { libraryFilesKept: over.libraryFilesKept } : {}),
      ...(over.asked ? { asked: over.asked } : {}), ...(over.askedLibrary ? { askedLibrary: over.askedLibrary } : {}), ...(over.studyLinks ? { studyLinks: over.studyLinks } : {}),
      ...(over.joinIncludes ? { joinIncludes: over.joinIncludes } : {}),
      libraryOrigins: over.origins ?? origins }),
    holdChoice: () => choice.now,
    mayUpload: () => over.mayUpload ?? true
  });
  const session = await openAkol();
  // Sam records two passages on his own phone; the server has the events but not his files.
  const sam = await LanguageSession.open({
    orgId: 'org1', languageId: 'luke', actorId: 'sam', deviceId: 'sam-phone', store: new MemoryStore(), transport: server.transportFor(), files: phoneFiles().files,
    upload: async () => {}, download: async () => {}, limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER },
    client: { clock: new HlcClock('sam-phone', () => (wall.t += 1)), newId: () => `s${(wall.t += 1)}` }
  });
  await sam.appendMany([{ type: 'v1.UnitAdded', payload: unit('Luke 2') }, { type: 'v1.UnitAdded', payload: unit('Luke 3') }]);
  await sam.append('v1.RecordingAdded', recording('rs', 'Luke 2', SAMS));
  await sam.append('v1.RecordingAdded', recording('rc', 'Luke 3', CYS));
  await sam.sync();
  sam.close();
  // Akol records her own.
  await session.append('v1.UnitAdded', unit('Luke 1'));
  await session.append('v1.RecordingAdded', recording('ra', 'Luke 1', MINE));
  f.files.put(MINE, 10 * MB);
  await session.sync();
  // Sam's file comes over the link and lands.
  const moves = session.nearbyMoves()!;
  const land = async (hash: string, size: number, group: WantedFile['group'] = 'backup') => {
    const file = { hash, format: 'm4a', group } as WantedFile;
    const stage = await moves.fetchFile(file);
    await moves.landed(file, stage!.stagingUri, size);
  };
  const keep = nearbyKeepOf({ nearbyMeta: (k) => session.client.nearbyMeta(k), writeNearbyMeta: (r) => session.client.writeNearbyMeta(r) }, { orgId: 'org1', streamId: 'luke' });
  /** Sam records again on his own phone, which pulls first. */
  const samRecords = async (id: string, unitId: string, hash: string) => {
    const again = await LanguageSession.open({
      orgId: 'org1', languageId: 'luke', actorId: 'sam', deviceId: 'sam-phone', store: new MemoryStore(), transport: server.transportFor(), files: phoneFiles().files,
      upload: async () => {}, download: async () => {}, limits: { minFreeBytes: 0, maxTotalBytes: Number.MAX_SAFE_INTEGER },
      client: { clock: new HlcClock('sam-phone', () => (wall.t += 1)), newId: () => `s${(wall.t += 1)}` }
    });
    await again.sync();
    await again.append('v1.RecordingAdded', recording(id, unitId, hash));
    await again.sync();
    again.close();
  };
  return { server, session, marks, store, origins, ...f, moves, land, keep, choice, samRecords, openAkol };
}

const chainOf = (profileId: string) => [{ kind: 'worker@1', kid: 'k', body: { profileId }, sig: SIG }] as unknown as ChainLink[];
const entry = (files: string[], profileId: string, hold = false): HoldingEntry => ({ counter: 1, files: [...files].sort(), hold, sig: SIG, chain: chainOf(profileId) });

describe('nearby files: marks and what counts as this person\'s (5.2, 5.4)', () => {
  it('a file that lands is marked; the sign-out count, a hand-over and the lost view leave it out, and "Holding" counts it', async () => {
    const { session, marks, land } = await setUp({ upload: () => new Promise(() => {}) });
    await land(SAMS, 4 * MB);
    session.start();
    expect([...marks.rows.keys()]).toEqual([SAMS]);
    expect((await session.unsent()).map((r) => r.hash)).toEqual([MINE]);
    await until(() => session.status.holding === 1);
    session.triggerUpload();
    // Sam's file still goes up from here (decisions 165 and 166 count it on the bar), but this person's own count is hers alone.
    await until(() => session.status.uploads.size === 2);
    await until(() => session.status.pendingUp === 1);
    await new Promise((r) => setTimeout(r, 30));
    expect(session.status.pendingUp).toBe(1);
    expect(await session.lost([MINE, SAMS])).toEqual({ safe: 0, unsent: 1, unitIds: ['Luke 1'] });
    session.close();
  });

  // Found on two emulators: after a restart the Sync badge counted one fewer to send, with the same files here.
  it('a restart counts the teammates\' recordings held here again, before anything else moves', async () => {
    const { session, land, openAkol } = await setUp({ upload: () => new Promise(() => {}) });
    await land(SAMS, 4 * MB);
    await until(() => session.status.holding === 1);
    session.close();
    const again = await openAkol();
    await until(() => again.status.holding === 1);
    again.close();
  });

  it('a lost teammate\'s file is not this person\'s to record again; a lost own file is', async () => {
    const { session, land, server } = await setUp();
    await land(SAMS, 4 * MB);
    server.offline = true;
    expect(await session.lost([SAMS])).toEqual({ safe: 0, unsent: 0, unitIds: [] });
    session.close();
  });

  it('the same bytes already here unmarked stay unmarked, so nothing a teammate sends makes this person\'s file deletable', async () => {
    const { session, marks, land } = await setUp();
    await land(MINE, 10 * MB);
    expect(marks.rows.size).toBe(0);
    session.close();
  });

  it('someone who may not write files keeps teammates\' files no accepted event names off the upload list, and their own on it', async () => {
    const uploaded: string[] = [];
    const STRAY = H('e');
    const { session, land } = await setUp({ mayUpload: false, upload: async (ref) => { uploaded.push(ref.hash); } });
    await land(STRAY, 4 * MB);
    await session.sync();
    session.start();
    session.triggerUpload();
    await until(() => uploaded.includes(MINE));
    await new Promise((r) => setTimeout(r, 30));
    expect(uploaded).toEqual([MINE]);
    expect(await session.lost([STRAY])).toEqual({ safe: 0, unsent: 0, unitIds: [] });
    session.close();
  });

  it('a teammate\'s file someone may not send yet is on the list a backup reads, before the server first answers', async () => {
    // Why: only what this person may upload was listed, and until the first answered sync that leaves out teammates' files:
    // opened offline, the language's list was written again without them, and the copy on the card lost them.
    const out = { on: false };
    const { session, land, store } = await setUp({ mayUpload: false, upload: async () => { throw new Error('offline'); }, transport: (t) => ({ ...t, pull: async (...a) => { if (out.on) throw new Error('offline'); return t.pull(...a); } }) });
    out.on = true;
    await land(SAMS, 4 * MB);
    session.start();
    session.triggerUpload();
    let listed: string[] = [];
    await until(() => { void store.meta('files-unsent:org1/luke').then((v) => { listed = (JSON.parse(v ?? '[]') as [string][]).map(([h]) => h); }); return listed.includes(SAMS); });
    expect(listed.sort()).toEqual([MINE, SAMS].sort());
    session.close();
  });

  it('someone who only views uploads a teammate\'s file an accepted event names, naming that event (section 6)', async () => {
    // Why: any phone can carry the team's work. The server lets a viewer put a file up only by naming an
    // accepted event that names it (blob_named_by), so the upload says which (x-named-by).
    const uploaded: BlobRef[] = [];
    const { session, land, server } = await setUp({ mayUpload: false, upload: async (ref) => { uploaded.push(ref); } });
    await land(SAMS, 4 * MB);
    await session.sync();
    session.start();
    session.triggerUpload();
    await until(() => uploaded.some((r) => r.hash === SAMS));
    const naming = server.log.find((e) => e.type === 'v1.RecordingAdded' && JSON.stringify(e.payload).includes(SAMS))!;
    expect(uploaded.find((r) => r.hash === SAMS)?.namedBy).toBe(naming.id);
    expect(uploaded.find((r) => r.hash === MINE)?.namedBy).toBeUndefined();
    session.close();
  });

  it('a viewer whose own push lands above an unpulled gap still finds the event in that gap that names a teammate\'s file', async () => {
    // Why: the look for naming events moves forward by serverSeq. A row confirmed by this phone's push or by
    // delivery can sit above events the pull has not brought yet, and moving past it would skip them for good.
    const uploaded: BlobRef[] = [];
    const behind = { on: false };
    const FRESH = H('f');
    const { session, land, server, samRecords } = await setUp({
      mayUpload: false, upload: async (ref) => { uploaded.push(ref); },
      transport: (t) => ({ ...t, pull: async (...a) => (behind.on ? [] : t.pull(...a)) })
    });
    await samRecords('rf', 'Luke 3', FRESH);
    await land(FRESH, 4 * MB);
    behind.on = true;
    await session.append('v1.UnitAdded', unit('Luke 4'));
    await session.sync();
    behind.on = false;
    await session.sync();
    session.start();
    session.triggerUpload();
    await until(() => uploaded.some((r) => r.hash === FRESH));
    const naming = server.log.find((e) => e.type === 'v1.RecordingAdded' && JSON.stringify(e.payload).includes(FRESH))!;
    expect(uploaded.find((r) => r.hash === FRESH)?.namedBy).toBe(naming.id);
    session.close();
  });
});

describe('nearby files: freeing space in three levels (5.6)', () => {
  it('reclaim hands level 1 largest first, then level 2, and the cap leaves marked files out', async () => {
    const { session, land, reclaims, files, disk, sizes } = await setUp({ upload: NO_UPLOAD });
    await land(SAMS, 40 * MB);
    await land(CYS, 30 * MB);
    // Akol's file is on the server now and outside her scope once she leaves it: give Luke 1 to nobody by making a stored file outside any scope.
    files.put(H('d'), 1);
    disk.free = 10_000 * MB;
    session.start();
    await until(() => reclaims.some((r) => r.lists.length === 2));
    const last = reclaims.find((r) => r.lists.length === 2)!;
    // Unmarked files are never in level 2; Sam's and Cy's are, the most copies first and then the largest.
    expect(last.lists[1]).toEqual([SAMS, CYS]);
    expect([...(last.limits.uncapped ?? [])].sort()).toEqual([SAMS, CYS].sort());
    expect(sizes.has(MINE)).toBe(true);
    session.close();
  });

  it('the 2 GB cap alone deletes no nearby file, and a backup goes only once level 1 cannot free enough, in one pass', async () => {
    const { session, land, reclaims, disk, sizes, marks, files, server } = await setUp({ limits: { minFreeBytes: 500 * MB, maxTotalBytes: 45 * MB }, upload: NO_UPLOAD });
    // Cy's file came from the server: level 1, outside Akol's scope. Sam's and another came over the link.
    server.storeBlob('org1', 'luke', CYS, 30 * MB);
    await session.sync();
    files.put(CYS, 30 * MB);
    await land(SAMS, 40 * MB);
    await land(H('e'), 20 * MB);
    session.start();
    await until(() => reclaims.some((r) => r.lists.length === 2));
    await new Promise((r) => setTimeout(r, 50));
    // 100 MB here, 40 MB of it this phone's own and the server's: under the cap once teammates' files are left out, so nothing goes.
    expect([CYS, SAMS, H('e')].filter((h) => !sizes.has(h))).toEqual([]);
    const nudge = async (free: number) => {
      disk.free = free;
      const before = reclaims.length;
      files.put(H('0'), 0);
      await until(() => reclaims.length > before);
      const last = reclaims[reclaims.length - 1]!;
      // Every level in one call, so files leaving a moment later cannot make a second call delete too many.
      expect(last.lists).toHaveLength(2);
      return last;
    };
    // 25 MB short: level 1 frees enough, so no backup goes.
    const first = await nudge(475 * MB);
    // A marked file no reference names goes first in level 2.
    expect(first.lists).toEqual([[CYS], [H('e'), SAMS]]);
    expect(sizes.has(CYS)).toBe(false);
    expect(sizes.has(SAMS) && sizes.has(H('e'))).toBe(true);
    // 15 MB short with level 1 used up: the unnamed file goes, and only it.
    await nudge(485 * MB);
    expect(sizes.has(H('e'))).toBe(false);
    expect(sizes.has(SAMS) && sizes.has(MINE)).toBe(true);
    await until(() => !marks.rows.has(H('e')));
    expect(marks.rows.has(SAMS)).toBe(true);
    // 30 MB short: the backup goes, and this person's own unsent file never does.
    await nudge(470 * MB);
    expect(sizes.has(SAMS)).toBe(false);
    expect(sizes.has(MINE)).toBe(true);
    session.close();
  });

  it('another language\'s level 2 files can go too, from the mark alone, and never its needed ones', async () => {
    const other = (c: string, group: NearbyMark['group']): NearbyMark => ({ hash: H(c), format: 'm4a', languageId: 'mark', group, copies: 0 });
    const { session, reclaims, files } = await setUp({ preset: [other('f', 'backup'), other('9', 'needed')] });
    files.put(H('f'), 5 * MB);
    files.put(H('9'), 5 * MB);
    session.start();
    await until(() => reclaims.some((r) => r.lists[1]?.includes(H('f'))));
    expect(reclaims[reclaims.length - 1]!.lists[1]).toEqual([H('f')]);
    session.close();
  });

  it('level 1 gives way before a nearby file lands, and a phone that would keep too little free takes none', async () => {
    const { session, moves, reclaims, disk } = await setUp();
    disk.free = 600 * MB;
    const before = reclaims.length;
    expect(await moves.fetchFile({ hash: H('7'), format: 'm4a', group: 'backup' })).toEqual({ stagingUri: `${H('7')}.m4a.nearby.part`, maxBytes: 50 * MB, minFreeBytes: 500 * MB });
    expect(reclaims.length).toBe(before + 1);
    // Level 1 only: the nearby files are no list there.
    expect(reclaims[before]!.lists).toHaveLength(1);
    disk.free = 400 * MB;
    expect(await moves.fetchFile({ hash: H('7'), format: 'm4a', group: 'backup' })).toBeNull();
    session.close();
  });
});

describe('nearby files: a backup going once the server confirms it (Carl\'s answer 14)', () => {
  for (const choice of [{ hold: true }, { hold: false, reviewWindow: 5 }, null] as (HoldChoice | null)[]) {
    it(`a confirmed backup goes at once with the row ${choice === null ? 'not known' : choice.hold ? 'on' : 'off'}`, async () => {
      const { session, land, server, removed, marks } = await setUp({ choice });
      await land(SAMS, 4 * MB);
      server.storeBlob('org1', 'luke', SAMS, 4 * MB);
      await session.sync();
      expect(removed).toEqual([SAMS]);
      expect(marks.rows.has(SAMS)).toBe(false);
      session.close();
    });
  }

  it('a confirmed file at another size is not a confirmation: it stays', async () => {
    const { session, land, server, removed } = await setUp();
    await land(SAMS, 4 * MB);
    server.storeBlob('org1', 'luke', SAMS, 3 * MB);
    await session.sync();
    expect(removed).toEqual([]);
    session.close();
  });

  it('a confirmed needed file stays, and is no longer a nearby file', async () => {
    const { session, land, server, removed, marks } = await setUp();
    await session.keepOffline('Luke 2', true);
    await land(SAMS, 4 * MB, 'needed');
    server.storeBlob('org1', 'luke', SAMS, 4 * MB);
    await session.sync();
    expect(removed).toEqual([]);
    expect(marks.rows.has(SAMS)).toBe(false);
    session.close();
  });
});

describe('nearby files: "Hold teammates\' recordings" off (Carl\'s answer 14)', () => {
  it('sheds a file another person holds under a lower key, and keeps the last known copy', async () => {
    const { session, land, keep, removed, marks } = await setUp({ choice: { hold: false, reviewWindow: 5 } });
    await land(SAMS, 4 * MB);
    await land(CYS, 4 * MB);
    await keep.saveHoldings(new Map([[KEY('c'), entry([SAMS], 'sam')]]));
    await session.sync();
    expect(removed).toEqual([SAMS]);
    expect([...marks.rows.keys()]).toEqual([CYS]);
    session.close();
  });

  it('a higher key counts only when its row is on, and another install of whoever is signed in never does', async () => {
    const { session, land, keep, removed } = await setUp({ choice: { hold: false, reviewWindow: 5 } });
    await land(SAMS, 4 * MB);
    await land(CYS, 4 * MB);
    await keep.saveHoldings(new Map([[KEY('x'), entry([SAMS], 'sam')], [KEY('y'), entry([CYS], 'cy', true)], [KEY('b'), entry([SAMS], 'akol', true)]]));
    await session.sync();
    expect(removed).toEqual([CYS]);
    session.close();
  });

  it('a key on the revocation list, or a person removed in the fold, holds no copy that lets a file go', async () => {
    // Why: holdings were checked when they came, and a taken phone's or a removed person's entry must not count as the copy that lets this phone shed.
    const removedSam = { members: { sam: { org: { roleId: { value: 'translator' }, removed: { value: true }, scope: { level: 'org' } } } } } as unknown as OrgState;
    for (const cut of ['revoked', 'removed'] as const) {
      const { session, land, keep, removed } = await setUp({ choice: { hold: false, reviewWindow: 5 }, ...(cut === 'removed' ? { org: removedSam } : {}) });
      await land(SAMS, 4 * MB);
      await keep.saveHoldings(new Map([[KEY('c'), entry([SAMS], 'sam', true)]]));
      if (cut === 'revoked') await keep.saveRevoked({ text: revocationText({ v: 1, kid: 'k', orgId: 'org1', seq: 1, keys: [[KEY('c'), 'sam', 0]] }), kid: 'k', sig: SIG });
      await session.sync();
      expect(removed, cut).toEqual([]);
      session.close();
    }
  });

  it('with the row on, or not known yet, nothing is shed for another\'s sake', async () => {
    for (const choice of [{ hold: true }, null] as (HoldChoice | null)[]) {
      const { session, land, keep, removed } = await setUp({ choice });
      await land(SAMS, 4 * MB);
      await keep.saveHoldings(new Map([[KEY('c'), entry([SAMS], 'sam', true)]]));
      await session.sync();
      expect(removed).toEqual([]);
      session.close();
    }
  });

  it('a needed file is never shed', async () => {
    const { session, land, keep, removed } = await setUp({ choice: { hold: false, reviewWindow: 5 } });
    await session.keepOffline('Luke 2', true);
    await land(SAMS, 4 * MB, 'needed');
    await keep.saveHoldings(new Map([[KEY('c'), entry([SAMS], 'sam', true)]]));
    await session.sync();
    expect(removed).toEqual([]);
    session.close();
  });

  it('off, no backup is asked for; on, every unconfirmed file is, and a confirmed one is not', async () => {
    const { session, moves, choice, server } = await setUp({ choice: { hold: false, reviewWindow: 5 } });
    expect(await moves.wanted(new Map())).toEqual([]);
    choice.now = { hold: true };
    expect((await moves.wanted(new Map())).map((w) => [w.hash, w.group])).toEqual([[SAMS, 'backup'], [CYS, 'backup']]);
    server.storeBlob('org1', 'luke', CYS, 1);
    await session.sync();
    expect((await moves.wanted(new Map())).map((w) => w.hash)).toEqual([SAMS]);
    // The fewest known copies first.
    expect((await moves.wanted(new Map([[KEY('c'), entry([SAMS], 'sam')]]))).map((w) => w.hash)).toEqual([SAMS]);
    // Signed into this phone's own entry.
    expect(moves.holds?.()).toBe(true);
    choice.now = null;
    expect(moves.holds?.()).toBe(false);
    session.close();
  });
});

// docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md
describe('nearby files: the passages held whole, and those the person asked to save now', () => {
  it('says the passages whose own recordings are all here, and leaves out one with none here or none recorded', async () => {
    const { session, moves, land } = await setUp();
    await session.append('v1.UnitAdded', unit('Luke 4'));
    expect(await moves.unitsHeld!()).toEqual(['Luke 1']);
    await land(SAMS, 1 * MB);
    expect(await moves.unitsHeld!()).toEqual(['Luke 1', 'Luke 2']);
    session.close();
  });

  // 2026-11-30: with a teammate's list, what makes that teammate worth a session for a passage kept here.
  it('says the passages kept here whose own recordings are not all here, and none with all here or none recorded', async () => {
    const { session, moves, land } = await setUp();
    // Luke 1 is this person's own work, kept and here.
    expect(await moves.keptLacking!()).toEqual([]);
    await session.append('v1.UnitAdded', unit('Luke 4'));
    await session.keepOffline('Luke 4', true);
    await session.keepOffline('Luke 2', true);
    expect(await moves.keptLacking!()).toEqual(['Luke 2']);
    await land(SAMS, 1 * MB);
    expect(await moves.keptLacking!()).toEqual([]);
    session.close();
  });

  it('the files of the passages asked for in this language, and none for another language or with none asked', async () => {
    const asked = { now: new Map<string, ReadonlySet<string>>() };
    const { session, moves } = await setUp({ asked: (orgId, languageId) => asked.now.get(`${orgId}/${languageId}`) ?? new Set() });
    expect([...await moves.asked!()]).toEqual([]);
    asked.now.set('org1/mark', new Set(['Luke 3']));
    expect([...await moves.asked!()]).toEqual([]);
    asked.now.set('org1/luke', new Set(['Luke 3']));
    expect([...await moves.asked!()]).toEqual([CYS]);
    session.close();
  });

  // docs/book-download-plan.md (2026-12-01): a book saved from a teammate's phone brings its study files and reference
  // audio first and outside the limit too, so a newcomer whose recordings had all come is not left waiting for the rest.
  it('with the library files those passages lack, by key, even where no recording is asked', async () => {
    const lib = { now: new Set<string>() };
    const asked = { now: new Set<string>() };
    const { session, moves } = await setUp({ asked: () => asked.now, askedLibrary: () => lib.now });
    lib.now = new Set([H('a'), H('b')]);
    expect([...await moves.asked!()].sort()).toEqual([H('a'), H('b')]);
    asked.now = new Set(['Luke 3']);
    expect([...await moves.asked!()].sort()).toEqual([CYS, H('a'), H('b')].sort());
    session.close();
  });
});

describe('nearby files: serving and the third worker (5.6)', () => {
  it('serves only a file this language names and this phone holds', async () => {
    const { session, moves } = await setUp();
    expect(await moves.serveFile({ hash: MINE, format: 'm4a' })).toEqual({ uri: `file:${MINE}`, size: 10 * MB });
    expect(await moves.serveFile({ hash: SAMS, format: 'm4a' })).toEqual({ no: 'not-here' });
    expect(await moves.serveFile({ hash: H('0'), format: 'm4a' })).toEqual({ no: 'not-referenced' });
    expect(await moves.held()).toEqual([MINE]);
    session.close();
  });

  it('takes a session\'s files in their order on link up, and stops when room runs out or the session says so', async () => {
    const { session, moves, disk } = await setUp();
    session.start();
    const got: string[] = [];
    const fetch = async (file: WantedFile, stage: { stagingUri: string }) => {
      got.push(file.hash);
      await moves.landed(file, stage.stagingUri, MB);
    };
    const list: WantedFile[] = [{ hash: SAMS, format: 'm4a', group: 'review' }, { hash: CYS, format: 'm4a', group: 'backup' }];
    expect(await moves.take!({ list, fetch, linkUp: () => true, stop: () => false })).toEqual({ noRoom: false, short: 0 });
    expect(got).toEqual([SAMS, CYS]);
    // A link that is down moves nothing.
    expect(await moves.take!({ list: [{ hash: H('5'), format: 'm4a', group: 'backup' }], fetch, linkUp: () => false, stop: () => false })).toEqual({ noRoom: false, short: 0 });
    expect(got).toHaveLength(2);
    // The session cuts backups.
    expect(await moves.take!({ list: [{ hash: H('5'), format: 'm4a', group: 'backup' }], fetch, linkUp: () => true, stop: (f) => f.group === 'backup' })).toEqual({ noRoom: false, short: 0 });
    expect(got).toHaveLength(2);
    disk.free = 100 * MB;
    expect(await moves.take!({ list: [{ hash: H('5'), format: 'm4a', group: 'needed' }], fetch, linkUp: () => true, stop: () => false })).toEqual({ noRoom: true, short: 0 });
    // A dropped link ends the job with the drop, as the session expects.
    disk.free = 10_000 * MB;
    const drop = new Error('dropped');
    await expect(moves.take!({ list: [{ hash: H('6'), format: 'm4a', group: 'needed' }], fetch: async () => { throw drop; }, linkUp: () => true, stop: () => false })).rejects.toBe(drop);
    session.close();
  });
});

// 2026-12-11: each file waited for the one before to be asked for, sent, checked and written down, with the link idle between.
describe('nearby files: three asked for at once', () => {
  /** A teammate that answers when told: `fetch` waits in `out` until `land` or `drop` settles it. */
  function teammatesPhone(moves: Awaited<ReturnType<typeof setUp>>['moves']) {
    const out = new Map<string, { land(): Promise<void>; drop(error: Error): void }>();
    const asked: string[] = [];
    const fetch = (file: WantedFile, stage: { stagingUri: string }) => new Promise<void>((resolve, reject) => {
      asked.push(file.hash);
      out.set(file.hash, {
        land: async () => { out.delete(file.hash); await moves.landed(file, stage.stagingUri, MB); resolve(); },
        drop: (error) => { out.delete(file.hash); reject(error); }
      });
    });
    return { out, asked, fetch };
  }
  const recordings = (chars: string): WantedFile[] => [...chars].map((c) => ({ hash: H(c), format: 'm4a', group: 'review' }));
  const soon = () => new Promise((r) => setTimeout(r, 20));
  const going = { linkUp: () => true, stop: () => false };

  it('asks for three and one more as each lands, in order, and ends once the last has landed', async () => {
    const { session, moves } = await setUp();
    session.start();
    const them = teammatesPhone(moves);
    let ended = false;
    const took = moves.take!({ list: recordings('12345'), fetch: them.fetch, ...going }).then((r) => { ended = true; return r; });
    await until(() => them.asked.length === 3);
    await soon();
    expect(them.asked).toEqual([H('1'), H('2'), H('3')]);
    await them.out.get(H('1'))!.land();
    await until(() => them.asked.length === 4);
    await them.out.get(H('2'))!.land();
    await until(() => them.asked.length === 5);
    // Every file is asked for, and the first to land of the last three must not end the job.
    await them.out.get(H('4'))!.land();
    await soon();
    expect(ended).toBe(false);
    await them.out.get(H('3'))!.land();
    await soon();
    expect(ended).toBe(false);
    await them.out.get(H('5'))!.land();
    expect(await took).toEqual({ noRoom: false, short: 0 });
    expect(them.asked).toEqual(['1', '2', '3', '4', '5'].map(H));
    session.close();
  });

  it('once the session says stop, or room runs out, asks for no more and waits for those it asked for', async () => {
    for (const why of ['stop', 'room'] as const) {
      const { session, moves, disk } = await setUp();
      session.start();
      const them = teammatesPhone(moves);
      const stopped = { now: false };
      let ended = false;
      const took = moves.take!({ list: recordings('123456'), fetch: them.fetch, linkUp: () => true, stop: () => stopped.now }).then((r) => { ended = true; return r; });
      await until(() => them.asked.length === 3);
      if (why === 'stop') stopped.now = true;
      else disk.free = 100 * MB;
      await them.out.get(H('1'))!.land();
      await soon();
      expect(them.asked).toHaveLength(3);
      expect(ended).toBe(false);
      await them.out.get(H('2'))!.land();
      await them.out.get(H('3'))!.land();
      expect(await took).toEqual({ noRoom: why === 'room', short: 0 });
      expect(them.asked).toHaveLength(3);
      session.close();
    }
  });

  it('a link that drops with three on the way ends the job once, with the drop, and the next session asks afresh', async () => {
    const { session, moves } = await setUp();
    session.start();
    const them = teammatesPhone(moves);
    const took = moves.take!({ list: recordings('1234'), fetch: them.fetch, ...going });
    await until(() => them.asked.length === 3);
    const drop = new Error('dropped');
    for (const out of [...them.out.values()]) out.drop(drop);
    await expect(took).rejects.toBe(drop);
    const again = teammatesPhone(moves);
    const next = moves.take!({ list: recordings('5'), fetch: again.fetch, ...going });
    await until(() => again.asked.length === 1);
    expect(again.asked).toEqual([H('5')]);
    await again.out.get(H('5'))!.land();
    expect(await next).toEqual({ noRoom: false, short: 0 });
    expect(them.asked).toHaveLength(3);
    session.close();
  });

  it('a file named twice in the list is asked for once: both would be written to one place', async () => {
    const { session, moves } = await setUp();
    session.start();
    const them = teammatesPhone(moves);
    const took = moves.take!({ list: [...recordings('1'), ...recordings('1')], fetch: them.fetch, ...going });
    await until(() => them.asked.length === 1);
    await soon();
    expect(them.asked).toEqual([H('1')]);
    await them.out.get(H('1'))!.land();
    expect(await took).toEqual({ noRoom: false, short: 0 });
    session.close();
  });

  it('keeps room for those on the way: none of the three may be written yet', async () => {
    const { session, moves, reclaims, disk, samRecords } = await setUp();
    for (const [i, c] of [...'123'].entries()) await samRecords(`r${i}`, 'Luke 2', H(c));
    await session.sync();
    session.start();
    const them = teammatesPhone(moves);
    // Short of twice the room kept free, so each file's own room is worked out.
    disk.free = 900 * MB;
    const before = reclaims.length;
    const took = moves.take!({ list: recordings('123'), fetch: them.fetch, ...going });
    await until(() => them.asked.length === 3);
    const asks = reclaims.slice(before).filter((r) => r.lists.length === 1).map((r) => r.limits.minFreeBytes);
    expect(asks).toHaveLength(3);
    // Each is at least what the one before kept free.
    expect(asks).toEqual([...asks].sort((a, b) => a - b));
    for (const c of '123') await them.out.get(H(c))!.land();
    await took;
    session.close();
  });

  it('library files sharing the spare room come one at a time, so two never count on the same room', async () => {
    const { session, moves } = await setUp({ libraryFilesKept: () => new Set(), guideFilesWanted: () => new Set([H('7'), H('8'), H('9')]) });
    session.start();
    const spare = (c: string): WantedFile => ({ hash: H(c), format: 'jpg', group: 'reference' });
    const them = teammatesPhone(moves);
    const took = moves.take!({ list: ['1', '2', '3'].map(spare), fetch: them.fetch, ...going });
    for (const c of '123') {
      await until(() => them.out.has(H(c)));
      await soon();
      expect([...them.out.keys()]).toEqual([H(c)]);
      await them.out.get(H(c))!.land();
    }
    expect(await took).toEqual({ noRoom: false, short: 0 });
    // A kept passage's need no spare room, so they go three at a time.
    const needed = moves.take!({ list: ['7', '8', '9'].map(spare), fetch: them.fetch, ...going });
    await until(() => them.out.size === 3);
    for (const c of '789') await them.out.get(H(c))!.land();
    await needed;
    session.close();
  });

  it('counts "Holding" once for files that land together, not once each', async () => {
    const { session, land, store, samRecords } = await setUp({ upload: NO_UPLOAD });
    for (const [i, c] of [...'12345'].entries()) await samRecords(`r${i}`, 'Luke 2', H(c));
    await session.sync();
    const counts: number[] = [];
    let last = session.status.holding;
    session.subscribe(() => { if (session.status.holding !== last) { last = session.status.holding; counts.push(last); } });
    for (const c of '12345') await land(H(c), MB);
    await until(() => session.status.holding === 5);
    expect(counts).toEqual([5]);
    expect(store).toBeDefined();
    session.close();
  });
});

// 2026-11-24: a team's guides' pictures and audio go between teammates' phones, never a recording a document names.
describe('nearby files: library files (5.12, 2026-11-24)', () => {
  const GUIDE = H('d');
  const OTHER_LANGUAGE = H('e');

  it('holds and serves a library file that is here, never one a recording of this or any language names', async () => {
    const { session, moves, files, store, origins } = await setUp();
    files.put(GUIDE, 2 * MB);
    files.put(OTHER_LANGUAGE, MB);
    // Each came from the library as far as this phone knows; the recordings' rows still hold them back.
    await origins.add([GUIDE, MINE, OTHER_LANGUAGE]);
    // Another language's recording on this phone, kept on disk: its audio row names the file.
    await store.commit({ kept: { orgId: 'org1', streamId: 'mark', upsert: [{ kind: 'audio', id: OTHER_LANGUAGE, unitId: 'Mark 1', ref: '', json: '{}' }] } });
    const reference = moves.reference!;
    expect(await reference.held([GUIDE, MINE, OTHER_LANGUAGE, H('0')])).toEqual([GUIDE]);
    expect(await reference.serve({ hash: GUIDE, format: 'jpg' })).toEqual({ uri: `file:${GUIDE}`, size: 2 * MB });
    // A document naming this language's recording, or another's, gets nothing.
    expect(await reference.serve({ hash: MINE, format: 'm4a' })).toBeNull();
    expect(await reference.serve({ hash: OTHER_LANGUAGE, format: 'm4a' })).toBeNull();
    expect(reference.lacking([{ hash: GUIDE, format: 'jpg' }, { hash: H('7'), format: 'm4a', kind: 'words' }])).toEqual([{ hash: H('7'), format: 'm4a', kind: 'words' }]);
    session.close();
  });

  // The security review's (2026-11-24): a redacted recording is in no plan and no audio row, yet its file stays on the phone.
  it('a file not known to have come from the library is never passed on: a redacted recording\'s, or another language\'s unsent one', async () => {
    const { session, moves, files, origins } = await setUp();
    const redacted = H('6');
    files.put(redacted, MB);
    files.put(GUIDE, MB);
    await origins.add([GUIDE]);
    expect(await moves.reference!.held([redacted, GUIDE])).toEqual([GUIDE]);
    expect(await moves.reference!.serve({ hash: redacted, format: 'm4a' })).toBeNull();
    session.close();
  });

  it('a library file a teammate gives becomes one this phone knows came from the library', async () => {
    const { session, moves, origins } = await setUp();
    const file: WantedFile = { hash: H('5'), format: 'jpg', group: 'reference' };
    const stage = await moves.fetchFile(file);
    await moves.landed(file, stage!.stagingUri, MB);
    expect(await origins.has([H('5')])).toEqual(new Set([H('5')]));
    session.close();
  });

  // Carl, 2026-12-09: a phone that keeps one book is not filled with the others' guides; under a cover since decision 171.
  it('no phone takes a guide file its kept passages do not need; key words\' audio only without a cover; it still serves what it holds', async () => {
    const worn = { now: true };
    const { session, moves, files, origins } = await setUp({ worn: () => worn.now });
    files.put(GUIDE, MB);
    await origins.add([GUIDE]);
    const words = { hash: H('8'), format: 'm4a', kind: 'words' as const };
    expect(moves.reference!.lacking([{ hash: H('7'), format: 'jpg' }, words])).toEqual([]);
    expect(await moves.reference!.serve({ hash: GUIDE, format: 'jpg' })).not.toBeNull();
    worn.now = false;
    expect(moves.reference!.lacking([{ hash: H('7'), format: 'jpg' }, words])).toEqual([words]);
    session.close();
  });

  it('on a newcomer\'s join it takes every file the inviter offered, the work\'s as its kept passages\' and key words within the spare room', async () => {
    const { session, moves, files, origins } = await setUp({ libraryFilesKept: () => new Set() });
    files.put(H('6'), LIBRARY_SPARE_BYTES);
    await origins.add([H('6')]);
    const offered = [{ hash: H('7'), format: 'jpg' }, { hash: H('9'), format: 'mp3', kind: 'source' as const }, { hash: H('8'), format: 'm4a', kind: 'words' as const }, { hash: H('6'), format: 'jpg' }];
    expect(moves.reference!.lacking(offered, { join: true })).toEqual(offered.slice(0, 3));
    // The spare room is full: the work's files still come, as a kept passage's; key words wait.
    expect(await moves.fetchFile({ hash: H('7'), format: 'jpg', group: 'reference' })).not.toBeNull();
    expect(await moves.fetchFile({ hash: H('9'), format: 'mp3', group: 'reference' })).not.toBeNull();
    expect(await moves.fetchFile({ hash: H('8'), format: 'm4a', group: 'reference' })).toBeNull();
    // The next session is no join: the work's files are spare again until the app says a kept passage needs them.
    expect(moves.reference!.lacking(offered)).toEqual([offered[2]]);
    expect(await moves.fetchFile({ hash: H('7'), format: 'jpg', group: 'reference' })).toBeNull();
    session.close();
  });

  // docs/offline-content-plan.md section 8: films and key words' recordings travel for the passages that keep them.
  it('takes a film\'s phone copy only when a kept passage wants it, and key words\' audio a kept passage wants even under a cover and past the spare room', async () => {
    const wanted = new Set<string>();
    const worn = { now: false };
    const { session, moves, files, origins } = await setUp({ guideFilesWanted: () => wanted, worn: () => worn.now, libraryFilesKept: () => new Set() });
    const film = { hash: H('7'), format: 'mp4', kind: 'film' as const };
    const still = { hash: H('9'), format: 'jpg', kind: 'film' as const };
    const words = { hash: H('8'), format: 'mp3', kind: 'words' as const };
    expect(moves.reference!.lacking([film, still, words])).toEqual([words]);
    worn.now = true;
    expect(moves.reference!.lacking([film, still, words])).toEqual([]);
    wanted.add(H('7')).add(H('9')).add(H('8'));
    expect(moves.reference!.lacking([film, still, words])).toEqual([film, still, words]);
    // The spare room is full: what a kept passage wants still comes.
    worn.now = false;
    files.put(H('6'), LIBRARY_SPARE_BYTES);
    await origins.add([H('6')]);
    expect(moves.reference!.lacking([film, words])).toEqual([film, words]);
    expect(await moves.fetchFile({ hash: H('8'), format: 'mp3', group: 'reference' })).not.toBeNull();
    expect(await moves.fetchFile({ hash: H('7'), format: 'mp4', group: 'reference' })).not.toBeNull();
    session.close();
  });

  // docs/offline-content-plan.md section 7: the newcomer chooses, and what they did not choose waits for their list.
  it('on a newcomer\'s join it takes only the kinds of library file the person chose to bring', async () => {
    const chosen = new Set<string>();
    const { session, moves } = await setUp({
      libraryFilesKept: () => new Set(), joinIncludes: () => (type) => chosen.has(type),
      studyLinks: { held: () => [], lacking: (urls) => [...urls], serve: () => null, stage: () => null, adopt: async () => {} }
    });
    const guide = { hash: H('7'), format: 'jpg' };
    const chapter = { hash: H('9'), format: 'mp3', kind: 'source' as const };
    const words = { hash: H('8'), format: 'm4a', kind: 'words' as const };
    expect(moves.reference!.lacking([guide, chapter, words], { join: true })).toEqual([]);
    chosen.add('bible-audio');
    expect(moves.reference!.lacking([guide, chapter, words], { join: true })).toEqual([chapter]);
    chosen.add('guides');
    chosen.add('helps');
    const film = { hash: H('5'), format: 'mp4', kind: 'film' as const };
    expect(moves.reference!.lacking([guide, chapter, words, film], { join: true })).toEqual([guide, chapter, words]);
    chosen.add('videos');
    expect(moves.reference!.lacking([guide, chapter, words, film], { join: true })).toEqual([guide, chapter, words, film]);
    // A guide's files by address follow the same choice.
    chosen.delete('guides');
    expect(await moves.reference!.links!.lacking(['https://x.test/a.jpg'], { join: true })).toEqual([]);
    chosen.add('guides');
    expect(await moves.reference!.links!.lacking(['https://x.test/a.jpg'], { join: true })).toEqual(['https://x.test/a.jpg']);
    session.close();
  });

  it('a source\'s chapter only when a kept passage wants it, even under a cover', async () => {
    const wanted = new Set([H('8')]);
    const worn = { now: false };
    const { session, moves } = await setUp({ sourceAudioWanted: () => wanted, worn: () => worn.now });
    const chapters = [{ hash: H('8'), format: 'mp3', kind: 'source' as const }, { hash: H('9'), format: 'mp3', kind: 'source' as const }];
    expect(moves.reference!.lacking(chapters)).toEqual([chapters[0]]);
    worn.now = true;
    expect(moves.reference!.lacking([...chapters, { hash: H('7'), format: 'jpg' }])).toEqual([chapters[0]]);
    session.close();
  });

  // The 2026-11-24 review (item 20): a team's guide files are known by passage now.
  it('a kept passage\'s guide files are asked for first, and are the only guide files any phone takes', async () => {
    const worn = { now: false };
    const { session, moves } = await setUp({ guideFilesWanted: () => new Set([H('7')]), worn: () => worn.now });
    const words = { hash: H('5'), format: 'm4a', kind: 'words' as const };
    const files = [{ hash: H('6'), format: 'jpg' }, words, { hash: H('7'), format: 'jpg' }];
    expect(moves.reference!.lacking(files)).toEqual([files[2], words]);
    worn.now = true;
    expect(moves.reference!.lacking(files)).toEqual([files[2]]);
    session.close();
  });

  // 2026-12-01: with a teammate's list of library files (`nearbyLibHeld`), what makes that teammate worth a session. A book
  // let go offline lost its study files and was kept again; the teammate that held them was never met.
  it('says the library files kept passages need and lack, by hash, and the study files by address', async () => {
    const study = { missing: ['https://fia.bible/b.mp3', 'https://fia.bible/a.jpg'] };
    const { session, moves, files } = await setUp({
      guideFilesWanted: () => new Set([H('7'), H('6')]), sourceAudioWanted: () => new Set([H('5')]),
      studyLinks: { held: () => [], lacking: () => [], serve: () => null, stage: () => null, adopt: async () => {}, neededMissing: () => study.missing }
    });
    expect(await moves.libraryLacking!()).toEqual({ files: [H('5'), H('6'), H('7')], links: ['https://fia.bible/a.jpg', 'https://fia.bible/b.mp3'] });
    files.put(H('6'), MB);
    study.missing = [];
    expect(await moves.libraryLacking!()).toEqual({ files: [H('5'), H('7')], links: [] });
    session.close();
  });

  // The 2026-11-24 review (item 24): library files no kept passage needs are bounded, and give way before teammates' recordings.
  it('takes a library file no kept passage needs only within the room spare ones share', async () => {
    const { session, moves, files, origins } = await setUp({ guideFilesWanted: () => new Set([H('4')]), libraryFilesKept: () => new Set([H('4')]) });
    files.put(H('6'), LIBRARY_SPARE_BYTES - MB);
    await origins.add([H('6')]);
    moves.reference!.lacking([]);
    expect((await moves.fetchFile({ hash: H('5'), format: 'jpg', group: 'reference' }))!.maxBytes).toBe(MB);
    files.put(H('3'), MB);
    await origins.add([H('3')]);
    // A new session works it out again: the spare room is used up, and only what a kept passage needs still comes.
    moves.reference!.lacking([]);
    expect(await moves.fetchFile({ hash: H('5'), format: 'jpg', group: 'reference' })).toBeNull();
    expect(await moves.fetchFile({ hash: H('4'), format: 'jpg', group: 'reference' })).not.toBeNull();
    session.close();
  });

  // Carl, 2026-12-02: with the spare room nearly used, a phone's radio refused every library file after it, each one an ask.
  it('once a spare library file is bigger than the room left, that room takes no more this session; a kept passage\'s still come', async () => {
    const { session, moves, files, origins } = await setUp({ guideFilesWanted: () => new Set([H('4')]), libraryFilesKept: () => new Set([H('4')]) });
    files.put(H('6'), LIBRARY_SPARE_BYTES - MB);
    await origins.add([H('6')]);
    moves.reference!.lacking([]);
    const spare: WantedFile = { hash: H('5'), format: 'jpg', group: 'reference' };
    expect((await moves.fetchFile(spare))!.maxBytes).toBe(MB);
    expect(await moves.tooBig!(spare)).toBe(true);
    expect(await moves.fetchFile({ hash: H('3'), format: 'jpg', group: 'reference' })).toBeNull();
    // One a kept passage needs may be as large as any file: over that is no room's doing.
    const needed: WantedFile = { hash: H('4'), format: 'jpg', group: 'reference' };
    expect(await moves.fetchFile(needed)).not.toBeNull();
    expect(await moves.tooBig!(needed)).toBe(false);
    // The next session works the room out again from the files here.
    moves.reference!.lacking([]);
    expect((await moves.fetchFile({ hash: H('3'), format: 'jpg', group: 'reference' }))!.maxBytes).toBe(MB);
    session.close();
  });

  it('a spare library file over the most any file may be leaves the spare room as it was, and an address asks the study folder', async () => {
    const said: string[] = [];
    const { session, moves } = await setUp({
      libraryFilesKept: () => new Set(),
      studyLinks: { held: () => [], lacking: () => [], serve: () => null, stage: () => null, adopt: async () => {}, tooBig: (url) => { said.push(url); return true; } }
    });
    moves.reference!.lacking([]);
    expect(await moves.tooBig!({ hash: H('5'), format: 'jpg', group: 'reference' })).toBe(false);
    expect(await moves.fetchFile({ hash: H('3'), format: 'jpg', group: 'reference' })).not.toBeNull();
    expect(await moves.tooBig!({ hash: H('2'), format: 'mp3', group: 'link', url: 'https://fia.bible/a.mp3' })).toBe(true);
    expect(said).toEqual(['https://fia.bible/a.mp3']);
    session.close();
  });

  it('a phone that cannot say which library files it keeps treats none as spare', async () => {
    const { session, moves, files, origins } = await setUp({ libraryFilesKept: () => null });
    files.put(H('6'), LIBRARY_SPARE_BYTES + MB);
    await origins.add([H('6')]);
    moves.reference!.lacking([]);
    expect(await moves.fetchFile({ hash: H('5'), format: 'jpg', group: 'reference' })).not.toBeNull();
    session.close();
  });

  it('spare library files go after level 1 and before teammates\' recordings', async () => {
    const { session, land, reclaims, files, origins, disk } = await setUp({ upload: NO_UPLOAD, libraryFilesKept: () => new Set([GUIDE]) });
    await land(SAMS, 40 * MB);
    files.put(H('6'), MB);
    files.put(GUIDE, MB);
    await origins.add([H('6'), GUIDE]);
    disk.free = 10_000 * MB;
    session.start();
    await until(() => reclaims.some((r) => r.lists.length === 3));
    const last = reclaims.find((r) => r.lists.length === 3)!;
    expect(last.lists[1]).toEqual([H('6')]);
    expect(last.lists[2]).toEqual([SAMS]);
    session.close();
  });

  it('a library file lands unmarked, makes no room by deleting, and counts for no one', async () => {
    const { session, moves, marks, disk, reclaims } = await setUp();
    const file: WantedFile = { hash: GUIDE, format: 'jpg', group: 'reference' };
    const stage = await moves.fetchFile(file);
    expect(stage).not.toBeNull();
    expect(reclaims).toEqual([]);
    await moves.landed(file, stage!.stagingUri, MB);
    expect(await marks.all()).toEqual([]);
    expect(await moves.held()).not.toContain(GUIDE);
    // Short of room, it waits rather than make room.
    disk.free = 100 * MB;
    expect(await moves.fetchFile({ hash: H('8'), format: 'jpg', group: 'reference' })).toBeNull();
    expect(reclaims).toEqual([]);
    session.close();
  });
});

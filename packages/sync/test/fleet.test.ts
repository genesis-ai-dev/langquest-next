import { emptyLanguageState, foldLanguage, languageLines, REDUCER_VERSION } from '@langquest-next/core';
import { always, Fleet, FLEET_EPOCH, NETWORKS, never, offlineBetween, patchy, TIME, village, type Link, type SimDevice } from '../src/testing';

/**
 * A small fleet on simulated time (docs/fleet-simulation.md): the app's
 * sync code on every phone, against the fake server. The full scenarios
 * are `npm run fleet`; this keeps the cheap guarantees in `npm test`.
 */
const mixed = (_role: string, i: number, r: { int(a: number, b: number): number }): Link =>
  i % 3 === 0 ? always(NETWORKS.phone, 'phone')
    : i % 3 === 1 ? village(NETWORKS.phone, 2, 3, r.int(8, 14))
      : patchy(NETWORKS.slow, 180, 40, r.int(0, 179));

async function run(seed: number, link = mixed, days = 4) {
  const fleet = new Fleet({ seed, crew: { passages: 40, translators: 4, reviewers: 3, link } });
  await fleet.start();
  await fleet.runFor(days * TIME.DAY);
  const agreement = await fleet.settle();
  return fleet.report(agreement, 0);
}

// Each scenario is CPU-bound: a second or two alone, many times that on a machine busy with other
// builds, where the default 5 s timed out the pre-push run (2026-10-14). Simulated time keeps the
// result the same however long it takes.
describe('a fleet of phones on simulated time', { timeout: 60_000 }, () => {
  it('ends with every phone holding the same state as the server, on mixed links', async () => {
    // Why: invariant 2 across a fleet. Phones that work offline for days,
    // lose calls mid-answer and catch up in slices must all fold to what
    // the server's log folds to.
    const r = await run(1);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.events.appended).toBe(r.events.onServer);
    expect(r.phones.syncErrors).toBe(0);
  });

  it('is deterministic for a seed', async () => {
    // Why: a scenario that finds a problem must find it again on the next run.
    const a = await run(7);
    const b = await run(7);
    expect(b.agreement?.digest).toBe(a.agreement?.digest);
    expect(b.events).toEqual(a.events);
    expect(b.server).toEqual(a.server);
    expect(b.phones.syncs).toBe(a.phones.syncs);
  });

  it('drains a village that reconnects after working offline', async () => {
    // Why: everyone's month of work reaching the server at once is the
    // moment an offline-first app is for.
    const r = await run(3, () => offlineBetween(FLEET_EPOCH + 2 * TIME.HOUR, FLEET_EPOCH + 3 * TIME.DAY, always(NETWORKS.phone, 'phone')), 4);
    expect(r.errors).toEqual([]);
    expect(r.agreement?.agree).toBe(true);
    expect(r.phones.pushDelayMinutes.max).toBeGreaterThan(24 * 60);
    expect(r.phones.refolds).toBe(0);
  });

  it('an update that changes the reducer, on phones that keep their store, leaves every phone with the whole language', async () => {
    // Why: phones prune their log behind their checkpoint, and an update
    // that bumps REDUCER_VERSION makes the checkpoint unreadable. Folding
    // the tail that was left lost those phones most of the language for
    // good (2026-10-15); a reinstall with an empty store never showed it.
    // Half the phones update before the server has a snapshot for the new
    // reducer (they pull the stream again), half after (they take it).
    const fleet = new Fleet({ seed: 11, checkpointEvery: 20, crew: { passages: 40, translators: 4, reviewers: 3, link: mixed } });
    await fleet.start();
    await fleet.runFor(2 * TIME.DAY);
    const pruned = (await Promise.all(fleet.devices.map((d) => d.client.inspect()))).filter((v) => (v.checkpointSeq ?? 0) > 0).length;
    expect(pruned).toBeGreaterThan(fleet.devices.length / 2);
    const updateAt = fleet.time.now() - FLEET_EPOCH + 9 * TIME.HOUR;
    fleet.at(updateAt, () => fleet.deployReducer(REDUCER_VERSION + 1));
    for (const [i, d] of fleet.devices.entries()) {
      fleet.at(updateAt + (i % 2 === 0 ? TIME.MINUTE : 2 * TIME.HOUR), () => d.update(REDUCER_VERSION + 1));
    }
    await fleet.runFor(2 * TIME.DAY);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.events.appended).toBe(r.events.onServer);
    const dropped = fleet.devices.flatMap((d) => d.diag.records).filter((x) => x.kind === 'load' && x.n.staleCheckpointSeq !== undefined);
    expect(dropped).toHaveLength(pruned);
  });

  it('moves the audio too: every recording reaches the server, and reviewers hear what they review', async () => {
    // Why: work is audio. An event that arrives without its recording is a
    // passage nobody can review, and a recording that never leaves the phone
    // is work lost with the phone.
    const fleet = new Fleet({ seed: 5, audio: { bytesPerSecond: 16_000 }, crew: { passages: 12, translators: 2, reviewers: 2, link: mixed } });
    await fleet.start();
    await fleet.runFor(2 * TIME.DAY);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement?.agree).toBe(true);
    expect(r.audio).toMatchObject({ lost: 0 });
    expect(r.audio!.recorded).toBeGreaterThan(0);
    expect(r.audio!.onServer).toBe(r.audio!.recorded);
    expect(r.audio!.downloads).toBeGreaterThan(0);
  });

  it('phones that keep the language on disk end with the same language, and move the same audio', async () => {
    // Why: a phone that keeps a big language on disk (decisions.md 143) folds
    // what arrives for a passage it does not hold, and combines it with the
    // stored copy at its next checkpoint. Across days offline, snapshots and
    // reinstalls, it must still end where the server's log does, and still
    // send every recording and fetch what its person needs.
    const fleet = new Fleet({ seed: 11, keepOnDisk: 'half', checkpointEvery: 25, audio: { bytesPerSecond: 16_000 }, crew: { passages: 24, translators: 3, reviewers: 3, link: mixed } });
    await fleet.start();
    await fleet.runFor(3 * TIME.DAY);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.audio).toMatchObject({ lost: 0 });
    expect(r.audio!.onServer).toBe(r.audio!.recorded);
    const onDisk = fleet.devices.filter((d) => d.keepsOnDisk);
    expect(onDisk.length).toBeGreaterThan(2);
    // Their lists read the same as the server's log: every passage's line.
    const server = foldLanguage(fleet.server.stream(fleet.orgId, fleet.streamId), emptyLanguageState());
    const units = Object.keys(server.units);
    const lines = (l: { get(u: string): unknown }) => JSON.parse(JSON.stringify(units.map((u) => l.get(u))));
    for (const d of onDisk) {
      // Settling closed the apps: open each again to read what it shows.
      await d.openApp();
      await d.client.settleLines();
      expect(lines(d.client.passageLines()), d.id).toEqual(lines(languageLines(server)));
      // And memory holds none of the language's versions: they are on the phone's disk.
      expect(Object.values(d.client.getState().takes).filter((t) => t.unitId).length, d.id).toBeLessThan(5);
    }
  });

  it('phones that keep the language on disk take their first download by fill and end with the same language and lines', async () => {
    // Why: under option F (decisions.md 147) a phone's first download is the shared part and the lines, then
    // the passages' rows filled in behind while people keep working, snapshots keep rolling, links drop and
    // phones reinstall. Every such phone must still end where the server's log does, with every passage's
    // rows on its disk and every line the server's own.
    const fleet = new Fleet({ seed: 13, keepOnDisk: 'half', serverCut: true, checkpointEvery: 25, audio: { bytesPerSecond: 16_000 }, crew: { passages: 24, translators: 3, reviewers: 3, link: mixed } });
    await fleet.start();
    // A day in, with snapshots and lines on the server, the phones that keep the language on disk are installed afresh.
    for (const [i, d] of fleet.devices.filter((x) => x.keepsOnDisk).entries()) fleet.at(TIME.DAY + i * 20 * TIME.MINUTE, () => d.reinstall());
    await fleet.runFor(3 * TIME.DAY);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.audio).toMatchObject({ lost: 0 });
    // Phones kept on disk filled from the cut (a language this small at once, in their first sync).
    expect(r.server.snapshotRowsCalls).toBeGreaterThan(0);
    const server = foldLanguage(fleet.server.stream(fleet.orgId, fleet.streamId), emptyLanguageState());
    const units = Object.keys(server.units);
    const lines = (l: { get(u: string): unknown }) => JSON.parse(JSON.stringify(units.map((u) => l.get(u))));
    for (const d of fleet.devices.filter((x) => x.keepsOnDisk)) {
      await d.openApp();
      await d.client.settleLines();
      expect(d.client.fillProgress(), d.id).toBeNull();
      expect(lines(d.client.passageLines()), d.id).toEqual(lines(languageLines(server)));
    }
  });

  it('a team that shares nearby with no server ends, after one trip to town, with every phone the server\'s fold and nothing nearby', async () => {
    // Why: a nearby phone is not a server (docs/nearby-sync-plan.md 5.1). The room and the sessions are the app's
    // own code on fleet time; whatever they moved, once each phone reaches the server it must hold the server's
    // log folded, with no teammate's row left waiting (`caughtUp` requires none).
    const town = FLEET_EPOCH + 2 * TIME.DAY + 9 * TIME.HOUR;
    const fleet = new Fleet({
      seed: 5, audio: { bytesPerSecond: 16_000 }, keepOnDisk: 'half', nearby: {},
      crew: { passages: 20, translators: 2, reviewers: 1, link: () => offlineBetween(FLEET_EPOCH + 2 * TIME.HOUR, town, always(NETWORKS.phone, 'phone')) }
    });
    await fleet.start();
    const team = fleet.devices.slice(1);
    for (let day = 0; day < 2; day++) {
      await fleet.time.runUntil(FLEET_EPOCH + day * TIME.DAY + 17 * TIME.HOUR);
      await fleet.nearby!.gather(team);
      for (let i = 0; i < 360 && !fleet.nearby!.allStopped(team); i++) await fleet.runFor(10_000);
      await fleet.nearby!.leave(team);
    }
    expect(fleet.nearby!.stats.eventsTaken).toBeGreaterThan(0);
    expect(fleet.nearby!.stats.filesGot).toBeGreaterThan(0);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    for (const d of fleet.devices) expect((await d.client.inspect()).nearby, d.id).toBe(0);
  });

  it('a mixed room of five, iPhones and Androids, shares nearby with no server, and after one trip to town every phone is the server\'s fold', async () => {
    // Why: an iPhone says in its name what an Android says in its scan response, so the two kinds find each other by
    // different ways (docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md). Whatever that leaves
    // to chance, every phone must still end with every event and file the team made.
    const town = FLEET_EPOCH + 2 * TIME.DAY + 9 * TIME.HOUR;
    const fleet = new Fleet({
      seed: 9, audio: { bytesPerSecond: 16_000 }, keepOnDisk: 'half',
      nearby: { iphone: (d) => fleet.devices.indexOf(d) % 2 === 1, taps: true },
      crew: { passages: 20, translators: 3, reviewers: 2, link: () => offlineBetween(FLEET_EPOCH + 2 * TIME.HOUR, town, always(NETWORKS.phone, 'phone')) }
    });
    await fleet.start();
    const team = fleet.devices.slice(1);
    expect(team.length).toBe(5);
    for (let day = 0; day < 2; day++) {
      await fleet.time.runUntil(FLEET_EPOCH + day * TIME.DAY + 17 * TIME.HOUR);
      await fleet.nearby!.gather(team);
      for (let i = 0; i < 360 && !fleet.nearby!.allStopped(team); i++) await fleet.runFor(10_000);
      await fleet.nearby!.leave(team);
    }
    expect(fleet.nearby!.stats.eventsTaken).toBeGreaterThan(0);
    expect(fleet.nearby!.stats.filesGot).toBeGreaterThan(0);
    // Each kind of pair met: an iPhone with an Android, and two iPhones.
    const opened = team.map((d) => fleet.nearby!.eventsOf(d).filter((e) => e.t === 'session').length);
    expect(opened.every((n) => n > 0)).toBe(true);
    // And nobody was asked to tap "A teammate may be nearby": all five hear one another all along. Until 2026-12-29 someone
    // was, five minutes after a salt turned, since a phone at "Up to date" echoed only the first teammate it heard.
    expect(team.filter((d) => fleet.nearby!.eventsOf(d).some((e) => e.t === 'maybe')).map((d) => d.id)).toEqual([]);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    for (const d of fleet.devices) expect((await d.client.inspect()).nearby, d.id).toBe(0);
  });

  it('refuses the work of people taken off the team while out of signal, and sends all of it once they are back', async () => {
    // Why: the server holds who may write and read (append_events, pull_events; FakeServer rules). A person
    // removed, or made a viewer, while offline keeps working; their phone must keep that work through the
    // refusals and send it when the organization stream says they are back (LanguageSession.membershipChanged).
    const h = (n: number) => FLEET_EPOCH + n * TIME.HOUR;
    const phone = always(NETWORKS.phone, 'phone');
    const fleet = new Fleet({ seed: 5, crew: { passages: 80, translators: 2, reviewers: 2, link: (_role, i) => (i === 0 ? offlineBetween(h(33), h(39), phone) : phone) } });
    await fleet.start();
    const [t0, r0] = [fleet.device('t0'), fleet.device('r0')];
    fleet.at(34 * TIME.HOUR, async () => { await fleet.setMember(t0, null); await fleet.setMember(r0, 'viewer'); });
    fleet.at(41 * TIME.HOUR, async () => { await fleet.setMember(t0, 'translator'); await fleet.setMember(r0, 'reviewer'); });
    await fleet.time.runUntil(h(40));
    expect(t0.metrics.refused['not a member']).toBeGreaterThan(0);
    expect(r0.metrics.refused['may not emit']).toBeGreaterThan(0);
    expect(fleet.server.notMemberReads).toBeGreaterThan(0);
    await fleet.time.runUntil(h(72));
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.events.appended).toBe(r.events.onServer);
    for (const d of [t0, r0]) expect((await d.client.inspect()).rejected, d.id).toEqual([]);
  });

  it('a team in two languages, some working in both, ends with every phone the server\'s fold of each and of the organization', async () => {
    // Why: decision 37. A phone pulls the organization's stream and only the language it opens, one at a
    // time; someone who works in two switches between them. Each stream must agree on its own.
    const fleet = new Fleet({ seed: 8, languages: 2, crew: { passages: 30, translators: 4, reviewers: 2, bilingual: 2, link: mixed } });
    await fleet.start();
    await fleet.runFor(3 * TIME.DAY);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.events.appended).toBe(r.events.onServer);
    for (const languageId of fleet.languages) expect(fleet.server.head(fleet.orgId, languageId), languageId).toBeGreaterThan(100);
    // Each bilingual translator worked in both.
    for (const d of fleet.devices.filter((x) => x.personas.size > 1)) {
      for (const languageId of d.personas.keys()) expect(fleet.server.stream(fleet.orgId, languageId).some((e) => e.actorId === d.actorId), `${d.id}@${languageId}`).toBe(true);
    }
  });

  it('apps closed between work, people taking things back and a server that loses files still end in agreement with nothing lost', async () => {
    // Why: an app closed sends nothing and hears no poke; it opens when its person picks the phone up.
    // Withdrawals (ReviewWithdrawn, NoteWithdrawn, TakeArchived, UnitHidden) must fold the same on every
    // phone across checkpoints and snapshots, and a file the reconciler finds gone (BlobInvalidated)
    // must be sent again by the phone that holds it.
    // Half the phones keep the language on disk: this run found an open that deleted their kept rows (2026-12-15).
    const fleet = new Fleet({
      seed: 9, audio: { bytesPerSecond: 16_000 }, churn: 0.15, lostOnServer: 0.05, checkpointEvery: 60, keepOnDisk: 'half',
      appOpen: { mode: 'working', closeAfterMs: 15 * TIME.MINUTE },
      crew: { passages: 40, translators: 3, reviewers: 2, link: mixed }
    });
    await fleet.start();
    await fleet.runFor(4 * TIME.DAY);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.phones.opens).toBeGreaterThan(20);
    expect(r.phones.openHoursPerPhonePerDay).toBeLessThan(12);
    const types = new Set(fleet.server.stream(fleet.orgId, fleet.streamId).map((e) => e.type));
    for (const type of ['v1.ReviewWithdrawn', 'v1.NoteWithdrawn', 'v1.TakeArchived', 'v1.UnitHidden', 'v1.BlobInvalidated']) expect(types.has(type as never), type).toBe(true);
    expect(r.audio?.invalidated).toBeGreaterThan(0);
    expect(r.audio?.lost).toBe(0);
    expect(r.audio?.onServer).toBe(r.audio?.recorded);
  });

  it('phones short of room free what the server holds and fetch it again when wanted, and lose nothing', async () => {
    // Why: a full phone frees files the server holds, never one only it holds (LocalFiles.reclaim through
    // the session's limits); a reviewer must still hear what they review.
    const fleet = new Fleet({
      seed: 10, audio: { bytesPerSecond: 16_000 },
      storage: (i) => (i === 0 ? null : { diskBytes: 6e6, minFreeBytes: 1e6, maxTotalBytes: 3e6 }),
      crew: { passages: 40, translators: 3, reviewers: 2, link: () => always(NETWORKS.phone, 'phone') }
    });
    await fleet.start();
    await fleet.runFor(4 * TIME.DAY);
    const r = fleet.report(await fleet.settle(), 0);
    expect(r.errors).toEqual([]);
    expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
    expect(r.audio?.evicted).toBeGreaterThan(0);
    expect(r.audio?.lost).toBe(0);
    expect(r.audio?.onServer).toBe(r.audio?.recorded);
  });

  describe('delivery through a teammate (docs/nearby-sync-plan.md section 6, phase 4)', () => {
    const villageTeam = (seed: number) => new Fleet({
      seed, audio: { bytesPerSecond: 16_000 }, keepOnDisk: 'half', nearby: { delivery: true },
      crew: { passages: 20, translators: 2, reviewers: 1, link: () => offlineBetween(FLEET_EPOCH + 2 * TIME.HOUR, FLEET_EPOCH + 1000 * TIME.DAY, always(NETWORKS.phone, 'phone')) }
    });
    const meet = async (fleet: Fleet, team: SimDevice[]) => {
      await fleet.nearby!.gather(team);
      for (let i = 0; i < 360 && !fleet.nearby!.allStopped(team); i++) await fleet.runFor(10_000);
      await fleet.nearby!.leave(team);
    };
    const onServer = (fleet: Fleet) => new Set(fleet.server.stream(fleet.orgId, fleet.streamId).map((e) => e.id));

    it('one phone alone carries everyone\'s work to the server: every event and every file the team made', async () => {
      // Why: the purpose of delivery. After a full round of exchanges, any one phone with "Hold teammates'
      // recordings" on, alone reaching the server, leaves it holding all the team's work, as each author.
      const fleet = villageTeam(7);
      await fleet.start();
      const team = fleet.devices.slice(1);
      for (let day = 0; day < 2; day++) {
        await fleet.time.runUntil(FLEET_EPOCH + day * TIME.DAY + 17 * TIME.HOUR);
        await meet(fleet, team);
      }
      fleet.stopWork();
      await meet(fleet, team);
      const made = new Set<string>();
      const recorded = new Set<string>();
      for (const d of team) {
        for (const id of await d.eventIds()) made.add(id);
        for (const l of (await d.client.inspect()).pending) if (l.event.type === 'v1.RecordingAdded') for (const c of l.event.payload.cards) recorded.add(c.hash);
      }
      const carrier = team[0]!;
      for (const d of team) if (d !== carrier) d.setLink(never(NETWORKS.phone));
      carrier.setLink(always(NETWORKS.phone, 'phone'));
      await fleet.runFor(2 * TIME.HOUR);
      const server = onServer(fleet);
      expect([...made].filter((id) => !server.has(id))).toEqual([]);
      expect([...recorded].filter((h) => !fleet.server.blobs.has(h))).toEqual([]);
      expect(carrier.metrics.delivered).toBeGreaterThan(0);
      const r = fleet.report(await fleet.settle(), 0);
      expect(r.errors).toEqual([]);
      expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
      for (const d of fleet.devices) expect((await d.client.inspect()).nearby, d.id).toBe(0);
    });

    it('a lost phone\'s shared work reaches the server through the survivors, and what never left it is all that is lost', async () => {
      const fleet = villageTeam(8);
      await fleet.start();
      const team = fleet.devices.slice(1);
      const gone = team[1]!;
      await fleet.time.runUntil(FLEET_EPOCH + 17 * TIME.HOUR);
      await meet(fleet, team);
      const shared = new Set((await Promise.all(team.filter((d) => d !== gone).map(async (d) => (await d.nearbyRows()).filter((e) => e.actorId === gone.actorId).map((e) => e.id)))).flat());
      await fleet.lose(gone);
      expect(shared.size).toBeGreaterThan(0);
      const r = fleet.report(await fleet.settle(), 0);
      expect(r.agreement).toMatchObject({ caughtUp: true, agree: true });
      const server = onServer(fleet);
      expect([...shared].filter((id) => !server.has(id))).toEqual([]);
      for (const d of fleet.devices) expect((await d.client.inspect()).nearby, d.id).toBe(0);
    });
  });

  describe('joining offline (docs/nearby-sync-plan.md 14.1, phase 6)', () => {
    const meet = async (fleet: Fleet, team: SimDevice[]) => {
      await fleet.nearby!.gather(team);
      for (let i = 0; i < 360 && !fleet.nearby!.allStopped(team); i++) await fleet.runFor(10_000);
      await fleet.nearby!.leave(team);
    };
    const onServer = (fleet: Fleet) => new Set(fleet.server.stream(fleet.orgId, fleet.streamId).map((e) => e.id));
    it.each([[true, false], [false, true]])('a newcomer let in with no server (kept %s, server cut %s) works, shares nearby, and at first contact holds the server\'s fold with nothing forged kept', async (kept, serverCut) => {
      // Why: a starting copy is a stand-in. Whatever a teammate's copy said, the newcomer's work must reach
      // teammates and the server under its own id, and the server's first download must leave no trace of the copy.
      const fleet = new Fleet({
        seed: 11, audio: { bytesPerSecond: 16_000 }, keepOnDisk: 'half', checkpointEvery: 20, serverCut, nearby: { delivery: true },
        crew: { passages: 16, translators: 2, reviewers: 1, link: () => offlineBetween(FLEET_EPOCH + TIME.DAY + 12 * TIME.HOUR, FLEET_EPOCH + 1000 * TIME.DAY, always(NETWORKS.phone, 'phone')) }
      });
      await fleet.start();
      await fleet.time.runUntil(FLEET_EPOCH + TIME.DAY + 12 * TIME.HOUR);
      fleet.devices[0]!.setLink(never(NETWORKS.wifi));
      const team = [...fleet.devices];
      await fleet.time.runUntil(FLEET_EPOCH + TIME.DAY + 17 * TIME.HOUR);
      const { device: newcomer, crypto, idSalt } = await fleet.addNewcomer('n0', never(NETWORKS.phone), { kept });
      const inviter = team.find((d) => d.keepsOnDisk === kept && d.persona.role !== 'reviewer')!;
      const forged = 'forged/p999';
      // What the inviter's phone holds as the newcomer is let in: its checkpoint, what it pulled since, its unsent work and what it carries.
      const before = await inviter.wholeState();
      const joined = await fleet.nearby!.letIn(inviter, newcomer, {
        crypto, idSalt, name: 'Nyibol', roleId: 'translator',
        forge: (copy) => { const s = copy.state as { units: Record<string, unknown> }; s.units[forged] = Object.values(s.units)[0]; return copy; }
      });
      expect(joined.newcomer.copy).toMatchObject({ whole: true });
      expect(await newcomer.client.holdsCopy()).toBe(true);
      const copied = await newcomer.wholeState();
      expect(forged in copied.units).toBe(true);
      // The review of 2026-11-24 (item 2, T1), before anyone reaches the server, which hides every gap: the newcomer leaves the
      // join holding all of that, not only the inviter's last checkpoint.
      expect(joined.newcomer.join?.exchange).toBe(true);
      for (const part of ['units', 'recordings', 'takes', 'notes'] as const) {
        expect(Object.keys(before[part]).filter((id) => !(id in copied[part])), part).toEqual([]);
      }
      for (const [unitId, u] of Object.entries(copied.units)) newcomer.persona.observe({ type: 'v1.UnitAdded', payload: { unitId, parentUnitId: u.parentUnitId, kind: u.kind, label: u.label, order: u.order } } as never);
      const everyone = [...team, newcomer];
      for (let day = 2; day < 4; day++) {
        await fleet.time.runUntil(FLEET_EPOCH + day * TIME.DAY + 17 * TIME.HOUR);
        await meet(fleet, everyone);
      }
      fleet.stopWork();
      await meet(fleet, everyone);
      const made = new Set((await newcomer.client.inspect()).pending.filter((l) => l.event.actorId === newcomer.actorId).map((l) => l.event.id));
      expect(made.size).toBeGreaterThan(0);
      for (const d of team) {
        const held = await d.eventIds();
        expect([...made].filter((id) => !held.has(id)), d.id).toEqual([]);
      }
      const r = fleet.report(await fleet.settle(), 0);
      expect(r.errors).toEqual([]);
      expect(r.agreement).toMatchObject({ caughtUp: true, agree: true, disagree: [] });
      const server = onServer(fleet);
      expect([...made].filter((id) => !server.has(id))).toEqual([]);
      expect(await newcomer.client.holdsCopy()).toBe(false);
      for (const d of fleet.devices) expect(forged in (await d.wholeState()).units, d.id).toBe(false);
    });

    // Decision 240 as amended (Carl, 2026-11-24): a pass expires at its window's end, and teammates refused a
    // newcomer at Hello from then on, however recently they were let in. They now count 90 days from the tap.
    it('a newcomer let in an hour before the inviter\'s pass expired still shares with every teammate in the days after, with no server', async () => {
      const fleet = new Fleet({
        seed: 12, audio: { bytesPerSecond: 16_000 }, nearby: { delivery: true },
        crew: { passages: 12, translators: 2, reviewers: 1, link: () => offlineBetween(FLEET_EPOCH + TIME.DAY + 12 * TIME.HOUR, FLEET_EPOCH + 1000 * TIME.DAY, always(NETWORKS.phone, 'phone')) }
      });
      await fleet.start();
      await fleet.time.runUntil(FLEET_EPOCH + TIME.DAY + 17 * TIME.HOUR);
      const team = [...fleet.devices];
      const { device: newcomer, crypto, idSalt } = await fleet.addNewcomer('n0', never(NETWORKS.phone), { kept: false });
      const inviter = team.find((d) => d.persona.role !== 'reviewer')!;
      const joined = await fleet.nearby!.letIn(inviter, newcomer, { crypto, idSalt, name: 'Nyibol', roleId: 'translator', passExpiresAt: fleet.time.now() + TIME.HOUR });
      expect(joined.newcomer.join?.granted).toBe(true);
      const copied = await newcomer.wholeState();
      for (const [unitId, u] of Object.entries(copied.units)) newcomer.persona.observe({ type: 'v1.UnitAdded', payload: { unitId, parentUnitId: u.parentUnitId, kind: u.kind, label: u.label, order: u.order } } as never);
      const everyone = [...team, newcomer];
      for (let day = 2; day < 4; day++) {
        await fleet.time.runUntil(FLEET_EPOCH + day * TIME.DAY + 17 * TIME.HOUR);
        await meet(fleet, everyone);
      }
      fleet.stopWork();
      await meet(fleet, everyone);
      // Before anyone reaches the server: the newcomer's work is on every teammate's phone.
      const made = new Set((await newcomer.client.inspect()).pending.filter((l) => l.event.actorId === newcomer.actorId).map((l) => l.event.id));
      expect(made.size).toBeGreaterThan(0);
      for (const d of team) {
        const held = await d.eventIds();
        expect([...made].filter((id) => !held.has(id)), d.id).toEqual([]);
      }
      expect(Object.keys(fleet.nearby!.stats.ended).filter((how) => how.startsWith('said:identity'))).toEqual([]);
    });
  });
});

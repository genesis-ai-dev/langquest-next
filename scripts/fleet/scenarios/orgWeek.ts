import { always, Fleet, NETWORKS, patchy, TIME, village, type Link } from '@langquest-next/sync/src/testing';
import type { Scenario } from './types';

/**
 * An organization's week as the app lives it, beyond `normalDay`: two languages, a few people
 * working in both (one open at a time, decision 37), apps that close a quarter of an hour after
 * their person last used them, people taking things back (a version archived, a review or note
 * withdrawn, a passage hidden and shown), a server that finds a few stored files gone, and half
 * the phones short of room. Read the app opens, the storage numbers, the files sent again, and
 * that every phone ends as the server's fold of each language and of the organization. Half the
 * phones keep the language on disk, as the app does (decisions.md 143), and checkpoint often.
 */
export const orgWeek: Scenario = {
  name: 'orgWeek',
  summary: 'Two languages, some people in both, apps closing, take-backs, lost files, full phones.',
  defaults: { seed: 1, days: 7, languages: 2, passages: 200, translators: 8, reviewers: 4, bilingual: 3, churn: 0.1, lostOnServer: 0.02, closeAfterMin: 15, diskMb: 12, capMb: 6, checkpointEvery: 100 },
  async run(k) {
    const started = performance.now();
    const link = (_role: string, i: number, r: { int(a: number, b: number): number }): Link =>
      i % 3 === 0 ? always(NETWORKS.phone, 'phone')
        : i % 3 === 1 ? village(NETWORKS.phone, 2, 3, r.int(8, 14))
          : patchy(NETWORKS.slow, 180, 40, r.int(0, 179));
    const fleet = new Fleet({
      seed: k.seed!,
      languages: k.languages!,
      audio: { bytesPerSecond: 16_000 },
      churn: k.churn!,
      lostOnServer: k.lostOnServer!,
      keepOnDisk: 'half',
      checkpointEvery: k.checkpointEvery!,
      appOpen: { mode: 'working', closeAfterMs: k.closeAfterMin! * TIME.MINUTE },
      // Every other phone (the coordinator's aside) is short of room.
      storage: (i) => (i > 0 && i % 2 === 0 ? { diskBytes: k.diskMb! * 1e6, minFreeBytes: 1e6, maxTotalBytes: k.capMb! * 1e6 } : null),
      crew: { passages: k.passages!, translators: k.translators!, reviewers: k.reviewers!, bilingual: k.bilingual!, link }
    });
    await fleet.start();
    await fleet.runFor(k.days! * TIME.DAY);
    const agreement = await fleet.settle();
    const report = fleet.report(agreement, performance.now() - started);
    const byLanguage = Object.fromEntries(fleet.languages.map((l) => [l, fleet.server.head(fleet.orgId, l)]));
    const types = new Map<string, number>();
    for (const l of fleet.languages) for (const e of fleet.server.stream(fleet.orgId, l)) {
      if (['v1.TakeArchived', 'v1.ReviewWithdrawn', 'v1.NoteWithdrawn', 'v1.UnitHidden', 'v1.BlobInvalidated'].includes(e.type)) types.set(e.type, (types.get(e.type) ?? 0) + 1);
    }
    return {
      report,
      findings: {
        eventsByLanguage: byLanguage,
        takenBack: Object.fromEntries(types),
        appOpens: report.phones.opens,
        openHoursPerPhonePerDay: report.phones.openHoursPerPhonePerDay,
        storage: report.audio && { evicted: report.audio.evicted, mbEvicted: report.audio.mbEvicted, redownloads: report.audio.redownloads },
        filesFoundGone: report.audio?.invalidated
      }
    };
  }
};

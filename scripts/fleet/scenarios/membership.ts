import { always, Fleet, FLEET_EPOCH, NETWORKS, offlineBetween, TIME, type SimDevice } from '@langquest-next/sync/src/testing';
import type { Scenario } from './types';

/**
 * A coordinator takes a translator off the team and makes a reviewer a viewer while both work
 * out of signal, then puts them back. When their phones reconnect the server refuses their work
 * (`not a member`, `may not emit`) and their reads; once they are back, each phone hears it from
 * the organization stream and sends its refused work again (`LanguageSession.membershipChanged`).
 * Read the refusals, how long after being put back each person's work was all on the server, and
 * that nothing was lost.
 */
export const membership: Scenario = {
  name: 'membership',
  summary: 'A translator removed and a reviewer made a viewer while offline, then put back.',
  defaults: { seed: 1, days: 3, passages: 120, translators: 4, reviewers: 3, offlineFromHour: 33, removedAtHour: 34, backOnlineHour: 39, restoredAtHour: 41 },
  async run(k) {
    const started = performance.now();
    const h = (hours: number) => FLEET_EPOCH + hours * TIME.HOUR;
    const phone = always(NETWORKS.phone, 'phone');
    const fleet = new Fleet({
      seed: k.seed!,
      crew: {
        passages: k.passages!, translators: k.translators!, reviewers: k.reviewers!,
        link: (_role, i) => (i === 0 ? offlineBetween(h(k.offlineFromHour!), h(k.backOnlineHour!), phone) : phone)
      }
    });
    await fleet.start();
    const removed = fleet.device('t0');
    const demoted = fleet.device('r0');
    const out = { removed: 0, demoted: 0 };
    fleet.at(k.removedAtHour! * TIME.HOUR, async () => {
      await fleet.setMember(removed, null);
      await fleet.setMember(demoted, 'viewer');
    });
    let restoredAt = 0;
    fleet.at(k.restoredAtHour! * TIME.HOUR, async () => {
      out.removed = refusedOf(removed);
      out.demoted = refusedOf(demoted);
      restoredAt = fleet.time.now();
      await fleet.setMember(removed, 'translator');
      await fleet.setMember(demoted, 'reviewer');
    });
    // When each one's last refused event reached the server after being put back.
    const allIn = new Map<string, number>();
    const watch = async () => {
      for (const d of [removed, demoted]) {
        if (allIn.has(d.id) || !restoredAt || !d.open) continue;
        if ((await d.client.inspect()).rejected.length === 0 && (await d.client.pendingCount()) === 0) allIn.set(d.id, fleet.time.now() - restoredAt);
      }
    };
    for (let t = fleet.time.now(); t < h(k.days! * 24); t += TIME.MINUTE) {
      await fleet.time.runUntil(t + TIME.MINUTE);
      await watch();
    }
    const agreement = await fleet.settle();
    const report = fleet.report(agreement, performance.now() - started);
    return {
      report,
      findings: {
        refusedWhileOut: { translator: out.removed, reviewer: out.demoted },
        notMemberReads: fleet.server.notMemberReads,
        allOnServerMinutesAfterRestore: Object.fromEntries([removed, demoted].map((d) => [d.id, allIn.has(d.id) ? Math.round(allIn.get(d.id)! / TIME.MINUTE) : null])),
        lost: report.events.appended - report.events.onServer
      }
    };
  }
};

/** Events the server refused this phone's person, by any reason, so far. */
function refusedOf(d: SimDevice): number {
  return Object.values(d.metrics.refused).reduce((a, b) => a + b, 0);
}

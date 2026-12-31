// 12. Sync and offline (docs/ui-test-suite/12-sync-and-offline.md), SYNC-037
// on the web: a translator leaves the tab behind another while a sync is out,
// the browser freezes the hidden tab, and the sync's `sync` diagnostics
// record (docs/diagnostics.md) must not count the frozen time as the sync's
// own. The web app syncs each language every minute or so, also with nothing
// new, so a person who keeps the tab open in the background makes many such
// syncs.
//
// How the browser is made to do it, in this suite's headless Chromium:
// - Hidden: headless Chromium keeps every tab visible (another page brought to
//   the front, or the window minimised, leaves `document.visibilityState`
//   'visible'), so the test says 'hidden' itself and fires `visibilitychange`,
//   which is what react-native-web's AppState listens to.
// - Frozen: `Page.setWebLifecycleState('frozen')` answers `{}` there and the
//   page's timers keep running, so the page's JavaScript is stopped with the
//   debugger instead (`Debugger.pause`): as in a frozen tab, no timer, promise
//   or network answer runs until it goes on, while the wall clock does.
// - The record: the app delivers its records at most every 10 minutes
//   (diagnostics.ts), the first one soon after the page opens. That first
//   delivery is held until the end, so the batches after it carry the records
//   written meanwhile; a note from another device, pulled after the frozen
//   sync, writes one record that is surely there and comes after it.
import type { CDPSession, Page, Route } from '@playwright/test';
import { expect, expectSyncIdle, openAs, syncNow, test, useWorld } from './support';
import { caughtUp, noteAs, quietReloads } from './sync-helpers';

const world = useWorld();

test.beforeEach(async ({ context }) => { await quietReloads(context); });

/** A diagnostics record as the app sends it (packages/sync/src/diagnostics.ts, DiagRecord). */
interface Delivered { kind: string; at: number; streamId?: string; n: Record<string, number>; t: Record<string, string> }

/** The tab goes behind another (true) or comes back (false), as the page sees it. */
async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    if (h) {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    } else {
      delete (document as { visibilityState?: unknown }).visibilityState;
      delete (document as { hidden?: unknown }).hidden;
    }
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}

/** Stop the page's JavaScript, as Chrome freezes a hidden tab. Answers the session to `thaw` it with. */
async function freeze(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Debugger.enable');
  const paused = new Promise<void>((resolve) => cdp.once('Debugger.paused', () => resolve()));
  await cdp.send('Debugger.pause');
  // It stops at the next statement the page runs; this one makes sure there is one. Its answer comes after the thaw.
  void cdp.send('Runtime.evaluate', { expression: 'void 0' }).catch(() => undefined);
  await paused;
  return cdp;
}

async function thaw(cdp: CDPSession): Promise<void> {
  await cdp.send('Debugger.resume');
  await cdp.send('Debugger.disable');
  await cdp.detach();
}

test('SYNC-037 A sync that spans a frozen hidden tab is not read as slow', async ({ page }) => {
  const w = world();
  const languageId = w.languages.A.languageId;
  // Every record the app delivers; the first delivery is held (above).
  const delivered: Delivered[] = [];
  const held: { delivery?: Route; pull?: Route } = {};
  await page.route('**/rest/v1/rpc/diag_ingest', async (route) => {
    delivered.push(...((route.request().postDataJSON() as { p_records?: Delivered[] } | null)?.p_records ?? []));
    if (!held.delivery) { held.delivery = route; return; }
    await route.continue();
  });
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await expect.poll(() => !!held.delivery, { timeout: 60_000, message: 'the app delivers its first diagnostics' }).toBe(true);

  // The language's next pull is held, and a sync is started that has nothing to move: the device is caught up.
  await page.route('**/rest/v1/rpc/pull_events', async (route) => {
    const body = route.request().postDataJSON() as { p_stream_id?: string } | null;
    if (!held.pull && body?.p_stream_id === languageId) { held.pull = route; return; }
    await route.continue();
  });
  const t0 = await page.evaluate(() => Date.now());
  void syncNow(page).catch(() => undefined);
  await expect.poll(() => !!held.pull, { message: 'the sync asks for the language' }).toBe(true);

  // The translator goes to another tab; the browser freezes this one, with the pull still out.
  await setHidden(page, true);
  const frozen = await freeze(page);
  await page.waitForTimeout(12_000); // sleep: the wall-clock time a frozen tab loses is the point; the page cannot run to say anything
  await held.pull!.continue();
  await thaw(frozen);
  await setHidden(page, false);
  await expectSyncIdle(page);

  // Another device writes a note, which this one pulls: a record written after the frozen sync's.
  await noteAs(w, 'COORD', 'P-SUBMITTED', 'SYNC-037 after the hidden tab');
  await syncNow(page);
  await held.delivery!.continue();
  const syncs = () => delivered.filter((r) => r.kind === 'sync' && r.streamId === languageId && r.at >= t0).sort((a, b) => a.at - b.at);
  await expect.poll(() => syncs().some((r) => (r.n['pulled'] ?? 0) >= 1), { timeout: 30_000, message: 'the record of the sync that pulled the note is delivered' }).toBe(true);

  const records = syncs();
  const after = records.findIndex((r) => (r.n['pulled'] ?? 0) >= 1);
  test.info().annotations.push({ type: 'sync records', description: JSON.stringify(records.map((r) => ({ ...r.n, outcome: r.t['outcome'] }))) });
  // Nobody waited while the tab was frozen: no record of these syncs says it took 10 s or more of its own.
  for (const r of records) {
    const n = r.n;
    expect.soft(n['ms'], `ms of a sync recorded ${r.at - t0} ms after the start: ${JSON.stringify(n)}`).toBeLessThan(10_000);
    expect.soft(n['applyMs'] ?? 0, `applyMs: ${JSON.stringify(n)}`).toBeLessThan(10_000);
    expect.soft(n['pullNetMs'] ?? 0, `pullNetMs: ${JSON.stringify(n)}`).toBeLessThan(10_000);
  }
  // The frozen sync moved nothing, so it is recorded only if its own time was 2 s or more; then it says the time away.
  for (const r of records.slice(0, after)) expect.soft(r.n['awayMs'] ?? 0, `awayMs: ${JSON.stringify(r.n)}`).toBeGreaterThanOrEqual(10_000);
});

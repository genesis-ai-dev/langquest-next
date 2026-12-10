// SETUP: Bibles from the Digital Bible Library with the organization's own key
// (docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md).
// The local Worker talks to a stand-in for DBL (e2e/fixtures/fakeDbl.ts,
// DBL_API_URL in scripts/web-dev-vars.ts), which this file starts. An admin
// gives a key DBL refuses, then one it takes, ticks two Bibles and joins a
// recording to one, the Worker builds them (its import tick, fired here) and
// copies the recording's chapters into the organization's files, and the
// admin publishes them into the organization's own library.
import type { Locator, Page } from '@playwright/test';
import type { Server } from 'node:http';
import { FAKE_DBL_PORT, startFakeDbl } from '../fixtures/fakeDbl';
import { localServer } from './fixture';
import { byId, expect, openAs, primary, test, text, useWorld } from './support';
import { closeSheet, expectOnScreen, orgHome, setup } from './setup-helpers';

const world = useWorld();
let dbl: Server | null = null;

test.beforeAll(async () => {
  // Another run's stand-in may hold the port already; it answers the same.
  dbl = await startFakeDbl(FAKE_DBL_PORT).catch(() => null);
});
test.afterAll(async () => { await new Promise((r) => (dbl ? dbl.close(r) : r(null))); });

/** A picture of the screen with `ring` circled, kept with the test's results. */
async function shot(page: Page, name: string, ring?: Locator): Promise<void> {
  await page.waitForTimeout(800); // sleep: a sheet slides in, and the picture waits for it to stop
  const box = ring ? await ring.boundingBox() : null;
  if (box) {
    await page.evaluate((b) => {
      const d = document.createElement('div');
      d.id = 'test-ring';
      Object.assign(d.style, { position: 'fixed', left: `${b.x - 6}px`, top: `${b.y - 6}px`, width: `${b.width + 12}px`, height: `${b.height + 12}px`,
        border: '4px solid #e0261b', borderRadius: '14px', zIndex: '99999', pointerEvents: 'none' });
      document.body.appendChild(d);
    }, box);
  }
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  await page.evaluate(() => document.getElementById('test-ring')?.remove());
}

/** Org home → Setup → Reference material, then the Digital Bible Library row. */
async function dblRow(page: Page): Promise<Locator> {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await setup(page);
  await text(page, 'Reference material').click();
  const row = byId(page, 'import-dbl');
  await row.scrollIntoViewIfNeeded();
  await expect(row).toBeVisible();
  return row;
}

/** The Worker's import tick, as its schedule fires it each minute. */
async function importTick(): Promise<void> {
  const res = await fetch(`${localServer().api}/__scheduled?cron=${encodeURIComponent('* * * * *')}`, { signal: AbortSignal.timeout(60_000) });
  await res.body?.cancel();
}

test('SETUP-084 An admin brings in Bibles from the Digital Bible Library with the organization\'s key', async ({ page }) => {
  test.setTimeout(240_000);
  const row = await dblRow(page);
  await expect(row).toContainText('Add your organization\'s DBL key');
  await shot(page, 'dbl-1-row', row);

  await row.click();
  await expectOnScreen(page, 'Digital Bible Library', 'API key', 'Secret key');
  await byId(page, 'dbl-token').fill('REFUSE-0000-0000');
  await byId(page, 'dbl-secret').fill('wrong-secret-0000');
  await primary(page).click();
  const refused = text(page, 'DBL did not accept this key. Check both keys and try again.');
  await expect(refused).toBeVisible();
  await shot(page, 'dbl-2-key-refused', refused);

  await byId(page, 'dbl-token').fill('LQTEST-KEY-AB12');
  await expect(refused).toBeHidden();
  await byId(page, 'dbl-secret').fill('sample-secret-0123');
  await shot(page, 'dbl-3-key-form', primary(page));
  await primary(page).click();
  await expectOnScreen(page, 'Key saved', 'Key ending AB12');
  const first = page.getByRole('checkbox', { name: 'Sample Swahili Bible', exact: true });
  await expect(first).toBeVisible({ timeout: 30_000 });
  await expectOnScreen(page, /Swahili · Sample Bible Society · Licensed to you/, /Open Amharic Bible/);
  await shot(page, 'dbl-4-list', first);

  // A recording in a language with no text Bible is listed alone.
  await byId(page, 'dbl-search').fill('maasai');
  const alone = page.getByRole('checkbox', { name: 'Sample Maasai Audio Bible', exact: true });
  await expect(alone).toBeVisible();
  await expectOnScreen(page, /Audio · Maasai · Sample Audio Society · Open to all/);
  await shot(page, 'dbl-4b-recording-alone', alone);

  await byId(page, 'dbl-search').fill('swahili');
  await first.click();
  // A ticked text Bible offers the recordings of its language.
  const audio = page.getByRole('checkbox', { name: 'Add audio: Sample Swahili Audio Bible', exact: true });
  await expect(audio).toBeVisible();
  await audio.click();
  await expect(audio).toBeChecked();
  await shot(page, 'dbl-5a-add-audio', audio);
  await page.getByRole('checkbox', { name: 'Sample Kiswahili New Version', exact: true }).click();
  await expect(primary(page)).toContainText('Import 2 Bibles');
  await shot(page, 'dbl-5-picked', primary(page));
  await primary(page).click();
  await expectOnScreen(page, /Waiting|Importing/);
  await shot(page, 'dbl-6-building');

  // The Worker builds a Bible a step; the sheet follows the run.
  await expect(async () => {
    await importTick();
    await closeSheet(page);
    await row.click();
    await expect(text(page, 'Sample Swahili Bible')).toBeVisible({ timeout: 5_000 });
    await expect(primary(page)).toContainText(/Publish/, { timeout: 5_000 });
  }).toPass({ timeout: 180_000, intervals: [2_000, 5_000] });
  await expectOnScreen(page, 'Sample Kiswahili New Version', /2 books/);
  await expect(text(page, 'Share with other organizations')).toBeHidden();
  await shot(page, 'dbl-7-ready', primary(page));

  await primary(page).click();
  await expectOnScreen(page, 'Published 2 items');
  await shot(page, 'dbl-8-published');
  await closeSheet(page);
  await expectOnScreen(page, 'Sample Swahili Bible');
  await shot(page, 'dbl-9-library', text(page, 'Sample Swahili Bible'));
});

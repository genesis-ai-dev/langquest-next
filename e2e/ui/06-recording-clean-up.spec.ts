// 06 · Recording: Clean up in a browser that lost its connection (LAN-333).
// A browser fetches Clean up's code, its runtime and its model the first
// time a tab cleans a part (decision 179). A translator records parts, the
// connection goes, and Clean up is opened: each part must say that Clean up
// needs a connection, not "Something went wrong", and the app must not report
// a fault. The suite's build has no Clean up model (NO_SPEECH_MODEL), so the
// cleaning itself is not run here.
// In its own file: it takes the page offline, and records in P-NEW, which
// 06-recording.spec.ts needs untouched.
import { installMicControl, openWorkspace, partCount, recordParts, useFileWorld } from './06-recording-helpers';
import { expect, openAs, test } from './support';

const world = useFileWorld('06-recording-clean-up');
const NEEDS_CONNECTION = 'Clean up needs a connection the first time. Try again when you have one.';

test.beforeEach(async ({ page }) => { await installMicControl(page); });

test('REC-065 Clean up with no connection says that it needs one', async ({ page }) => {
  const w = world();
  const said: string[] = [];
  page.on('console', (m) => { if (/clean up/.test(m.text())) said.push(m.text()); });
  await openAs(page, w, 'TRANS');
  await openWorkspace(page, w, 'P-NEW');
  await recordParts(page, 2);
  const parts = await partCount(page);

  // The connection goes before this tab ever fetched Clean up's code.
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'More for these parts' }).click();
  await page.getByRole('menuitem', { name: /^Clean up/ }).click();
  // As the translator's browser did: the chunk of Clean up's code cannot come, once for each part.
  await expect.poll(() => said.filter((l) => / clean up(: offline)?: AsyncRequireError/.test(l)).length).toBe(parts);
  await expect(page.getByText(NEEDS_CONNECTION, { exact: true })).toHaveCount(parts);
  await expect(page.getByText(/^Something went wrong/)).toHaveCount(0);
  expect(said.filter((l) => l.startsWith('[error')), 'no fault is reported').toEqual([]);
  expect(said.some((l) => l.startsWith('[expected] clean up: offline')), 'the failure is noted as expected').toBe(true);
});

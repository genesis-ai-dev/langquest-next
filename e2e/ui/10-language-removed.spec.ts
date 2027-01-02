// An admin removes a language and restores it
// (docs/decisions/2026-12-03-an-admin-removes-a-language.md): the bin on the
// language's page asks first; Manage lists it under Removed with Restore;
// a translator in it sees who removed it at the top of the app, and no
// Restore. In Arabic the cards say where to restore from the right (LAN-753).
// Set SHOTS to a folder to keep a screenshot of each step.
import type { Page } from '@playwright/test';
import path from 'node:path';
import { nestedControls } from './17-a11y-helpers';
import { catalog, say } from './account-helpers';
import { button, expect, openAs, tab, test, text, useWorld } from './support';

const world = useWorld({ keptByInvite: true });
const banner = (page: Page) => page.getByTestId('language-removed-banner').locator('visible=true').first();
const removedList = (page: Page) => page.getByTestId('language-removed-list').locator('visible=true').first();

async function shot(page: Page, name: string) {
  const dir = process.env['SHOTS'];
  if (!dir) return;
  await page.waitForTimeout(600); // sleep: a screenshot only, after the sheet's slide and the toast settle
  await page.screenshot({ path: path.join(dir, name) });
}

test('LANG-REMOVE-001 an admin removes a language, a translator sees who did, and the admin restores it', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = world();
  const alpha = w.languages.A.name;
  const admin = await browser.newPage();
  await openAs(admin, w, 'ADMIN');
  await expect(tab(admin, 'manage')).toBeVisible({ timeout: 90_000 });
  await tab(admin, 'manage').click();
  await text(admin, alpha).click();
  await expect(admin.getByTestId('language-remove').locator('visible=true').first()).toBeVisible({ timeout: 30_000 });
  await shot(admin, '1-language-page.png');

  // The bin asks first; then the language is removed, and the page says who did it.
  await admin.getByTestId('language-remove').locator('visible=true').first().click();
  await expect(text(admin, `Remove ${alpha}?`)).toBeVisible();
  await shot(admin, '2-ask.png');
  await button(admin, 'Remove language').click();
  await expect(banner(admin)).toContainText(`removed ${alpha}`, { timeout: 30_000 });
  await expect(admin.getByTestId('language-remove').locator('visible=true')).toHaveCount(0);
  await shot(admin, '3-banner-admin.png');

  // Manage: out of Languages, under Removed (1).
  await tab(admin, 'manage').click();
  await expect(removedList(admin)).toContainText('Removed (1)', { timeout: 30_000 });
  await shot(admin, '4-manage.png');

  // A translator in it still reaches the work, sees who removed it, and no Restore.
  const trans = await browser.newPage();
  await openAs(trans, w, 'TRANS');
  await expect(banner(trans)).toContainText(`removed ${alpha}`, { timeout: 90_000 });
  await expect(banner(trans).getByText('Restore')).toHaveCount(0);
  await shot(trans, '5-banner-translator.png');

  // The admin restores it from Manage's Removed.
  await removedList(admin).click();
  await expect(text(admin, alpha)).toBeVisible();
  await shot(admin, '6-removed-list.png');
  // Restore is a button of its own, beside the row, so a screen reader reaches it (LAN-495).
  await expect(button(admin, 'Restore')).toBeVisible();
  expect(await nestedControls(admin), 'a button inside a button on Removed').toEqual([]);
  await button(admin, 'Restore').click();
  await expect(text(admin, `${alpha} restored`)).toBeVisible({ timeout: 30_000 });
  await expect(admin.getByTestId('language-removed-list').locator('visible=true')).toHaveCount(0, { timeout: 30_000 });

  // The translator's banner goes once the restore arrives.
  await trans.reload();
  await expect(tab(trans, 'me')).toBeVisible({ timeout: 90_000 });
  await expect(trans.getByTestId('language-removed-banner').locator('visible=true')).toHaveCount(0, { timeout: 60_000 });
});

test('LANG-REMOVE-002 in Arabic the arrows on the remove cards point to the next step, on the left', async ({ page }) => {
  const ar = catalog('ar');
  await page.addInitScript(() => localStorage.setItem('ui-language:v1', 'ar'));
  await openAs(page, world(), 'ADMIN');
  await expect(tab(page, 'manage')).toBeVisible({ timeout: 90_000 });
  await tab(page, 'manage').click();
  const [removed, restore] = [say(ar, 'orgRemove.removed'), say(ar, 'orgRemove.restore')];

  // The organization's card, then the language's.
  await page.getByTestId('org-remove').locator('visible=true').first().click();
  await expect(text(page, `${say(ar, 'account.more.switchOrg')} ← ${removed} ← ${restore}`)).toBeVisible();
  await button(page, say(ar, 'common.cancel')).click();
  await text(page, world().languages.A.name).click();
  await page.getByTestId('language-remove').locator('visible=true').first().click();
  await expect(text(page, `${say(ar, 'account.tabs.manage')} ← ${removed} ← ${restore}`)).toBeVisible();
});

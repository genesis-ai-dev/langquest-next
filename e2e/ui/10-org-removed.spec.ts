// An admin removes an organization and restores it
// (docs/decisions/2026-12-03-an-admin-removes-an-organization.md): the bin on
// Manage asks first; everyone still in it sees who removed it at the top of
// the app; Switch Organization lists it under Removed with Restore. Set SHOTS
// to a folder to keep a screenshot of each step.
import type { Page } from '@playwright/test';
import path from 'node:path';
import { nestedControls } from './17-a11y-helpers';
import { button, expect, openAs, tab, test, text, useWorld } from './support';

const world = useWorld({ keptByInvite: true });
const banner = (page: Page) => page.getByTestId('org-removed-banner').locator('visible=true').first();

async function shot(page: Page, name: string) {
  const dir = process.env['SHOTS'];
  if (!dir) return;
  await page.waitForTimeout(600); // sleep: a screenshot only, after the sheet's slide and the toast settle
  await page.screenshot({ path: path.join(dir, name) });
}

test('ORG-REMOVE-001 an admin removes the organization, a member sees who did, and the admin restores it', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = world();
  const org = w.orgName;
  const admin = await browser.newPage();
  await openAs(admin, w, 'ADMIN');
  await expect(tab(admin, 'manage')).toBeVisible({ timeout: 90_000 });
  await tab(admin, 'manage').click();
  await expect(text(admin, org)).toBeVisible();
  await shot(admin, '1-manage.png');

  // The bin asks first; Keep it... closes without a change.
  await admin.getByTestId('org-remove').locator('visible=true').first().click();
  await expect(text(admin, `Remove ${org}?`)).toBeVisible();
  await shot(admin, '2-ask.png');
  await button(admin, 'Remove organization').click();
  await expect(banner(admin)).toContainText(`removed ${org}`, { timeout: 30_000 });
  await expect(admin.getByTestId('org-remove').locator('visible=true')).toHaveCount(0);
  await shot(admin, '3-banner-admin.png');

  // A translator still in it sees who removed it, and no Restore.
  const trans = await browser.newPage();
  await openAs(trans, w, 'TRANS');
  await expect(banner(trans)).toContainText(`removed ${org}`, { timeout: 90_000 });
  await expect(banner(trans).getByText('Restore')).toHaveCount(0);
  await shot(trans, '4-banner-member.png');

  // Switch Organization, from the banner: under Removed, with Restore for the admin.
  await banner(admin).getByText('Switch Organization').click();
  await expect(admin.getByTestId('org-removed-list').locator('visible=true').first()).toContainText('Removed (1)');
  await shot(admin, '5-switch.png');
  await admin.getByTestId('org-removed-list').locator('visible=true').first().click();
  await expect(text(admin, org)).toBeVisible();
  await shot(admin, '6-removed-list.png');
  // Restore is a button of its own, beside the row, so a screen reader reaches it (LAN-495).
  await expect(button(admin, 'Restore')).toBeVisible();
  expect(await nestedControls(admin), 'a button inside a button on Removed').toEqual([]);
  await button(admin, 'Restore').click();
  await expect(text(admin, `${org} restored`)).toBeVisible({ timeout: 30_000 });
  await expect(admin.getByTestId('org-removed-list').locator('visible=true')).toHaveCount(0);

  // The bin on the organization's own card on Switch Organization removes it the same way.
  await admin.getByTestId(`org-remove-${w.orgId}`).locator('visible=true').first().click();
  await expect(text(admin, `Remove ${org}?`)).toBeVisible();
  await shot(admin, '6b-card-ask.png');
  await button(admin, 'Remove organization').click();
  await expect(admin.getByTestId('org-removed-list').locator('visible=true').first()).toContainText('Removed (1)', { timeout: 30_000 });
  await admin.getByTestId('org-removed-list').locator('visible=true').first().click();
  await button(admin, 'Restore').click();
  await expect(admin.getByTestId('org-removed-list').locator('visible=true')).toHaveCount(0, { timeout: 30_000 });

  // Back in it, the banner goes once the restore arrives.
  await trans.reload();
  await expect(tab(trans, 'me')).toBeVisible({ timeout: 90_000 });
  await expect(trans.getByTestId('org-removed-banner').locator('visible=true')).toHaveCount(0, { timeout: 60_000 });
  await shot(trans, '7-restored-member.png');
});

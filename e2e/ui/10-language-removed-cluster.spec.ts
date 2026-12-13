// A removed language leaves its cluster's page
// (docs/decisions/2026-12-03-an-admin-removes-a-language.md): Manage and Map
// leave a removed language out, and so does the page of a cluster it is in.
// It stays in the cluster, so a restore lists it there again. Set SHOTS to a
// folder to keep a screenshot of each step.
import type { Page } from '@playwright/test';
import path from 'node:path';
import { button, byId, expect, field, openAs, tab, test, text, useWorld } from './support';

const world = useWorld({ keptByInvite: true });

async function shot(page: Page, name: string) {
  const dir = process.env['SHOTS'];
  if (!dir) return;
  await page.waitForTimeout(600); // sleep: a screenshot only, after the sheet's slide and the toast settle
  await page.screenshot({ path: path.join(dir, name) });
}

/** From Manage, a language's page, its cluster chip, and a cluster to put it in (a new one by name, or a ticked one). */
async function putInCluster(page: Page, language: string, cluster: string, isNew: boolean) {
  await tab(page, 'manage').click();
  await text(page, language).click();
  await byId(page, 'language-clusters').click();
  if (isNew) await field(page, 'Put it in a new cluster').fill(cluster);
  else await text(page, cluster).click();
  await button(page, 'Done').click();
  await expect(text(page, `${language}'s clusters saved.`)).toBeVisible({ timeout: 30_000 });
}

async function openCluster(page: Page, cluster: string) {
  await tab(page, 'manage').click();
  await page.getByLabel(`Open ${cluster}`).locator('visible=true').first().click();
  await expect(text(page, 'Its languages')).toBeVisible({ timeout: 30_000 });
}

test('LANG-REMOVE-002 a cluster\'s page leaves out a removed language, and a restore lists it again', async ({ browser }) => {
  test.setTimeout(240_000);
  const w = world();
  const alpha = w.languages.A.name;
  const bravo = w.languages.B.name;
  const cluster = 'Test cluster';
  const admin = await browser.newPage();
  await openAs(admin, w, 'ADMIN');
  await expect(tab(admin, 'manage')).toBeVisible({ timeout: 90_000 });

  // Both languages in one cluster: its page lists both.
  await putInCluster(admin, alpha, cluster, true);
  await putInCluster(admin, bravo, cluster, false);
  await openCluster(admin, cluster);
  await expect(text(admin, 'Cluster · 2 languages')).toBeVisible();
  await expect(text(admin, alpha)).toBeVisible();
  await shot(admin, '1-cluster-before-remove.png');

  // Alpha removed from its page.
  await tab(admin, 'manage').click();
  await text(admin, alpha).click();
  await admin.getByTestId('language-remove').locator('visible=true').first().click();
  await button(admin, 'Remove language').click();
  await expect(admin.getByTestId('language-removed-banner').locator('visible=true').first()).toContainText(`removed ${alpha}`, { timeout: 30_000 });

  // The cluster's page: only Bravo, and its count says 1.
  await openCluster(admin, cluster);
  await shot(admin, '2-cluster-after-remove.png');
  await expect(text(admin, 'Cluster · 1 language')).toBeVisible();
  await expect(text(admin, bravo)).toBeVisible();
  await expect(text(admin, alpha)).toHaveCount(0);

  // Restored from Manage's Removed: back on its cluster's page.
  await tab(admin, 'manage').click();
  await admin.getByTestId('language-removed-list').locator('visible=true').first().click();
  await button(admin, 'Restore').click();
  await expect(text(admin, `${alpha} restored`)).toBeVisible({ timeout: 30_000 });
  await openCluster(admin, cluster);
  await expect(text(admin, 'Cluster · 2 languages')).toBeVisible({ timeout: 30_000 });
  await expect(text(admin, alpha)).toBeVisible();
  await shot(admin, '3-cluster-after-restore.png');
});

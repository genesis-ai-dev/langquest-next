// BKUP-001 to BKUP-004 (docs/ui-test-suite/18-backup.md): Upload a backup, the web app's half of Backup
// (docs/backups.md, "Through the web app"). A teammate's phone is lost with work on it that never reached the server, and
// the backup they saved brings it in. The phone is one without a screen (offline-phone.ts), which writes a real backup; the
// Worker, its job container and the local stack's own key open it, as in production.
import type { Page } from '@playwright/test';
import { derivePassage } from '@langquest-next/core';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { grantFeatures, offlinePhone, type SavedBackup } from './offline-phone';
import { button, deviceFor, expect, openAs, openPassage, test, text, useWorld, type AccountKey } from './support';
import { languageAs, openSync, quietReloads, serverHasAudio, toTab } from './sync-helpers';

const world = useWorld();
test.beforeEach(async ({ context }) => { await quietReloads(context); });
// A phone signs its work only where nearby is on, and the web app takes backups only where backup is: ORG has both, ORG-2 neither.
test.beforeAll(async () => { await grantFeatures(world().orgId, 'nearby', 'backup'); });

const FOLD = /^Upload a backup\./;
/** The server's job starts in its container, which takes seconds here and longer on a loaded runner. */
const OPENED = { timeout: 120_000 };

/** Sync, with Upload a backup open; signed in as `who` first, unless the page is open already. */
async function openUpload(page: Page, who?: AccountKey): Promise<void> {
  if (who) await openAs(page, world(), who);
  await openSync(page);
  await button(page, FOLD).click();
  await expect(button(page, 'Choose backup files')).toBeVisible();
}

async function choose(page: Page, name: string, files: SavedBackup | string): Promise<void> {
  const chooser = page.waitForEvent('filechooser');
  await button(page, name).click();
  await (await chooser).setFiles(files);
}

test('BKUP-001 Upload a teammate\'s backup', async ({ page, browser }) => {
  const w = world();
  const phone = await offlinePhone(w, 'TRANS');
  const recordings = await phone.publish('P-NEW', [3, 3]);
  await phone.note('P-NEW', 'Saved with no internet');
  const holds = await phone.holds();
  expect(holds.recordings).toBe(2);
  const backup = await phone.backup();
  // The phone never sent it: this backup is the only copy.
  const before = derivePassage((await languageAs(w, 'COORD')).getState(), w.passages['P-NEW'].unitId);
  expect(before.latest).toBeUndefined();

  await openUpload(page, 'COORD');
  await expect(button(page, /^Upload a backup\. No backups uploaded yet\./)).toBeVisible();
  await choose(page, 'Choose backup files', backup);
  const result = text(page, `${holds.changes} changes delivered · 2 recordings stored`);
  await expect(result).toBeVisible(OPENED);

  // The work is there under the name of the person who did it, and its recordings are on the server.
  const coord = await languageAs(w, 'COORD');
  expect(derivePassage(coord.getState(), w.passages['P-NEW'].unitId).latest?.by).toBe(w.accounts.TRANS.id);
  expect(await serverHasAudio(w, 'COORD', recordings)).toBe(true);
  await toTab(page, 'map');
  await openPassage(page, w, 'P-NEW');
  await expect(text(page, /^Version 1 · (.+ · )?Published /)).toBeVisible();
  await button(page, 'Versions and history').click();
  await expect(text(page, 'Tom Translator', false).first()).toBeVisible();

  // Another teammate, with a copy of the same file, uploads it too: it brings nothing twice.
  const second = await deviceFor(browser, w, 'LADMIN');
  await openUpload(second.page);
  await choose(second.page, 'Choose backup files', { ...backup, name: 'copy.lqb' });
  await expect(text(second.page, `${holds.changes + holds.recordings} were already on the server`)).toBeVisible(OPENED);
  await second.context.close();
  expect(derivePassage((await languageAs(w, 'COORD')).getState(), w.passages['P-NEW'].unitId).versions).toHaveLength(1);
});

test('BKUP-002 A file that is no backup, and an organization with backups off', async ({ page, browser }) => {
  await openUpload(page, 'ADMIN');
  await choose(page, 'Choose backup files', { name: 'holiday.jpg', mimeType: 'image/jpeg', buffer: Buffer.alloc(200_000, 7) });
  await expect(text(page, 'That is not a LangQuest backup. Choose every file of the backup, or the folder it is kept in.')).toBeVisible();
  await expect(text(page, 'No backups uploaded yet.')).toBeVisible();
  // The way on is still there.
  await expect(button(page, 'Choose backup files')).toBeEnabled();

  const other = await deviceFor(browser, world(), 'OWNER2', { language: 'C' });
  // Read only once the server has said what this organization has on.
  const told = other.page.waitForResponse((r) => r.url().includes('/rpc/get_user_state') && r.ok());
  await other.page.reload();
  await told;
  await openSync(other.page);
  await expect(text(other.page, 'If the connection drops')).toBeVisible();
  await expect(text(other.page, 'Upload a backup')).toHaveCount(0);
  await other.context.close();
});

test('BKUP-003 An upload that stopped goes on where it stopped', async ({ page }) => {
  const w = world();
  const phone = await offlinePhone(w, 'TRANS');
  // Past 5 MiB, so it goes up in two parts.
  await phone.publish('P-Q1', [180]);
  const { changes } = await phone.holds();
  const backup = await phone.backup('langquest-backup-2026-12-23-1100.lqb');
  expect(backup.buffer.length).toBeGreaterThan(5 * 1024 * 1024);

  await openUpload(page, 'COORD');
  const sent: string[] = [];
  let down = true;
  await page.route('**/api/backups/*/parts/*', async (route) => {
    const part = route.request().url().split('/').pop()!;
    if (down && part === '2') return route.abort('internetdisconnected');
    sent.push(part);
    return route.continue();
  });
  await choose(page, 'Choose backup files', backup);
  await expect(text(page, 'The connection dropped. Choose the same files again to go on where it stopped.')).toBeVisible();
  await expect(text(page, 'Not all of it was uploaded. Choose the same files again.')).toBeVisible();

  down = false;
  await choose(page, 'Choose backup files', backup);
  await expect(text(page, `${changes} changes delivered · 1 recording stored`)).toBeVisible(OPENED);
  // The first part went up once.
  expect(sent).toEqual(['1', '2']);
});

test('BKUP-004 Upload the folder a phone keeps a backup in', async ({ page }) => {
  const w = world();
  const phone = await offlinePhone(w, 'TRANS');
  const recordings = await phone.publish('P-Q2', [3]);
  const { changes } = await phone.holds();
  const card = mkdtempSync(path.join(tmpdir(), 'lq-card-'));
  try {
    // The person chooses the card itself; the backup is in a folder of it.
    await phone.keptFolder(path.join(card, 'Backup'));
    // Someone who has uploaded nothing yet, so the one line shown is this one's.
    await openUpload(page, 'ADMIN');
    await choose(page, 'Choose a backup folder', card);
    await expect(text(page, `${changes} changes delivered · 1 recording stored`)).toBeVisible(OPENED);
  } finally {
    rmSync(card, { recursive: true, force: true });
  }
  expect(derivePassage((await languageAs(w, 'COORD')).getState(), w.passages['P-Q2'].unitId).latest?.by).toBe(w.accounts.TRANS.id);
  expect(await serverHasAudio(w, 'COORD', recordings)).toBe(true);
});

// 12. Sync and offline (docs/ui-test-suite/12-sync-and-offline.md), on the
// web: offline is the browser context's network switched off, a second
// device is a second browser context, and another person's writes go through
// the real server (`clientAs`). SYNC-018 to SYNC-020 (refused work) are in
// 12-sync-removed.spec.ts and 12-sync-refused.spec.ts, each on a world of its
// own. Phone-only tests are Maestro flows (apps/mobile/test/maestro/flows).
//
// Each test opens a fresh browser (a fresh install), so before going offline
// it waits until the device has caught up with the server (`caughtUp`), as a
// person's device would have before they set out.
import type { Page, Route } from '@playwright/test';
import { commands, unitAncestry } from '@langquest-next/core';
import { randomUUID } from 'node:crypto';
import { asPhone } from '../asPhone';
import { send } from './fixture';
import { projectionPass } from './pass-helpers';
import {
  button, byId, enterPassage, expect, expectNothingRefused, expectSent, expectSyncIdle, openAs, primary, screenText, syncNow, tab, test, text, useWorld
} from './support';
import {
  actAs, addNote, caughtUp, deviceAs, keptHere, languageAs, logHere, noteAs, openByLabel, openRecord, openSync, passageAs, quietReloads, recordAndPublish, serverHasAudio, setOffline, SYNC_CLEAR, syncChip, toTab
} from './sync-helpers';

const world = useWorld();

// The shared dev server's hot reloads must not reload the app under a test.
test.beforeEach(async ({ context }) => { await quietReloads(context); });


const LIVE = 'Live';
const POLLING = 'Connected';
const OFFLINE = 'Offline';
const updates = (page: Page) => page.getByRole('button', { name: /^Updates/ }).locator('visible=true').first();

test('SYNC-001 The Sync screen, online', async ({ page }) => {
  const w = world();
  // With Ready for offline, a phone's; the web's own screen is WEB-029.
  await asPhone(page);
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await openSync(page);
  await expectSyncIdle(page);
  await expect(text(page, LIVE).or(text(page, POLLING)).first()).toBeVisible();
  await expect(text(page, 'The server refused this account for this organization.')).toBeHidden();
  // Folded: Ready for offline's line, then what always works offline under its own link.
  await expect(text(page, 'Always on this device')).toHaveCount(0);
  await button(page, /^Ready for offline/).click();
  await button(page, 'What works offline').click();
  await expect(text(page, 'Always on this device')).toBeVisible();
  await expect(text(page, 'Needs a connection')).toBeVisible();
  // The fold's own line says how ready this device is; no card inside it says it again (docs/decisions/2026-12-23-each-status-is-true-and-said-once.md).
  await expect(text(page, 'Kept passages')).toHaveCount(0);
  // Two folds, each one line: Uploads, and Ready for offline, which says what is left and that it downloads until it is here.
  await expect(button(page, /^Uploads\. All uploaded/)).toBeVisible();
  await expect(button(page, /^Ready for offline\. /)).not.toHaveAccessibleName(/to download|Downloading/, { timeout: 60_000 });
  // Nothing refused, so no fold says so; and nothing is said twice (docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md).
  await expect(button(page, /^(Refused by the server|Downloads|Details)/)).toHaveCount(0);
  const here = await logHere(page, w);
  expect(here).toMatchObject({ waiting: 0, refused: 0 });
  expect(here.confirmed).toBeGreaterThan(0);
  // The running build is on Me now (ACCT-001), not in the details.
  await expect(text(page, /^(store build|update [0-9a-f]{7}|update unknown|no update)/)).toHaveCount(0);
  await expect(button(page, 'Sync now')).toBeEnabled();
});

test('SYNC-002 The Sync screen, offline', async ({ page, context }) => {
  const w = world();
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await setOffline(context, true);
  await openSync(page);
  const { confirmed } = await logHere(page, w);
  expect(confirmed).toBeGreaterThan(0);
  // Known issue (wake.ts, decision 90): nothing tries the server when the network goes, so until something does the banner still says Live.
  await expect.soft(text(page, OFFLINE), 'the banner says Offline before Sync now').toBeVisible({ timeout: 15_000 });
  await button(page, 'Sync now').click();
  await expect(button(page, 'Sync now')).toBeEnabled({ timeout: 30_000 });
  await expect(text(page, OFFLINE)).toBeVisible();
  await expect(page.getByTestId('toast').locator('visible=true')).toHaveCount(0);
  expect(await logHere(page, w)).toMatchObject({ confirmed, waiting: 0, refused: 0 });
});

test('SYNC-003 Waiting work is listed until it goes', async ({ page, context }) => {
  const w = world();
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await setOffline(context, true);
  await openRecord(page, w, 'P-SUBMITTED');
  for (const n of [1, 2, 3]) await addNote(page, w, 'P-SUBMITTED', `SYNC-003 note ${n}`, { open: false });
  await openSync(page);
  const { waiting, confirmed } = await logHere(page, w);
  expect(waiting).toBeGreaterThanOrEqual(3);
  // Three notes on one passage are one passage waiting (docs/decisions/2026-12-01-sync-counts-work-by-passage.md).
  const uploads = button(page, /^Uploads\. /);
  await expect(uploads).toHaveAccessibleName(/1 passage waiting to upload/);
  await uploads.click();
  // One row, the passage (design principle 11): no event's name, and nothing for each note.
  await expect(text(page, 'Waiting to upload')).toBeVisible();
  // The fold's line says for all of them that they are saved here; the row does not say it again.
  await expect(uploads).toHaveAccessibleName(/Saved on this device$/);
  const waitingRow = button(page, new RegExp(`^${w.passages['P-SUBMITTED'].label}`));
  await expect(waitingRow).toBeVisible();
  await expect(waitingRow).not.toContainText('Saved on this device');
  expect(await screenText(page)).not.toContain('NoteAdded');
  await setOffline(context, false);
  await expect(uploads).toHaveAccessibleName(/All uploaded/, { timeout: 30_000 });
  await expect(text(page, 'Waiting to upload')).toBeHidden();
  expect((await logHere(page, w)).waiting).toBe(0);
  // The position moves when the server's answer comes back, a moment after the upload.
  await syncNow(page);
  await expect.poll(async () => (await logHere(page, w)).confirmed, { timeout: 30_000 }).toBeGreaterThan(confirmed);
  await expectNothingRefused(page, w);
});

test('SYNC-005 Sync now', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await openSync(page);
  const before = (await logHere(page, w)).confirmed;
  expect(before).toBeGreaterThan(0);
  await noteAs(w, 'COORD', 'P-SUBMITTED', 'SYNC-005 from Cora');
  // Slow the server's answers a little, so "Syncing…" can be seen.
  await page.route('**/rest/v1/rpc/**', async (route) => {
    await new Promise((r) => setTimeout(r, 600));
    await route.continue().catch(() => undefined);
  });
  await button(page, 'Sync now').click();
  await expect(button(page, 'Syncing…')).toBeDisabled();
  await expect(button(page, 'Sync now')).toBeEnabled({ timeout: 30_000 });
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  await expect.poll(async () => (await logHere(page, w)).confirmed, { timeout: 15_000 }).toBeGreaterThan(before);
  await openRecord(page, w, 'P-SUBMITTED');
  await text(page, 'Versions and history').click();
  await button(page, /^History\. /).click();
  await expect(text(page, 'SYNC-005 from Cora', false)).toBeVisible();
});

test('SYNC-007 My Work\'s sync icon says the state and what waits', async ({ page, context }) => {
  const w = world();
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await expect(tab(page, 'work')).toBeVisible();
  await expect(syncChip(page)).toHaveAccessibleName(SYNC_CLEAR);
  await setOffline(context, true);
  // Known issue (wake.ts, decision 90): nothing tries the server when the network goes, so the app does not know yet.
  await expect.soft(syncChip(page), 'the chip says Offline within 10 seconds').toHaveAccessibleName(/^Offline/, { timeout: 15_000 });
  await addNote(page, w, 'P-SUBMITTED', 'SYNC-007 offline note');
  await toTab(page, 'work');
  const chip = syncChip(page);
  await expect(chip).toHaveAccessibleName('Offline, 1 passage waiting to upload');
  const box = await chip.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(48);
  await chip.click();
  await expect(page.getByRole('heading', { name: 'Sync', exact: true }).locator('visible=true')).toBeVisible();
  await setOffline(context, false);
  await expectSent(page, w);
  await toTab(page, 'work');
  await expect(syncChip(page)).toHaveAccessibleName(SYNC_CLEAR, { timeout: 30_000 });
});

test('SYNC-008 Changes from another device arrive by themselves', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await openSync(page);
  await expect(text(page, LIVE)).toBeVisible({ timeout: 30_000 });
  await openRecord(page, w, 'P-SUBMITTED');
  await text(page, 'Versions and history').click();
  await button(page, /^History\. /).click();
  await noteAs(w, 'COORD', 'P-SUBMITTED', 'SYNC-008 arrives by itself');
  // No Sync now: the live channel brings it.
  await expect(text(page, 'SYNC-008 arrives by itself', false)).toBeVisible({ timeout: 10_000 });
});

test('SYNC-009 A translator records and publishes offline @p0', async ({ page, context, browser }) => {
  const w = world();
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await setOffline(context, true);
  await recordAndPublish(page, w, 'P-NEW', 2);
  await expect(text(page, /^Version 1 · (.+ · )?Published /)).toBeVisible();
  await openSync(page);
  expect((await logHere(page, w)).waiting).toBeGreaterThan(0);
  // Offline nothing moves, so Uploads says what waits is saved here, never that it is uploading, nor a speed (decision 166).
  await expect(button(page, /^Uploads\. /)).toHaveAccessibleName(/1 passage waiting to upload · Saved on this device$/);
  // Step 3 (kill and reopen offline) is phone-only: a browser needs a connection to load the page (decision 58, WEB-027).
  await setOffline(context, false);
  await expectSent(page, w);
  await expect(button(page, /^Uploads\. All uploaded/)).toBeVisible({ timeout: 60_000 });
  await expectNothingRefused(page, w);
  // Device 2 (COORD): the same Version 1, by TRANS, and its audio on the server.
  const { view } = await passageAs(w, 'COORD', w.passages['P-NEW'].unitId);
  expect(view.latest?.by).toBe(w.accounts.TRANS.id);
  expect(await serverHasAudio(w, 'COORD', view.latest!.cardHashes)).toBe(true);
  const coord = await deviceAs(browser, w, 'COORD');
  await caughtUp(coord.page, w, 'COORD');
  await openRecord(coord.page, w, 'P-NEW');
  await text(coord.page, 'Versions and history').click();
  await expect(button(coord.page, 'Open Version 1')).toContainText('Tom Translator');
  await coord.context.close();
});

test('SYNC-010 A reviewer reviews offline @p0', async ({ page, context, browser }) => {
  const w = world();
  await asPhone(page);
  await openAs(page, w, 'REV');
  await caughtUp(page, w, 'REV');
  // P-SUBMITTED is kept because REV was asked to review it: its audio comes down before REV sets out.
  await openRecord(page, w, 'P-SUBMITTED');
  await keptHere(page);
  await setOffline(context, true);
  await button(page, /^Do the peer (check|review)$/).click();
  await button(page, 'Next: decide').click();
  await button(page, 'Looks good').click();
  await expect(page.getByTestId('toast').locator('visible=true')).toContainText(/^Looks good\. .+ gets it when this device is connected\./);
  await expect(button(page, /^\d+\. Peer check, looks good/)).toBeVisible();
  await setOffline(context, false);
  await expectSent(page, w);
  await expectNothingRefused(page, w);
  // Device 2 (TRANS): the update, unread, and the same state.
  const trans = await deviceAs(browser, w, 'TRANS');
  await caughtUp(trans.page, w, 'TRANS');
  await syncNow(trans.page);
  await updates(trans.page).click();
  // Unread, at the top: "Rita did the Peer Review you asked for", and "Peer Review: looks good" about P-SUBMITTED.
  await expect(text(trans.page, /^Rita( Reviewer)? did the Peer (Review|check) you asked for/i)).toBeVisible({ timeout: 30_000 });
  const inbox = await screenText(trans.page);
  expect(inbox).toMatch(new RegExp(`^Inbox UNREAD \\(\\d+\\) Rita( Reviewer)? did the Peer (Review|check) you asked for ${w.passages['P-SUBMITTED'].label}`, 'i'));
  expect(inbox).toMatch(new RegExp(`Peer (Review|check): looks good Rita Reviewer approved ${w.passages['P-SUBMITTED'].label}`, 'i'));
  await openRecord(trans.page, w, 'P-SUBMITTED');
  await expect(button(trans.page, /^\d+\. Peer check, looks good/)).toBeVisible();
  await trans.context.close();
});

test('SYNC-011 A coordinator asks someone offline', async ({ page, context, browser }) => {
  const w = world();
  const label = 'Luke 17:11–19';
  await openAs(page, w, 'COORD');
  await caughtUp(page, w, 'COORD');
  await setOffline(context, true);
  await openByLabel(page, label);
  await button(page, 'Something else?').click();
  await button(page, /^Someone else should do this/).click();
  await page.getByRole('radio', { name: /^Trevor Both/ }).locator('visible=true').first().click();
  await button(page, /^Ask /).click();
  await expect(text(page, /Trevor Both/, false)).toBeVisible();
  await setOffline(context, false);
  await expectSent(page, w);
  await expectNothingRefused(page, w);
  const trev = await deviceAs(browser, w, 'TREV');
  await caughtUp(trev.page, w, 'TREV');
  await expect(text(trev.page, label, false)).toBeVisible({ timeout: 30_000 });
  await updates(trev.page).click();
  // The Inbox names people by their first name.
  await expect(text(trev.page, /^Cora( Coordinator)? asked you to record/)).toBeVisible({ timeout: 30_000 });
  await trev.context.close();
});

test('SYNC-012 A translator answers feedback offline', async ({ page, context, browser }) => {
  const w = world();
  await asPhone(page);
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await openRecord(page, w, 'P-NEEDS');
  await keptHere(page);
  await setOffline(context, true);
  // REV's feedback and voice note are here offline (P-NEEDS is kept: TRANS worked on it).
  await button(page, 'Hear the feedback').click();
  await expect(text(page, /Verse 18 is too fast/, false)).toBeVisible();
  await expect(button(page, /feedback$/)).toBeVisible();
  await recordAndPublish(page, w, 'P-NEEDS', 2, { enter: () => button(page, 'Record a fix').click() });
  await expect(text(page, /^Version 2 · (.+ · )?Published /)).toBeVisible();
  await setOffline(context, false);
  await expectSent(page, w);
  await expectNothingRefused(page, w);
  const rev = await deviceAs(browser, w, 'REV');
  await caughtUp(rev.page, w, 'REV');
  await updates(rev.page).click();
  await expect(text(rev.page, new RegExp(`^Tom( Translator)? revised ${w.passages['P-NEEDS'].label}`))).toBeVisible({ timeout: 30_000 });
  await expect(text(rev.page, 'The new version answers your', false)).toBeVisible();
  await rev.context.close();
});

test('SYNC-014 Notes added offline on two devices end in the same order', async ({ page, context, browser }) => {
  const w = world();
  await openAs(page, w, 'REV');
  const trans = await deviceAs(browser, w, 'TRANS');
  await caughtUp(page, w, 'REV');
  await caughtUp(trans.page, w, 'TRANS');
  await setOffline(context, true);
  await setOffline(trans.context, true);
  await addNote(page, w, 'P-BT', 'SYNC-014 A');
  await addNote(trans.page, w, 'P-BT', 'SYNC-014 B');
  await addNote(page, w, 'P-BT', 'SYNC-014 C', { open: false });
  await setOffline(context, false);
  await setOffline(trans.context, false);
  await expectSent(page, w);
  await expectSent(trans.page, w);
  const order = async (p: Page) => {
    await syncNow(p);
    await openRecord(p, w, 'P-BT');
    await text(p, 'Versions and history').click();
    await button(p, /^History\. /).click();
    for (const x of ['A', 'B', 'C']) await expect(text(p, `SYNC-014 ${x}`, false)).toBeVisible({ timeout: 30_000 });
    const body = await screenText(p);
    return ['A', 'B', 'C'].map((x) => body.indexOf(`SYNC-014 ${x}`));
  };
  const rank = (xs: number[]) => xs.map((x) => xs.filter((y) => y < x).length);
  const a = rank(await order(page));
  const b = rank(await order(trans.page));
  expect(a).toEqual(b);
  // By the order they were made: A, B, C (oldest or newest first, the same on both).
  expect([[0, 1, 2], [2, 1, 0]]).toContainEqual(a);
  await trans.context.close();
});

test('SYNC-032 The web offers a reload for a new version', async ({ page }) => {
  let asked = 0;
  await page.route('**/version.json', async (route) => { asked++; await route.fulfill({ json: { build: 'ui-test-newer-build' } }); });
  await openAs(page, world(), 'TRANS');
  await expect(tab(page, 'work')).toBeVisible();
  // A Metro page has no build id (webBuild.ts) and never asks; the export (the default target) does.
  test.skip(process.env['UI_TARGET'] === 'dev', 'Metro\'s dev page has no build id (EXPO_PUBLIC_BUILD_ID): run on the export (the default UI_TARGET).');
  await expect.poll(() => asked, { message: 'the export asks version.json for its build' }).toBeGreaterThan(0);
  const banner = button(page, 'A new version of LangQuest is ready. Reload to use it.');
  await expect(banner).toBeVisible();
  // It never reloads by itself.
  await page.waitForTimeout(3000); // sleep: proves a negative (the page does not reload by itself); nothing on screen changes to wait for
  await expect(banner).toBeVisible();
  const reloaded = page.waitForEvent('load');
  await banner.click();
  await reloaded;
});

// Decision 166: offline, every line says only what this device knows.
test('SYNC-033 Offline, nothing claims a download, an upload or that nothing is new @p0', async ({ page, context }) => {
  const w = world();
  await asPhone(page);
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await setOffline(context, true);
  // Luke 1:1–4: nobody asked TRANS for it and TRANS never worked on it, so it is not kept.
  await openByLabel(page, 'Luke 1:1–4');
  const line = byId(page, 'passage-offline');
  await expect(line).toHaveAttribute('aria-label', 'Download needs a connection');
  await line.click({ force: true });
  await page.waitForTimeout(800); // sleep: nothing observable says a tap did nothing
  await expect(line).toHaveAttribute('aria-label', 'Download needs a connection');
  await expect(page.getByTestId('toast').locator('visible=true')).toHaveCount(0);
  // Recorded offline: the sync cloud says it waits, offline; never "Uploading". P-Q4: no other test here records on it.
  await recordAndPublish(page, w, 'P-Q4', 1);
  await expect(byId(page, 'toast')).toContainText('Your team gets it when this device is connected.');
  await expect(byId(page, 'sync-indicator')).toHaveAttribute('aria-label', /^Offline, [\d,]+ passages? waiting to upload$/);
  // No bar above the screen says it too: the cloud alone says what waits (docs/decisions/2026-12-03-the-sync-cloud-alone-says-what-waits-to-upload.md).
  await expect(page.getByTestId('upload-bar')).toHaveCount(0);
  // Sync: what is new on the server cannot be known offline. What this device
  // already knows it must fetch is said, with what would bring it; never that it downloads.
  await openSync(page);
  await expect(button(page, /^Ready for offline\. /)).toHaveAccessibleName(/^Ready for offline\. (No passages kept on this device yet|[\d,]+ passages? on this device|[\d,]+ of [\d,]+ passages? ready on this device( · [\d.,]+ [KMG]?B of audio to download)? · Connect to finish downloading)$/);
  await expect(page.getByLabel(/\/s$|Up to date|Uploading|Downloading for offline/).locator('visible=true')).toHaveCount(0);
  await expect(page.getByLabel(/^Uploads\. All uploaded/).locator('visible=true')).toHaveCount(0);
});

test('SYNC-034 Connected but the server does not answer: Offline, and back once it answers @p0', async ({ page, context }) => {
  const w = world();
  // A VPN with no internet behind it: the browser still says it is online,
  // and nothing it sends reaches the server. The live channel goes through
  // here so its answers can be held back too.
  let cut = false;
  await context.routeWebSocket(/\/realtime\/v1\/websocket/, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => { if (!cut) ws.send(m); });
  });
  await openAs(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await openSync(page);
  await expect(text(page, LIVE)).toBeVisible({ timeout: 30_000 });
  const held: Route[] = [];
  const server = `${w.supabaseUrl}/**`;
  cut = true;
  await context.route(server, (r) => { held.push(r); });
  // The app asks the server after 20 seconds of silence and waits 8 for an answer.
  await expect(text(page, OFFLINE)).toBeVisible({ timeout: 45_000 });
  await expect(text(page, LIVE)).toHaveCount(0);
  cut = false;
  await context.unroute(server);
  for (const r of held.splice(0)) await r.continue().catch(() => undefined);
  await expect(text(page, OFFLINE)).toHaveCount(0, { timeout: 45_000 });
});

// LAN-657: the screen decided whether the passage was here before the other language had opened, and never again. Two
// languages on one template have the same passage ids, so Bravo's passage in memory once stood for Alpha's.
test('SYNC-040 A passage of another language opened from the Inbox as the connection drops', async ({ page, context }) => {
  const w = world();
  const { unitId, label } = w.passages['P-SUBMITTED'];
  await actAs(w, 'TRANS', (s) => commands(s).ask({ commandId: randomUUID(), unitId, what: 'review', kindId: 'peer', profileId: w.accounts.COORD.id }), 'TRANS asks COORD for a check');
  // Bravo has the same passage, with nothing recorded.
  const alpha = (await languageAs(w, 'TRANS')).getState();
  const bravo = await languageAs(w, 'COORD', 'B');
  await bravo.appendMany([...unitAncestry(alpha, unitId)].reverse().map((u) => {
    const { parentUnitId, kind, label: name, order } = alpha.units[u]!;
    return { id: randomUUID(), type: 'v1.UnitAdded', payload: { unitId: u, parentUnitId, kind, label: name, order } };
  }) as never);
  await send(bravo as never, 'Bravo: the same passage');
  // The pass writes the Inbox row and the server's snapshot, so Alpha comes as its passages' lines first and each one's rows after (decisions.md 147).
  await projectionPass();
  // The rows never come: the connection is slow, then gone.
  const held: Route[] = [];
  await context.route('**/rpc/get_snapshot_rows', (r) => { held.push(r); });
  // Bravo is the open language, with the passage in memory; this device has never opened Alpha.
  await openAs(page, w, 'COORD', { language: 'B' });
  expect(await enterPassage(page, w, unitId, 'B')).toBe(true);
  await expect(page.getByRole('heading', { name: label }).locator('visible=true').first()).toBeVisible();
  await expect(primary(page)).toBeVisible();
  await toTab(page, 'work');
  await button(page, /^Updates/).click();
  await button(page, new RegExp(`${label}.*Alpha`)).click();
  await expect.poll(() => held.length, { timeout: 60_000, message: 'Alpha asks for its passages' }).toBeGreaterThan(0);
  await setOffline(context, true);
  await expect(text(page, 'Not on this device yet')).toBeVisible();
  // Nothing here offers to record a passage that has a version.
  await expect(text(page, 'Versions and history')).toHaveCount(0);
  await expect(primary(page)).toHaveCount(0);
  // Back online the rows come, and the same screen is the passage's record.
  await context.unroute('**/rpc/get_snapshot_rows');
  await setOffline(context, false);
  for (const r of held.splice(0)) await r.continue().catch(() => undefined);
  await syncNow(page);
  await expect(text(page, 'Versions and history')).toBeVisible({ timeout: 60_000 });
  await expect(text(page, 'Not on this device yet')).toHaveCount(0);
});

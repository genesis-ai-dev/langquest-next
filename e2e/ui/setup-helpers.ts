// Helpers for the language setup tests (docs/ui-test-suite/09-language-setup.md):
// getting to Org home, a language's page, its More card, and the setup
// screens behind them, by the words a person taps.
import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { browserStateFor, clientAs, localServer, send, signIn } from './fixture';
import { back, button, byId, deviceEvents, expect, primary, savingNow, screenText, tab, text, waitForApp, type AccountKey, type UiWorld } from './support';

const visible = (l: Locator) => l.locator('visible=true');

/** Org home, from the Manage tab (ADMIN, COORD). */
export async function orgHome(page: Page, world: UiWorld): Promise<void> {
  await tab(page, 'manage').click();
  await expect(text(page, world.orgName)).toBeVisible();
}

/**
 * A language's page, from Org home's Languages: open once its Back shows. The row's name is on Org home too, so it
 * alone never said the page opened. A tap made while the app still routes after opening can open nothing (the row
 * took focus and Org home stayed, SETUP-022 on CI 2026-11-01; a Map tap undone the same way, SETUP-040): tapped until it holds.
 */
export async function languagePage(page: Page, world: UiWorld, name: string): Promise<void> {
  await orgHome(page, world);
  await expect(async () => {
    if (!(await back(page).isVisible())) await rowNamed(page, name).click({ timeout: 5_000 });
    await expect(back(page)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expect(text(page, name)).toBeVisible();
}

/** A row (a Row, a card or a link) whose first line is exactly `label`. */
export function rowNamed(page: Page, label: string | RegExp): Locator {
  return text(page, label);
}

/** Open a closed disclosure ("More", "Setup") if it is closed. */
export async function openDisclosure(page: Page, title: string): Promise<void> {
  await text(page, title).click();
  // It says "Hide" once open; a second tap would close it.
  await expect(visible(page.getByText('Hide', { exact: true })).first()).toBeVisible();
}

/** A ready language's Content template page: the one it uses, its other options, All content templates (decision 138). */
export async function contentTemplate(page: Page): Promise<void> {
  await text(page, 'Content template').click();
  await expect(text(page, 'Content template')).toBeVisible();
}

/** A language's books, each to divide: Content template › Each book's passages (decision 138). */
export async function eachBook(page: Page): Promise<void> {
  await contentTemplate(page);
  await text(page, 'Each book\'s passages').click();
}

/** A ready language's Reference material page: its Bibles, guides and notes, each with a switch (decision 138). */
export async function referenceMaterial(page: Page): Promise<void> {
  await text(page, 'Reference material').click();
  await expect(text(page, 'Add more')).toBeVisible();
}

/** Add a language with the + beside the Resource languages pills. */
export async function addResourceLanguage(page: Page, name: string): Promise<void> {
  await byId(page, 'add-resource-language').click();
  await byId(page, 'sheet').getByRole('button', { name: new RegExp(`^${name}\\b`) }).click();
  await expect(byId(page, 'sheet')).toHaveCount(0);
  await expect(button(page, `Remove ${name}`)).toBeVisible();
}

/** Open one kind on Reference material (Bibles, Study guides, Key words, Notes): each starts closed (decision 146, amended 2026-12-22). */
export async function openKind(page: Page, kind: 'source' | 'guide' | 'words' | 'note'): Promise<void> {
  const row = byId(page, `material-${kind}`);
  await row.click();
  await expect(row).toContainText('Hide');
}

/**
 * A guide set's row on Reference material ("FIA study guides"), to tap: its switch, which a tap waits for. Until every
 * guide others share has come the row cannot be tapped (helpItemsModel.ts, `waits`), and a tap on its words then does
 * nothing (STUDY-090 and SETUP-026, run of 2026-12-11).
 */
export const guideSetRow = (page: Page, name: string): Locator => visible(page.getByRole('switch', { name, exact: true })).first();

/** The organization's reference material, as a language sees it: Reference material › All reference material (decision 138). */
export async function referenceLibrary(page: Page): Promise<void> {
  await referenceMaterial(page);
  // Like reviewFlows: the page redraws as the language arrives and a tap can be lost; SETUP-064 stayed on
  // Reference material in CI on three nights. Tap until the row has gone (the library has no such row).
  const all = text(page, 'All reference material');
  await expect(async () => {
    if (!(await all.isVisible())) return;
    await all.click({ timeout: 5_000 });
    await expect(all).toBeHidden({ timeout: 4_000 });
  }).toPass({ timeout: 30_000 });
}

/** A ready language's Review flow page: its checks, the ready-made flows, All review flows (decision 138). */
export async function reviewFlow(page: Page): Promise<void> {
  await text(page, 'Review flow').click();
  await expect(text(page, 'Review flow')).toBeVisible();
}

/** The organization's review flows, with the open language's: Review flow › All review flows (decision 138). */
export async function reviewFlows(page: Page): Promise<void> {
  await reviewFlow(page);
  // Review flow redraws as the language arrives, and a tap during a redraw can be lost: it stayed on Review flow
  // once in CI (SETUP-044, 2026-10-22). Tap until the list's title shows; a tap that opened it is not repeated.
  const title = page.getByRole('heading', { name: 'Review flows', exact: true }).locator('visible=true').first();
  await expect(async () => {
    if (await title.isVisible()) return;
    await text(page, 'All review flows').click({ timeout: 5_000 });
    await expect(title).toBeVisible({ timeout: 4_000 });
  }).toPass({ timeout: 30_000 });
}

/** A language's own checks, to change: Review flow › Edit (decision 138). */
export async function languageChecks(page: Page): Promise<void> {
  await reviewFlow(page);
  await text(page, 'Edit').click();
  await expect(text(page, 'Add a check')).toBeVisible();
}

/** Setup on Org home, open. */
export async function setup(page: Page): Promise<void> {
  if (await visible(page.getByText('Hide', { exact: true })).count()) return;
  await openDisclosure(page, 'Setup');
}

/** The header's back arrow (or ✕), then wait for `then` to show. */
export async function goBack(page: Page, then?: string | RegExp): Promise<void> {
  await back(page).click();
  if (then) await expect(text(page, then)).toBeVisible();
}

/** A switch by its spoken name. */
export function switchNamed(page: Page, name: string | RegExp): Locator {
  // A Row with a switch is two switches on the web: the row, and the checkbox that carries its state.
  return visible(page.locator('input[role="switch"]').and(page.getByRole('switch', { name }))).first();
}

/** Wait until this device has sent everything it wrote to the organization's stream (G10.3). */
export async function expectOrgSent(page: Page, world: UiWorld, timeoutMs = 30_000): Promise<void> {
  await expect.poll(async () => (await savingNow(page)) || (await deviceEvents(page, world.orgId, '_org')).filter((r) => r.status === 'pending').length,
    { timeout: timeoutMs, message: 'organization events waiting to upload' }).toBe(0);
}

/** Organization-stream events this device wrote that the server refused. */
export async function orgRefused(page: Page, world: UiWorld): Promise<{ type: string; rejectReason: string | null }[]> {
  return (await deviceEvents(page, world.orgId, '_org')).filter((r) => r.status === 'rejected');
}

/** The open sheet's text, for reading what a sheet says. */
export async function expectOnScreen(page: Page, ...lines: (string | RegExp)[]): Promise<void> {
  for (const l of lines) {
    if (typeof l === 'string') await expect(text(page, l, false)).toBeVisible();
    else await expect.poll(async () => screenText(page)).toMatch(l);
  }
}

/** Expect none of these on screen. */
export async function expectNotOnScreen(page: Page, ...lines: string[]): Promise<void> {
  const all = await screenText(page);
  for (const l of lines) expect(all, `"${l}" should not show`).not.toContain(l);
}

/** The kit's main action. */
export const main = primary;
export const toast = (page: Page) => byId(page, 'toast');

/**
 * Whether Explore lists a language, read as someone signed out reads it
 * (accountData.ts `publicLanguages`, the `public_languages` view). Explore
 * itself shows at most 100 by name, and every test world lists an "Alpha".
 */
export async function publiclyListed(world: UiWorld, key: 'A' | 'B' | 'C'): Promise<boolean> {
  const s = localServer();
  const l = world.languages[key];
  const res = await fetch(`${s.url}/rest/v1/public_languages?select=language_id&org_id=eq.${l.orgId}&language_id=eq.${l.languageId}`,
    { headers: { apikey: s.anon, Authorization: `Bearer ${s.anon}` } });
  if (!res.ok) throw new Error(`public_languages: ${res.status}`);
  return ((await res.json()) as unknown[]).length > 0;
}

/** Whether the organization has the language listed (`language_visibility`, as the app reads it), asked as `who`. */
export async function listingOf(world: UiWorld, key: 'A' | 'B' | 'C', who: 'ADMIN' | 'LADMIN' = 'ADMIN'): Promise<boolean> {
  const { sb } = await signIn(world, who);
  const l = world.languages[key];
  const { data, error } = await sb.from('language_visibility').select('listed').eq('org_id', l.orgId).eq('language_id', l.languageId).maybeSingle();
  if (error) throw new Error(`language_visibility: ${error.message}`);
  return (data as { listed?: boolean } | null)?.listed ?? false;
}

/** A language added to ORG with nothing chosen (as Bravo is), through the real server as ADMIN. Returns its id. */
export async function addBareLanguage(world: UiWorld, name: string, code: string): Promise<string> {
  const org = await clientAs(world, 'ADMIN', 'org');
  const languageId = `L-${code}-${randomUUID().replace(/-/g, '').slice(0, 6)}`;
  await (org as unknown as { appendMany(x: unknown[]): Promise<unknown> }).appendMany([
    { id: randomUUID(), type: 'v1.LanguageAdded', payload: { languageId, name, code, sourceCode: 'eng' } }
  ]);
  await send(org as never, `${name}: LanguageAdded`);
  return languageId;
}

/** Open the app as `who` with the language `languageId` of ORG open (browserStateFor, for a language the world did not make). */
export async function openAsIn(page: Page, world: UiWorld, who: AccountKey, languageId: string, path = '/'): Promise<void> {
  const state = browserStateFor(world, who, 'A');
  state[`language:${world.accounts[who].id}:${world.orgId}`] = languageId;
  await page.addInitScript((entries) => {
    for (const [k, v] of Object.entries(entries)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }, state);
  await page.goto(path);
  await waitForApp(page);
}

/**
 * Close the open sheet with its ✕ (a sheet that has just opened may not take
 * Escape yet), and wait until that ✕ has gone: until then the sheet's
 * backdrop takes every tap meant for the screen below. A tap made while the
 * sheet still slid in can land beside the ✕ and close nothing (SETUP-031's
 * Options sheet stayed open, nightly run 46563152421; LAN-355), so a tap that
 * closed nothing is made again.
 */
export async function closeSheet(page: Page): Promise<void> {
  const close = page.getByRole('button', { name: 'Close', exact: true }).locator('visible=true').last();
  const shown = await close.elementHandle();
  await close.click();
  if (!shown) return;
  const gone = async () => !(await shown.isVisible().catch(() => false));
  let tapped = true;
  await expect(async () => {
    if (!tapped && !(await gone())) await shown.click({ timeout: 5_000 });
    tapped = false;
    await expect.poll(gone, { timeout: 5_000 }).toBe(true);
  }).toPass({ timeout: 30_000 });
}

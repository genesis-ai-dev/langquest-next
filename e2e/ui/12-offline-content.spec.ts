// What reference material downloads for offline, and who chooses it
// (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md,
// docs/offline-content-plan.md): a book's download list (MAP-037), the
// person's own choice on Sync and offline (SYNC-036), the passages kept and
// their sizes there (SYNC-038), and the admins'
// switches for each type (SETUP-089). Their specs are in 04-map.md,
// 12-sync-and-offline.md and 09-language-setup.md.
//
// One world for the file, apart from the others: SETUP-089 turns a type off
// for the whole organization, which every list here reads. The local library
// has no Bible and its FIA guides miss Luke, so the world is the study
// tests' (study-helpers.ts: the organization's own guides for Luke 15 and
// John 3, and its own small Bible, "Test Library Bible", with Luke 15's
// text), with that Bible recommended in Alpha. A Bible the language
// recommends is a row of its own in a book's list, Bible text.
import type { Browser, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import type { AccountKey } from './fixture';
import { back, button, byId, expect, expectToast, openPassage, tab, test, text } from './support';
import { headerTitle } from './nav-helpers';
import { act, device, langAs, useRunWorld } from './reviewing-helpers';
import { languagePage, referenceLibrary, setup } from './setup-helpers';
import { offerStudyWorld } from './study-helpers';
import { lastComposed } from './06-recording-helpers';
import { openSync, recordAndPublish, serverHasAudio, toTab } from './sync-helpers';

const world = useRunWorld('12-offline-content', async (w) => {
  await offerStudyWorld(w);
  const admin = await langAs(w, 'ADMIN');
  await act(admin, () => [{ id: randomUUID(), type: 'v1.ReferenceSet', payload: { itemId: 'ui-test.bible', state: 'recommended' } } as never],
    'ADMIN recommends the Test Library Bible in Alpha');
});

const ALL_FOUR = 'Bible text, Bible audio, Study guides and Notes and dictionaries';
const DOWNLOAD_ALL = /^Download( · .+)?$/;

const closeSheet = (page: Page) => page.getByRole('button', { name: 'Close' }).locator('visible=true').first().click({ position: { x: 10, y: 10 } });

/** A switch in a download list (ContentRows): react-native-web keeps its state on the checkbox inside. */
const listSwitch = (page: Page, id: string) => byId(page, id).locator('input');
/** The person's choice on Sync and offline: its words, under Ready for offline. */
const takeAlong = (page: Page) => text(page, /^Passages you work on download for offline with/);

async function on(browser: Browser, who: AccountKey) {
  // What a passage takes along for offline is a phone's to choose (docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md).
  return device(browser, world(), who, { asPhone: true });
}

/** Luke, on Alpha's map, once its download button knows how much there is. */
async function luke(page: Page): Promise<void> {
  await toTab(page, 'map');
  await expect.poll(() => headerTitle(page)).toMatch(/^(Progress|Alpha)$/);
  if (await headerTitle(page) === 'Progress') await button(page, /^Alpha: /).click();
  await button(page, /^Luke\./).click();
  await expect.poll(() => headerTitle(page)).toBe('Luke');
  await expect(byId(page, 'book-offline-download')).toHaveAttribute('aria-label', DOWNLOAD_ALL, { timeout: 60_000 });
}

/** The book's "Download", until its sheet is up: the button redraws as it counts, and a tap then can be lost. */
async function downloadSheet(page: Page): Promise<void> {
  const title = text(page, 'Download Luke for offline?');
  await expect(async () => {
    if (!(await title.isVisible())) await byId(page, 'book-offline-download').click({ timeout: 5_000 });
    await expect(title).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
}

/**
 * Back until the Manage tab shows, then to Org home. Not sync-helpers' `toTab`: a language's reference library and the
 * page under it are both headed "Reference material", and it takes a Back that keeps the heading for a lost tap.
 */
async function manage(page: Page): Promise<void> {
  await expect(async () => {
    if (!(await tab(page, 'manage').isVisible())) await back(page).click({ timeout: 3_000 });
    await expect(tab(page, 'manage')).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await tab(page, 'manage').click();
}

/** The organization's reference material, from the Manage tab: Org home, Setup, Reference material. */
async function orgReference(page: Page): Promise<void> {
  await manage(page);
  await expect(text(page, world().orgName)).toBeVisible();
  await setup(page);
  await text(page, 'Reference material').click();
  await expect(byId(page, 'content-types')).toBeVisible();
}

/** Sync and offline, with Ready for offline open. */
async function readyForOffline(page: Page): Promise<void> {
  await openSync(page);
  // Its button redraws while it counts what is here, and a tap then can be lost.
  const title = text(page, 'What your passages take along');
  await expect(async () => {
    if (!(await title.isVisible())) await byId(page, 'sync-ready').click({ timeout: 5_000 });
    await expect(title).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
}

test('MAP-037 A book\'s download list: a type turned off stays behind, and a kept book changes its list', async ({ browser }) => {
  // A device of its own: what is kept is the device's, and VIEW keeps nothing by default.
  const { context, page } = await on(browser, 'VIEW');
  await luke(page);
  await downloadSheet(page);
  // Under the recordings, what the passages take along: the Bible Alpha recommends, by its type and name.
  await expect(text(page, 'Reference material to include')).toBeVisible();
  const bible = byId(page, 'keep-list-bible-text');
  await expect(bible).toContainText('Bible text');
  await expect(bible).toContainText('Test Library Bible');
  // A row's size is the size it knows, never "or more" (Carl, 2026-12-14).
  await expect(bible).not.toContainText('or more');
  await expect(listSwitch(page, 'keep-list-bible-text-switch')).toBeChecked();
  await byId(page, 'keep-list-bible-text-switch').click();
  await expect(listSwitch(page, 'keep-list-bible-text-switch')).not.toBeChecked();
  // The sheet's own Download, the last one on the screen.
  await page.getByRole('button', { name: DOWNLOAD_ALL }).locator('visible=true').last().click();
  await expect(text(page, 'Download Luke for offline?')).toBeHidden();
  // Once nothing is left to come, a kept book can change what it takes along (offline.tsx: a phone shows it then).
  await expect(byId(page, 'book-offline-change')).toBeVisible({ timeout: 180_000 });
  await byId(page, 'book-offline-change').click();
  await expect(text(page, 'What Luke includes')).toBeVisible();
  await expect(text(page, 'What you turn on downloads now. What you turn off is no longer kept, so this device can clear it.')).toBeVisible();
  // The book kept the list it was downloaded with. (The Bible's text may be here anyway: a book's document is its text
  // and names its recordings, so it comes when a passage takes either, and Bible audio was on; offlineModel.ts.)
  await expect(listSwitch(page, 'keep-change-list-bible-text-switch')).not.toBeChecked();
  // Turned on and saved: the list says the Bible is here.
  await byId(page, 'keep-change-list-bible-text-switch').click();
  await expect(listSwitch(page, 'keep-change-list-bible-text-switch')).toBeChecked();
  await button(page, 'Save').click();
  await expectToast(page, 'Saved. This device is updating what it keeps.');
  await expect(async () => {
    if (!(await text(page, 'What Luke includes').isVisible())) await byId(page, 'book-offline-change').click({ timeout: 5_000 });
    await expect(byId(page, 'keep-change-list-bible-text')).toContainText('On this device', { timeout: 5_000 });
  }).toPass({ timeout: 90_000 });
  await expect(listSwitch(page, 'keep-change-list-bible-text-switch')).toBeChecked();
  await context.close();
});

test('SYNC-036 What your passages take along: the person\'s choice, for offline, and the next download starts from it', async ({ browser }) => {
  const { context, page } = await on(browser, 'VIEW');
  await readyForOffline(page);
  // Every type the admins offer; Videos is off in a language until it is turned on (SETUP-089).
  await expect(takeAlong(page)).toHaveText(`Passages you work on download for offline with: ${ALL_FOUR}.`);
  await button(page, 'Change what comes').click();
  // The sheet says it is for offline, and that online all of it still opens (Carl, 2026-12-14).
  await expect(text(page, /Online, all of it still opens\.$/)).toBeVisible();
  await expect(text(page, 'A book you already downloaded keeps its own list. Change it on the book.')).toBeVisible();
  for (const type of ['bible-text', 'bible-audio', 'guides', 'helps']) {
    await expect(listSwitch(page, `content-mine-list-${type}-switch`), type).toBeChecked();
  }
  await expect(byId(page, 'content-mine-list-videos')).toHaveCount(0);
  // No sizes: the choice is for no passages in particular.
  await expect(byId(page, 'content-mine-list')).not.toContainText(/\d (KB|MB|GB)|Size not known yet/);
  for (const type of ['bible-text', 'helps']) {
    await byId(page, `content-mine-list-${type}-switch`).click();
    await expect(listSwitch(page, `content-mine-list-${type}-switch`), type).not.toBeChecked();
  }
  await closeSheet(page);
  await expect(takeAlong(page)).toHaveText('Passages you work on download for offline with: Bible audio and Study guides.');
  // Kept on the device: it is there after a reload.
  await page.reload();
  await readyForOffline(page);
  await expect(takeAlong(page)).toHaveText('Passages you work on download for offline with: Bible audio and Study guides.');
  // The next book's list starts from it: Bible text starts off.
  await luke(page);
  await downloadSheet(page);
  await expect(byId(page, 'keep-list-bible-text')).toBeVisible();
  await expect(listSwitch(page, 'keep-list-bible-text-switch')).not.toBeChecked();
  await button(page, 'Cancel').click();
  await context.close();
});

test('SYNC-038 Which passages this device keeps, with their sizes: open one, stop keeping it, keep it again', async ({ browser }) => {
  // VIEW keeps nothing by default, so the list is what this test keeps.
  const { context, page } = await on(browser, 'VIEW');
  const { label, unitId } = world().passages['P-SUBMITTED'];
  const row = byId(page, `kept-${unitId}`);
  const disc = byId(page, `kept-button-${unitId}`);
  await readyForOffline(page);
  await expect(text(page, /^Passages kept on this device/)).toHaveCount(0);
  await toTab(page, 'map');
  await openPassage(page, world(), 'P-SUBMITTED');
  await byId(page, 'passage-offline').click();
  await expect(byId(page, 'passage-offline')).toHaveAttribute('aria-label', 'On this device', { timeout: 90_000 });
  await readyForOffline(page);
  // The passage by name, with the size of what is here, and the size of the whole list over it.
  await expect(row).toContainText(label);
  await expect(row).toContainText(/\d (KB|MB) on this device$/, { timeout: 30_000 });
  await expect(text(page, /^Passages kept on this device · [\d.,]+ (KB|MB)$/)).toBeVisible();
  await expect(disc).toHaveAttribute('aria-label', 'On this device');
  // Let go, it stays where it was, so a tap made by mistake is taken back with the same button.
  await disc.click();
  await expect(row).toContainText('No longer kept. Its audio may be removed to make room.');
  await expect(disc).toHaveAttribute('aria-label', 'Download for offline');
  await disc.click();
  await expect(row).toContainText(/ on this device$/, { timeout: 30_000 });
  // The row opens its passage.
  await row.click();
  await expect(page.getByRole('heading', { name: label }).locator('visible=true').first()).toBeVisible();
  await context.close();
});

test('SYNC-039 The space used by organization, language, book and passage: remove some, and never work not uploaded', async ({ browser }) => {
  test.slow();
  const w = world();
  const { context, page } = await on(browser, 'TRANS');
  // Nothing recorded on this device reaches the server for now.
  let blocked = true;
  await context.route('**/api/blobs/**', (route) => (blocked && route.request().method() !== 'GET' ? route.abort() : route.fallback()));
  await recordAndPublish(page, w, 'P-NEW');
  // TRANS's own passages came down by themselves; two of them, by name.
  const done = w.passages['P-DONE'];
  const mine = w.passages['P-NEW'];
  const lang = `space-lang:${w.orgId}/${w.languages.A.languageId}`;
  const line = (rest: string) => byId(page, `${lang}${rest}`);
  const bin = (key: string) => byId(page, `space-remove-${key}`);
  const luke = '/book:luk';
  await readyForOffline(page);
  await expect(text(page, /^Space used on this device · [\d.,]+ (KB|MB)$/)).toBeVisible({ timeout: 60_000 });
  // The organization is open, its languages under it; each opens in place.
  await expect(line('')).toContainText('Alpha');
  await expect(line('')).toContainText("1 passage has work that isn't uploaded yet");
  await line('').click();
  await expect(line(luke)).toContainText('Luke');
  await line(luke).click();
  await expect(line(`${luke}/${mine.unitId}`)).toContainText(mine.label);
  // Its files may still be coming down: the list reads them as the fold opens.
  await expect(async () => {
    await byId(page, 'sync-ready').click();
    await byId(page, 'sync-ready').click();
    await line('').click({ timeout: 10_000 });
    await line(luke).click({ timeout: 10_000 });
    await expect(line(`${luke}/${done.unitId}`)).toContainText(/\d (KB|MB)$/, { timeout: 5_000 });
  }).toPass({ timeout: 120_000 });

  // One passage: what goes is said first, and Cancel removes nothing.
  const ask = text(page, `Remove ${done.label} from this device?`);
  const passageBin = bin(`${lang.slice('space-'.length)}${luke}/${done.unitId}`);
  await passageBin.click();
  await expect(ask).toBeVisible();
  await expect(text(page, /^[\d.,]+ (KB|MB) goes: the recordings and reference material of 1 passage\.$/)).toBeVisible();
  await expect(text(page, 'The server keeps everything. To play it without a connection again, download it again.')).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(line(`${luke}/${done.unitId}`)).toBeVisible();
  await passageBin.click();
  await button(page, /^Remove [\d.,]+ (KB|MB)$/).click();
  await expectToast(page, /removed from this device\.$/);
  await expect(line(`${luke}/${done.unitId}`)).toHaveCount(0);
  await expect(byId(page, `kept-${done.unitId}`)).toHaveCount(0);

  // The passage whose recordings only this device has: nothing of it goes.
  await bin(`${lang.slice('space-'.length)}${luke}/${mine.unitId}`).click();
  await expect(text(page, 'Nothing can be removed now.')).toBeVisible();
  await expect(button(page, /^Remove [\d.,]+ (KB|MB)$/)).toHaveCount(0);
  await button(page, 'Cancel').click();

  // The whole organization: everything but that passage, which the sheet names.
  await bin(`org:${w.orgId}`).click();
  await expect(text(page, `1 passage stays on this device, because it has work that isn't uploaded yet: ${mine.label}.`)).toBeVisible();
  await button(page, /^Remove [\d.,]+ (KB|MB)$/).click();
  await expectToast(page, /removed from this device\.$/);
  await expect(page.locator(`[data-testid^="${lang}${luke}/"]`)).toHaveCount(1);
  await expect(line(`${luke}/${mine.unitId}`)).toBeVisible();

  // What was removed does not come back by itself, after a reload either; the recording goes up once it can.
  await page.reload();
  await readyForOffline(page);
  await expect(byId(page, `kept-${mine.unitId}`)).toBeVisible({ timeout: 60_000 });
  await expect(byId(page, `kept-${done.unitId}`)).toHaveCount(0);
  blocked = false;
  await button(page, 'Sync now').click();
  await expect.poll(async () => serverHasAudio(w, 'TRANS', await lastComposed(page, w, 'P-NEW')), { timeout: 60_000 }).toBe(true);

  // A device almost out of room says so on the cloud and on the fold, and marks no line here: LangQuest holds little.
  await page.addInitScript(() => {
    Object.assign(globalThis, { __langquestFreeBytes: 620 * 1024 * 1024, __langquestDiskBytes: 64 * 1024 ** 3 });
  });
  await page.reload();
  await expect(byId(page, 'sync-low')).toBeVisible({ timeout: 60_000 });
  await readyForOffline(page);
  await expect(byId(page, 'sync-ready')).toContainText('620 MB free on this device');
  await expect(text(page, /^LangQuest's offline content uses only [\d.,]+ (KB|MB) here\./)).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('[data-testid^="space-largest-"]')).toHaveCount(0);
  // The whole storage as a bar, each part named with its size.
  await expect(byId(page, 'storage-bar')).toContainText(/LangQuest [\d.,]+ (KB|MB).*Other 63\.\d GB.*Free 620 MB/);
  await context.close();
});

test('SETUP-089 What phones may download for offline: the organization limits, a language narrows, and people follow', async ({ browser }) => {
  const w = world();
  const viewer = await on(browser, 'VIEW');
  await readyForOffline(viewer.page);
  await expect(takeAlong(viewer.page)).toHaveText(`Passages you work on download for offline with: ${ALL_FOUR}.`);

  // The organization's reference material: every type, under Offline, and words that say it is for offline.
  const { context: adminContext, page: admin } = await on(browser, 'ADMIN');
  await orgReference(admin);
  const row = byId(admin, 'content-types');
  await expect(row).toContainText('What phones may download for offline');
  await expect(row).toContainText('Bible text, Bible audio, Study guides, Notes and dictionaries and Videos');
  await row.click();
  await expect(text(admin, 'People choose from these types when they download for offline. Online, every type still opens. A type turned off here is off in every language.')).toBeVisible();
  for (const type of ['bible-text', 'bible-audio', 'guides', 'helps', 'videos']) {
    await expect(byId(admin, `content-type-${type}`), type).toHaveAttribute('aria-checked', 'true');
  }
  // Turned off for the whole organization.
  await byId(admin, 'content-type-helps').click();
  await expectToast(admin, 'Notes and dictionaries: no new offline downloads');
  await expect(byId(admin, 'content-type-helps')).toHaveAttribute('aria-checked', 'false');

  // In Alpha it is off and says who turned it off; Videos is off there until the language turns it on.
  await closeSheet(admin);
  await manage(admin);
  await languagePage(admin, w, 'Alpha');
  await referenceLibrary(admin);
  await expect(byId(admin, 'content-types')).toContainText('Bible text, Bible audio and Study guides');
  await byId(admin, 'content-types').click();
  await expect(text(admin, 'People choose from these types when they download for offline. Online, every type still opens. Turning a type off stops new downloads; what a phone has stays.')).toBeVisible();
  await expect(byId(admin, 'content-type-helps')).toHaveAttribute('aria-checked', 'false');
  await expect(byId(admin, 'content-type-helps')).toContainText(`Turned off by ${w.orgName}`);
  // A language cannot turn on what the organization turned off.
  await expect(byId(admin, 'content-type-helps')).toHaveAttribute('aria-disabled', 'true');
  await expect(byId(admin, 'content-type-videos')).toHaveAttribute('aria-checked', 'false');
  await expect(byId(admin, 'content-type-videos')).not.toContainText('Turned off by');

  // The viewer's phone follows: Notes and dictionaries is no longer theirs to take along.
  await expect(takeAlong(viewer.page)).toHaveText('Passages you work on download for offline with: Bible text, Bible audio and Study guides.', { timeout: 60_000 });

  // The language turns Videos on, and off again.
  await byId(admin, 'content-type-videos').click();
  await expectToast(admin, 'Videos: phones may download it for offline');
  await expect(byId(admin, 'content-type-videos')).toHaveAttribute('aria-checked', 'true');
  await byId(admin, 'content-type-videos').click();
  await expect(byId(admin, 'content-type-videos')).toHaveAttribute('aria-checked', 'false');
  await closeSheet(admin);

  // Back on for the organization, and the viewer's list has it again.
  await orgReference(admin);
  await byId(admin, 'content-types').click();
  await byId(admin, 'content-type-helps').click();
  await expectToast(admin, 'Notes and dictionaries: phones may download it for offline');
  await expect(takeAlong(viewer.page)).toHaveText(`Passages you work on download for offline with: ${ALL_FOUR}.`, { timeout: 60_000 });
  await adminContext.close();
  await viewer.context.close();
});

// docs/ui-test-suite/11-account-and-settings.md (ACCT) on the web: Me (every
// setting, since More settings was folded in), Edit Account, Switch Organization, the app's language, help
// mode, signing out of a browser, and deleting an account. Phone-only tests
// are Maestro flows (apps/mobile/test/maestro/flows/ACCT-*.yaml); ACCT-021
// changes KEPT for good, so it has its own world
// (11-account-kept-password.spec.ts).
//
// Tests that change a name or sign out use their own session or put the
// name back, so the tests after them see the fixture as it was built.
import type { Browser, Locator, Page } from '@playwright/test';
import { asPhone } from '../asPhone';
import { UI_LANGUAGES } from '@langquest-next/core';
import {
  addNoteUI, addNoteWhileSaving, catalog, deleteNew, languageLoaded, openHistory, openPassageByBook, quietDevice, quietDevServer, toTabs, expectAccountSent, freshSession, newAccount, noteAs, openOnce, saveName, say, stateFor, type NewAccount
} from './account-helpers';
import {
  back, button, byId, deviceEvents, expect, expectSent, expectToast, field, openAs, openPassage, openSignedOut, primary, screenText, tab, tabsShown, test, text,
  useWorld, waitForApp, type AccountKey
} from './support';
import { FIXTURE_VIDEO, type UiWorld } from './fixture';
import { psql } from './pass-helpers';
import { expectOrgSent, orgHome, setup } from './setup-helpers';

const world = useWorld();
test.beforeEach(async ({ context }) => { await quietDevServer(context); });

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A row (a button) whose words start with `label`. */
const row = (page: Page, label: string) => button(page, new RegExp(`^${esc(label)}`));
/** The screen's title. */
const heading = (page: Page, name: string | RegExp) => page.getByRole('heading', { name, exact: typeof name === 'string' }).locator('visible=true').first();
/** Me's Language row, not Languages I know under it. */
const LANGUAGE_ROW = /^Language(?!s)/;
/** A sheet's ✕ (the last Close on screen: the sheet is drawn over the screen). */
const closeSheet = (page: Page) => button(page, 'Close');

/** Me, top to bottom, on the web (no notifications) for an account with its own email (decision 71, amended 2026-12-01). */
const ME_ROWS = ['How LangQuest works', 'Listen to a short tour', 'Sync', 'Language', 'English', 'Languages I know', 'English',
  'Switch Organization', 'Send diagnostics', 'A phone of mine was lost or taken', 'Sign out'];
/** The running build, last on Me: a browser has the update line alone. */
const BUILD = /^(update [0-9a-f]{7}|update unknown|no update)/;

/** Each of `words` appears in `whole`, in this order. */
function expectInOrder(whole: string, words: string[]) {
  let at = -1;
  for (const w of words) {
    const next = whole.indexOf(w, at + 1);
    expect(next, `"${w}" after position ${at} in: ${whole}`).toBeGreaterThan(at);
    at = next;
  }
}

/** G10.1: no crash screen and nothing refused. */
async function expectNoCrash(page: Page) {
  const all = await screenText(page);
  expect(all).not.toContain('This screen could not open');
  expect(all).not.toContain("That can't be opened from here.");
  expect(all).not.toContain("You don't have permission to open that.");
}

async function goPassage(page: Page, w: UiWorld, key: Parameters<typeof openPassage>[2]) {
  await toTabs(page);
  await openPassage(page, w, key);
}

async function openMe(page: Page) {
  await toTabs(page);
  await tab(page, 'me').click();
  await expect(heading(page, 'Me')).toBeVisible();
}

/** Me's account card opens Edit Account. */
async function openAccount(page: Page) {
  await openMe(page);
  await byId(page, 'me-account').click();
  await expect(heading(page, 'Edit Account')).toBeVisible();
}

async function openBell(page: Page) {
  await toTabs(page);
  await tab(page, 'work').click();
  await button(page, /^Updates/).click();
  await expect(heading(page, 'Inbox')).toBeVisible();
}

async function offline(page: Page, on: boolean) {
  await page.context().setOffline(on);
}

/** The app as `key` in a browser of its own, signed in with a session nobody else holds. */
async function ownBrowser(browser: Browser, w: UiWorld, key: AccountKey, member = true) {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, permissions: ['microphone'] });
  await quietDevServer(context);
  const page = await context.newPage();
  await openOnce(page, stateFor(w, key, { session: await freshSession(w, key), member }));
  return { context, page };
}

// ---- Me ------------------------------------------------------------------------------------------

for (const who of ['TRANS', 'VIEW', 'ADMIN'] as const) {
  test(`ACCT-001 ${who} Me shows its rows, Sign out and the running build`, async ({ browser }) => {
    const { context, page } = await quietDevice(browser, world(), who);
    await openMe(page);
    await expect(row(page, world().accounts[who].name)).toBeVisible();
    await expect(byId(page, 'header-back')).toHaveCount(0);
    const all = await screenText(page);
    expectInOrder(all, [world().accounts[who].name, ...ME_ROWS]);
    // A browser offers nothing to keep, so its Sync row says that all is uploaded, not how ready it is for offline (ACCT-011).
    expect(all).toMatch(/Sync (Checking this device…|All uploaded)/);
    // Deleting the account is on Edit Account, not on Me.
    expect(all).not.toContain('Delete account');
    await expect(button(page, 'Sign out')).toBeVisible();
    // The running build is last, under Sign out (moved from the Sync screen's details).
    await expect(byId(page, 'running-build')).toHaveText(BUILD);
    expect(all.slice(all.lastIndexOf('Sign out'))).toMatch(/^Sign out (update [0-9a-f]{7}|update unknown|no update)/);
    // "Me" is lit: its label is the brand colour, the other tabs' are not.
    const colour = (id: 'me' | 'map') => tab(page, id).locator('div[dir="auto"]').last().evaluate((e) => getComputedStyle(e).color);
    expect(await colour('me')).not.toBe(await colour('map'));
    expect(all).not.toMatch(/Members|Roles/);
    await context.close();
  });
}

test('ACCT-003 Each row on Me opens its screen, and Back returns', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await openMe(page);
  const backToMe = async () => {
    await expect(heading(page, 'Me')).toBeVisible();
    await expect(tab(page, 'me')).toBeVisible();
  };
  const opens = async (label: string, title: string | RegExp) => {
    await row(page, label).click();
    await expect(heading(page, title)).toBeVisible();
    await expectNoCrash(page);
    await back(page).click();
    await backToMe();
  };
  await opens(world().accounts.TRANS.name, 'Edit Account');
  // Titled by the row that opened it (UI audit, finding 120).
  await opens('Sync', 'Sync');
  await row(page, 'How LangQuest works').click();
  await expect(heading(page, 'What is LangQuest?')).toBeVisible();
  await expect(text(page, /^1 of \d+$/)).toBeVisible();
  await back(page).click();
  await backToMe();
  await button(page, LANGUAGE_ROW).click();
  await expect(text(page, 'Choose the language LangQuest speaks to you in.')).toBeVisible();
  await expect(heading(page, 'Me')).toBeVisible();
  await closeSheet(page).click();
  await expect(text(page, 'Choose the language LangQuest speaks to you in.')).toHaveCount(0);
  await opens('Switch Organization', 'Switch Organization');
  await button(page, 'Sign out').click();
  await expect(text(page, 'Sign out?')).toBeVisible();
  await button(page, 'Cancel').click();
  await backToMe();
});

test('ACCT-004 Waiting work shows on Me\'s "Sync and offline" row', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await languageLoaded(page);
  await offline(page, true);
  await addNoteUI(page, world(), 'P-SUBMITTED', 'ACCT-004 waiting note', { offline: true });
  await openMe(page);
  const sync = row(page, 'Sync');
  // The line says it, and no badge beside it says it again.
  await expect(sync).toContainText(/1 passage waiting to upload$/);
  await offline(page, false);
  await expect(sync).not.toContainText('waiting to upload', { timeout: 45_000 });
  await expectSent(page, world());
});

// ---- Me's account card and settings --------------------------------------------------------------

for (const who of ['TRANS', 'VIEW', 'LADMIN'] as const) {
  test(`ACCT-005 ${who} The account card names the account, its role and the organization`, async ({ browser }) => {
    const roles = { TRANS: 'Translator', VIEW: 'Viewer', LADMIN: 'Language Lead' } as const;
    const { context, page } = await quietDevice(browser, world(), who);
    await openMe(page);
    const a = world().accounts[who];
    const card = byId(page, 'me-account');
    await expect(card).toContainText(a.name);
    await expect(card).toContainText(a.email);
    await expect(card).toContainText(`${roles[who]} · ${world().orgName}`);
    const all = await screenText(page);
    expectInOrder(all.toLowerCase(), [a.name.toLowerCase(), 'switch organization', 'this device', 'send diagnostics', 'sign out']);
    // The web has no push (WEB-021); these accounts have email; nobody is blocked yet.
    expect(all).not.toContain('Notifications');
    expect(all).not.toContain('Set a password');
    expect(all).not.toContain('Blocked people');
    await expect(tab(page, 'me')).toBeVisible();
    await context.close();
  });
}

test('ACCT-006 A looked-after account sees how to get back in', async ({ page }) => {
  const kept = world().accounts.KEPT;
  // Signed in on this device with COORD's help (signInHelp.ts records it when a code is used).
  await page.addInitScript(([id, name]) => {
    if (localStorage.getItem(`signed-in-with-help:${id}`) === null) localStorage.setItem(`signed-in-with-help:${id}`, JSON.stringify({ helper: name, at: Date.now() }));
  }, [kept.id, world().accounts.COORD.name] as const);
  await openAs(page, world(), 'KEPT');
  await openMe(page);
  await expect(text(page, 'No email yet')).toBeVisible();
  expect(await screenText(page)).not.toContain(kept.email);
  await expect(text(page, `Translator · ${world().orgName}`)).toBeVisible();
  await expect(text(page, `New device? ${world().accounts.ADMIN.name} or an admin can help you sign in.`)).toBeVisible();
  await expect(text(page, new RegExp(`^Signed in on this device with ${esc(world().accounts.COORD.name)}'s help · `))).toBeVisible();
  // A password and an email are added on Edit Account, from Me's account card; Me has no row for them (LAN-304).
  expect(await screenText(page)).not.toContain('Set a password');
});

test('ACCT-010 Switch Organization is on Me for everyone, and says which organization is active', async ({ browser }) => {
  // On Me for everyone, under Language (decision 71, amended 2026-10-14 and 2026-12-01).
  // ADMIN is in two organizations: it names the active one.
  const a = await quietDevice(browser, world(), 'ADMIN');
  await openMe(a.page);
  await expect(row(a.page, 'Switch Organization')).toContainText(`${world().orgName} (active)`);
  await expect(row(a.page, 'Switch Organization')).toHaveCount(1);
  expectInOrder(await screenText(a.page), [world().accounts.ADMIN.name, 'Sync', 'Language', 'Switch Organization', 'Send diagnostics']);
  await a.context.close();
  // TRANS is in one: it offers to start a new one.
  const t = await quietDevice(browser, world(), 'TRANS');
  await openMe(t.page);
  await expect(row(t.page, 'Switch Organization')).toContainText(`${world().orgName} · or start a new one`);
  await t.context.close();
});

test('ACCT-011 The Sync and offline row on Me says what needs noticing, else how ready the device is', async ({ page }) => {
  // How ready it is for offline is a phone's to say.
  await asPhone(page);
  await openAs(page, world(), 'TRANS');
  // The language must be on the device before it goes offline: the Map offers nothing to open without it.
  await languageLoaded(page);
  await openMe(page);
  const sync = row(page, 'Sync and offline');
  const ready = /(Checking this device…|No passages kept on this device yet|\d+ passages? on this device|\d+ of \d+ passages? ready on this device)$/;
  await expect(sync).toContainText(ready);
  // One Sync row, on Me (docs/decisions/2026-11-18-sync-and-offline-one-screen.md).
  await expect(row(page, 'Sync')).toHaveCount(1);
  await offline(page, true);
  // A browser has no network signal the app listens to: it notices when the live channel's heartbeat goes unanswered.
  // Offline with nothing waiting, Me still says how ready the device is; the screen says Offline.
  await sync.click();
  await expect(text(page, 'Offline')).toBeVisible({ timeout: 75_000 });
  await back(page).click();
  await expect(sync).toContainText(ready);
  await addNoteUI(page, world(), 'P-SUBMITTED', 'ACCT-011 waiting note', { offline: true });
  await openMe(page);
  // The line says it, and no badge beside it says it again.
  await expect(sync).toContainText(/1 passage waiting to upload$/);
  await offline(page, false);
  await expect(sync).toContainText(ready, { timeout: 45_000 });
  await sync.click();
  await expect(heading(page, 'Sync and offline')).toBeVisible();
});

test('ACCT-013 Blocked people appears only once someone is blocked', async ({ page }) => {
  const w = world();
  await noteAs(w, 'TREV', 'P-SUBMITTED', 'ACCT-013 note by Trevor');
  await openAs(page, w, 'REV');
  await openMe(page);
  expect(await screenText(page)).not.toContain('Blocked people');
  // Block TRANS from the flag on Version 1 (MOD-008).
  await goPassage(page, w, 'P-SUBMITTED');
  await text(page, 'Version 1', false).click();
  await button(page, `Report or block ${w.accounts.TRANS.name}`).click();
  await row(page, `Block ${w.accounts.TRANS.name}`).click();
  await expectToast(page, `Blocked ${w.accounts.TRANS.name}.`);
  await openMe(page);
  await expect(row(page, 'Blocked people')).toContainText('1 person');
  expectInOrder(await screenText(page), ['Send diagnostics', 'Blocked people', '1 person']);
  // Block TREV from the note TREV made, in the passage's history.
  await goPassage(page, w, 'P-SUBMITTED');
  await openHistory(page);
  await button(page, `Report or block ${w.accounts.TREV.name}`).click();
  await row(page, `Block ${w.accounts.TREV.name}`).click();
  await openMe(page);
  await expect(row(page, 'Blocked people')).toContainText('2 people');
  await row(page, 'Blocked people').click();
  await expect(text(page, "What they add is hidden for you. They aren't told.")).toBeVisible();
  // Resets: unblock both from the sheet (MOD-012).
  const unblock = page.getByRole('button', { name: 'Unblock', exact: true });
  await expect(unblock).toHaveCount(2);
  await unblock.first().click();
  await expect(unblock).toHaveCount(1);
  await unblock.first().click();
  await expect(page.getByRole('button', { name: 'Block again', exact: true })).toHaveCount(2);
  await closeSheet(page).click();
  await expectAccountSent(page, w.accounts.REV.id);
});

// ---- Edit Account --------------------------------------------------------------------------------

test('ACCT-015 Change your name', async ({ page, browser }) => {
  const w = world();
  const name = w.accounts.TRANS.name;
  try {
    await openAs(page, w, 'TRANS');
    await openMe(page);
    await row(page, name).click();
    await expect(heading(page, 'Edit Account')).toBeVisible();
    await expect(field(page, 'Full Name')).toHaveValue(name);
    await expect(field(page, 'Email')).toHaveValue(w.accounts.TRANS.email);
    await expect(primary(page)).toHaveAccessibleName('Save');
    // Deleting the account is here, quiet and last (decision 71, amended 2026-12-01).
    await expect(button(page, 'Delete account')).toBeVisible();
    // An account with an email changes its password here too, and nowhere else (LAN-304).
    await expect(field(page, 'New password (optional)')).toHaveValue('');
    await expect(text(page, `You sign in with ${w.accounts.TRANS.email} and this password.`)).toBeVisible();
    await field(page, 'Full Name').fill(`${name} Test`);
    await primary(page).click();
    await expectToast(page, 'Profile saved. It syncs when you are connected.');
    await expect(heading(page, 'Me')).toBeVisible();
    await expect(row(page, `${name} Test`)).toBeVisible();
    await expect(byId(page, 'me-account')).toContainText(`${name} Test`);
    await expectAccountSent(page, w.accounts.TRANS.id);
    // Device 2 (COORD): Version 1 of P-SUBMITTED is by the new name.
    const coord = await quietDevice(browser, w, 'COORD');
    await goPassage(coord.page, w, 'P-SUBMITTED');
    await text(coord.page, 'Version 1', false).click();
    await expect(text(coord.page, `${name} Test`, false)).toBeVisible({ timeout: 60_000 });
    await coord.context.close();
  } finally {
    await saveName(w, 'TRANS', name);
  }
});

test('ACCT-016 A name cannot be blank', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await openMe(page);
  await row(page, world().accounts.TRANS.name).click();
  const name = field(page, 'Full Name');
  await name.fill('');
  await expect(name).toHaveAttribute('placeholder', 'Your name');
  await expect(primary(page)).toBeDisabled();
  await name.fill('   ');
  await expect(primary(page)).toBeDisabled();
});

test('ACCT-017 A name changed offline is saved and sent later', async ({ page }) => {
  const w = world();
  const name = w.accounts.TRANS.name;
  try {
    await openAs(page, w, 'TRANS');
    await openMe(page);
    await expect(row(page, name)).toBeVisible();
    await offline(page, true);
    await row(page, name).click();
    await field(page, 'Full Name').fill('Tom Offline');
    await primary(page).click();
    await expectToast(page, 'Profile saved. It syncs when you are connected.');
    await expect(row(page, 'Tom Offline')).toBeVisible();
    await row(page, 'Tom Offline').click();
    await expect(text(page, 'Saved on this device')).toBeVisible();
    await expect(text(page, 'It sends when you are connected.')).toBeVisible();
    await expect(field(page, 'Full Name')).toHaveValue('Tom Offline');
    await back(page).click();
    // On the web, sign-out waits for it (ACCT-040).
    await button(page, 'Sign out').click();
    await expect(text(page, 'Not yet')).toBeVisible();
    await expect(text(page, 'Waiting to upload: 1 account change.', false)).toBeVisible();
    await button(page, 'Cancel').click();
    await openBell(page);
    const saved = await screenText(page);
    expectInOrder(saved.toLowerCase(), ['saved account changes', 'profile', 'waiting to send', 'saved']);
    await offline(page, false);
    await expect(text(page, /saved account changes/i)).toBeHidden({ timeout: 45_000 });
    await openMe(page);
    await row(page, 'Tom Offline').click();
    await expect(text(page, 'Saved on this device')).toBeHidden();
  } finally {
    await saveName(w, 'TRANS', name);
  }
});

test('ACCT-018 A name the server refuses says why', async ({ page }) => {
  const w = world();
  try {
    await openAs(page, w, 'TRANS');
    await openMe(page);
    await row(page, w.accounts.TRANS.name).click();
    const long = 'N'.repeat(101);
    await field(page, 'Full Name').fill(long);
    const typed = await field(page, 'Full Name').inputValue();
    test.info().annotations.push({ type: 'name length', description: `the field holds ${typed.length} characters` });
    if (typed.length < 101) return; // The field stops at 100: the case cannot be reached, which is also a pass.
    await primary(page).click();
    await expect.poll(async () => (await page.evaluate((id) => localStorage.getItem(`account-outbox:${id}`) ?? '', w.accounts.TRANS.id)), { timeout: 30_000 })
      .toContain('"failed"');
    await openMe(page);
    await byId(page, 'me-account').waitFor();
    await button(page, new RegExp(`^${long}|^${esc(w.accounts.TRANS.name)}`)).click();
    await expect(text(page, 'Your last change was not accepted')).toBeVisible();
    await expect(text(page, 'Use a name between 1 and 100 characters.')).toBeVisible();
    await back(page).click();
    await openBell(page);
    await expect(row(page, 'Profile')).toContainText('Use a name between 1 and 100 characters. · Tap to try again');
    await expect(row(page, 'Profile')).toContainText('Not sent');
  } finally {
    await saveName(w, 'TRANS', w.accounts.TRANS.name);
  }
});

test('ACCT-019 A looked-after account\'s password must be 6 or more characters', async ({ page }) => {
  const kept = world().accounts.KEPT;
  await openAs(page, world(), 'KEPT');
  await openMe(page);
  await row(page, kept.name).click();
  await expect(heading(page, 'Edit Account')).toBeVisible();
  // No email yet: the field starts empty, never with the made-up address, and says what adding one changes (LAN-304).
  await expect(field(page, 'Email')).toHaveValue('');
  await expect(field(page, 'Email')).toHaveAttribute('placeholder', 'No email yet');
  await expect(text(page, `With an email, you sign in with it instead of ${kept.signInName}, and Forgot password can send you a link. A helper's code no longer signs you in.`)).toBeVisible();
  const pass = field(page, 'Password (optional)');
  await expect(pass).toHaveAttribute('placeholder', '6 or more characters');
  await expect(text(page, 'Set one so you can sign in on another device.')).toBeVisible();
  await pass.fill('abc12');
  await expect(text(page, `You sign in with ${kept.signInName} and this password. Write the name down.`)).toBeVisible();
  await primary(page).click();
  await expect(text(page, 'Choose a password of 6 or more characters.')).toBeVisible();
  await expect(heading(page, 'Edit Account')).toBeVisible();
});

test('ACCT-020 Setting a password needs a connection, and an email needs a password', async ({ page }) => {
  await openAs(page, world(), 'KEPT');
  await openMe(page);
  // The name came down while online, as on a phone that has been used before.
  await expect(row(page, world().accounts.KEPT.name)).toBeVisible();
  await offline(page, true);
  await row(page, world().accounts.KEPT.name).click();
  await field(page, 'Password (optional)').fill('kept-pass-1');
  // Typed twice (LAN-304): until the two match, Save says so instead.
  await primary(page).click();
  await expect(text(page, 'Passwords do not match.').last()).toBeVisible();
  await field(page, 'Confirm password').fill('kept-pass-1');
  await primary(page).click();
  await expect(text(page, 'Setting a password needs a connection.')).toBeVisible();
  await expect(heading(page, 'Edit Account')).toBeVisible();
  // A new name with it is kept on the device, and the error says so (UI audit, finding 117).
  const name = world().accounts.KEPT.name;
  await field(page, 'Full Name').fill(`${name} Two`);
  await primary(page).click();
  await expect(text(page, 'Name saved. Setting a password needs a connection.')).toBeVisible();
  // An email on an account with no password needs one with it, since helpers' codes stop then (LAN-304).
  await field(page, 'Password (optional)').fill('');
  await field(page, 'Email').fill(`acct-020-${world().run}@example.org`);
  await expect(field(page, 'Password')).toBeVisible();
  await primary(page).click();
  await expect(text(page, "Choose a password too: with an email, a helper's code no longer signs you in.").last()).toBeVisible();
  await expect(heading(page, 'Edit Account')).toBeVisible();
  await field(page, 'Email').fill('');
  await field(page, 'Full Name').fill(name);
  await primary(page).click();
  await expect(heading(page, 'Me')).toBeVisible();
  await expect(row(page, name)).toBeVisible();
  await expect(text(page, 'No email yet')).toBeVisible();
});

// ---- Switch Organization -------------------------------------------------------------------------

test('ACCT-022 Switching organization changes the role and the tabs @p0', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await openMe(page);
  await row(page, 'Switch Organization').click();
  await expect(heading(page, 'Switch Organization')).toBeVisible();
  await expect(byId(page, 'header-back')).toBeVisible();
  await expect(button(page, `${w.orgName}, active`)).toBeVisible();
  await expect(button(page, w.org2Name)).toBeVisible();
  await expect(button(page, 'New organization')).toContainText("You'll be its admin. Your place in the others stays as it is.");
  await button(page, w.org2Name).click();
  await expect(tab(page, 'work')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => tabsShown(page)).toEqual(['work', 'map', 'me']);
  const home = await screenText(page);
  expect(home).not.toContain('Alpha');
  await openMe(page);
  await expect(byId(page, 'me-account')).toContainText(`Translator · ${w.org2Name}`);
  await expect(row(page, 'Switch Organization')).toContainText(`${w.org2Name} (active)`);
  await row(page, 'Switch Organization').click();
  await button(page, w.orgName).click();
  await expect(tab(page, 'manage')).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => tabsShown(page)).toEqual(['work', 'map', 'manage', 'me']);
  await tab(page, 'manage').click();
  await expect(heading(page, w.orgName)).toBeVisible();
  await expectSent(page, w);
});

test('ACCT-023 The organization list works offline', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await openMe(page);
  await row(page, 'Switch Organization').click();
  await expect(button(page, w.org2Name)).toBeVisible();
  await back(page).click();
  await offline(page, true);
  await row(page, 'Switch Organization').click();
  await expect(text(page, 'Unable to refresh. Saved organizations remain available.')).toBeVisible({ timeout: 30_000 });
  await expect(button(page, `${w.orgName}, active`)).toBeVisible();
  await expect(button(page, w.org2Name)).toBeVisible();
  await button(page, w.org2Name).click();
  // ORG2 was never opened here: whatever shows, it is not a crash screen.
  await page.waitForTimeout(5000); // sleep: proves a negative (no crash screen appears); nothing observable otherwise
  await expectNoCrash(page);
  test.info().annotations.push({ type: 'ORG2 offline, never opened here', description: (await screenText(page)).slice(0, 300) });
});

test('ACCT-024 Tapping the active organization opens it again', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'TRANS');
  await openMe(page);
  await row(page, 'Switch Organization').click();
  await expect(button(page, `${w.orgName}, active`)).toBeVisible();
  await expect(page.getByRole('button', { name: w.org2Name })).toHaveCount(0);
  await expect(button(page, 'New organization')).toBeVisible();
  await button(page, `${w.orgName}, active`).click();
  await expect(tab(page, 'work')).toBeVisible({ timeout: 60_000 });
  await expect(text(page, 'Next for you')).toBeVisible();
  await tab(page, 'map').click();
  await expect(text(page, 'Alpha', false)).toBeVisible();
});

test('ACCT-025 New organization opens Create Organization', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await openMe(page);
  await row(page, 'Switch Organization').click();
  await button(page, 'New organization').click();
  await expect(heading(page, 'Create Organization')).toBeVisible();
  await back(page).click();
  await expect(heading(page, 'Switch Organization')).toBeVisible();
});

// ---- The app's language --------------------------------------------------------------------------

// Every language the app offers (core's UI_LANGUAGES), each with its name in English (the sheet's second line;
// none for English, which is showing). Adding a language needs no change here.
const LANGUAGES: [string, string | null][] = UI_LANGUAGES.map((l) => [
  l.name, l.code === 'en' ? null : say(catalog('en'), `uiLanguage.names.${l.code === 'zh-Hans' ? 'zhHans' : l.code}`)
]);

async function openLanguageSheet(page: Page) {
  await openMe(page);
  await button(page, LANGUAGE_ROW).click();
  await expect(text(page, 'Choose the language LangQuest speaks to you in.')).toBeVisible();
}

test('ACCT-026 The Language sheet lists every app language', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await openLanguageSheet(page);
  const radios = page.getByRole('radio').locator('visible=true');
  await expect(radios).toHaveCount(LANGUAGES.length + 1); // the follow-the-phone row, then one row per language
  await expect(radios.nth(0)).toHaveText(/^Same as this browser\s*Now English$/);
  const rows = await radios.allInnerTexts();
  LANGUAGES.forEach(([own, english], i) => {
    const lines = rows[i + 1]!.split('\n').map((s) => s.trim()).filter(Boolean);
    expect(lines, `row ${i + 2}`).toEqual(english ? [own, english] : [own]);
  });
  const all = await screenText(page);
  expect(all).not.toContain('Draft');
  expect(all).not.toContain('Draft translations were made by machine');
  // The check is on the first row only (a row's only drawing is its check).
  expect(await checkedRows(page)).toEqual([0]);
});

/** Which Language rows show the check, by position. */
async function checkedRows(page: Page): Promise<number[]> {
  const counts = await page.getByRole('radio').locator('visible=true').evaluateAll((els) => els.map((e) => e.querySelectorAll('svg').length));
  return counts.flatMap((n, i) => (n > 0 ? [i] : []));
}

test('ACCT-027 Picking a language restarts the app in it', async ({ page }) => {
  const w = world();
  const es = catalog('es');
  await openAs(page, w, 'TRANS');
  await languageLoaded(page);
  // The web app's own page needs the network to reload (decision 58), so only the server is out of reach.
  const server = `${w.supabaseUrl}/**`;
  await page.context().route(server, (r) => r.abort('internetdisconnected'));
  await addNoteUI(page, w, 'P-SUBMITTED', 'ACCT-027 waiting note', { offline: true });
  const waiting = async (p: Page) => (await deviceEvents(p, w.orgId, w.languages.A.languageId)).filter((e) => e.status === 'pending').length;
  expect(await waiting(page)).toBe(1);
  await openLanguageSheet(page);
  const reloaded = page.waitForEvent('load');
  await page.getByRole('radio', { name: /^Español/ }).click();
  await expect(text(page, 'Changing the language…')).toBeVisible();
  await reloaded;
  await waitForApp(page);
  await expect(tab(page, 'me')).toHaveAttribute('aria-label', say(es, 'account.me.title'));
  await tab(page, 'me').click();
  await expect(heading(page, say(es, 'account.me.title'))).toBeVisible();
  await expect(row(page, say(es, 'uiLanguage.row'))).toContainText('Español');
  expect(await waiting(page)).toBe(1);
  // Closing the tab and opening the site again: still Spanish.
  const again = await page.context().newPage();
  await page.close();
  await again.goto('/');
  await waitForApp(again);
  await expect(tab(again, 'me')).toHaveAttribute('aria-label', say(es, 'account.me.title'));
  await expect(tab(again, 'work')).toHaveAttribute('aria-label', say(es, 'account.tabs.work'));
  // Names people typed stay as written: the language's name on the Map.
  await tab(again, 'map').click();
  await expect(text(again, 'Alpha')).toBeVisible();
  expect(await waiting(again)).toBe(1);
  // The note waiting since before the restart goes once the server is back.
  await again.context().unroute(server);
  await expectSent(again, w, 'A', 60_000);
});

test('ACCT-031 The language chip on Sign In', async ({ page }) => {
  const fr = catalog('fr');
  await openSignedOut(page);
  const chip = button(page, 'Language: English. Change it');
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(text(page, 'Choose the language LangQuest speaks to you in.')).toBeVisible();
  const reloaded = page.waitForEvent('load');
  await page.getByRole('radio', { name: /^Français/ }).click();
  await reloaded;
  await expect(button(page, say(fr, 'uiLanguage.chipLabel', { language: 'Français' }))).toBeVisible({ timeout: 120_000 });
  const who = world().accounts.TRANS;
  await field(page, say(fr, 'entry.signIn.namePlaceholder')).fill(who.email);
  await field(page, say(fr, 'entry.fields.password')).fill(who.password!);
  await primary(page).click();
  await expect(tab(page, 'me')).toBeVisible({ timeout: 60_000 });
  await expect(tab(page, 'me')).toHaveAttribute('aria-label', say(fr, 'account.me.title'));
  await tab(page, 'me').click();
  await expect(row(page, say(fr, 'uiLanguage.row'))).toContainText('Français');
});

/** Where `words` are drawn inside `within`: their left and right edges, and how far they end from the right of their column. */
const drawnAt = (within: Locator, words: string): Promise<{ left: number; right: number; fromRight: number }> => within.evaluate((el, find) => {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const at = node.textContent!.indexOf(find);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + find.length);
    const { left, right } = range.getBoundingClientRect();
    return { left, right, fromRight: node.parentElement!.parentElement!.getBoundingClientRect().right - right };
  }
  throw new Error(`${find} is not drawn here`);
}, words);

test('ACCT-032 On the web, the page reloads in the language and sets its direction', async ({ page }) => {
  const ar = catalog('ar');
  await openAs(page, world(), 'TRANS');
  await openLanguageSheet(page);
  await expect(page.getByRole('radio').locator('visible=true').first()).toHaveText(/^Same as this browser/);
  let loads = 0;
  page.on('load', () => { loads += 1; });
  await page.getByRole('radio', { name: /^العربية/ }).click();
  await expect(tab(page, 'me')).toHaveAttribute('aria-label', say(ar, 'account.me.title'), { timeout: 120_000 });
  await waitForApp(page);
  expect(loads).toBe(1);
  expect(await page.evaluate(() => [document.documentElement.lang, document.documentElement.dir])).toEqual(['ar', 'rtl']);
  // Each switch's knob on its track: react-native-web drew an on knob past the track, over the row's words (the
  // Arabic film of choose-the-app-language, 2026-12-09). The drawn switch is an input (a row that is a switch is
  // not), whose first two siblings are the track and the knob.
  await tab(page, 'me').click();
  const switches = await page.locator('input[role="switch"]').locator('visible=true').all();
  expect(switches.length).toBeGreaterThan(0);
  for (const sw of switches) {
    await sw.scrollIntoViewIfNeeded();
    const [track, knob] = await sw.evaluate((el) => [...el.parentElement!.children].slice(0, 2).map((k) => {
      const b = k.getBoundingClientRect();
      return [b.left, b.right];
    }));
    expect(knob![0]).toBeGreaterThanOrEqual(track![0]! - 1);
    expect(knob![1]).toBeLessThanOrEqual(track![1]! + 1);
  }
  // Words in Latin letters start where the Arabic ones do, at the right (LAN-621): a browser starts each line on the side
  // of its own first letter, so the name and the email sat at the far left of the card, away from the picture.
  const card = byId(page, 'me-account');
  for (const line of [world().accounts.TRANS.name, world().accounts.TRANS.email, world().orgName]) {
    expect.soft((await drawnAt(card, line)).fromRight, `${line} starts at the right of the card`).toBeLessThanOrEqual(2);
  }
  // "Org · or start a new one" reads from the right: the organization's name, then the rest to its left.
  const switchOrg = row(page, say(ar, 'account.more.switchOrg'));
  const [org, rest] = [await drawnAt(switchOrg, world().orgName), await drawnAt(switchOrg, 'أو')];
  expect.soft(org.fromRight, 'the organization starts at the right of the row').toBeLessThanOrEqual(2);
  expect.soft(rest.right, 'the rest comes after the organization').toBeLessThanOrEqual(org.left + 1);
  await switchOrg.click();
  const listed = button(page, say(ar, 'account.orgs.activeLabel', { name: world().orgName }));
  expect.soft((await drawnAt(listed, world().orgName)).fromRight, 'the organization starts at the right of its card').toBeLessThanOrEqual(2);
  await back(page).click();
  // The French catalog cannot be fetched: the app opens in English, with no raw keys.
  // The export asks for /i18n/fr.json?v=<build> (catalogs.web.ts), so the query is matched too.
  const french = /\/i18n\/fr\.json(\?|$)/;
  await page.route(french, (r) => r.abort());
  await tab(page, 'me').click();
  await row(page, say(ar, 'uiLanguage.row')).click();
  await page.getByRole('radio', { name: /^Français/ }).click();
  await expect(tab(page, 'me')).toHaveAttribute('aria-label', 'Me', { timeout: 120_000 });
  await waitForApp(page);
  await tab(page, 'me').click();
  const all = await screenText(page);
  expect(all).toContain('Switch Organization');
  expect(all).not.toMatch(/account\.me\.|\{\{/);
  await expectNoCrash(page);
  await page.unroute(french);
  await button(page, LANGUAGE_ROW).click();
  await page.getByRole('radio', { name: /^Same as this browser/ }).click();
  await page.waitForLoadState('load');
  await waitForApp(page);
  await expect(tab(page, 'me')).toHaveAttribute('aria-label', 'Me');
  expect(await page.evaluate(() => document.documentElement.dir)).toBe('ltr');
});

test('ACCT-033 Picking the language already showing', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await openLanguageSheet(page);
  await page.getByRole('radio', { name: /^English/ }).click();
  // Either the app restarted in English, or the sheet closed; never stuck on "Changing the language…".
  await expect(tab(page, 'me')).toHaveAttribute('aria-label', 'Me', { timeout: 30_000 });
  await expect(text(page, 'Changing the language…')).toBeHidden({ timeout: 30_000 });
  await openLanguageSheet(page);
  expect(await checkedRows(page)).toEqual([1]);
});

// ---- Help mode -----------------------------------------------------------------------------------

test('ACCT-034 The ? explains each part of the screen', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await openMe(page);
  await byId(page, 'header-help').click();
  await expect(byId(page, 'header-help')).toHaveAccessibleName('Turn help off');
  await byId(page, 'me-account').click();
  const tip = button(page, new RegExp(`^${esc(world().accounts.TRANS.name)}, .+\\. Opens Edit Account, to change your name, email or password, or delete your account\\.`));
  await expect(tip).toBeVisible();
  await expect(heading(page, 'Me')).toBeVisible();
  await tip.click();
  await expect(tip).toBeHidden();
  await expect(byId(page, 'header-help')).toHaveAccessibleName('Turn help off');
  await button(page, 'Sign out').click();
  await expect(button(page, /^Sign out\. Leaves this account on this device\. Work not uploaded yet is kept until it is\./)).toBeVisible();
  await expect(heading(page, 'Me')).toBeVisible();
  await byId(page, 'header-help').click();
  await expect(byId(page, 'header-help')).toHaveAccessibleName('Help: explain this screen');
  await byId(page, 'me-account').click();
  await expect(heading(page, 'Edit Account')).toBeVisible();
  // The main button says what happens when it is tapped, not only its name (decision 71, amended 2026-10-14).
  await goPassage(page, world(), 'P-SUBMITTED');
  await byId(page, 'header-help').click();
  await primary(page).click();
  await expect(button(page, /^Ask for .+\. Choose who to ask, then send it\./)).toBeVisible();
  // Back explains itself too: the ? is the way out of help.
  await back(page).click();
  await expect(button(page, /^Back\. Goes back to the screen before\./)).toBeVisible();
});

test('ACCT-051 In a list, one row takes the help numbers', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await tab(page, 'map').click();
  await button(page, /^Luke/).click();
  // Luke lists its passages (decisions.md 166): every row is the same kind of part.
  // By their test IDs: in help mode each row's spot is named by its title too.
  const chapters = page.locator('[data-testid^="row-"]').locator('visible=true');
  await expect(chapters.nth(4)).toBeVisible();
  await byId(page, 'header-help').click();
  // The first row holds a number, the rest stay dim.
  const numbered = async () => {
    const marks = await page.getByTestId('help-number').locator('visible=true').evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).map((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 })));
    // Rows clear of the tab bar and the scroll-down button over it: a long list runs on under both, where their own numbers are.
    const boxes = await chapters.evaluateAll((els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.bottom < window.innerHeight - 200).map((r) => ({ x: r.x, y: r.y, r: r.right, b: r.bottom })));
    return boxes.filter((c) => marks.some((m) => m.x >= c.x - 14 && m.x <= c.r && m.y >= c.y - 14 && m.y <= c.b)).length;
  };
  await expect.poll(numbered).toBe(1);
  // A dim row still explains itself instead of opening.
  await chapters.nth(4).click();
  await expect(button(page, /^Luke 1:57–80\. Opens/)).toBeVisible();
  await expect(chapters.first()).toBeVisible();
  await byId(page, 'header-help').click();
  await expect(page.getByTestId('help-number').locator('visible=true')).toHaveCount(0);
});

/** A baseline or progressive JPEG's width and height, from its frame header. */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  for (let i = 2; i + 9 < bytes.length;) {
    if (bytes[i] !== 0xff) throw new Error(`not a JPEG marker at ${i}`);
    const marker = bytes[i + 1]!;
    if (marker === 0xc0 || marker === 0xc2) return { height: bytes.readUInt16BE(i + 5), width: bytes.readUInt16BE(i + 7) };
    i += 2 + bytes.readUInt16BE(i + 2);
  }
  throw new Error('no frame header');
}

test('ACCT-058 Feedback carries a picture of their own', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await openMe(page);
  // Larger than the app sends: 2400 × 1200, drawn here as a PNG.
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 2400;
    c.height = 1200;
    const g = c.getContext('2d')!;
    g.fillStyle = '#227744';
    g.fillRect(0, 0, 2400, 1200);
    g.fillStyle = '#ffffff';
    g.font = 'bold 240px sans-serif';
    g.fillText('ACCT-058', 300, 700);
    return c.toDataURL('image/png').split(',')[1]!;
  });
  const picture = { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
  await byId(page, 'header-help').click();
  await byId(page, 'help-feedback').click();
  const add = byId(page, 'feedback-picture');
  await expect(add).toHaveAccessibleName(/^Add a picture/, { timeout: 15_000 });
  const choose = async () => {
    const chooser = page.waitForEvent('filechooser');
    await add.click();
    await (await chooser).setFiles(picture);
  };
  await choose();
  const preview = byId(page, 'feedback-picture-preview');
  await expect(preview).toBeVisible();
  await expect(add).toHaveAccessibleName(/^Choose another picture/);
  // In its own shape, as wide as the sheet.
  const box = (await preview.boundingBox())!;
  expect(box.width / box.height).toBeCloseTo(2, 1);
  await button(page, 'Remove the picture').click();
  await expect(page.getByTestId('feedback-picture-preview')).toHaveCount(0);
  await expect(add).toHaveAccessibleName(/^Add a picture/);
  await choose();
  await expect(preview).toBeVisible();
  const words = `The photo shows it (${Date.now()})`;
  await byId(page, 'feedback-body').fill(words);
  await expect(primary(page)).toHaveAccessibleName('Send');
  await primary(page).click();
  await expectToast(page, 'Sent. Thank you!');
  // On the server: the words and the picture, a JPEG no longer than 1600 px, within 1 MB.
  const sent = await psql(`select encode(picture, 'base64') from diag.feedback where body = '${words}'`);
  const jpeg = Buffer.from(sent.replace(/\s+/g, ''), 'base64');
  expect(jpeg.subarray(0, 3).toString('hex')).toBe('ffd8ff');
  expect(jpeg.length).toBeLessThanOrEqual(1_000_000);
  expect(jpegSize(jpeg)).toEqual({ width: 1600, height: 800 });
});

test('ACCT-062 Help mode\'s play button lists the screen\'s videos, and help opens again after', async ({ page }) => {
  await openAs(page, world(), 'TRANS');
  await expect(tab(page, 'work')).toBeVisible();
  await byId(page, 'header-help').click();
  await expect(byId(page, 'help-feedback')).toBeVisible();
  // 1. The play button opens Watch how, with My Work's video, and help mode is off under it.
  await byId(page, 'help-video').click();
  const row = byId(page, `help-video-${FIXTURE_VIDEO.tutorial}`);
  await expect(row).toBeVisible({ timeout: 10_000 });
  await expect(row).toContainText(FIXTURE_VIDEO.title);
  await expect(page.getByText('Watch how', { exact: true }).locator('visible=true')).toBeVisible();
  await expect(page.getByTestId('help-feedback')).toHaveCount(0);
  // 2. It stays open: help turning off under it does not close it (2026-12-01, Android).
  await page.waitForTimeout(1500); // sleep: the fault was the sheet closing a moment after it opened; no signal marks that it did not
  await expect(row).toBeVisible();
  // 3. ✕ closes it, and the ? turns help mode on again, with the play button.
  await byId(page, 'sheet-close').last().click();
  await expect(page.getByTestId(`help-video-${FIXTURE_VIDEO.tutorial}`)).toHaveCount(0);
  await byId(page, 'header-help').click();
  await expect(byId(page, 'help-feedback')).toBeVisible();
  await expect(byId(page, 'help-video')).toBeVisible();
  await page.waitForTimeout(1500); // sleep: the fault turned help off again a moment after the ?; no signal marks that it did not
  await expect(byId(page, 'help-feedback')).toBeVisible();
  await expect(page.getByTestId(`help-video-${FIXTURE_VIDEO.tutorial}`)).toHaveCount(0);
});

// ---- Signing out ---------------------------------------------------------------------------------

test('ACCT-040 On the web, sign-out waits for work to send @p0', async ({ browser }) => {
  const w = world();
  const { context, page } = await ownBrowser(browser, w, 'TRANS');
  await languageLoaded(page);
  await offline(page, true);
  await addNoteUI(page, w, 'P-SUBMITTED', 'ACCT-040 waiting note', { offline: true });
  await openMe(page);
  await button(page, 'Sign out').click();
  await expect(text(page, 'Not yet')).toBeVisible();
  await expect(text(page, 'Waiting to upload: 1 passage. This device is offline. Sign out once they are uploaded, so they are not stranded here.')).toBeVisible();
  await expect(primary(page)).toBeDisabled();
  // A way forward: what is waiting, with Sync now (UI audit, finding 115). Offline, nothing says it is uploading.
  await expect(text(page, 'Uploading…')).toHaveCount(0);
  await button(page, 'See what is waiting').click();
  await expect(heading(page, 'Sync')).toBeVisible();
  // It opens with what waits to upload showing: the Uploads fold is open (the web export does not expose its expanded state).
  await expect(text(page, 'Waiting to upload')).toBeVisible();
  await back(page).click();
  await expect(text(page, 'Not yet')).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(heading(page, 'Me')).toBeVisible();
  await button(page, 'Sign out').click();
  await offline(page, false);
  await expect(text(page, 'Sign out?')).toBeVisible({ timeout: 45_000 });
  await expect(text(page, 'You can sign back in anytime. This browser forgets everything it kept for you, so the next person here sees none of it.')).toBeVisible();
  await expect(primary(page)).toBeEnabled();
  const reloaded = page.waitForEvent('load');
  await primary(page).click();
  await reloaded;
  await expect(text(page, 'Create Account')).toBeVisible({ timeout: 120_000 });
  expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /auth-token|selection:|language:/.test(k)))).toEqual([]);
  await context.close();
});

test('ACCT-063 On the web, sign-out waits for a change the browser is still saving (LAN-540)', async ({ browser }) => {
  const w = world();
  const { context, page } = await ownBrowser(browser, w, 'TRANS');
  await languageLoaded(page);
  await offline(page, true);
  await addNoteWhileSaving(page, w, 'ACCT-063 note still saving', { offline: true });
  await openMe(page);
  await button(page, 'Sign out').click();
  await expect(text(page, 'Not yet').or(text(page, 'Sign out?'))).toBeVisible();
  // The person taps Sign Out at once, before the browser has saved the note.
  if (await primary(page).isEnabled()) await primary(page).click();
  // The browser keeps the note, and says it still has to upload it.
  await expect(text(page, 'Not yet')).toBeVisible({ timeout: 45_000 });
  await expect(text(page, 'Waiting to upload: 1 passage. This device is offline. Sign out once they are uploaded, so they are not stranded here.')).toBeVisible();
  await expect(primary(page)).toBeDisabled();
  expect((await deviceEvents(page, w.languages.A.orgId, w.languages.A.languageId)).filter((r) => r.status === 'pending')).toHaveLength(1);
  await context.close();
});

/** Leave a note unsent in LANG-A, then open LANG-B, online again: a device sends only the language it has open (LAN-682). */
async function leaveNoteInAlpha(page: Page, w: UiWorld, words: string) {
  await languageLoaded(page);
  await offline(page, true);
  await addNoteUI(page, w, 'P-SUBMITTED', words, { offline: true });
  await tab(page, 'map').click();
  await button(page, /^Bravo/).click();
  await expect(page.getByRole('heading', { name: /Bravo/ }).locator('visible=true').first()).toBeVisible();
  await offline(page, false);
  await toTabs(page);
}

test('ACCT-066 On the web, sign-out waits for work in every language, and names each (LAN-682) @p0', async ({ browser }) => {
  const w = world();
  const { context, page } = await ownBrowser(browser, w, 'COORD');
  await leaveNoteInAlpha(page, w, 'ACCT-066 note in the other language');
  await openMe(page);
  await button(page, 'Sign out').click();
  await expect(text(page, 'Not yet')).toBeVisible();
  await expect(text(page, 'Waiting to upload: Alpha · 1 passage. Sign out once they are uploaded, so they are not stranded here.')).toBeVisible();
  await expect(primary(page)).toBeDisabled();
  // Nothing goes up while Alpha is not open, so nothing says it does.
  await expect(text(page, 'Uploading…')).toHaveCount(0);
  // Opening it from here sends the note, and then the person may go.
  await byId(page, `unsent-language-${w.languages.A.languageId}`).click();
  await expect(text(page, 'Sign out?')).toBeVisible({ timeout: 45_000 });
  await expect(primary(page)).toBeEnabled();
  await expectSent(page, w, 'A', 45_000);
  const reloaded = page.waitForEvent('load');
  await primary(page).click();
  await reloaded;
  await expect(text(page, 'Create Account')).toBeVisible({ timeout: 120_000 });
  await context.close();
});

test('ACCT-068 On the web, sign-out waits for a shared key word\'s recording after its change went up (LAN-779) @p0', async ({ browser }) => {
  const w = world();
  const { context, page } = await ownBrowser(browser, w, 'ADMIN');
  // A weak connection: the small change gets through, and the sound does not.
  const sound = /\/api\/blobs\/[^/]+\/_org\//;
  await page.route(sound, (route) => (route.request().method() === 'PUT' ? route.abort('connectionfailed') : route.fallback()));
  await orgHome(page, w);
  await setup(page);
  await text(page, 'Reference material').click();
  await text(page, 'Shared key words').click();
  await button(page, 'New').click();
  await field(page, 'Word').fill(`breath ${w.run.slice(-4)}`);
  await button(page, 'Say the word').click();
  await expect(text(page, /0:0[1-9]/)).toBeVisible();
  await button(page, 'Stop recording').click();
  await expect(button(page, 'Delete voice note')).toBeVisible();
  await button(page, 'Save').click();
  await expectToast(page, /is added\.$/);
  await expectOrgSent(page, w);
  // Every change is on the server; the sound is in this browser alone, and Sync says so.
  await openMe(page);
  await row(page, 'Sync').click();
  await expect(text(page, /1 change waiting to upload/)).toBeVisible();
  await expect(text(page, 'All uploaded')).toHaveCount(0);
  await back(page).click();
  await button(page, 'Sign out').click();
  await expect(text(page, 'Not yet')).toBeVisible();
  await expect(text(page, 'Waiting to upload: 1 organization change. Sign out once they are uploaded, so they are not stranded here.')).toBeVisible();
  await expect(primary(page)).toBeDisabled();
  // The connection is better: Sync now sends the sound, and then the person may go.
  await page.unroute(sound);
  const sent = page.waitForResponse((r) => sound.test(r.url()) && r.request().method() === 'PUT');
  await button(page, 'See what is waiting').click();
  await button(page, 'Sync now').click();
  expect((await sent).status()).toBe(200);
  await expect(text(page, 'All uploaded')).toBeVisible();
  await back(page).click();
  await expect(text(page, 'Sign out?')).toBeVisible();
  await expect(primary(page)).toBeEnabled();
  await context.close();
});

test('ACCT-041 A looked-after account is warned before signing out', async ({ page }) => {
  await openAs(page, world(), 'KEPT');
  await openMe(page);
  await button(page, 'Sign out').click();
  await expect(text(page, 'Sign out?')).toBeVisible();
  await expect(text(page, `To sign back in, you'll need a code from ${world().accounts.ADMIN.name} or an admin. To sign back in without help, add your email or a password in Edit Account first.`))
    .toBeVisible();
  await expect(primary(page)).toBeEnabled();
});

// ---- Deleting an account -------------------------------------------------------------------------

let newOne: { world: UiWorld; who: NewAccount } | null = null;
/** NEW-1: a Translator at LANG-A, joined by an invite (ACCT-044 to ACCT-048). */
async function newOneWorld() {
  newOne ??= await newAccount(world(), 1, 'translator');
  return newOne;
}
test.afterAll(async () => { if (newOne) await deleteNew(newOne.who); });

/** Me, the account card, then Edit Account's Delete account (decision 71, amended 2026-12-01). */
async function openDelete(page: Page) {
  await openAccount(page);
  await button(page, 'Delete account').click();
  await expect(heading(page, 'Delete Account')).toBeVisible();
}

/** Delete My Account is a red quiet button under Cancel, and asks once more by name (UI audit, finding 112). */
const deleteButton = (page: Page) => button(page, 'Delete My Account');
async function confirmDelete(page: Page) {
  await deleteButton(page).click();
  await expect(text(page, /^Delete .+’s account\?$/)).toBeVisible();
  await deleteButton(page).click();
}

test('ACCT-044 The Delete Account screen says what goes and what stays @p0', async ({ page }) => {
  const { world: w, who } = await newOneWorld();
  await openAs(page, w, who.key);
  await openDelete(page);
  await expect(byId(page, 'header-back')).toBeVisible();
  await expect(heading(page, 'Delete your account?')).toBeVisible();
  await expect(text(page, 'Deleted')).toBeVisible();
  await expect(text(page, 'Your sign-in, email, name, notifications, blocks and diagnostics. You leave every organization.')).toBeVisible();
  await expect(text(page, 'Kept by your organization')).toBeVisible();
  await expect(text(page, 'Recordings, reviews and notes you made stay part of its work, without your name.')).toBeVisible();
  await expect(text(page, 'This cannot be undone. To use LangQuest again you would create a new account.')).toBeVisible();
  await expect(primary(page)).toHaveAccessibleName('Cancel');
  await expect(deleteButton(page)).toBeEnabled({ timeout: 30_000 });
  const all = await screenText(page);
  expect(all).not.toMatch(/You're offline|Upload your work first/);
  await expect(tab(page, 'me')).toBeHidden();
  // Deleting asks once more, by name; Cancel there keeps the account.
  await deleteButton(page).click();
  await expect(text(page, /^Delete .+’s account\?$/)).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(text(page, /^Delete .+’s account\?$/)).toBeHidden();
  await primary(page).click();
  await expect(heading(page, 'Edit Account')).toBeVisible();
});

test('ACCT-045 Deleting needs a connection @p0', async ({ page }) => {
  const { world: w, who } = await newOneWorld();
  await openAs(page, w, who.key);
  await languageLoaded(page);
  await offline(page, true);
  await openDelete(page);
  await expect(text(page, "You're offline")).toBeVisible({ timeout: 30_000 });
  await expect(text(page, 'Connect to the internet to delete your account.')).toBeVisible();
  await expect(deleteButton(page)).toBeDisabled();
  await offline(page, false);
  await expect(text(page, "You're offline")).toBeHidden({ timeout: 45_000 });
  await expect(deleteButton(page)).toBeEnabled();
});

test('ACCT-046 Deleting waits for work to send @p0', async ({ page }) => {
  const { world: w, who } = await newOneWorld();
  await openAs(page, w, who.key);
  await languageLoaded(page);
  await offline(page, true);
  await addNoteUI(page, w, 'P-SUBMITTED', 'ACCT-046 waiting note', { offline: true });
  await openDelete(page);
  await expect(text(page, 'Upload your work first')).toBeVisible();
  await expect(text(page, 'Waiting to upload: 1 passage. Delete your account once they are uploaded, so your organization gets them.')).toBeVisible();
  await expect(text(page, "You're offline")).toHaveCount(0);
  await expect(deleteButton(page)).toBeDisabled();
  await offline(page, false);
  await expectSent(page, w, 'A', 45_000);
  await back(page).click();
  await expect(heading(page, 'Edit Account')).toBeVisible();
  await button(page, 'Delete account').click();
  await expect(text(page, 'Upload your work first')).toBeHidden();
  await expect(deleteButton(page)).toBeEnabled();
});

test('ACCT-064 Deleting waits for a change the browser is still saving (LAN-540)', async ({ browser }) => {
  const { world: w, who } = await newAccount(world(), 3, 'translator');
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  await quietDevServer(context);
  const page = await context.newPage();
  try {
    await openAs(page, w, who.key);
    await languageLoaded(page);
    await addNoteWhileSaving(page, w, 'ACCT-064 note still saving');
    await openDelete(page);
    // The person deletes at once, before the browser has saved the note.
    await deleteButton(page).click();
    await expect(text(page, /^Delete .+’s account\?$/)).toBeVisible();
    await deleteButton(page).click();
    // The account stays, and the note goes to the team (online, the "Upload your work first" banner may show only a moment).
    await expect(text(page, /^Delete .+’s account\?$/)).toBeHidden({ timeout: 45_000 });
    await expectSent(page, w, 'A', 45_000);
    await expect(heading(page, 'Delete Account')).toBeVisible();
    await expect(deleteButton(page)).toBeEnabled();
    const { error } = await who.sb.auth.signInWithPassword({ email: who.email, password: who.password });
    expect(error).toBeNull();
  } finally {
    await context.close();
    await deleteNew(who).catch(() => {});
  }
});

test('ACCT-067 Deleting waits for work in every language, and names each (LAN-682)', async ({ browser }) => {
  // COORD works in both languages. The delete itself is refused on the way out, so an account the other tests need is never lost.
  const w = world();
  const { context, page } = await ownBrowser(browser, w, 'COORD');
  let asked = 0;
  await page.route('**/rest/v1/rpc/delete_my_account', (r) => { asked += 1; return r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"kept"}' }); });
  await leaveNoteInAlpha(page, w, 'ACCT-067 note in the other language');
  await openDelete(page);
  await expect(text(page, 'Upload your work first')).toBeVisible();
  await expect(text(page, 'Waiting to upload: Alpha · 1 passage. Delete your account once they are uploaded, so your organization gets them.')).toBeVisible();
  await expect(deleteButton(page)).toBeDisabled();
  await byId(page, `unsent-language-${w.languages.A.languageId}`).click();
  await expect(text(page, 'Upload your work first')).toBeHidden({ timeout: 45_000 });
  await expect(deleteButton(page)).toBeEnabled();
  await expectSent(page, w, 'A', 45_000);
  expect(asked).toBe(0);
  await context.close();
});

test('ACCT-048 A server error on delete keeps you signed in', async ({ page }) => {
  const { world: w, who } = await newOneWorld();
  await page.route('**/rest/v1/rpc/delete_my_account', (r) => r.fulfill({ status: 500, contentType: 'application/json', body: '{"message":"boom"}' }));
  await openAs(page, w, who.key);
  await openDelete(page);
  await expect(deleteButton(page)).toBeEnabled({ timeout: 30_000 });
  await confirmDelete(page);
  // The sheet closes, so the error shows on the screen rather than behind it.
  await expect(text(page, /^Something went wrong \(code [^)]+\)\. Nothing was lost\.$/)).toBeVisible();
  await expect(heading(page, 'Delete Account')).toBeVisible();
  await expect(deleteButton(page)).toBeEnabled();
});

test('ACCT-049 Deleting from "Join your team"', async ({ browser }) => {
  const { world: w, who } = await newAccount(world(), 2);
  const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
  await quietDevServer(context);
  const page = await context.newPage();
  await openOnce(page, stateFor(w, who.key, { member: false }));
  await expect(text(page, 'Join your team')).toBeVisible({ timeout: 60_000 });
  await button(page, 'Delete account').click();
  await expect(heading(page, 'Delete Account')).toBeVisible();
  await expect(heading(page, 'Delete your account?')).toBeVisible();
  await back(page).click();
  await expect(text(page, 'Join your team')).toBeVisible();
  await button(page, 'Delete account').click();
  await expect(deleteButton(page)).toBeEnabled({ timeout: 30_000 });
  const reloaded = page.waitForEvent('load');
  await confirmDelete(page);
  await reloaded;
  await expect(text(page, 'Create Account')).toBeVisible({ timeout: 120_000 });
  // NEW-2 can no longer sign in.
  const { error } = await who.sb.auth.signInWithPassword({ email: who.email, password: who.password });
  expect(error?.message ?? '').toMatch(/invalid/i);
  await context.close();
});

// ---- Other rows on Me ----------------------------------------------------------------------------

test('ACCT-050 The tour and the microphone open from Me', async ({ page }) => {
  await openAs(page, world(), 'REV');
  await openMe(page);
  await row(page, 'How LangQuest works').click();
  await expect(heading(page, 'What is LangQuest?')).toBeVisible();
  await expect(text(page, '1 of 3')).toBeVisible();
  await expect(tab(page, 'me')).toBeHidden();
  await primary(page).click();
  await expect(text(page, '2 of 3')).toBeVisible();
  await primary(page).click();
  await expect(text(page, '3 of 3')).toBeVisible();
  await expect(primary(page)).toHaveAccessibleName('Done');
  await back(page).click();
  await expect(text(page, '2 of 3')).toBeVisible();
  await back(page).click();
  await expect(text(page, '1 of 3')).toBeVisible();
  await back(page).click();
  await expect(heading(page, 'Me')).toBeVisible();
});



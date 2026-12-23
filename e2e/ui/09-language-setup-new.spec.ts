// SETUP: New language, from Org home (docs/ui-test-suite/09-language-setup.md,
// SETUP-010 to SETUP-021, SETUP-075 to SETUP-080, SETUP-083). Its six steps show first
// (decision 146): Start opens the first. Every test adds its own language, named with a
// run tag, so they leave each other's alone; the world is this file's own.
import type { Page, Request } from '@playwright/test';
import {
  back, button, byId, deviceFor, expect, expectNothingRefused, expectSent, expectToast, field, openAs, primary, screenText, syncNow, tab, test, text, useWorld, type UiWorld
} from './support';
import { addResourceLanguage, closeSheet, expectNotOnScreen, expectOnScreen, languagePage, openKind, orgHome, referenceMaterial } from './setup-helpers';

const world = useWorld();
const tag = () => world().run.slice(-4);

/**
 * Open New language: its six steps, then Start (decision 146). A tap made while the app still routes after opening can
 * open nothing (Org home stayed, SETUP-010 on CI 2026-12-22), so it is tapped until Back shows, as setup-helpers.ts
 * `languagePage` does.
 */
async function startNewLanguage(page: Page): Promise<void> {
  await expect(async () => {
    if (!(await back(page).isVisible())) await text(page, 'New language').click({ timeout: 5_000 });
    await expect(back(page)).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
  await expectOnScreen(page, '6 steps', 'Language', 'Content', 'Divide into sections', 'Reference material', 'Review flow', 'People');
  await primary(page).click();
}

/** Step 1, its second page: the languages its translators use, as suggested (decision 193). */
async function teamStep(page: Page): Promise<void> {
  await expectOnScreen(page, /Which languages do .*translators use\?/);
  await primary(page).click();
}

/** Step 1: the name (and a code), then Continue; then its translators' languages. */
async function nameStep(page: Page, name: string, code?: string): Promise<void> {
  await field(page, 'Its name').fill(name);
  if (code) await field(page, 'Its code, if it has one').fill(code);
  await primary(page).click();
  await teamStep(page);
}

/** Step 2: the Bible, numbered like World English, then a way (FIA passages by default), then Continue. */
async function bibleStep(page: Page, opts: { way?: string | RegExp; scope?: string; books?: string[] } = {}): Promise<void> {
  await expectOnScreen(page, /What will .* translate\?/);
  await text(page, 'The Bible').click();
  await primary(page).click();
  // Why the numbering matters, then three ways to find it (LAN-193).
  await expectOnScreen(page, 'Bibles number verses differently');
  await primary(page).click();
  await button(page, /^Pick your Bible/).click();
  await expectOnScreen(page, 'Which Bible do you translate from?');
  await page.getByPlaceholder('NIV, Reina-Valera, Luther…').fill('World English');
  await text(page, 'World English Bible').click();
  await primary(page).click();
  await expectOnScreen(page, 'How should the Bible be divided?');
  // "FIA passages" is LangQuest's (it comes with FIA's study guides); "FIA passages (English)" is the one Alpha follows.
  await text(page, opts.way ?? 'FIA passages').click();
  // The step starts on Whole Bible (LAN-232); these tests follow the New Testament unless they say otherwise.
  // The part's pills are the way's: they show for the suggested way, go while the way picked loads, and come back.
  // A tap on them just as they went was lost, and SETUP-010 made a Whole Bible language (PR run 46772305501,
  // LAN-320), so the pill is tapped until it says it is on.
  const part = page.getByRole('button', { name: opts.scope ?? 'New Testament', exact: true }).locator('visible=true').first();
  await expect(async () => {
    if ((await part.getAttribute('aria-pressed', { timeout: 5_000 })) !== 'true') await part.click({ timeout: 5_000 });
    await expect(part).toHaveAttribute('aria-pressed', 'true', { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  for (const b of opts.books ?? []) await text(page, b).click();
  await primary(page).click();
}

/** Reference material as suggested: what its team will have in its translators' languages. */
async function materialStep(page: Page): Promise<void> {
  await expectOnScreen(page, /What will help .*’s team\?/);
  await primary(page).click();
}

/** Reference material and the review flow as suggested, its checks as they come, then Add; wait for the invite step. */
async function finish(page: Page): Promise<void> {
  await materialStep(page);
  await expectOnScreen(page, 'How will recordings get checked?');
  await primary(page).click();
  await expectOnScreen(page, /’s checks/);
  await primary(page).click();
  await expect(text(page, 'Time to invite people')).toBeVisible({ timeout: 60_000 });
}

async function addLanguage(page: Page, w: UiWorld, name: string, code?: string): Promise<void> {
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, name, code);
  await bibleStep(page);
  await finish(page);
}

test('SETUP-010 Create a language end to end @p0', async ({ page }) => {
  const w = world();
  const name = `Charlie ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await expectOnScreen(page, 'New language', '1 of 6 · Language');
  await field(page, 'Its name').fill(name);
  await field(page, 'Its code, if it has one').fill('chr');
  await primary(page).click();
  // The languages its translators use come right after its name (decision 193).
  await expectOnScreen(page, '1 of 6 · Language', `Which languages do ${name}'s translators use?`);
  await primary(page).click();
  await expectOnScreen(page, '2 of 6 · Content');
  await bibleStep(page);
  // Reference material comes before the review flow (decision 146), in those languages.
  await expectOnScreen(page, '4 of 6 · Reference material', `What will help ${name}’s team?`, 'Resource languages', 'English', 'Study guides', /FIA's study guides in English/);
  await primary(page).click();
  await expectOnScreen(page, '5 of 6 · Review flow', 'How will recordings get checked?', 'Standard Bible Flow', /Suggested · from /);
  await primary(page).click();
  // Its checks, on the pages a ready language sets them up on.
  await expectOnScreen(page, `${name}’s checks`, 'A translator records a version', 'Peer check', 'Back translation', 'Community check', 'Consultant check', 'Final approval');
  await expect(primary(page)).toContainText(`Add ${name}`);
  await primary(page).click();
  await expectToast(page, `${name} added to ${w.orgName}.`);
  await expectOnScreen(page, '6 of 6 · People', 'Time to invite people', 'Translators', 'Checkers', 'Done');
  // One page (LAN-195): a tile per role, Translators picked, what it lets them do one tap open, and its code under them.
  await expect(page.getByTestId('invite-role-Translators').locator('visible=true').first()).toHaveAttribute('aria-checked', 'true');
  await text(page, 'What they may do').click();
  await expectOnScreen(page, 'Record', 'Ask for checks', `Only in ${name}`);
  // Translators check too (decision 91): ticking a check makes the code that puts them on it.
  await expectOnScreen(page, 'Which checks will they do?', 'Peer check', 'Community check');
  await page.getByRole('button', { name: 'Peer check', exact: true }).locator('visible=true').first().click();
  // The code is made on the server: Share as a link shows once it is.
  await expectOnScreen(page, 'Translators', 'Peer check', 'Ask them to scan this', 'Share as a link');
  await text(page, 'Done').click();
  await orgHome(page, w);
  await expect(text(page, name)).toBeVisible();
  await text(page, name).click();
  // A template, checks and an invite: ready, once the invite the server issued reaches this phone with the organization's stream.
  await expect.poll(async () => { await syncNow(page); return screenText(page); }, { timeout: 60_000 }).toContain('Ready · 0 translators');
  // Its Languages say whether it is linked to the language list (decision 138).
  await text(page, 'Languages').click();
  await expectOnScreen(page, 'Not linked yet: added offline, or not found there');
  await closeSheet(page);
  await primary(page).click();
  await expectOnScreen(page, 'Luke');
});

test('SETUP-011 Pick the language from the language list', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await field(page, 'Its name').fill('H');
  await page.waitForTimeout(1000); // sleep: the language search's typing debounce; absence of a search has no signal
  await expectNotOnScreen(page, 'Searching the language list…', 'Is it one of these?');
  await field(page, 'Its name').fill('Hadiyya');
  // The local language list is not seeded, so nothing is found: picking an entry needs the preview environment.
  // A section label is capitals on screen (innerText), so the match ignores case.
  await expect.poll(() => screenText(page), { timeout: 30_000 }).toMatch(/Is it one of these\?|Nothing in the language list goes by that name\./i);
  if (/Nothing in the language list goes by that name\./.test(await screenText(page))) {
    await expectOnScreen(page, 'Not there? Continue anyway. It is added unlinked, and you can link it from its page later.');
    test.info().annotations.push({ type: 'note', description: 'The local language list returned nothing; picking an entry was not exercised.' });
    return;
  }
  await text(page, 'Is it one of these?').waitFor();
});

test('SETUP-012 Add a language offline, unlinked, and link it later', async ({ page }) => {
  const w = world();
  const name = `Delta ${tag()}`;
  await openAs(page, w, 'ADMIN');
  // Open New language online once, so its library documents are on this device.
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, 'Warm up');
  await bibleStep(page, { way: 'FIA passages (English)' });
  await materialStep(page);
  await expectOnScreen(page, 'How will recordings get checked?', 'Standard Bible Flow');
  await page.context().setOffline(true);
  // ✕ asks before the answers are lost (decision 137).
  await back(page).click();
  await text(page, 'Leave').click();
  await orgHome(page, w);
  await startNewLanguage(page);
  await field(page, 'Its name').fill(name);
  await expectOnScreen(page, 'Can\'t search the language list', 'You can still add it. It is added unlinked; link it from its page once you are online.', 'Try again');
  await primary(page).click();
  await teamStep(page);
  await bibleStep(page, { way: 'FIA passages (English)' });
  await finish(page);
  // Offline it is added unlinked; what needs the server to be offered is named, to offer later (decisions 71, 76).
  await expectToast(page, new RegExp(`^${name} added to ${w.orgName}\\.( Offer .* under Reference material once you are online\\.)?`));
  await button(page, 'Done').click();
  await page.context().setOffline(false);
  await languagePage(page, w, name);
  await text(page, 'Languages').click();
  await expectOnScreen(page, 'Not linked yet: added offline, or not found there');
  // Linking is SETUP-008's; the local language list returns nothing to link to.
});

test('SETUP-013 A repeated language is warned about, not refused', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  const warning = `Alpha (ALP) is already here. Adding it again makes a separate language, and its work stays apart from the first. Go back and open that one if it is the same.`;
  for (const typed of ['alpha', 'Álpha!']) {
    await field(page, 'Its name').fill(typed);
    await expectOnScreen(page, `${w.orgName} may already have it`, warning);
  }
  await field(page, 'Its name').fill('Echo');
  await expect(text(page, `${w.orgName} may already have it`)).toHaveCount(0);
  await field(page, 'Its code, if it has one').fill('alp');
  await expectOnScreen(page, warning);
  await expect(primary(page)).toBeEnabled();
  await primary(page).click();
  await teamStep(page);
  await expectOnScreen(page, '2 of 6 · Content');
});

test('SETUP-014 Choose which books a new language translates', async ({ page }) => {
  const w = world();
  const name = `Foxtrot ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, name);
  await text(page, 'The Bible').click();
  await primary(page).click();
  // Why the numbering matters, then three ways to find it (LAN-193).
  await expectOnScreen(page, 'Bibles number verses differently');
  await primary(page).click();
  await button(page, /^Pick your Bible/).click();
  await page.getByPlaceholder('NIV, Reina-Valera, Luther…').fill('World English');
  await text(page, 'World English Bible').click();
  await primary(page).click();
  await text(page, 'FIA passages').click();
  await expectOnScreen(page, '3 of 6 · Divide into sections', 'Which part of the Bible?', 'New Testament', 'Old Testament', 'Whole Bible', 'Choose books');
  // The step starts on Whole Bible (LAN-232); Choose books starts from the part picked, so pick the New Testament first.
  await expect(page.getByRole('button', { name: 'Whole Bible', exact: true, pressed: true })).toBeVisible();
  await text(page, 'New Testament').click();
  await text(page, 'Choose books').click();
  await expectOnScreen(page, 'Mark', 'Luke');
  // A book chip says whether it is on (aria-pressed on the web).
  await expect(page.getByRole('button', { name: 'Mark', exact: true }).locator('visible=true').first()).toHaveAttribute('aria-pressed', 'true');
  // Choose books starts from the part picked before (the New Testament), to change: every book of the New Testament is on, so one tap each clears it.
  for (const book of ['Matthew', 'Mark', 'Luke', 'John', 'Acts', 'Romans', '1 Corinthians', '2 Corinthians', 'Galatians', 'Ephesians',
    'Philippians', 'Colossians', '1 Thessalonians', '2 Thessalonians', '1 Timothy', '2 Timothy', 'Titus', 'Philemon', 'Hebrews',
    'James', '1 Peter', '2 Peter', '1 John', '2 John', '3 John', 'Jude', 'Revelation']) {
    const chip = text(page, book);
    if (await chip.count()) await chip.click();
  }
  await primary(page).click();
  await materialStep(page);
  await primary(page).click();
  await primary(page).click();
  await expectOnScreen(page, 'Not added', 'Choose at least one book.');
  // Back to the pieces and choose Mark and Luke: the checks, the flows, what helps.
  for (let i = 0; i < 3; i++) await text(page, 'Back').click();
  await expectOnScreen(page, 'How should the Bible be divided?');
  await text(page, 'Mark').click();
  await text(page, 'Luke').click();
  await expect(page.getByRole('button', { name: 'Luke', exact: true }).locator('visible=true').first()).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'John', exact: true }).locator('visible=true').first()).toHaveAttribute('aria-pressed', 'false');
  await primary(page).click();
  await finish(page);
  await button(page, 'Done').click();
  await tab(page, 'map').click();
  await text(page, name).click().catch(() => undefined);
  const map = await screenText(page);
  expect(map).toContain('Mark');
  expect(map).toContain('Luke');
  expect(map).not.toContain('Matthew');
  expect(map).not.toContain('John');
});

test('SETUP-015 Numbering is chosen first, by Bible, by list or by questions', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, `Numbers ${tag()}`);
  await text(page, 'The Bible').click();
  await primary(page).click();
  // The ways are offered only after a numbering (decision 80). First why it matters: Malachi 4:1 in one Bible is 3:19 in another.
  await expectNotOnScreen(page, 'How should the Bible be divided?');
  await expectOnScreen(page, 'Bibles number verses differently', 'Malachi 4:1', 'Malachi 3:19');
  await primary(page).click();
  // Then three ways to find it, none under the Bibles (LAN-193).
  await expectOnScreen(page, "Find your Bible's numbering", 'Pick your Bible', 'Take the quiz', 'Choose the numbering');
  await button(page, /^Pick your Bible/).click();
  await page.getByPlaceholder('NIV, Reina-Valera, Luther…').fill('zzzz');
  await expectOnScreen(page, 'Not found.');
  await text(page, 'Not listed? Answer a few questions').click();
  await expectOnScreen(page, 'Question 1', 'Which psalm is it in your Bible?');
  // Psalm 23 is "23", and its heading has no number: numbered like most English Bibles.
  await text(page, '23').click();
  await expectOnScreen(page, 'Which looks like Psalm 3 in your Bible?');
  await button(page, 'The heading has no number').click();
  await expectOnScreen(page, /Like .*/, 'Verse numbers in LangQuest will match your Bible.', 'Choose another');
  await text(page, 'Choose another').click();
  await button(page, /^Choose the numbering/).click();
  await expectOnScreen(page, 'Choose the numbering', 'Like most English Bibles', 'Like the Hebrew and Greek', 'Like the Latin Vulgate (Catholic)', 'Russian Synodal',
    'Russian Synodal (Orthodox)', '66 books', 'Malachi 3', 'Headings verse 1');
  await text(page, 'Like the Hebrew and Greek').click();
  await primary(page).click();
  await expectOnScreen(page, 'How should the Bible be divided?');
  await text(page, 'How is material divided?').click();
  await expectOnScreen(page, 'Skip the walk-through');
  await text(page, 'Skip the walk-through').click();
  await back(page).click();
});

test('SETUP-016 Adding a language names each part as it starts, and ✕ says wait', async ({ page }) => {
  const w = world();
  const name = `Golf ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, name);
  await bibleStep(page);
  await materialStep(page);
  await primary(page).click();
  // A phone link: 12 Mbit/s down, 120 ms.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 120, downloadThroughput: 1_500_000, uploadThroughput: 750_000 });
  const started = Date.now();
  await primary(page).click();
  await expectOnScreen(page, `Setting up ${name}`, 'Getting the passages', 'Getting the review steps', `Adding ${name} to ${w.orgName}`,
    `Saving ${name}'s passages`, 'Keep the app open until this is done.');
  await byId(page, 'header-close').click();
  await expectToast(page, `Still adding ${name}. Please wait.`);
  await expect(text(page, 'Time to invite people')).toBeVisible({ timeout: 60_000 });
  const took = Date.now() - started;
  test.info().annotations.push({ type: 'took', description: `${took} ms` });
  expect(took).toBeLessThan(15_000);
});

test('SETUP-017 "Make your own" opens the template editor from New language', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, `Songs lang ${tag()}`);
  await text(page, 'Something else').click();
  await expectOnScreen(page, 'Stories, songs, lessons');
  await expectOnScreen(page, /Your organization's own|There are no ready-made ones for this yet\./);
  await text(page, 'Make your own').click();
  await expectNotOnScreen(page, 'That can\'t be opened from here.');
  await expectOnScreen(page, 'New Template');
});

test('SETUP-018 A new language\'s checks are set up on their own pages before it exists @p0', async ({ page }) => {
  const w = world();
  const name = `Hotel ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, name);
  await bibleStep(page);
  await materialStep(page);
  await text(page, 'Standard Bible Flow').click();
  await primary(page).click();
  // Its checks, from Standard Bible Flow's (decision 91), on the pages a ready language sets them up on (decision 146).
  await expectOnScreen(page, `${name}’s checks`, 'A translator records a version', 'Peer check', 'Back translation', 'Community check', 'Consultant check', 'Final approval');
  await expectNotOnScreen(page, 'Start from a ready-made flow');
  // Take Final approval off: its own page, as on a ready language; removing asks first (decision 134).
  await text(page, 'Final approval').click();
  await expectOnScreen(page, 'People', 'Choose them as you invite', 'Questions', 'On their screen', 'Must pass', 'Same time as', 'Remove this check');
  await text(page, 'Remove this check').click();
  await primary(page).click();
  await expect(text(page, 'Final approval')).toHaveCount(0);
  // Add Retelling, at the same time as the Community check, picked from any check as on a ready language.
  await text(page, 'Add a check').click();
  await text(page, 'Retelling').click();
  await text(page, 'Community check').click();
  await text(page, 'Same time as').click();
  await text(page, 'Retelling').click();
  await text(page, 'Done').click();
  await expectOnScreen(page, 'Retelling');
  // Its people hear the Bible but do not read it.
  await text(page, 'Bible').click();
  await byId(page, 'toggle-part-bibleText').click();
  await back(page).click();
  await back(page).click();
  await expectOnScreen(page, `${name}’s checks`, 'Bible text');
  await expect(primary(page)).toContainText(`Add ${name}`);
  await primary(page).click();
  await expect(text(page, 'Time to invite people')).toBeVisible({ timeout: 60_000 });
  // The translators' code is made as the page opens, and a code that is made makes the language ready (decision 146,
  // amended for LAN-195): its page is a ready language's.
  await expect(button(page, 'Share as a link')).toBeVisible({ timeout: 60_000 });
  await button(page, 'Done').click();
  await languagePage(page, w, name);
  await expectOnScreen(page, 'Ready · 0 translators', /Peer check \+ back translation → Community check \+ retelling → Consultant check/i);
  await expectNotOnScreen(page, 'Final approval');
  // What was set before it existed is the language's own now: its Review flow's checks say the Community check hides
  // the Bible's text.
  await text(page, 'Review flow').click();
  await text(page, 'Edit').click();
  await expectOnScreen(page, 'Checks', 'Community check', 'Bible text');
});

test('SETUP-019 The languages a new team\'s translators use, right after its name', async ({ page }) => {
  const w = world();
  const name = `Lima ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await field(page, 'Its name').fill(name);
  await primary(page).click();
  // As many languages as the team reads, asked right after its name (decision 193); each line says what LangQuest has
  // in it, its book names too, with no sentence above (decision 130).
  await expectOnScreen(page, '1 of 6 · Language', `Which languages do ${name}'s translators use?`);
  await expectNotOnScreen(page, 'reads best');
  await expectOnScreen(page, 'English', /FIA guides for \d+ passages?.*Book names/);
  // Any other language is typed in the search under the list (Caleb 2026-12-09), with what it has.
  await page.getByPlaceholder('Search for a language').fill('French');
  await expectOnScreen(page, /French/);
  await primary(page).click();
  await bibleStep(page);
  // Then what the team will have in its languages, the suggestion ticked (decision 146).
  await expectOnScreen(page, `What will help ${name}’s team?`, 'Resource languages', 'English');
  // Each kind is one closed row that says what is ticked (decision 146, amended 2026-11-30); it opens to its list.
  await expectOnScreen(page, 'Study guides', /FIA's study guides in English · 1 of \d+/, 'Key words');
  await byId(page, 'material-guide').click();
  await expect(page.getByRole('checkbox', { name: /FIA's study guides in English/ }).locator('visible=true').first()).toBeChecked();
  await byId(page, 'header-close').click();
});

test('SETUP-020 New language\'s invite step shows the translators\' code at once', async ({ page }) => {
  const w = world();
  const name = `India ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await addLanguage(page, w, name);
  // One page (LAN-195): Translators is picked and its code is made without another tap.
  await expect(page.getByTestId('invite-role-Translators').locator('visible=true').first()).toHaveAttribute('aria-checked', 'true');
  await expectOnScreen(page, `Translators`, 'Ask them to scan this', 'Share as a link');
  await button(page, 'Done').click();
  await languagePage(page, w, name);
  // An issued invite counts, as from Get ready's question 4.
  await expect.poll(async () => { await syncNow(page); return screenText(page); }, { timeout: 60_000 }).toContain('Ready · 0 translators');
});

test('SETUP-021 Only organization-scope setters add languages', async ({ page, browser }) => {
  const w = world();
  const name = `Juliet ${tag()}`;
  await openAs(page, w, 'COORD');
  await addLanguage(page, w, name);
  await button(page, 'Done').click();
  await orgHome(page, w);
  await expect(text(page, name)).toBeVisible();

  const lead = await deviceFor(browser, w, 'LADMIN');
  const p = lead.page;
  await tab(p, 'manage').click();
  await byId(p, 'header-up').click();
  await expect(text(p, w.orgName).first()).toBeVisible();
  await expect(text(p, 'New language')).toHaveCount(0);
  await tab(p, 'work').click();
  await expectNotOnScreen(p, 'Add a language');
  await lead.context.close();
});

test('SETUP-074 A cluster of a new language and one already here, then ungrouped @p0', async ({ page }) => {
  // A cluster is a name on some languages (decision 108, demo ADR-045): made in New language, shown on Org home and its own page.
  const w = world();
  const cluster = `Cluster ${tag()}`;
  const name = `Kilo ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await expectOnScreen(page, 'What are you adding?', 'One language', 'A cluster of languages');
  await text(page, 'A cluster of languages').click();
  await field(page, "The cluster's name").fill(cluster);
  // The local language list is not seeded: the name is added as typed.
  await field(page, 'Add a language').fill(name);
  await button(page, `Add “${name}”`).click();
  await button(page, 'Bravo').click();
  await expectOnScreen(page, 'Its languages · 2', 'Languages already here keep everything they have. The new one is set up in the next steps.');
  await primary(page).click();
  await teamStep(page);
  await bibleStep(page);
  await materialStep(page);
  await expectOnScreen(page, 'How will recordings get checked?', `For the new language in ${cluster}. It can change its own later.`);
  await primary(page).click();
  await expect(primary(page)).toContainText(`Add ${cluster}`);
  await primary(page).click();
  await expect(text(page, 'Time to invite people')).toBeVisible({ timeout: 60_000 });
  await expectToast(page, `1 language added to ${w.orgName}, in ${cluster}.`);
  await button(page, 'Done').click();
  // Org home: the cluster is a heading over its languages, then those in none (decision 108, amended 2026-10-20).
  await orgHome(page, w);
  const heading = button(page, `${cluster}. 2 languages`);
  await expect(heading).toBeVisible();
  // Groups start closed once the list is long (this file adds many languages).
  if ((await heading.getAttribute('aria-expanded')) === 'false') await heading.click();
  await expect(heading).toHaveAttribute('aria-expanded', 'true');
  await expectOnScreen(page, 'Not in a cluster', name);
  // Bravo is under the cluster now, not also under "Not in a cluster".
  await expect(page.getByText('Bravo', { exact: true }).filter({ visible: true })).toHaveCount(1);
  // Its heading folds its languages away.
  await heading.click();
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await expect(text(page, name)).toHaveCount(0);
  await button(page, `Open ${cluster}`).click();
  await expectOnScreen(page, `Cluster · 2 languages`, 'Its languages', 'Bravo', name, 'Add a language to it');
  // Ungrouping takes the name off; both languages stay.
  await button(page, 'Ungroup').click();
  await expectOnScreen(page, `Ungroup ${cluster}?`, 'Its 2 languages stay, with their people, recordings and checks. Only the name that groups them goes.');
  await button(page, 'Ungroup').click();
  await expectToast(page, `${cluster} ungrouped. Its languages are still here.`);
  await orgHome(page, w);
  await expect(text(page, 'Bravo')).toBeVisible();
  await expect(text(page, name)).toBeVisible();
  await expect(text(page, cluster)).toHaveCount(0);
});

test('SETUP-079 A cluster of languages already here, made from Manage', async ({ page }) => {
  // Grouping languages already here has its own row on Manage, not only a choice inside New language (LAN-140).
  const w = world();
  const cluster = `Group ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await text(page, 'New cluster').click();
  // Straight to the cluster's name and its languages: there is nothing new to set up, so no six steps first.
  await expectOnScreen(page, 'What are you adding?', "The cluster's name", 'Its languages · 0');
  await expect(primary(page)).toContainText('Make the cluster');
  await expect(primary(page)).toBeDisabled();
  await field(page, "The cluster's name").fill(cluster);
  // A cluster always holds a language: named but empty, it is not made yet.
  await expect(primary(page)).toBeDisabled();
  await button(page, 'Alpha').click();
  await button(page, 'Bravo').click();
  await expectOnScreen(page, 'Its languages · 2', 'Nothing new to set up: languages already here keep everything they have.');
  await primary(page).click();
  await expectToast(page, `${cluster} made, with 2 languages.`);
  await expectOnScreen(page, 'Cluster · 2 languages', 'Alpha', 'Bravo');
  // Ungrouped again, so the file's later tests find Alpha and Bravo in no cluster.
  await button(page, 'Ungroup').click();
  await button(page, 'Ungroup').click();
  await expectToast(page, `${cluster} ungrouped. Its languages are still here.`);
});

test('SETUP-080 New language\'s review step waits out a server that fails once', async ({ page }) => {
  // Under the nightly's load one read of the review flows' documents failed, and the step stayed at
  // "No ways to check to choose from yet." with Continue off (LAN-254). The first such read fails here.
  let failed = false;
  await page.route('**/rest/v1/rpc/library_get_documents*', async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    if (failed || !body.includes('flow@1')) return route.fulfill({ response, body });
    failed = true;
    await route.fulfill({ status: 503, json: { message: 'busy' } });
  });
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, `India ${tag()}`);
  await bibleStep(page);
  await materialStep(page);
  await expectOnScreen(page, 'How will recordings get checked?', 'Standard Bible Flow');
  expect(failed).toBe(true);
  await expect(primary(page)).toBeEnabled();
  await back(page).click();
  await text(page, 'Leave').click();
});

test('SETUP-083 An update\'s restart opens New language again on the same page, with its answers', async ({ page }) => {
  // A newer web build is waiting: the update line offers the reload (UpdateBanner.web.tsx).
  await page.route('**/version.json', (route) => route.fulfill({ json: { build: 'a-newer-build' } }));
  const w = world();
  const name = `Juliett ${tag()}`;
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await nameStep(page, name);
  await expectOnScreen(page, /What will .* translate\?/);
  await text(page, 'The Bible').click();
  await primary(page).click();
  await expectOnScreen(page, '2 of 6 · Content', 'Bibles number verses differently');
  await text(page, 'A new version of LangQuest is ready. Reload to use it.').click();
  // The reload keeps the page and the answers (shell/reopen.ts, org/useNewLanguageKept.ts).
  await page.waitForEvent('load');
  await expectOnScreen(page, '2 of 6 · Content', 'Bibles number verses differently', name);
  await button(page, 'Back').click();
  await expectOnScreen(page, `What will ${name} translate?`);
  await expect(page.getByRole('radio', { name: /The Bible/ }).locator('visible=true').first()).toHaveAttribute('aria-checked', 'true');
  // Leave forgets it: New language opens on its six steps again.
  await back(page).click();
  await text(page, 'Leave').click();
  await startNewLanguage(page);
  await expectOnScreen(page, '1 of 6 · Language');
  await expect(field(page, 'Its name')).toHaveValue('');
});

// On a slow Android tablet the six steps came 8 s after the tap: every later step's library reads started with them,
// several of them twice (decision 146, amended 2026-12-09).
test('SETUP-085 New language draws its six steps before it reads the library, then reads each list and document once', async ({ page }) => {
  // The screens opened first read their own documents one after the other: the language's study guides, its
  // template, then the template's versification. On the nightly's busy runner the last of them went out after New
  // language was tapped, and was counted as New language's read (LAN-436). Here each of those reads waits 1.5 s, or
  // until the tap, and the phone is slow from the tap on, as on that runner.
  let tapped: () => void = () => {};
  const tap = new Promise<void>((done) => { tapped = done; });
  await page.route('**/rest/v1/rpc/library_get_documents*', async (route) => {
    await Promise.race([tap, new Promise((done) => setTimeout(done, 1_500))]);
    await route.fallback();
  });
  // The library reads under way, and when one last started or ended.
  let reading = 0;
  let lastRead = Date.now();
  const library = (r: Request) => /\/rpc\/library_(get_documents|shared_items)/.test(r.url());
  const ended = (r: Request) => { if (library(r)) { reading--; lastRead = Date.now(); } };
  page.on('request', (r) => { if (library(r)) { reading++; lastRead = Date.now(); } });
  page.on('requestfinished', ended);
  page.on('requestfailed', ended);
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  // The first screens' reads have their answers, and none follows them, before New language opens.
  await expect.poll(() => reading === 0 && Date.now() - lastRead > 1_000, { timeout: 30_000 }).toBe(true);
  const lists: string[] = [];
  const documents: string[] = [];
  page.on('request', (r) => {
    const body = () => JSON.parse(r.postData() ?? '{}') as { p_kind?: string; p_offset?: number; p_hashes?: string[] };
    if (r.url().includes('/rpc/library_shared_items')) lists.push(`${body().p_kind} from ${body().p_offset}`);
    else if (r.url().includes('/rpc/library_get_documents')) documents.push(...(body().p_hashes ?? []));
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  tapped();
  await text(page, 'New language').click();
  await expectOnScreen(page, '6 steps', 'Language', 'Content', 'Divide into sections', 'Reference material', 'Review flow', 'People');
  expect([...lists, ...documents]).toEqual([]);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  // Once all six are in, the later steps' reads start without Start: each kind's list once, each document once.
  await expect.poll(() => lists.length, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(() => new Set(lists).size, { timeout: 15_000 }).toBeGreaterThanOrEqual(5);
  await page.waitForLoadState('networkidle');
  expect(lists.length).toBe(new Set(lists).size);
  expect(documents.length).toBe(new Set(documents).size);
  await primary(page).click();
  await expectOnScreen(page, '1 of 6 · Language');
});

/** Bible Brain answers 18 English Bibles and two French ones. */
async function manyBibles(page: Page): Promise<void> {
  const bible = (i: number, n: string, language: string, languageName: string) => ({
    bibleId: `${language.toUpperCase()}${i}`, name: n, abbreviation: `${language}${i}`, language, languageName,
    text: { OT: true, NT: true }, audio: { OT: false, NT: false }, timestamps: { OT: false, NT: false }
  });
  const lists: Record<string, unknown[]> = {
    eng: Array.from({ length: 18 }, (_, i) => bible(i, `English Bible ${i + 1}`, 'eng', 'English')),
    fra: [bible(0, 'Louis Segond 1910', 'fra', 'French'), bible(1, 'Bible en français courant', 'fra', 'French')]
  };
  await page.route('**/api/bible/bibles**', (route) => {
    const lang = new URL(route.request().url()).searchParams.get('lang') ?? '';
    return route.fulfill({ json: { bibles: lists[lang] ?? [] } });
  });
}

test('SETUP-087 Reference material: an open kind keeps its heading in view, and a team of two languages sees each language apart', async ({ page }) => {
  const w = world();
  const name = `Mike ${tag()}`;
  await manyBibles(page);
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await startNewLanguage(page);
  await field(page, 'Its name').fill(name);
  await primary(page).click();
  await expectOnScreen(page, `Which languages do ${name}'s translators use?`);
  await text(page, 'French').click();
  await primary(page).click();
  await bibleStep(page);
  await expectOnScreen(page, `What will help ${name}’s team?`, 'Resource languages', 'English', 'French');
  // Each language is a pill: × takes it off, + adds it again, on this screen.
  await button(page, 'Remove French').click();
  await expect(byId(page, 'material-source')).toContainText('0 of 18');
  await expect(button(page, 'Remove English')).toHaveCount(0);
  await addResourceLanguage(page, 'French');
  await expect(byId(page, 'material-source')).toContainText('0 of 20');
  await byId(page, 'material-source').click();
  // One part for each language, closed, each saying how many of its rows are ticked.
  await expect(byId(page, 'material-source-eng')).toHaveAccessibleName(/^English\. 0 of 18/);
  await expect(byId(page, 'material-source-fra')).toHaveAccessibleName(/^French\. 0 of 2/);
  await expectNotOnScreen(page, 'English Bible 1');
  await byId(page, 'material-source-eng').click();
  await expectOnScreen(page, 'English Bible 1', 'English Bible 18');
  // One language open shows alone: the other hides until it closes.
  await expect(page.getByTestId('material-source-fra').locator('visible=true')).toHaveCount(0);
  // Scrolled far down, the kind's heading stays at the top and the language's just under it.
  const kind = byId(page, 'material-source');
  const top = (await kind.boundingBox())!.y;
  await page.mouse.move(200, 600);
  await page.mouse.wheel(0, 1200);
  await expect.poll(async () => (await byId(page, 'material-source-eng').boundingBox())!.y).toBeLessThan(top);
  const head = (await kind.boundingBox())!;
  const lang = (await byId(page, 'material-source-eng').boundingBox())!;
  expect(head.y).toBeLessThan(top);
  expect(Math.abs(lang.y - (head.y + head.height))).toBeLessThan(4);
  await expect(page.getByText('English Bible 1', { exact: true }).locator('visible=true').first()).not.toBeInViewport();
  // A tap on the language's heading closes it, and the other language shows again.
  await byId(page, 'material-source-eng').click();
  await expect(byId(page, 'material-source-fra')).toBeVisible();
  await expectNotOnScreen(page, 'English Bible 18');
  // One tap on the kind's heading closes the kind.
  await byId(page, 'material-source-eng').click();
  await page.mouse.wheel(0, 1200);
  await kind.click();
  await expectNotOnScreen(page, 'English Bible 18');
  await byId(page, 'header-close').click();
});

test('SETUP-090 Reference material of a ready language: a long list of Bibles stays closed, so every kind is in sight', async ({ page }) => {
  const w = world();
  await manyBibles(page);
  await openAs(page, w, 'ADMIN');
  await languagePage(page, w, 'Alpha');
  await referenceMaterial(page);
  // Closed, each kind says how many of its rows are on, and all four fit on the screen.
  await expect(byId(page, 'material-source')).toHaveAccessibleName(/^Bibles\. 0 of 18/);
  for (const kind of ['guide', 'words', 'note']) await expect(byId(page, `material-${kind}`)).toBeInViewport();
  await expectNotOnScreen(page, 'English Bible 1');
  await openKind(page, 'source');
  await expectOnScreen(page, 'English Bible 1', 'English Bible 18');
  // Scrolled down, the heading stays in view, and one tap on it closes the list.
  await page.mouse.move(200, 600);
  await page.mouse.wheel(0, 1000);
  await expect(page.getByText('English Bible 1', { exact: true }).locator('visible=true').first()).not.toBeInViewport();
  await expect(byId(page, 'material-source')).toBeInViewport();
  await byId(page, 'material-source').click();
  await expectNotOnScreen(page, 'English Bible 18');
  // The page's own search shows what it finds at once, with nothing to open.
  await field(page, 'Search Bibles, guides, key words…').fill('Segond');
  await expectNotOnScreen(page, 'Louis Segond 1910');
  await field(page, 'Search Bibles, guides, key words…').fill('English Bible 7');
  await expectOnScreen(page, 'English Bible 7');
});

test('SETUP-093 Resource languages of a ready language: × takes one off and + adds one, on the same screen', async ({ page }) => {
  const w = world();
  await manyBibles(page);
  await openAs(page, w, 'ADMIN');
  await languagePage(page, w, 'Alpha');
  await referenceMaterial(page);
  await expectOnScreen(page, 'Resource languages', 'English');
  // The only language has no ×: a team always has one.
  await expect(button(page, /^Remove /)).toHaveCount(0);
  await addResourceLanguage(page, 'French');
  await expectToast(page, "Alpha's Bibles and guides are now in English and French");
  await expect(byId(page, 'material-source')).toContainText('0 of 20');
  // Any other language is found by typing it; one already chosen is not offered again.
  await byId(page, 'add-resource-language').click();
  await expect(byId(page, 'sheet').getByRole('button', { name: /^(English|French)\b/ })).toHaveCount(0);
  await byId(page, 'sheet-close').click();
  await button(page, 'Remove French').click();
  await expectToast(page, "Alpha's Bibles and guides are now in English");
  await expect(byId(page, 'material-source')).toContainText('0 of 18');
  await expectSent(page, w);
  await expectNothingRefused(page, w);
});

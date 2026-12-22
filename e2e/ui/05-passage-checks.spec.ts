// 05 The passage record (docs/ui-test-suite/05-passage-record.md): doing a
// check from the record and the record afterwards, feedback, setting aside,
// Something else?'s choices, notes, checks that already happened,
// checkpoints, drafts, and the version pages. These change passages, so this
// file has a world of its own. The review and recording screens belong to
// 06 REC and 07 REV: here a test checks the record's button opens them,
// then makes the review through the server as that person
// (05-passage-helpers actAs), and reads the record afterwards. Recording a
// part uses Chrome's fake microphone (06-recording-helpers).
import type { Browser, Page } from '@playwright/test';
import { back, button, byId, expect, expectSyncIdle, field, screenText, syncNow, tab, test, text, type AccountKey } from './support';
import { useRunWorld } from './reviewing-helpers';

import {
  actAs, closeSheet, expand, header, id, mainButton, myWork, openTeamRow, pageFor, passageAs, pathStep, recordAs, recordings, recordOn,
  recordOnePart, refreshRecord, sheet, sheetButtons, sheetText, somethingElse, sparePassages, teamRow, teamRows, unitOf, versionsPage,
  type Passage
} from './05-passage-helpers';

// One world for the run, kept when a failed test restarts the worker (reviewing-helpers.ts useRunWorld).
const world = useRunWorld('05-checks');
const nameOf = (who: AccountKey) => world().accounts[who].name;
const label = (p: Passage) => (typeof p === 'string' ? world().passages[p].label : p.label);
const take = (p: 'P-SUBMITTED' | 'P-NEEDS' | 'P-BT' | 'P-CHECK' | 'P-ASIDE' | 'P-DONE') => world().passages[p].takeId!;

async function toast(page: Page, message: string | RegExp): Promise<void> {
  await expect(byId(page, 'toast')).toBeVisible();
  await expect(byId(page, 'toast')).toContainText(message);
}

async function history(page: Page): Promise<string> {
  await versionsPage(page);
  await expand(page, 'History', /^Version \d+ published$|^Asked /);
  return screenText(page);
}

/** History's Undo on the newest entry that has one (newest first), then back to the record. No toast offers Undo (decision 134). */
async function undoFromHistory(page: Page, said: string | RegExp): Promise<void> {
  await history(page);
  await page.getByRole('button', { name: 'Undo', exact: true }).locator('visible=true').first().click();
  await toast(page, said);
  await byId(page, 'header-close').click();
}

/** The back translation screen: say one part with the fake microphone, then Done, whose sheet shows who listens next (decision 127). */
async function backTranslateOnePart(page: Page): Promise<void> {
  await button(page, 'Record part 1').click();
  await expect(button(page, 'Stop recording')).toBeVisible();
  // The microphone's voice file speaks 1.5 s in every 4 s; the takeover covers the parts while it records.
  await page.waitForTimeout(10_000); // sleep: the recorder shows no part until it stops, so only the voice file's loop length says when one was said
  await button(page, 'Stop recording').click();
  // Stopped, the session is still open (decision 129): its Done keeps the pieces, then the footer's Done sends the back translation on.
  await button(page, 'Done').click();
  await expect(text(page, 'Stopped')).toHaveCount(0);
  await expect(button(page, 'Done'), 'a part was said').toBeEnabled({ timeout: 45_000 });
  await button(page, 'Done').click();
  await expect(byId(page, 'sheet')).toBeVisible();
}

/** Spare passages for this file, set up once. */
let spares: { unitId: string; label: string }[] = [];
const spare = async (i: number) => {
  if (!spares.length) spares = await sparePassages(world(), 10, 10);
  return spares[i]!;
};

// ---- set-ups for a test that runs on a fresh world -----------------------------------------
// Playwright starts a new worker, and so a new world, after a failure. A test
// that needs what an earlier one left makes it through the server instead.

/** P-NEEDS at Version 2, as PASS-019 leaves it. */
async function needsAtV2(): Promise<void> {
  if ((await passageAs(world(), 'TRANS', 'P-NEEDS')).versions.length < 2) {
    await recordOn(world(), 'TRANS', 'P-NEEDS', { parts: 1, publish: true, note: 'Revised after Peer Review' });
  }
}

/** TRANS keeps two drafts of P-DONE, as PASS-031 and PASS-059 leave it. */
async function twoDraftsOnDone(): Promise<void> {
  const mine = async () => (await passageAs(world(), 'TRANS', 'P-DONE')).drafts.filter((d) => d.by === world().accounts.TRANS.id).length;
  while ((await mine()) < 2) await recordOn(world(), 'TRANS', 'P-DONE', { parts: 1, fresh: true });
}

/** P-CHECK's checkpoint moved past (`on`) or not. */
async function checkpointMovedPast(on: boolean): Promise<void> {
  const step = (await passageAs(world(), 'COORD', 'P-CHECK')).steps[2]!;
  if (on && !step.override) {
    await actAs(world(), 'COORD', (c) => c.depart({ commandId: id(), unitId: unitOf(world(), 'P-CHECK'), type: 'override', stepId: step.step.id, reason: 'Checked informally — will record it later' }));
  }
  if (!on && step.override) await actAs(world(), 'COORD', (c) => c.undoDeparture({ commandId: id(), departureId: step.override!.id }));
}

// ---- doing the check, and the record afterwards ---------------------------------------------

test('PASS-016 Do the check, and the record afterwards', async ({ browser }) => {
  const L = label('P-SUBMITTED');
  const page = await recordAs(browser, world(), 'REV', 'P-SUBMITTED');
  expect(await mainButton(page)).toBe('Do the peer check');
  await byId(page, 'primary-action').click();
  await expect(header(page)).toHaveText(L);
  await expect(text(page, 'Peer check')).toBeVisible();
  await byId(page, 'header-close').click();
  // The verdict itself is 07 REV's screen: REV gives it through the server, carrying the request.
  const p = await passageAs(world(), 'REV', 'P-SUBMITTED');
  const request = p.openRequests.find((r) => r.kindId === 'peer')!;
  await actAs(world(), 'REV', (c) => c.recordReview({ commandId: id(), takeIds: [take('P-SUBMITTED')], kindId: 'peer', outcome: 'looks_good', via: 'app', requestId: request.id }));
  await refreshRecord(page, world(), 'P-SUBMITTED');
  expect((await teamRows(page))[0]).toBe('Peer check, looks good');
  await openTeamRow(page, 'Peer check');
  expect(await sheetText(page)).toContain('Peer check Looks good · You');
  await expect(sheet(page).getByLabel('Not yet')).toBeVisible();
  await closeSheet(page);
  expect(await myWork(page)).not.toContain(L);
});

test('PASS-017 REV Back-translate it, and the record afterwards', async ({ browser }) => {
  const L = label('P-BT');
  const page = await recordAs(browser, world(), 'REV', 'P-BT');
  expect(await mainButton(page)).toBe('Back-translate it');
  await byId(page, 'primary-action').click();
  await expect(header(page)).toHaveText(L);
  expect(await screenText(page)).toContain('Back translation · into English');
  await backTranslateOnePart(page);
  const all = await screenText(page);
  // Fixed (2026-10-12): REV cannot ask, so Done offers no check to ask for: it just finishes.
  expect(all.toLowerCase()).not.toContain('next check');
  await expect(byId(page, 'primary-action')).toHaveText('Finish the back translation');
  await byId(page, 'primary-action').click();
  await toast(page, 'Back translation published.');
  await expect(header(page)).toHaveText(L);
  expect((await teamRows(page)).slice(0, 2)).toEqual(['Peer check, looks good', 'Record Alpha to English back translation, made']);
});

test('PASS-017 TREV Back-translate it, and is offered the next check', async ({ browser }) => {
  // TREV, who may ask, is offered the next check after back-translating (a spare passage, its Peer check done).
  const s = await spare(0);
  await recordOn(world(), 'TRANS', s, { parts: 2, publish: true });
  const v1 = (await passageAs(world(), 'REV', s)).latest!.takeId;
  await actAs(world(), 'REV', (c) => c.recordReview({ commandId: id(), takeIds: [v1], kindId: 'peer', outcome: 'looks_good', via: 'app' }));
  const t = await recordAs(browser, world(), 'TREV', s);
  expect(await mainButton(t)).toBe('Back-translate it');
  await byId(t, 'primary-action').click();
  await backTranslateOnePart(t);
  expect((await screenText(t)).toLowerCase()).toContain('next check community check');
  await expect(byId(t, 'primary-action')).toHaveText(/^Ask /);
});

test('PASS-018 Hear the feedback @p0', async ({ browser }) => {
  const L = label('P-NEEDS');
  const rev = nameOf('REV');
  const page = await recordAs(browser, world(), 'TRANS', 'P-NEEDS');
  await byId(page, 'primary-action').click();
  await expect(header(page)).toHaveText(L);
  await expect(byId(page, 'header-close')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Report/ }).locator('visible=true').first()).toBeVisible();
  const all = await screenText(page);
  expect(all).toContain(`Peer check · needs changes`);
  expect(all).toMatch(new RegExp(`${rev} .+ · Version 1`));
  expect(all).toContain(`${rev}'s feedback`);
  expect(all).toContain('“Verse 18 is too fast”');
  await expect(byId(page, 'primary-action')).toHaveText('Record a fix');
  await expect(button(page, 'Keep it, say why')).toBeVisible();
  await button(page, 'Hear Version 1, the version they heard').click();
  await expect(header(page)).toHaveText('Version 1');
});

test('PASS-019 Record a fix', async ({ browser }) => {
  const L = label('P-NEEDS');
  const page = await recordAs(browser, world(), 'TRANS', 'P-NEEDS');
  await byId(page, 'primary-action').click();
  await byId(page, 'primary-action').click();
  await expect(byId(page, 'record-button')).toBeVisible();
  await recordOnePart(page);
  await byId(page, 'publish-button').click();
  // Answered feedback keeps the check open (decisions.md 96): Done offers the peer check again, and says so (LAN-200).
  expect((await screenText(page)).toLowerCase()).toContain('next check peer check');
  await expect(byId(page, 'primary-action')).toHaveText('Ask the Peer check team again');
  await button(page, "Done, don't ask anyone").click();
  await toast(page, 'Version 2 published.');
  await expect(header(page)).toHaveText(L);
  const path = await screenText(page);
  expect(path).not.toContain('Hear the feedback');
  expect(path).not.toContain('Fix it, or keep it and say why');
  await openTeamRow(page, 'Peer check');
  expect(await sheetText(page)).toContain('Feedback answered');
  await closeSheet(page);
  expect(await history(page)).toMatch(/Revised after (the )?Peer check/i);
});

test('PASS-020 Keep it, say why, and Undo from History', async ({ browser }) => {
  const s = await spare(1);
  await recordOn(world(), 'TRANS', s, { parts: 2, publish: true });
  const v1 = (await passageAs(world(), 'REV', s)).latest!.takeId;
  await actAs(world(), 'REV', (c) => c.recordReview({ commandId: id(), takeIds: [v1], kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Too fast here' }));
  const page = await recordAs(browser, world(), 'TRANS', s);
  await byId(page, 'primary-action').click();
  await button(page, 'Keep it, say why').click();
  const all = await screenText(page);
  expect(all).toContain(`Keep it as it is? Say why. ${nameOf('REV')} and the team will hear it.`);
  await expect(button(page, 'Tap and say why')).toBeVisible();
  await expect(byId(page, 'primary-action')).toHaveText('Keep it');
  await expect(byId(page, 'primary-action')).toBeDisabled();
  await field(page, 'Or type it').fill('The pace is right for our listeners');
  await byId(page, 'primary-action').click();
  await toast(page, 'Kept · your reason is on the record');
  await expect(header(page)).toHaveText(s.label);
  await expect(pathStep(page, 'Hear the feedback')).toHaveCount(0);
  await undoFromHistory(page, 'Undone — the feedback is waiting again');
  await expect(pathStep(page, 'Hear the feedback')).toBeVisible();
});

// ---- the step sheet ----------------------------------------------------------------------------

/** PASS-023 for one role: sets Back translation aside on P-SUBMITTED with a reason, then undoes it from History. */
async function setAsideThenUndo(browser: Browser, who: AccountKey): Promise<Page> {
  const page = await recordAs(browser, world(), who, 'P-SUBMITTED');
  // Still to come, the row says only its number and name: no status (PASS-068 on the phone finds it so).
  await expect(teamRow(page, 'Back translation')).toHaveAttribute('aria-label', /^\d+\. Record Alpha to English back translation$/);
  await openTeamRow(page, 'Back translation');
  // The Back translation's own Set aside is the last button of the sheet.
  await sheet(page).getByRole('button', { name: 'Set aside' }).last().click();
  await expect(text(page, 'Set aside Back translation?')).toBeVisible();
  const all = await sheetText(page);
  expect(all).toContain('The flow suggests this step. Setting it aside is fine — say why so the next person understands.');
  for (const r of ['No one available for this right now', 'Another review already covered this', 'Not needed for this passage']) expect(all, r).toContain(r);
  const confirm = sheet(page).getByRole('button', { name: 'Set aside', exact: true }).last();
  await expect(confirm).toBeDisabled();
  await sheet(page).getByRole('button', { name: 'Not needed for this passage' }).click();
  await confirm.click();
  await toast(page, 'Back translation set aside · reason saved');
  await expect(teamRow(page, 'Back translation')).toHaveAttribute('aria-label', /^\d+\. Record Alpha to English back translation, /);
  await undoFromHistory(page, "Brought back — it's a suggested step again");
  await openTeamRow(page, 'Back translation');
  expect(await sheetText(page)).not.toContain('Set aside: Not needed for this passage');
  await closeSheet(page);
  return page;
}

test('PASS-023 TRANS Set a check aside, with a reason, and Undo from History @p0', async ({ browser }) => {
  const page = await setAsideThenUndo(browser, 'TRANS');
  expect(await history(page)).toMatch(/Back translation set aside .*brought back/);
});
test('PASS-023 REV Set a check aside, with a reason, and Undo from History @p0', async ({ browser }) => { await setAsideThenUndo(browser, 'REV'); });
test('PASS-023 COORD Set a check aside, with a reason, and Undo from History @p0', async ({ browser }) => { await setAsideThenUndo(browser, 'COORD'); });

/** PASS-025 for one role: History shows P-ASIDE's set-aside Community check, with Undo for all but VIEW. */
async function seesSetAside(browser: Browser, who: AccountKey): Promise<Page> {
  const coord = nameOf('COORD');
  const page = await recordAs(browser, world(), who, 'P-ASIDE');
  const all = await history(page);
  expect(all).toMatch(new RegExp(`Community check set aside ${coord === nameOf(who) ? 'You' : coord} · .+ — No community meeting this month`));
  const undo = page.getByRole('button', { name: 'Undo', exact: true }).locator('visible=true');
  expect(await undo.count()).toBe(who === 'VIEW' ? 0 : 1);
  return page;
}

for (const who of ['REV', 'TREV', 'COORD', 'LADMIN', 'VIEW'] as AccountKey[]) {
  test(`PASS-025 ${who} sees the set-aside step in History${who === 'VIEW' ? ', without Undo' : ''}`, async ({ browser }) => { await seesSetAside(browser, who); });
}

test('PASS-025 TRANS Bring back a set-aside step from History', async ({ browser }) => {
  const page = await seesSetAside(browser, 'TRANS');
  await page.getByRole('button', { name: 'Undo', exact: true }).locator('visible=true').first().click();
  await toast(page, "Brought back — it's a suggested step again");
  await byId(page, 'header-close').click();
  await expect(teamRow(page, 'Community check')).not.toHaveAttribute('aria-label', /^\d+\. Community check, set aside$/);
  // Resets: set it aside again.
  await actAs(world(), 'COORD', (c) => c.depart({ commandId: id(), unitId: unitOf(world(), 'P-ASIDE'), type: 'skip', kindId: 'community', reason: 'No community meeting this month' }));
});

// ---- Something else? ---------------------------------------------------------------------------

test('PASS-030 Set a check aside, from Something else?', async ({ browser }) => {
  const s = await spare(2);
  await recordOn(world(), 'TRANS', s, { parts: 2, publish: true });
  const page = await recordAs(browser, world(), 'TREV', s);
  await somethingElse(page);
  // Named for what it does, with the skip mark: "Not now" only closes the Ask page (UI audit, finding 88).
  await button(page, /^Set the peer check aside/).click();
  await expect(text(page, 'Set aside Peer check?')).toBeVisible();
  await sheet(page).getByRole('button', { name: 'No one available for this right now' }).click();
  await sheet(page).getByRole('button', { name: 'Set aside', exact: true }).last().click();
  await toast(page, 'Peer check set aside · reason saved');
  // It stays on Something else? (the same on every platform).
  await expect(header(page)).toHaveText('Something else?');
  // The toast has no Undo (decision 134): History's Undo brings the check back.
  await byId(page, 'header-close').click();
  await undoFromHistory(page, "Brought back — it's a suggested step again");
  await expect(teamRow(page, 'Peer check')).not.toHaveAttribute('aria-label', /^\d+\. Peer check, set aside$/);
});

test('PASS-031 Record a new version, or continue', async ({ browser }) => {
  const page = await recordAs(browser, world(), 'TRANS', 'P-DONE');
  await somethingElse(page);
  await button(page, /^Record a new version/).click();
  await expect(byId(page, 'record-button')).toBeVisible();
  await recordOnePart(page);
  await byId(page, 'header-close').click();
  await expect(header(page)).toHaveText('Something else?');
  await expect(button(page, /^Continue recording/)).toBeVisible();
  // Feedback that is TRANS's to answer: neither option.
  const s = await spare(3);
  await recordOn(world(), 'TRANS', s, { parts: 2, publish: true });
  const v1 = (await passageAs(world(), 'REV', s)).latest!.takeId;
  await actAs(world(), 'REV', (c) => c.recordReview({ commandId: id(), takeIds: [v1], kindId: 'peer', outcome: 'needs_changes', via: 'app', comment: 'Slower' }));
  const f = await recordAs(browser, world(), 'TRANS', s);
  await somethingElse(f);
  const all = await screenText(f);
  expect(all).not.toContain('Record a new version');
  expect(all).not.toContain('Continue recording');
});

test('PASS-032 TRANS Add a note', async ({ browser }) => {
  const page = await recordAs(browser, world(), 'TRANS', 'P-SUBMITTED');
  await somethingElse(page);
  await button(page, 'Add a note').click();
  const all = await sheetText(page);
  expect(all).toContain('On the whole passage. It follows the passage into reviews and later versions.');
  expect(all).toContain('Say it');
  const save = sheet(page).getByRole('button', { name: 'Add note' });
  await expect(save).toBeDisabled();
  await sheet(page).getByPlaceholder('Or type it').fill('Watch the names in verse 12');
  await save.click();
  await toast(page, 'Note added — it follows this passage');
});

test('PASS-032 TREV The note is in History', async ({ browser }) => {
  // TRANS's note (the test before) has left TRANS's device, then TREV's pulls it.
  const trans = await pageFor(browser, world(), 'TRANS');
  await syncNow(trans);
  await expectSyncIdle(trans);
  const t = await recordAs(browser, world(), 'TREV', 'P-SUBMITTED');
  await syncNow(t);
  await expectSyncIdle(t);
  const h = await history(t);
  expect(h).toMatch(new RegExp(`Note · Whole passage ${nameOf('TRANS')} · .+ — Watch the names in verse 12`));
  await expect(t.getByRole('button', { name: /^Report/ }).locator('visible=true').first()).toBeVisible();
});

test('PASS-032 REV May add a note', async ({ browser }) => {
  const r = await recordAs(browser, world(), 'REV', 'P-SUBMITTED');
  await somethingElse(r);
  await expect(button(r, 'Add a note')).toBeVisible();
});

// ---- already happened ----------------------------------------------------------------------------

test('PASS-047 A check that happened outside the app: Looks good', async ({ browser }) => {
  const s = await spare(4);
  await recordOn(world(), 'TRANS', s, { parts: 2, publish: true });
  await actAs(world(), 'TRANS', (c) => c.ask({ commandId: id(), unitId: s.unitId, what: 'review', kindId: 'peer', profileId: world().accounts.TREV.id }));
  const page = await recordAs(browser, world(), 'TRANS', s);
  await openTeamRow(page, 'Peer check');
  await sheet(page).getByRole('button', { name: 'Already happened' }).first().click();
  await expect(header(page)).toHaveText(s.label);
  expect(await screenText(page)).toContain('Peer check · already happened');
  await expect(byId(page, 'header-close')).toBeVisible();
  await byId(page, 'header-close').click();
  // Saving it is 07 REV's screen: TRANS logs it through the server.
  const v1 = (await passageAs(world(), 'TRANS', s)).latest!.takeId;
  await actAs(world(), 'TRANS', (c) => c.recordReview({ commandId: id(), takeIds: [v1], kindId: 'peer', outcome: 'looks_good', via: 'logged', givenBy: 'Peter Lual' }));
  await refreshRecord(page, world(), s);
  expect((await teamRows(page))[0]).toBe('Peer check, looks good');
  expect(await myWork(await pageFor(browser, world(), 'TREV'))).not.toContain(s.label);
});

test('PASS-048 A check that happened outside the app: Needs changes', async ({ browser }) => {
  const s = await spare(5);
  await recordOn(world(), 'TRANS', s, { parts: 2, publish: true });
  const page = await recordAs(browser, world(), 'REV', s);
  await openTeamRow(page, 'Community check');
  await sheet(page).getByRole('button', { name: 'Already happened' }).click();
  expect(await screenText(page)).toContain('Community check · already happened');
  await byId(page, 'header-close').click();
  const v1 = (await passageAs(world(), 'REV', s)).latest!.takeId;
  await actAs(world(), 'REV', (c) => c.recordReview({ commandId: id(), takeIds: [v1], kindId: 'community', outcome: 'needs_changes', via: 'logged', people: 12, comment: 'Listeners asked who the host was' }));
  await refreshRecord(page, world(), s);
  expect((await teamRows(page))[2]).toBe('Community check, needs changes');
  const t = await recordAs(browser, world(), 'TRANS', s);
  expect(await mainButton(t)).toBe('Hear the feedback');
});

test('PASS-049 Add details: where, on this passage only (decision 128)', async ({ browser }) => {
  const s = await spare(6);
  await recordOn(world(), 'TRANS', s, { parts: 1, publish: true });
  const page = await recordAs(browser, world(), 'TRANS', s);
  await openTeamRow(page, 'Peer check');
  await sheet(page).getByRole('button', { name: 'Already happened' }).first().click();
  await text(page, 'Add details').click();
  // Section labels show in capitals, so the sheet is read without case.
  const details = (await sheetText(page)).toLowerCase();
  expect(details).toContain('record a retelling');
  // A review goes on its own passage: the session's other passages each get theirs there.
  expect(details).not.toContain('also covered in this session');
  await closeSheet(page);
  await byId(page, 'header-close').click();
  const v1 = (await passageAs(world(), 'TRANS', s)).latest!.takeId;
  await actAs(world(), 'TRANS', (c) => c.recordReview({ commandId: id(), takeIds: [v1], kindId: 'peer', outcome: 'looks_good', via: 'logged', place: 'Bor church, after service' }));
  await refreshRecord(page, world(), s);
  expect((await teamRows(page))[0]).toBe('Peer check, looks good');
  expect(await history(page)).toContain('Bor church, after service');
});

test('PASS-050 A back translation that happened outside the app', async ({ browser }) => {
  const page = await recordAs(browser, world(), 'REV', 'P-SUBMITTED');
  await openTeamRow(page, 'Back translation');
  await sheet(page).getByRole('button', { name: 'Already happened' }).last().click();
  expect(await screenText(page)).toContain('Back translation · already happened');
  await byId(page, 'header-close').click();
  const [card] = await recordings(world(), 'REV', 1);
  await actAs(world(), 'REV', (c) => c.produceContent({ commandId: id(), fromTakeId: take('P-SUBMITTED'), kindId: 'bt', cards: [card!], via: 'logged' }));
  await refreshRecord(page, world(), 'P-SUBMITTED');
  expect((await teamRows(page))[1]).toBe('Record Alpha to English back translation, made');
});

// ---- checkpoints -------------------------------------------------------------------------------

test('PASS-053 A check logged afterwards never clears a checkpoint', async ({ browser }) => {
  const page = await recordAs(browser, world(), 'TRANS', 'P-CHECK');
  await openTeamRow(page, 'Consultant check');
  await sheet(page).getByRole('button', { name: 'Already happened' }).click();
  expect(await screenText(page)).toContain('Consultant check · already happened');
  await byId(page, 'header-close').click();
  await actAs(world(), 'TRANS', (c) => c.recordReview({ commandId: id(), takeIds: [take('P-CHECK')], kindId: 'consultant', outcome: 'looks_good', via: 'logged',
    answers: { [world().consultantQuestionId]: 'Yes' } }));
  await refreshRecord(page, world(), 'P-CHECK');
  // Fixed (2026-10-12): the row no longer reads "looks good" for a logged check at a checkpoint.
  expect((await teamRows(page)).slice(3)).toEqual(['Consultant check', 'Final approval']);
  // It still happened, so it is asked for again (LAN-200).
  expect(await mainButton(page)).toBe('Ask for the consultant check again');
});

test('PASS-054 Move past a checkpoint, with a reason @p0', async ({ browser }) => {
  const page = await recordAs(browser, world(), 'COORD', 'P-CHECK');
  await somethingElse(page);
  // Polled: on a busy runner the sheet can open before P-CHECK's takes arrive, and then lists only what an unrecorded passage offers (PR 259's CI, 2026-10-28).
  await expect.poll(() => screenText(page)).toContain('Move past a checkpoint Consultant check is a must-pass step. Say why, and it\'s on the record');
  await byId(page, 'header-close').click();
  await openTeamRow(page, 'Consultant check');
  await sheet(page).getByRole('button', { name: 'Move past this checkpoint…' }).click();
  await expect(text(page, 'Move past the checkpoint?')).toBeVisible();
  const all = await sheetText(page);
  expect(all).toContain("Checkpoints are the flow's hard stops. Your reason is recorded with your name, and anyone can see it on the record.");
  expect(all).toContain('Consultant visit is months away; church needs it now');
  expect(all).toContain('Checked informally — will record it later');
  const confirm = sheet(page).getByRole('button', { name: 'Move past checkpoint', exact: true });
  await expect(confirm).toBeDisabled();
  await sheet(page).getByRole('button', { name: 'Consultant visit is months away; church needs it now' }).click();
  await confirm.click();
  await toast(page, 'Moved past the checkpoint · reason saved');
  // Fixed (2026-10-12): the rows say it was moved past, and the step after it is next.
  // Moved past says why, with an amber flag rather than a pass's green tick (UI audit, finding 86).
  await expect.poll(async () => (await teamRows(page)).slice(3)).toEqual(['Consultant check, moved past · Consultant visit is months away; church needs it now', 'Final approval']);
  await openTeamRow(page, 'Consultant check');
  expect(await sheetText(page)).toContain('Checkpoint moved past, with a reason — later steps can go ahead. Undo it from History.');
  await closeSheet(page);
  await openTeamRow(page, 'Final approval');
  expect(await sheetButtons(page)).toContain('Review it now');
  await closeSheet(page);
  expect(await history(page)).toMatch(/Moved past a checkpoint You · .+ — Consultant visit is months away; church needs it now/);
  // The way back is History's Undo (PASS-056); the toast has none (decision 134).
  await expect(page.getByRole('button', { name: 'Undo', exact: true }).locator('visible=true').first()).toBeVisible();
  const t = await recordAs(browser, world(), 'TRANS', 'P-CHECK');
  expect(await mainButton(t)).toBe('Ask for the final approval');
});

test('PASS-056 Undo moving past a checkpoint', async ({ browser }) => {
  await checkpointMovedPast(true);
  const page = await recordAs(browser, world(), 'COORD', 'P-CHECK');
  await history(page);
  await page.getByRole('button', { name: 'Undo', exact: true }).locator('visible=true').first().click();
  await toast(page, 'The checkpoint is back — later steps wait for it again');
  await expect.poll(() => screenText(page)).toMatch(/Moved past a checkpoint .*brought back/);
  await byId(page, 'header-close').click();
  await expect.poll(async () => (await teamRows(page))[4]).toBe('Final approval');
  // Decided (2026-10-13): taking back an override needs Override checkpoints, as making one does.
  // TRANS sees no Undo on it, and the server refuses it from TRANS anyway.
  const stepId = (await passageAs(world(), 'COORD', 'P-CHECK')).steps[2]!.step.id;
  const [made] = await actAs(world(), 'COORD', (c) => c.depart({ commandId: id(), unitId: unitOf(world(), 'P-CHECK'), type: 'override', stepId, reason: 'Checked informally — will record it later' }));
  const departureId = (made!.payload as { departureId: string }).departureId;
  const t = await recordAs(browser, world(), 'TRANS', 'P-CHECK');
  await history(t);
  await expect(text(t, /Moved past a checkpoint/).first()).toBeVisible();
  // The override is the newest entry, and the next entry follows its line with no Undo between. TRANS has
  // Undo elsewhere in History: on the consultant check they logged themselves, earlier in this file.
  expect(await screenText(t)).toMatch(new RegExp(`History .*Moved past a checkpoint ${nameOf('COORD')} · Just now — Checked informally — will record it later Moved past a checkpoint `));
  await expect(actAs(world(), 'TRANS', (c) => c.undoDeparture({ commandId: id(), departureId }), 'TRANS undoes an override'))
    .rejects.toThrow(/may not emit v1\.DepartureUndone/);
  // COORD brings it back, so the checkpoint holds for the tests after this one.
  await actAs(world(), 'COORD', (c) => c.undoDeparture({ commandId: id(), departureId }));
});

test('PASS-057 No setting aside at a checkpoint', async ({ browser }) => {
  await checkpointMovedPast(false);
  const page = await recordAs(browser, world(), 'TRANS', 'P-CHECK');
  await somethingElse(page);
  // Fixed (2026-10-12): no setting aside at a checkpoint; only an override moves past one.
  expect(await screenText(page)).not.toMatch(/Set the .+ aside/);
});

// ---- versions and history ------------------------------------------------------------------------

test('PASS-059 Several drafts of one passage', async ({ browser }) => {
  // P-DONE has TRANS's draft from PASS-031; a second, from Versions → New version.
  const page = await recordAs(browser, world(), 'TRANS', 'P-DONE');
  await versionsPage(page);
  await byId(page, 'primary-action').click();
  await expect(byId(page, 'record-button')).toBeVisible();
  await recordOnePart(page);
  await byId(page, 'header-close').click();
  await refreshRecord(page, world(), 'P-DONE');
  await somethingElse(page);
  await button(page, /^Continue recording/).click();
  // Opened to pick, the page asks which draft: the newest is the big button, a tap on a draft opens it,
  // and a new version is the quiet way (UI audit, finding 89).
  await expect(header(page)).toHaveText('Which draft?');
  const all = await screenText(page);
  expect(all).toMatch(/Your drafts Draft 1 .*Saved .*Draft 2 .*Saved/i);
  await expect(byId(page, 'primary-action')).toHaveText('Continue Draft 2');
  await expect(button(page, 'New version')).toBeVisible();
  await button(page, 'Open Draft 2').click();
  await expect(text(page, /^Draft 2/)).toBeVisible();
  await byId(page, 'header-close').click();
  // An unstarted passage with two drafts: the main button and the Record step both open the picker.
  const s = await spare(8);
  await recordOn(world(), 'TRANS', s, { parts: 1 });
  const p = await recordAs(browser, world(), 'TRANS', s);
  expect(await mainButton(p)).toBe('Continue recording');
  await versionsPage(p);
  await byId(p, 'primary-action').click();
  await recordOnePart(p);
  await byId(p, 'header-close').click();
  await refreshRecord(p, world(), s);
  await byId(p, 'primary-action').click();
  await expect(header(p)).toHaveText('Which draft?');
  await byId(p, 'header-close').click();
  // Fixed (2026-10-12): the Record step picks too, like the main button.
  await pathStep(p, 'Record').click();
  await expect(header(p)).toHaveText('Which draft?');
});

test('PASS-060 Delete a draft, asked first', async ({ browser }) => {
  await twoDraftsOnDone();
  const page = await recordAs(browser, world(), 'TRANS', 'P-DONE');
  await versionsPage(page);
  // A whole draft is never one tap from gone (LAN-83): the sheet asks, and Cancel keeps it.
  await button(page, 'Delete Draft 1').click();
  await expect(text(page, 'Delete Draft 1?')).toBeVisible();
  await button(page, 'Cancel').click();
  await expect(text(page, 'Your drafts')).toBeVisible();
  await button(page, 'Delete Draft 1').click();
  await expect(text(page, 'Delete Draft 1?')).toBeVisible();
  await page.getByRole('button', { name: 'Delete Draft 1', exact: true }).locator('visible=true').last().click();
  await toast(page, 'Draft 1 deleted.');
  await expect(text(page, 'Your draft')).toBeVisible();
});

test('PASS-069 An admin deletes a version someone else published', async ({ browser }) => {
  // An admin clears work that should not count, whoever published it, so the passage shows as not started (decision 124, amended 2026-11-13).
  const s = await spare(9);
  if (!(await passageAs(world(), 'TRANS', s)).recorded) await recordOn(world(), 'TRANS', s, { parts: 1, publish: true });
  const page = await recordAs(browser, world(), 'ADMIN', s);
  await versionsPage(page);
  await button(page, 'Delete Version 1').click();
  await expect(text(page, 'Delete Version 1?')).toBeVisible();
  await page.getByRole('button', { name: 'Delete Version 1', exact: true }).locator('visible=true').last().click();
  await toast(page, 'Version 1 deleted.');
  await expect.poll(async () => (await passageAs(world(), 'ADMIN', s)).recorded, { timeout: 30_000 }).toBe(false);
});

test('PASS-061 Reviews by version', async ({ browser }) => {
  await needsAtV2();
  const page = await recordAs(browser, world(), 'TRANS', 'P-NEEDS');
  await versionsPage(page);
  expect(await screenText(page)).toMatch(/Reviews by version \d+ reviews? across 2 versions/);
  await expand(page, 'Reviews by version', 'Feedback answered');
  await expect(button(page, 'Open Version 2')).toBeVisible();
  await expect(button(page, 'Open Version 1')).toBeVisible();
  const legend = await screenText(page);
  for (const l of ['Looks good', 'Needs changes', 'Feedback answered', 'Asked', 'Set aside', 'Back translation recorded']) expect(legend, l).toContain(l);
  await button(page, `Peer check from ${nameOf('REV')}`).click();
  await expect(header(page)).toHaveText('Peer check');
  await back(page).click();
  await button(page, 'Open Version 1').click();
  await expect(header(page)).toHaveText('Version 1');
});

test('PASS-064 A version (Version 2, after a fix)', async ({ browser }) => {
  await needsAtV2();
  const page = await recordAs(browser, world(), 'TRANS', 'P-NEEDS');
  await pathStep(page, 'Record').click();
  await expect(header(page)).toHaveText('Version 2');
  const all = await screenText(page);
  expect(all).toMatch(/What changed Revised after (the )?Peer (Review|check)/i);
  await button(page, `In response to the Peer check from ${nameOf('REV')}`).or(text(page, `In response to the Peer check from ${nameOf('REV')}`)).first().click();
  await expect(header(page)).toHaveText('Peer check');
  void field;
});

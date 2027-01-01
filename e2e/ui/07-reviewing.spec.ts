// 07 · Reviewing (docs/ui-test-suite/07-reviewing.md): Review it (Listen,
// Questions, Decide, What should change?), back translation, and the
// translator answering feedback. One world for the file; tests run in ID
// order, and each brings the passages it uses to the state its
// Preconditions name, through the real server as the person who would.
//
// Passages here (the world's own; other files have theirs):
// - P-SUBMITTED: REV-001, 002 and 075 (nothing sent), REV-003 (looks good), then Version 2 for REV-011's Background.
// - P-Q1: Version 1 (REV-004/005 needs changes), kept in REV-043/044, fixed in REV-048.
// - P-Q2: Versions 1 and 2 (2 said by voice): REV-006 needs changes, REV-042 fix (Version 3), REV-045 keep.
// - P-Q3: Version 1: REV-007 needs changes with a retelling; back translation REV-034 to 039; REV-046.
// - P-NEW: Versions 1 and 2 (2 typed "Added verse 9 again, slower"): REV-008, REV-010, REV-024 (nothing sent).
// - P-ASIDE: REV-009 (who is listening, looks good).
// - P-S: Versions 1 and 2 (2 said by voice): REV-010, then REV-022 offline.
// - P-CHECK: questions REV-012 to 018; REV-017 saves the consultant check.
// - P-Q4: asked of REV before any version (REV-021). P-T: TREV's own (REV-030). P-BT: REV-031/032. P-NEEDS: REV-029, REV-040/041.
// - P-DRAFT: published and asked of REV in REV-049, which approves and takes it back three ways.
// - A passage nobody recorded: REV-050 (notes on the check's help, a key word, a reply).
// - A passage of one chapter nobody recorded: REV-060 (a hold on a part, put on a verse, then on a key word).
// - REV-052 to 056 (LAN-317): each a passage nobody recorded, with a version REV's device does not hold.
// - REV-074 (LAN-505): a passage nobody recorded, with TRANS's Version 1, reviewed across an update's restart.
import type { Page } from '@playwright/test';
import { asPhone } from '../asPhone';
import {
  back, button, byId, deviceEvents, expect, expectNothingRefused, expectSent, field, primary,
  screenText, tab, test, text
} from './support';
import { deletePart, publishButton, recordButton, recordParts, undoButton } from './06-recording-helpers';
import {
  act, ask, device, doCheck, holdToNote, langAs, offerExampleGuides, open, openFeedback, openLabel, openRecord, partRow, passageNow, publishVersion, recordNotUploaded, reviewLatest, reviewNotUploaded, sawToast, toTabs,
  unitByLabel, untouchedPassage, recordedFor, useRunWorld, visible
} from './reviewing-helpers';
import { clientAs, send } from './fixture';
import { cardVerseEvents, checkHelpSpecs, commands, derivePassage } from '@langquest-next/core';
import { randomUUID } from 'node:crypto';
import { caughtUp, keepOnDevice } from './sync-helpers';
import { catalog, en, roomBeside, say as words } from './account-helpers';
import { cutOff } from './17-a11y-helpers';
import { closeSheet, openTeamRow, sheet } from './05-passage-helpers';

// One world for the run, kept when a failed test restarts the worker (reviewing-helpers.ts useRunWorld).
const world = useRunWorld('07-reviewing', async (w) => {
  await publishVersion(w, 'TRANS', 'P-Q1');
  await publishVersion(w, 'TRANS', 'P-Q2');
  await publishVersion(w, 'TRANS', 'P-Q2', { parts: 1, voiceNote: true });
  await publishVersion(w, 'TRANS', 'P-Q3');
  await publishVersion(w, 'TRANS', 'P-NEW');
  await publishVersion(w, 'TRANS', 'P-NEW', { parts: 1, note: 'Added verse 9 again, slower' });
  await publishVersion(w, 'TRANS', 'P-S');
  await publishVersion(w, 'TRANS', 'P-S', { parts: 1, voiceNote: true });
  await publishVersion(w, 'TREV', 'P-T');
  await ask(w, 'COORD', 'P-T', { kindId: 'peer', profile: 'TREV' });
  await ask(w, 'COORD', 'P-Q4', { kindId: 'peer', profile: 'REV' });
});

const TOM = 'Tom Translator';
const JOHN = 'John 3:9–21';
const TOM_FIRST = 'Tom';
const RITA = 'Rita Reviewer';
const label = (k: Parameters<typeof openRecord>[2]) => world().passages[k].label;

/** Open a passage as `who` and start its check from the record's main button. */
async function startCheck(page: Page, key: Parameters<typeof openRecord>[2], check = 'peer'): Promise<void> {
  await openRecord(page, world(), key);
  await doCheck(page, check).click();
  await expect(text(page, 'Listen')).toBeVisible();
  // A fresh device names people once their profiles arrive ("Amber Square" until then); the toasts name them.
  await expect(text(page, /^Version \d+ · recorded by (you|Tom|Trevor)$/)).toBeVisible();
}


/** Tap a big microphone, let the file voice speak, then stop. */
async function speakInto(page: Page, mic: string, ms = 3500): Promise<void> {
  await button(page, mic).click();
  await expect(button(page, 'Stop recording')).toBeVisible();
  await recordedFor(page, Math.ceil(ms / 1000));
  await button(page, 'Stop recording').click();
}

const eventCount = async (page: Page) => (await deviceEvents(page, world().languages.A.orgId, world().languages.A.languageId)).length;

// ---- Review it: Listen -------------------------------------------------------------------

test('REV-001 "Do the peer check" opens Review it on Listen', async ({ page }) => {
  await open(page, world(), 'REV');
  await openRecord(page, world(), 'P-SUBMITTED');
  // Decision 91: "check" is the one word for a review stage on every screen.
  await expect(primary(page)).toHaveText(/^Do the peer check$/);
  const before = await eventCount(page);
  await doCheck(page, 'peer').click();
  await expect(text(page, label('P-SUBMITTED'))).toBeVisible();
  await expect(text(page, 'Peer check')).toBeVisible();
  await expect(byId(page, 'header-close')).toBeVisible();
  await expect(button(page, 'Listen, step 1 of 2')).toBeVisible();
  await expect(button(page, 'Decide, step 2 of 2')).toBeVisible();
  await expect(button(page, /^Questions/)).toHaveCount(0);
  await expect(text(page, `Version 1 · recorded by ${TOM_FIRST}`)).toBeVisible();
  await expect(text(page, 'Listen to all of it first')).toBeVisible();
  await expect(button(page, 'Back 10 seconds')).toBeVisible();
  await expect(button(page, 'Add a note at this moment')).toBeVisible();
  await expect(button(page, /^Background/)).toBeVisible();
  await expect(text(page, /^The passage/)).toBeVisible();
  await expect(button(page, 'Who is listening?, optional')).toBeVisible();
  await expect(primary(page)).toHaveText('Next: decide');
  expect(await eventCount(page)).toBe(before);
});

test('REV-002 My Work\'s check row opens the same screen', async ({ page }) => {
  await open(page, world(), 'REV');
  await expect(text(page, 'Next for you')).toBeVisible();
  await visible(page.getByText(`Check ${label('P-SUBMITTED')}`, { exact: true })).first().click();
  await expect(text(page, `Version 1 · recorded by ${TOM_FIRST}`)).toBeVisible();
  await expect(button(page, 'Listen, step 1 of 2')).toBeVisible();
  await byId(page, 'header-close').click();
  await expect(text(page, 'Next for you')).toBeVisible();
  await expect(tab(page, 'work')).toBeVisible();
});

// Before REV-003, which finishes the check it opens. It sends nothing.
test('REV-075 The retelling row shows its whole title in Tagalog', async ({ page }) => {
  const tl = catalog('tl');
  await page.addInitScript(() => localStorage.setItem('ui-language:v1', 'tl'));
  await open(page, world(), 'REV', { path: '/work' });
  // My Work's row for the check REV was asked for, by its verses: the words around them are Tagalog.
  const verses = label('P-SUBMITTED').replace(/^.* /, '');
  await visible(page.getByRole('button').filter({ hasText: verses })).last().click();
  await expect(primary(page)).toHaveText(words(tl, 'review.capture.next.decide'));
  await primary(page).click();
  await button(page, words(tl, 'review.screen.needsChanges')).click();
  const title = words(tl, 'review.screen.recordListenerRetelling');
  await expect(text(page, title)).toBeVisible();
  // The phone's width, and a small phone's (decision 139).
  for (const width of [430, 360]) {
    await page.setViewportSize({ width, height: 932 });
    expect((await cutOff(page)).map((c) => c.text), `words cut off at ${width}`).toEqual([]);
  }
});

test('REV-003 Looks good @p0', async ({ page, browser }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-SUBMITTED');
  await primary(page).click();
  await expect(text(page, 'Is it accurate and natural?')).toBeVisible();
  await expect(button(page, 'Looks good')).toBeVisible();
  await expect(button(page, 'Needs changes')).toBeVisible();
  await expect(button(page, `Say something about it, ${TOM_FIRST} hears it with your answer, optional`)).toBeVisible();
  await expect(button(page, 'Listen, done. Go back')).toBeVisible();
  await button(page, 'Looks good').click();
  await sawToast(page, `Looks good · sent to ${TOM}`);
  await expect(button(page, 'Versions and history')).toBeVisible();
  expect(await screenText(page)).toMatch(/Peer check\s+looks good/);
  await expectSent(page, world());
  await expectNothingRefused(page, world());
  // The request is done: the passage leaves REV's My Work.
  await toTabs(page);
  await tab(page, 'work').click();
  await expect(text(page, `Check ${label('P-SUBMITTED')}`)).toHaveCount(0);
  // TRANS on a second device sees it on the record.
  const trans = await device(browser, world(), 'TRANS');
  await openRecord(trans.page, world(), 'P-SUBMITTED');
  await expect.poll(async () => screenText(trans.page)).toMatch(/Peer check\s+looks good/);
  await trans.context.close();
});

test('REV-004 A note at a moment while listening, kept with the review', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-Q1');
  const before = await eventCount(page);
  // The player's Note: on the part playing, at how far into it, said or typed (decisions.md 149;
  // docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
  await button(page, 'Add a note at this moment').click();
  await expect(text(page, / · Part 1 · 0:00( · |$)/)).toBeVisible();
  await expect(text(page, `Say what you noticed here. ${TOM_FIRST} hears it with your review.`)).toBeVisible();
  await field(page, 'Or type it').fill('Starts too quietly');
  await button(page, 'Add a note').click();
  await sawToast(page, 'Added to your review.');
  // Part 1's row counts it, and Feedback at the bottom lists it; nothing reaches the server until the verdict.
  await expect(visible(page.getByLabel('1 note in your review', { exact: true })).first()).toBeVisible();
  await openFeedback(page, 1);
  await expect(byId(page, 'review-feedback').getByText('Recording · 1', { exact: true })).toBeVisible();
  await expect(byId(page, 'review-feedback').getByText(/^Part 1 · 0:00/)).toBeVisible();
  await expect(text(page, 'Starts too quietly')).toBeVisible();
  expect(await eventCount(page)).toBe(before);
  // Its pencil changes or removes it.
  await button(page, /^Change your note: Part 1 · 0:00/).click();
  await expect(text(page, 'Your note')).toBeVisible();
  await button(page, 'Remove').click();
  await expect(text(page, 'Starts too quietly')).toHaveCount(0);
  await expect(text(page, 'Feedback · 0')).toBeVisible();
  // A voice note at the moment.
  await button(page, 'Add a note at this moment').click();
  await speakInto(page, 'Say it');
  await button(page, 'Add a note').click();
  await openFeedback(page, 1);
  await expect(byId(page, 'review-feedback').getByText(/^Part 1 · 0:00/)).toBeVisible();
  await expect(button(page, 'Play note')).toBeVisible();
  expect(await eventCount(page)).toBe(before);
});

test('REV-005 Needs changes, said and typed @p0', async ({ page, browser }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-Q1');
  // A note at a moment, which goes with the verdict (decisions.md 149).
  await button(page, 'Add a note at this moment').click();
  await field(page, 'Or type it').fill('Slow down here');
  await button(page, 'Add a note').click();
  await primary(page).click();
  await expect(text(page, 'Feedback · 1')).toBeVisible();
  await button(page, 'Needs changes').click();
  await expect(text(page, 'What should change?')).toBeVisible();
  await expect(text(page, `Say it in your words. ${TOM_FIRST} will hear it.`)).toBeVisible();
  await expect(byId(page, 'header-close')).toHaveCount(0);
  await expect(byId(page, 'header-back')).toBeVisible();
  await expect(button(page, /^Listen, /)).toHaveCount(0);
  await expect(primary(page)).toHaveText('Send feedback');
  // The note already says what should change (UI audit, finding 5).
  await expect(primary(page)).toBeEnabled();
  await speakInto(page, 'Tap and speak');
  await expect(button(page, /^Play Your feedback, \d+:\d\d$/)).toBeVisible();
  await expect(button(page, 'Record again')).toBeVisible();
  await button(page, 'Or type it').click();
  await field(page, 'Or type it — what worked, what didn\'t').fill('Verse 12 is too fast');
  await expect(button(page, 'Record a listener retelling, optional')).toBeVisible();
  await expect(text(page, '1 note goes with your review')).toBeVisible();
  await primary(page).click();
  await sawToast(page, `Feedback sent to ${TOM}`);
  await expect(button(page, 'Versions and history')).toBeVisible();
  expect(await screenText(page)).toMatch(/Peer check\s+needs changes/);
  await expectSent(page, world());
  // TRANS hears it.
  const trans = await device(browser, world(), 'TRANS');
  await openRecord(trans.page, world(), 'P-Q1');
  await expect(primary(trans.page)).toHaveText('Hear the feedback');
  await primary(trans.page).click();
  await expect(text(trans.page, '“Verse 12 is too fast”')).toBeVisible();
  await expect(button(trans.page, new RegExp(`^Play ${RITA}'s feedback`))).toBeVisible();
  // The review's note, named by the part it fell in (decisions.md 149).
  await expect(text(trans.page, 'Notes from Peer check')).toBeVisible();
  await expect(text(trans.page, 'Part 1 · 0:00')).toBeVisible();
  await expect(text(trans.page, 'Slow down here')).toBeVisible();
  // TRANS replies to that note; REV, whose note it is, hears of it from the bell and the Inbox (LAN-727).
  await button(trans.page, 'Reply').click();
  await expect(text(trans.page, 'Reply to Rita')).toBeVisible();
  await field(trans.page, 'Or type it').fill('It is said slowly here on purpose');
  await button(trans.page, 'Add a note').click();
  await expect(text(trans.page, 'It is said slowly here on purpose')).toBeVisible();
  await expectSent(trans.page, world());
  await toTabs(page);
  await tab(page, 'work').click();
  await button(page, /^Updates/).click();
  await expect(text(page, 'Tom replied to your note')).toBeVisible({ timeout: 30_000 });
  await text(page, 'Tom replied to your note').click();
  await expect(button(page, 'Versions and history')).toBeVisible();
  expect(await screenText(page)).toContain(label('P-Q1'));
  // Where it is fixed, Part 1 carries the note, and it opens there.
  await button(trans.page, 'Record a fix').click();
  await button(trans.page, '1 note on Part 1').click();
  await expect(text(trans.page, 'Notes on Part 1')).toBeVisible();
  await expect(button(trans.page, 'Reply')).toBeVisible();
  await trans.context.close();
});

test('REV-006 "Send feedback" needs words; text alone is enough', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-Q2');
  await primary(page).click();
  await button(page, 'Needs changes').click();
  await expect(primary(page)).toBeDisabled();
  await button(page, 'Or type it').click();
  const f = field(page, 'Or type it — what worked, what didn\'t');
  await f.fill(' ');
  await expect(primary(page)).toBeDisabled();
  await f.fill('Verse 19 says \'tree\' twice');
  await expect(primary(page)).toBeEnabled();
  await primary(page).click();
  await sawToast(page, `Feedback sent to ${TOM}`);
  await expect(button(page, 'Versions and history')).toBeVisible();
  await expectSent(page, world());
});

test('REV-007 A listener retelling with the feedback', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-Q3');
  await primary(page).click();
  await button(page, 'Needs changes').click();
  await button(page, 'Record a listener retelling, optional').click();
  await expect(text(page, 'Ask someone who listened to tell it back in their own words. It goes with your review.')).toBeVisible();
  await speakInto(page, 'Tap and record the retelling', 4000);
  await expect(button(page, /^Play Listener retelling, \d+:\d\d$/)).toBeVisible();
  await button(page, 'Remove the retelling').click();
  await button(page, 'Record a listener retelling, optional').click();
  await speakInto(page, 'Tap and record the retelling', 4000);
  await button(page, 'Or type it').click();
  await field(page, 'Or type it — what worked, what didn\'t').fill('They missed the narrow door');
  await primary(page).click();
  await sawToast(page, `Feedback sent to ${TOM}`);
  await expectSent(page, world());
  // The retelling goes with the review as a recording.
  const p = await passageNow(world(), 'TRANS', 'P-Q3');
  const review = p.reviews.find((r) => r.kindId === 'peer' && r.outcome === 'needs_changes');
  expect(review?.comment).toBe('They missed the narrow door');
  expect((review as { artifacts?: unknown[] } | undefined)?.artifacts?.length ?? 0).toBeGreaterThan(0);
});

test('REV-008 Back from "What should change?" returns to Decide', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-NEW');
  const before = await eventCount(page);
  await primary(page).click();
  await button(page, 'Needs changes').click();
  await button(page, 'Or type it').click();
  await field(page, 'Or type it — what worked, what didn\'t').fill('Too quiet at the start');
  await byId(page, 'header-back').click();
  await expect(text(page, 'Is it accurate and natural?')).toBeVisible();
  await expect(byId(page, 'header-close')).toBeVisible();
  await expect(button(page, 'Listen, done. Go back')).toBeVisible();
  await button(page, 'Needs changes').click();
  await expect(field(page, 'Or type it — what worked, what didn\'t')).toHaveValue('Too quiet at the start');
  expect(await eventCount(page)).toBe(before);
  // Step 5 (Android's system Back) is a phone-only step: Maestro flow REV-008.
});

test('REV-009 Who is listening', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-ASIDE');
  await button(page, 'Who is listening?, optional').click();
  await expect(text(page, 'Optional. It goes on the record with this review.')).toBeVisible();
  for (let i = 0; i < 3; i++) await button(page, 'One more person').click();
  await button(page, 'One fewer person').click();
  await expect(text(page, '2 people')).toBeVisible();
  await field(page, 'Where — e.g. Bor church, after service').fill('Bor church');
  await button(page, 'Done').click();
  await expect(button(page, 'Who is listening?, 2 people · Bor church, Change')).toBeVisible();
  await primary(page).click();
  await button(page, 'Looks good').click();
  await sawToast(page, `Looks good · sent to ${TOM}`);
  await expectSent(page, world());
  const p = await passageNow(world(), 'REV', 'P-ASIDE');
  const review = p.reviews.find((r) => r.kindId === 'peer');
  expect(review?.people).toBe(2);
  expect(review?.place).toBe('Bor church');
});

test('REV-059 Who is listening, said aloud (LAN-374)', async ({ page }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  await publishVersion(w, 'TRANS', { label });
  await open(page, w, 'REV');
  await openLabel(page, label);
  await doCheck(page, 'peer').click();
  await expect(text(page, /^Version 1 · recorded by /)).toBeVisible();
  await button(page, 'Who is listening?, optional').click();
  await button(page, 'One more person').click();
  await button(page, 'One more person').click();
  await speakInto(page, 'Say who is listening and where');
  await expect(button(page, /^Play voice note/)).toBeVisible();
  await field(page, 'Where — e.g. Bor church, after service').fill('Bor church');
  await button(page, 'Done').click();
  await expect(button(page, 'Who is listening?, 2 people · Bor church · Said aloud, Change')).toBeVisible();
  await primary(page).click();
  await button(page, 'Looks good').click();
  await sawToast(page, `Looks good · sent to ${TOM}`);
  await expectSent(page, w);
  const s = (await langAs(w, 'REV')).getState();
  const review = derivePassage(s, unitByLabel(s, label)).reviews.find((r) => r.kindId === 'peer');
  expect(review?.people).toBe(2);
  // The clip is the review's last recording, and where names it, as an answer said aloud does (decision 71).
  expect(review?.place).toMatch(/^Bor church \(said aloud · \d+:\d\d · recording 1\)$/);
  expect(review?.artifacts?.length).toBe(1);
});

test('REV-073 Who is listening said aloud, and nothing else, is kept when the reviewer leaves (LAN-418)', async ({ page }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  await publishVersion(w, 'TRANS', { label });
  await open(page, w, 'REV');
  await openLabel(page, label);
  await doCheck(page, 'peer').click();
  await expect(text(page, /^Version 1 · recorded by /)).toBeVisible();
  // Only the spoken answer: no count of people and no place.
  await button(page, 'Who is listening?, optional').click();
  await speakInto(page, 'Say who is listening and where');
  await expect(button(page, /^Play voice note/)).toBeVisible();
  await button(page, 'Done').click();
  await expect(button(page, 'Who is listening?, Said aloud, Change')).toBeVisible();
  // ✕ keeps it as a draft on this device and sends nothing (decision 127).
  const before = await eventCount(page);
  await byId(page, 'header-close').click();
  await sawToast(page, 'Your review is kept on this phone. It is not sent yet.');
  expect(await eventCount(page)).toBe(before);
  // The passage offers to go on with the check, and the spoken answer is back.
  await button(page, /^Continue the peer (check|review)$/i).click();
  await expect(button(page, 'Who is listening?, Said aloud, Change')).toBeVisible();
  await button(page, 'Who is listening?, Said aloud, Change').click();
  await expect(button(page, /^Play voice note/)).toBeVisible();
});

test('REV-077 A voice note that did not save is tried again, and is back after the app closes (LAN-611)', async ({ page }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  await publishVersion(w, 'TRANS', { label });
  await open(page, w, 'REV');
  await openLabel(page, label);
  await doCheck(page, 'peer').click();
  await button(page, 'Who is listening?, optional').click();
  // The device has no room for the sound: what the browser throws when its storage is full.
  await page.evaluate(() => {
    const full = () => new DOMException('full', 'QuotaExceededError');
    const files = FileSystemFileHandle.prototype;
    const write = files.createWritable;
    files.createWritable = async () => { throw full(); };
    const keep = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key.startsWith('draft:v1:review:')) throw full();
      keep.call(this, key, value);
    };
    Object.assign(window, { roomForSound: () => { files.createWritable = write; } });
  });
  await speakInto(page, 'Say who is listening and where');
  await expect(button(page, 'Retry saving')).toBeVisible();
  await expect(button(page, /^Play voice note/)).toHaveCount(0);
  // Room for the sound, still none for the draft: the note is there, and only the recording journal has it on the device.
  await page.evaluate(() => { (window as unknown as { roomForSound: () => void }).roomForSound(); });
  await button(page, 'Retry saving').click();
  await expect(button(page, /^Play voice note/)).toBeVisible();
  await expect(button(page, 'Retry saving')).toHaveCount(0);
  // The app closes, and opens again with room.
  await page.reload();
  await openLabel(page, label);
  await doCheck(page, 'peer').click();
  await button(page, /^Who is listening\?, /).click();
  await expect(button(page, /^Play voice note/)).toBeVisible();
  await button(page, 'Done').click();
  await expect(button(page, 'Who is listening?, Said aloud, Change')).toBeVisible();
});

test('REV-010 What changed in a later version', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-S');
  await expect(text(page, /^What changed in Version 2: said in a voice note$/)).toBeVisible();
  await expect(button(page, /Play what changed/)).toBeVisible();
  await byId(page, 'header-close').click();
  await startCheck(page, 'P-NEW');
  await expect(text(page, 'What changed in Version 2: Added verse 9 again, slower')).toBeVisible();
});

test('REV-011 In Arabic, English verses keep their left edge and the player its times', async ({ page }) => {
  const ar = catalog('ar');
  const john = 'John 3:1–8';
  await publishVersion(world(), 'TRANS', { label: john });
  await page.addInitScript(() => localStorage.setItem('ui-language:v1', 'ar'));
  await open(page, world(), 'REV');
  await tab(page, 'map').click();
  await page.getByTestId('map-search').locator('visible=true').fill(john);
  await button(page, new RegExp(`^${john}\\.`)).click();
  await button(page, words(ar, 'passage.page.main.doCheck', { check: words(ar, 'core.kinds.peer.name') })).click();
  await button(page, new RegExp(`^${words(ar, 'review.parts.background')}`)).click();
  // A verse that wraps fills its line, so each of its lines still starts at the left (LAN-674).
  const verse = page.getByRole('button', { name: new RegExp(`^${words(ar, 'review.simple.verseA11y', { verse: '\\d+:\\d+', text: '.{90,}' })}`) }).locator('visible=true').first();
  const lines = await roomBeside(verse.getByText(/[a-z]{3}/).first());
  expect(lines.length).toBeGreaterThan(1);
  for (const line of lines) expect(line.left).toBeLessThanOrEqual(2);
  // The player runs from the left in every language: the time gone by stays at that end of its bar.
  const [time] = await roomBeside(text(page, '0:00').first());
  expect(time!.left).toBeLessThanOrEqual(1);
  // The Bible's short name is one line, at the right.
  const picker = button(page, new RegExp(`^${words(ar, 'review.simple.chooseBible')}`));
  const [name] = await roomBeside(picker.getByText(/[A-Z]/).first());
  expect(name!.right).toBeLessThanOrEqual(2);
});

test('REV-011 Background', async ({ page }) => {
  const w = world();
  // The library's worked study covers Luke 15:11-32 and John 3:1-21. P-SUBMITTED's Peer check is done (REV-003),
  // so the review here is of John 3:9–21, which the same study covers: TRANS notes it and publishes Version 1.
  await offerExampleGuides(w);
  const trans = await langAs(w, 'TRANS');
  const john = unitByLabel(trans.getState(), JOHN);
  await act(trans, (s) => commands(s).addNote({ commandId: randomUUID(), unitId: john, anchor: { kind: 'passage' }, text: 'The father runs to him' }), 'TRANS notes the passage');
  await publishVersion(w, 'TRANS', { label: JOHN });
  await open(page, w, 'REV');
  await openLabel(page, JOHN);
  await doCheck(page, 'peer').click();
  await expect(text(page, `Version 1 · recorded by ${TOM_FIRST}`)).toBeVisible();
  // The team's study is on Listen itself, a row for each step answered, then "Open the study" (Caleb, 2026-12-03).
  await expect(button(page, 'Open the study')).toBeVisible();
  await expect(text(page, new RegExp(`^The passage, ${TOM_FIRST}'s notes$`))).toBeVisible();
  await button(page, /^Background/).click();
  await expect(text(page, 'Background')).toBeVisible();
  for (const chip of ['Passage', 'Notes · 1', /^Earlier · \d+$/]) await expect(button(page, chip)).toBeVisible();
  for (const gone of ['Guide', /^Key words · /]) await expect(button(page, gone)).toHaveCount(0);
  // Passage: the Bible beside the passage, its picker and More Bibles.
  await expect(button(page, /^Choose a Bible/)).toBeVisible();
  await button(page, 'Notes · 1').click();
  await expect(text(page, 'The father runs to him')).toBeVisible();
  // Decision 91: every earlier version, and what was said about each.
  await button(page, /^Earlier · /).click();
  await expect(text(page, 'Version 1')).toBeVisible();
  await button(page, 'Passage').click();
  await button(page, /^Verse 3:16\. /).click();
  await button(page, 'Add a note on the verse playing').click();
  await field(page, 'Or type it').fill('Is \'heaven\' clear here?');
  await button(page, 'Add a note').click();
  // It goes with the review, sent with the verdict below (decisions.md 149).
  await sawToast(page, 'Added to your review.');
  await button(page, /^Choose a Bible/).click();
  await button(page, /^More Bibles/).click();
  await expect(text(page, 'More Bibles')).toBeVisible();
  await back(page).click();
  await expect(button(page, 'Listen, step 1 of 2')).toBeVisible();
  // The review saved now names what Background offered (v1.ReferencesUsed).
  await primary(page).click();
  await button(page, 'Looks good').click();
  await sawToast(page, `Looks good · sent to ${TOM}`);
  await expectSent(page, w);
  const used = (await deviceEvents(page, w.languages.A.orgId, w.languages.A.languageId)).filter((e) => e.type === 'v1.ReferencesUsed');
  expect(used.length).toBeGreaterThan(0);
});

// ---- Questions ----

/** P-CHECK's consultant check, on its first question. */
async function toQuestions(page: Page): Promise<void> {
  await startCheck(page, 'P-CHECK', 'consultant');
  await primary(page).click();
  await expect(text(page, 'How well does this draft hold up against the source in the hardest verses?')).toBeVisible();
}
const REQUIRED_Q = 'Does it carry the meaning of the original?';
const radio = (page: Page, name: string) => visible(page.getByRole('radio', { name, exact: true })).first();

test('REV-012 Questions, one per screen', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-CHECK', 'consultant');
  await expect(button(page, 'Listen, step 1 of 3')).toBeVisible();
  await expect(button(page, 'Questions, step 2 of 3')).toBeVisible();
  await expect(button(page, 'Decide, step 3 of 3')).toBeVisible();
  await expect(primary(page)).toHaveText('Next: questions');
  await primary(page).click();
  await expect(visible(page.getByLabel('Question 1 of 4', { exact: true })).first()).toBeVisible();
  await expect(text(page, '1 · not at all')).toBeVisible();
  await expect(text(page, '5 · very well')).toBeVisible();
  // An optional question never holds the way forward (REV-015); only a required one does (REV-016).
  await expect(primary(page)).toBeEnabled();
  await expect(button(page, 'Skip this question')).toBeEnabled();
  await expect(button(page, /^Hear it: How well/)).toBeVisible();
  await radio(page, '4').click();
  await expect(primary(page)).toHaveText('Next question');
  await primary(page).click();
  await expect(text(page, 'Are the key terms aligned with the language\'s key terms list?')).toBeVisible();
  await expect(radio(page, 'Yes')).toBeVisible();
  await expect(radio(page, 'No')).toBeVisible();
  await radio(page, 'Yes').click();
  await primary(page).click();
  await expect(text(page, 'Notes for the translation team')).toBeVisible();
  await expect(button(page, 'Tap and record the answer')).toBeVisible();
  await expect(button(page, 'Or type it')).toBeVisible();
  await primary(page).click();
  // The language team's required question is the fourth, and the last: its button goes on to Decide.
  await expect(text(page, REQUIRED_Q)).toBeVisible();
  await expect(text(page, 'Language team')).toBeVisible();
  await expect(primary(page)).toHaveText('Next: decide');
});

test('REV-013 A text answer said aloud, or typed', async ({ page }) => {
  await open(page, world(), 'REV');
  await toQuestions(page);
  await button(page, 'Skip this question').click();
  await button(page, 'Skip this question').click();
  await expect(text(page, 'Notes for the translation team')).toBeVisible();
  await speakInto(page, 'Tap and record the answer', 4000);
  await expect(button(page, /^Play Their answer, \d+:\d\d$/)).toBeVisible();
  await button(page, 'Record again').click();
  await speakInto(page, 'Tap and record the answer', 3000);
  await expect(button(page, /^Play Their answer, \d+:\d\d$/)).toBeVisible();
  await button(page, 'Or type it').click();
  await field(page, 'Type the answer').fill('Verse 7 \'joy in heaven\' is clear');
  await expect(button(page, /^Play Their answer/)).toBeVisible();
  await primary(page).click();
  await radio(page, 'Yes').click();
  await primary(page).click();
  await expect(text(page, 'Does it carry the meaning?')).toBeVisible();
});

test('REV-014 Back to an earlier stage keeps the answers', async ({ page }) => {
  await open(page, world(), 'REV');
  await toQuestions(page);
  await radio(page, '4').click();
  await primary(page).click();
  await radio(page, 'Yes').click();
  await primary(page).click();
  await primary(page).click();
  await radio(page, 'Yes').click();
  await primary(page).click();
  await expect(text(page, 'Does it carry the meaning?')).toBeVisible();
  await button(page, 'Questions, done. Go back').click();
  // Back at the question last shown, not the first (UI audit, finding 11); Previous question walks back to it.
  await expect(page.getByRole('heading', { name: 'Does it carry the meaning of the original?' }).locator('visible=true')).toBeVisible();
  await expect(radio(page, 'Yes')).toBeChecked();
  for (let i = 0; i < 3; i++) await button(page, 'Previous question').click();
  await expect(text(page, 'How well does this draft hold up against the source in the hardest verses?')).toBeVisible();
  await expect(radio(page, '4')).toBeChecked();
  await button(page, 'Listen, done. Go back').click();
  await expect(primary(page)).toHaveText('Next: questions');
  await primary(page).click();
  for (let i = 0; i < 4; i++) await primary(page).click();
  await expect(text(page, 'Does it carry the meaning?')).toBeVisible();
  await expect(button(page, 'Looks good')).toBeEnabled();
});

test('REV-015 Skipping an optional question just moves on', async ({ page }) => {
  await open(page, world(), 'REV');
  await toQuestions(page);
  await button(page, 'Skip this question').click();
  await expect(text(page, 'Leave this question unanswered?')).toHaveCount(0);
  await expect(text(page, 'Are the key terms aligned with the language\'s key terms list?')).toBeVisible();
  await button(page, 'Skip this question').click();
  await button(page, 'Skip this question').click();
  await radio(page, 'Yes').click();
  await primary(page).click();
  await expect(text(page, /required questions? left/)).toHaveCount(0);
  await expect(button(page, 'Looks good')).toBeEnabled();
});

test('REV-016 An open required question holds the way forward', async ({ page }) => {
  await open(page, world(), 'REV');
  await toQuestions(page);
  for (let i = 0; i < 3; i++) await button(page, 'Skip this question').click();
  await expect(text(page, REQUIRED_Q)).toBeVisible();
  await expect(text(page, 'Required')).toBeVisible();
  await expect(primary(page)).toHaveText('Next: decide');
  await expect(primary(page)).toBeDisabled();
  await expect(button(page, 'Skip this question')).toBeEnabled();
  await expect(button(page, 'Decide, step 3 of 3')).toBeDisabled();
  await radio(page, 'Yes').click();
  await primary(page).click();
  await expect(text(page, /required questions? left/)).toHaveCount(0);
  await expect(button(page, 'Looks good')).toBeEnabled();
  await expect(button(page, 'Needs changes')).toBeEnabled();
  // ✕ with an answer given leaves at once, the answers kept as a draft on this device (REV-024), and sends nothing.
  const before = await eventCount(page);
  await byId(page, 'header-close').click();
  await expect(button(page, 'Versions and history')).toBeVisible();
  expect(await eventCount(page)).toBe(before);
});

test('REV-017 A required question skipped with a reason @p0', async ({ page }) => {
  await open(page, world(), 'REV');
  await toQuestions(page);
  for (let i = 0; i < 3; i++) await button(page, 'Skip this question').click();
  await expect(text(page, 'Required')).toBeVisible();
  await expect(text(page, 'Language team')).toBeVisible();
  await button(page, 'Skip this question').click();
  await expect(text(page, 'Leave this question unanswered?')).toBeVisible();
  await expect(text(page, 'Required questions can be skipped — the reason is saved with your review.')).toBeVisible();
  for (const r of ['Listeners weren\'t able to judge this', 'Not relevant for this passage', 'Ran out of time in the session']) await expect(text(page, r)).toBeVisible();
  await expect(text(page, 'The reason is saved with your review.')).toBeVisible();
  await expect(button(page, 'Skip question')).toBeDisabled();
  await text(page, 'Listeners weren\'t able to judge this').click();
  await button(page, 'Skip question').click();
  await expect(text(page, 'Left unanswered: Listeners weren\'t able to judge this')).toBeVisible();
  await expect(button(page, 'Answer it')).toBeVisible();
  await primary(page).click();
  await button(page, 'Looks good').click();
  await sawToast(page, `Looks good · sent to ${TOM}`);
  await expectSent(page, world());
  await expectNothingRefused(page, world());
  // The saved review, from Versions and history.
  await button(page, 'Versions and history').click();
  await button(page, /^Reviews by version/).click();
  await button(page, /^Consultant (Check|check) from You$/).click();
  await button(page, /^Answers to the questions\. /).click();
  const saved = await screenText(page);
  expect(saved).toContain(REQUIRED_Q);
  expect(saved).toMatch(/Left unanswered: ?Listeners weren't able to judge this/);
  expect(saved).toMatch(/1 left unanswered/);
});

test('REV-018 "Answer it" after skipping', async ({ page }) => {
  const w = world();
  // P-CHECK's consultant check is saved (REV-017), so a required question goes on its Final approval, now open.
  const before = await passageNow(w, 'REV', 'P-CHECK');
  expect(before.steps.find((s) => s.kinds.some((k) => k.kindId === 'consultant'))?.complete, 'REV-017 passed the consultant check').toBe(true);
  const coord = await langAs(w, 'COORD');
  await act(coord, (s) => commands(s).defineMaterial({ commandId: randomUUID(), materialId: `questions-${randomUUID()}`, kind: 'questions', title: 'Final approval questions',
    scope: { stepId: 'final' }, fields: [{ fieldId: 'q1', text: '[yesno!] Is it ready to share?' }] }), 'COORD adds a required question to Final approval');
  await open(page, w, 'REV');
  await startCheck(page, 'P-CHECK', 'final');
  await primary(page).click();
  await button(page, 'Skip this question').click();
  await text(page, 'Not relevant for this passage').click();
  await button(page, 'Skip question').click();
  await expect(text(page, 'Left unanswered: Not relevant for this passage')).toBeVisible();
  await button(page, 'Answer it').click();
  await expect(text(page, /^Left unanswered/)).toHaveCount(0);
  await expect(radio(page, 'Yes')).toBeVisible();
  await expect(radio(page, 'No')).toBeVisible();
  await expect(primary(page)).toBeDisabled();
});

// ---- edges and failures ----

test('REV-021 Nothing to review yet', async ({ page }) => {
  await open(page, world(), 'REV');
  await openRecord(page, world(), 'P-Q4');
  const before = await eventCount(page);
  await doCheck(page, 'peer').click();
  await expect(text(page, 'There\'s no recording to review yet.')).toBeVisible();
  await expect(text(page, 'Once a version is published, it can be reviewed here.')).toBeVisible();
  await expect(byId(page, 'header-close')).toBeVisible();
  expect(await eventCount(page)).toBe(before);
});

test('REV-022 Review offline', async ({ page, context }) => {
  await asPhone(page);
  await open(page, world(), 'REV');
  await startCheck(page, 'P-S');
  await byId(page, 'header-close').click();
  await keepOnDevice(page);
  await context.setOffline(true);
  await doCheck(page, 'peer').click();
  await primary(page).click();
  await button(page, 'Looks good').click();
  await sawToast(page, `Looks good. ${TOM} gets it when this device is connected.`);
  const pending = (await deviceEvents(page, world().languages.A.orgId, world().languages.A.languageId)).filter((e) => e.status === 'pending');
  expect(pending.length).toBeGreaterThan(0);
  await context.setOffline(false);
  await expectSent(page, world(), 'A', 60_000);
  await expectNothingRefused(page, world());
});

test('REV-023 A review the server refuses is not lost silently', async ({ page, context }) => {
  await asPhone(page);
  const w = world();
  await publishVersion(w, 'TRANS', 'P-Q4', { parts: 2 });
  await open(page, w, 'REV');
  await openRecord(page, w, 'P-Q4');
  await keepOnDevice(page);
  await startCheck(page, 'P-Q4');
  await context.setOffline(true);
  // COORD makes REV a Viewer at LANG-A while REV's device is offline.
  const org = await clientAs(w, 'COORD', 'org');
  const scope = { level: 'language', languageId: w.languages.A.languageId };
  await org.appendMany([{ id: randomUUID(), type: 'v1.MemberAdded', payload: { profileId: w.accounts.REV.id, roleId: 'viewer', scope } }] as never);
  await send(org as never, 'COORD makes REV a viewer');
  try {
    await primary(page).click();
    await button(page, 'Looks good').click();
    await sawToast(page, `Looks good. ${TOM} gets it when this device is connected.`);
    await context.setOffline(false);
    await expect.poll(async () => (await deviceEvents(page, w.languages.A.orgId, w.languages.A.languageId)).filter((e) => e.status === 'rejected').length,
      { timeout: 60_000 }).toBeGreaterThan(0);
    // Sync and offline (Me → Sync and offline) shows it refused (PLAN.md invariant 1). Whether My Work
    // says so too is SYNC-019's (a known issue: it does not).
    await toTabs(page);
    await tab(page, 'me').click();
    await button(page, /^Sync and offline/).first().click();
    // The screen reads the log every few seconds.
    await expect(button(page, /^Refused by the server\. [1-9]\d* changes?$/)).toBeVisible({ timeout: 15_000 });
  } finally {
    await org.appendMany([{ id: randomUUID(), type: 'v1.MemberAdded', payload: { profileId: w.accounts.REV.id, roleId: 'reviewer', scope } }] as never);
    await send(org as never, 'COORD gives REV back the Reviewer role');
  }
});

test('REV-024 Leaving a review keeps it; opening it again brings it back', async ({ page }) => {
  await open(page, world(), 'REV');
  await startCheck(page, 'P-NEW');
  const before = await eventCount(page);
  await primary(page).click();
  await button(page, 'Needs changes').click();
  await button(page, 'Or type it').click();
  await field(page, 'Or type it — what worked, what didn\'t').fill('Too quiet at the start');
  // Kept as it is made, only on this device: the header's saved mark turns into a check (decision 127).
  await expect(byId(page, 'saved-mark')).toHaveAttribute('aria-label', 'Saved');
  // Back to Decide, then ✕: it leaves at once, with nothing to answer first, and sends nothing.
  await byId(page, 'header-back').click();
  await byId(page, 'header-close').click();
  await expect(button(page, 'Versions and history')).toBeVisible();
  expect(await eventCount(page)).toBe(before);
  // Opened again, after a reload too, the review is back where it was left: on Decide, with the words and the note.
  await page.reload();
  await openRecord(page, world(), 'P-NEW');
  // The passage says a review waits: its button continues it (UI audit, finding 7).
  await expect(doCheck(page, 'peer')).toHaveCount(0);
  await button(page, 'Continue the peer check').click();
  await expect(text(page, 'Is it accurate and natural?')).toBeVisible();
  await button(page, 'Needs changes').click();
  await expect(field(page, 'Or type it — what worked, what didn\'t')).toHaveValue('Too quiet at the start');
});

test('REV-074 Words typed just before an update\'s restart are kept with the review', async ({ page }) => {
  // A newer web build is waiting: the update line offers the reload (UpdateBanner.web.tsx).
  await page.route('**/version.json', (route) => route.fulfill({ json: { build: 'a-newer-build' } }));
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  await publishVersion(w, 'TRANS', { label });
  await open(page, w, 'REV');
  await openLabel(page, label);
  await doCheck(page, 'peer').click();
  await expect(text(page, /^Version 1 · recorded by /)).toBeVisible();
  await primary(page).click();
  await button(page, 'Needs changes').click();
  await button(page, 'Or type it').click();
  const reload = text(page, 'A new version of LangQuest is ready. Reload to use it.');
  await expect(reload).toBeVisible();
  // The words are written a moment after the last change (drafts/useDraft.ts): the reload is tapped before that
  // moment, while the header's mark still says it is saving, so only the restart's own write can keep them.
  await field(page, 'Or type it — what worked, what didn\'t').fill('Verse 2 is too fast');
  await expect(byId(page, 'saved-mark')).toHaveAttribute('aria-label', 'Saving');
  const loaded = page.waitForEvent('load');
  await reload.click();
  await loaded;
  // The restart reopens the review where it was (shell/reopen.ts), on Decide, with the words.
  await expect(text(page, 'Is it accurate and natural?')).toBeVisible({ timeout: 30_000 });
  await button(page, 'Needs changes').click();
  await expect(field(page, 'Or type it — what worked, what didn\'t')).toHaveValue('Verse 2 is too fast');
});

// ---- a version that cannot be heard on this device (LAN-317) ----
// docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md. Each test takes a passage nobody
// has recorded (untouchedPassage): nobody asked REV about it and REV never worked on it, so its audio is not
// kept on REV's device, and plays only from the server while connected.

const NOT_HERE = words(en, 'review.screen.notOnPhoneYet');
const NOT_UPLOADED = words(en, 'review.screen.notUploadedYet');
const AUDIO_AWAY = words(en, 'recording.player.notOnDevice');
const NOTE_HERE = words(en, 'recording.player.addNoteAtMoment');
const DECIDE = 'Is it accurate and natural?';
const FEEDBACK = 'Or type it — what worked, what didn\'t';

/** REV on the record of a passage of TRANS's that REV's device holds the events of, and not the audio. */
async function onUnkeptRecord(page: Page, label: string): Promise<void> {
  // The line that says it is not kept is a phone's.
  await asPhone(page);
  await open(page, world(), 'REV');
  await caughtUp(page, world(), 'REV');
  await openLabel(page, label);
  await expect(byId(page, 'passage-offline')).toHaveAttribute('aria-label', /^Download for offline/);
}

/** Listen holds the way: the player off with its Note, the reason said above Next, and Next off. */
async function listenHeld(page: Page, reason: string): Promise<void> {
  // A browser told it is offline says so at once; the app may take a moment to follow.
  await expect(text(page, reason)).toBeVisible({ timeout: 30_000 });
  await expect(button(page, AUDIO_AWAY)).toBeDisabled();
  await expect(button(page, NOTE_HERE)).toBeDisabled();
  await expect(primary(page)).toHaveText('Next: decide');
  await expect(primary(page)).toBeDisabled();
}

/** Listen open again: the version plays, its Note works and Next is on, with no reason said. */
async function listenOpen(page: Page): Promise<void> {
  await expect(primary(page)).toBeEnabled({ timeout: 30_000 });
  await expect(text(page, NOT_HERE)).toHaveCount(0);
  await expect(text(page, NOT_UPLOADED)).toHaveCount(0);
  await expect(button(page, /^Play Version 1 · recorded by /)).toBeEnabled();
  await expect(button(page, NOTE_HERE)).toBeEnabled();
}

test('REV-052 Offline, a version not on this device is not checked; online again, the review opens by itself', async ({ page, context }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  await publishVersion(w, 'TRANS', { label });
  await onUnkeptRecord(page, label);
  await context.setOffline(true);
  await doCheck(page, 'peer').click();
  await expect(text(page, /^Version 1 · recorded by /)).toBeVisible();
  await listenHeld(page, NOT_HERE);
  // Back online, the version plays from the server: Listen opens up without the review being opened again.
  await context.setOffline(false);
  await listenOpen(page);
  await primary(page).click();
  await expect(text(page, DECIDE)).toBeVisible();
});

test('REV-053 A version not uploaded yet from the device it was made on is not checked until it is', async ({ page }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  // TRANS's Version 1 reached the server from a phone that has not been online since: its parts did not.
  const v = await recordNotUploaded(w, 'TRANS', { label }, { publish: true });
  await onUnkeptRecord(page, label);
  await doCheck(page, 'peer').click();
  await expect(text(page, /^Version 1 · recorded by /)).toBeVisible();
  await listenHeld(page, NOT_UPLOADED);
  // That phone comes online and sends them: the server confirms them, and Listen opens up by itself.
  await v.upload();
  await listenOpen(page);
});

test('REV-054 A review left past Listen opens on Listen when the version cannot be heard', async ({ page, context }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  await publishVersion(w, 'TRANS', { label });
  await onUnkeptRecord(page, label);
  // Online, without playing it: on to Decide, "Needs changes" with typed words, then left (kept as a draft, decision 127).
  await doCheck(page, 'peer').click();
  await listenOpen(page);
  await primary(page).click();
  await button(page, 'Needs changes').click();
  await button(page, 'Or type it').click();
  await field(page, FEEDBACK).fill('Verse 3 is hard to follow');
  await expect(byId(page, 'saved-mark')).toHaveAttribute('aria-label', 'Saved');
  await byId(page, 'header-back').click();
  await expect(text(page, DECIDE)).toBeVisible();
  await byId(page, 'header-close').click();
  await expect(button(page, 'Versions and history')).toBeVisible();
  // Offline, the draft opens on Listen, not on Decide where it was left, and holds there.
  await context.setOffline(true);
  await button(page, 'Continue the peer check').click();
  await listenHeld(page, NOT_HERE);
  await expect(text(page, DECIDE)).toHaveCount(0);
  // Online again the version plays, and the review goes back by itself to Decide, where the draft was left, all there.
  await context.setOffline(false);
  await expect(text(page, DECIDE)).toBeVisible({ timeout: 30_000 });
  await expect(text(page, NOT_HERE)).toHaveCount(0);
  await button(page, 'Needs changes').click();
  await expect(field(page, FEEDBACK)).toHaveValue('Verse 3 is hard to follow');
});

test('REV-055 A version played in the review can be checked offline without its audio', async ({ page, context }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  await publishVersion(w, 'TRANS', { label });
  await onUnkeptRecord(page, label);
  // Online: played from the server (so heard in this review), on to Decide, and left with typed words.
  await doCheck(page, 'peer').click();
  await button(page, /^Play Version 1 · recorded by /).click();
  await primary(page).click();
  await button(page, 'Needs changes').click();
  await button(page, 'Or type it').click();
  await field(page, FEEDBACK).fill('Clear enough');
  await expect(byId(page, 'saved-mark')).toHaveAttribute('aria-label', 'Saved');
  await byId(page, 'header-back').click();
  await byId(page, 'header-close').click();
  await expect(button(page, 'Versions and history')).toBeVisible();
  // Offline the audio is not here, and the review is not held: it opens where it was left.
  await context.setOffline(true);
  await button(page, 'Continue the peer check').click();
  await expect(text(page, DECIDE)).toBeVisible();
  await button(page, 'Listen, done. Go back').click();
  await expect(button(page, AUDIO_AWAY)).toBeDisabled({ timeout: 30_000 });
  await expect(text(page, NOT_HERE)).toHaveCount(0);
  await expect(primary(page)).toBeEnabled();
  await primary(page).click();
  await button(page, 'Looks good').click();
  // The typed words were about what should change: Looks good asks whether to send them too.
  await button(page, 'Leave it out').click();
  await sawToast(page, `Looks good. ${TOM} gets it when this device is connected.`);
  await context.setOffline(false);
  await expectSent(page, w, 'A', 60_000);
  await expectNothingRefused(page, w);
});

// ---- who may review ----

const REVIEW_ACTIONS = /^(Do the .+|Back-translate it|Review it now)$/;

test('REV-027 A translator checks their own version only from the check, after asking', async ({ page }) => {
  await open(page, world(), 'TRANS');
  await expect(text(page, 'Next for you')).toBeVisible();
  await expect(text(page, /^Check Luke/)).toHaveCount(0);
  for (const k of ['P-SUBMITTED', 'P-CHECK', 'P-BT'] as const) {
    await openRecord(page, world(), k);
    await expect(visible(page.getByRole('button', { name: REVIEW_ACTIONS }))).toHaveCount(0);
  }
  // On the check itself (decisions.md 178): "Review it myself", after the asking, never "Review it now".
  await openTeamRow(page, 'Consultant check');
  await expect(visible(sheet(page).getByRole('button', { name: 'Review it myself', exact: true }))).toBeVisible();
  await expect(visible(sheet(page).getByRole('button', { name: 'Review it now', exact: true }))).toHaveCount(0);
  await closeSheet(page);
});

test('REV-028 A viewer sees no record or review controls', async ({ page }) => {
  await open(page, world(), 'VIEW');
  const actions = /^(Record|Continue recording|Do the .+|Back-translate it|Hear the feedback|Record a fix|Keep it, say why|Ask for the .+|Already happened)$/;
  for (const k of ['P-SUBMITTED', 'P-NEEDS', 'P-BT', 'P-CHECK'] as const) {
    await openRecord(page, world(), k);
    await expect(visible(page.getByRole('button', { name: actions }))).toHaveCount(0);
  }
  // P-CHECK's reviews can be opened and read, with no footer buttons.
  await button(page, 'Versions and history').click();
  await button(page, /^Reviews by version/).click();
  await button(page, /^Peer (Review|check) from /).click();
  await expect(text(page, 'Looks good')).toBeVisible();
  await expect(visible(page.getByRole('button', { name: actions }))).toHaveCount(0);
});

test('REV-029 A reviewer cannot reach the recording workspace', async ({ page }) => {
  await open(page, world(), 'REV');
  await openRecord(page, world(), 'P-NEEDS');
  await expect(button(page, 'Hear the feedback')).toHaveCount(0);
  expect(await screenText(page)).toMatch(/Peer check\s+needs changes/);
  await button(page, 'Versions and history').click();
  await button(page, /^Reviews by version/).click();
  await button(page, /^Peer (Review|check) from You$/).click();
  await expect(text(page, 'Needs changes')).toBeVisible();
  await expect(text(page, 'Verse 18 is too fast')).toBeVisible();
  await expect(button(page, 'Record a fix')).toHaveCount(0);
  await expect(button(page, 'Keep it, say why')).toHaveCount(0);
});

test('REV-030 A translator-reviewer reviews their own version', async ({ page }) => {
  await open(page, world(), 'TREV');
  await startCheck(page, 'P-T');
  await expect(text(page, 'Version 1 · recorded by you')).toBeVisible();
  await primary(page).click();
  await expect(button(page, 'Say something about it, It goes on the record with your answer, optional')).toBeVisible();
  await button(page, 'Needs changes').click();
  await expect(text(page, 'Say it in your words. It goes on the record.')).toBeVisible();
  await byId(page, 'header-back').click();
  await button(page, 'Looks good').click();
  await sawToast(page, 'Looks good · on the record');
  expect(await screenText(page)).toMatch(/Peer check\s+looks good/);
  await expectSent(page, world());
});

// ---- back translation ----

test('REV-031 "Back-translate it" opens the back translation', async ({ page }) => {
  await open(page, world(), 'REV');
  await openRecord(page, world(), 'P-BT');
  await expect(primary(page)).toHaveText('Back-translate it');
  await primary(page).click();
  await expect(text(page, label('P-BT'))).toBeVisible();
  await expect(text(page, 'Back translation · into English')).toBeVisible();
  await expect(byId(page, 'header-close')).toBeVisible();
  await expect(text(page, 'Alpha · Version 1 · part 1')).toBeVisible();
  await expect(text(page, `${TOM_FIRST} · drag back and forth as often as you like`)).toBeVisible();
  // No sentence explains what is hidden: Back translation's own settings say it (decision 130).
  await expect(text(page, /hidden on purpose/)).toHaveCount(0);
  await expect(button(page, 'Part 1, Saying it next')).toBeVisible();
  await expect(button(page, 'Part 2')).toBeVisible();
  await expect(button(page, 'Part 3')).toBeVisible();
  await expect(button(page, 'Record part 1')).toBeVisible();
  await expect(button(page, 'Done')).toBeDisabled();
  await expect(button(page, /^Background/)).toHaveCount(0);
});

/** Say a part with the voice file: record until it is said, then stop. */
async function sayPart(page: Page, n: number): Promise<void> {
  await button(page, `Record part ${n}`).click();
  await expect(button(page, 'Stop recording')).toBeVisible();
  // The voice file speaks 1.5 s in every 4 s: stop once a piece has been heard, as a person stops after speaking.
  await expect(visible(page.getByLabel(/[1-9]\d* pieces? so far/)).first()).toBeVisible({ timeout: 15_000 });
  await button(page, 'Stop recording').click();
  // Stopped, the session is still open (LAN-82); Done keeps its pieces.
  await button(page, 'Done').click();
  await expect(button(page, new RegExp(`^Part ${n}, 0:\\d\\d in English`))).toBeVisible({ timeout: 20_000 });
  // The last piece lands a moment after Stop, and then the next part lights up.
  await expect(button(page, /^Record part \d$/)).toBeEnabled();
}

test('REV-032 Say each part, then finish the back translation @p0', async ({ page }) => {
  await open(page, world(), 'REV');
  await openRecord(page, world(), 'P-BT');
  await primary(page).click();
  await button(page, 'Record part 1').click();
  await expect(button(page, 'Stop recording')).toBeVisible();
  // The pane below the divider is the recording view (LAN-83): how the recording stands, the time and Done. It names no
  // part (decision 124, amended 2026-11-01); the source part is named on its player above.
  await expect(visible(page.getByLabel(/^(Recording what you say|Listening for you\. \d+ pieces? so far)$/)).first()).toBeVisible();
  await expect(visible(page.getByLabel(/^Recorded for 0:\d\d$/)).first()).toBeVisible();
  await expect(button(page, 'Done')).toBeVisible();
  // The voice file speaks 1.5 s in every 4 s: stop once a piece has been heard, as sayPart does. Stopped before
  // any speech, nothing is kept and Done stays off, which a loaded machine reached (2026-10-21, workers in parallel).
  await expect(visible(page.getByLabel(/[1-9]\d* pieces? so far/)).first()).toBeVisible({ timeout: 15_000 });
  // Stop keeps the session open (LAN-82): its pieces are boxes until Done.
  await button(page, 'Stop recording').click();
  await expect(text(page, 'Stopped')).toBeVisible();
  await button(page, 'Done').click();
  await expect(button(page, /^Part 1, \d+:\d\d in English$/)).toBeVisible({ timeout: 20_000 });
  await expect(button(page, /^Part 1, 0:\d\d in English$/)).toBeVisible({ timeout: 20_000 });
  await expect(button(page, 'Done')).toBeEnabled();
  await button(page, /^Part 1(,|$)/).click();
  await expect(button(page, /^Part 1, \d+:\d\d in English · record to add more$/)).toBeVisible();
  await expect(button(page, /Play your part 1/)).toBeVisible();
  await expect(button(page, 'Delete part 1 to say it again')).toBeVisible();
  await button(page, /^Part 2(,|$)/).click();
  await sayPart(page, 2);
  await sayPart(page, 3);
  await button(page, 'Done').click();
  await expect(text(page, 'Of Version 1')).toBeVisible();
  await expect(text(page, '✓ 3 of 3 parts said')).toBeVisible();
  await field(page, 'Or type it — e.g. a word with no English match').fill('The word for \'salt\' has no match');
  // A reviewer may not ask for the next check (REV-033), so Done only finishes it.
  await expect(text(page, 'Next check')).toHaveCount(0);
  await button(page, 'Finish the back translation').click();
  await sawToast(page, 'Back translation published.');
  // Back on the record: there is no page of its own after Done.
  await expect(button(page, 'Versions and history')).toBeVisible();
  await expectSent(page, world());
  const p = await passageNow(world(), 'COORD', 'P-BT');
  const bt = p.reviews.find((r) => r.kindId === 'bt');
  expect(bt?.outcome).toBe('recorded');
  expect(bt?.comment).toContain('The word for \'salt\' has no match');
});

test('REV-034 Delete a part of the back translation, then Undo', async ({ page }) => {
  await ask(world(), 'COORD', 'P-Q3', { kindId: 'bt', profile: 'REV' });
  await open(page, world(), 'REV');
  await openRecord(page, world(), 'P-Q3');
  await button(page, 'Back-translate it').click();
  await sayPart(page, 1);
  await sayPart(page, 2);
  await button(page, /^Part 2(,|$)/).click();
  await button(page, 'Delete part 2 to say it again').click();
  await expect(button(page, 'Part 2, Saying it next')).toBeVisible();
  // No toast offers Undo (decision 134): the Undo arrow beside the red button brings it back.
  await expect(undoButton(page)).toHaveAttribute('aria-label', 'Undo: Part 2 deleted.');
  await undoButton(page).click();
  await expect(button(page, /^Part 2, \d+:\d\d in English/)).toBeVisible();
  await button(page, /^Part 2(,|$)/).click();
  await button(page, 'Delete part 2 to say it again').click();
  await expect(button(page, 'Part 2, Saying it next')).toBeVisible();
  await sayPart(page, 2);
});

// Each test is a fresh browser, so a back translation in progress is started in the test (the parts are this device's).
/** REV's back translation of P-Q3 (asked in REV-034), with the first `said` parts said. */
async function btInProgress(page: Page, said: number): Promise<void> {
  await open(page, world(), 'REV');
  await openBt(page);
  for (let n = 1; n <= said; n++) await sayPart(page, n);
}

/** P-Q3's back translation, from anywhere in the app. */
async function openBt(page: Page): Promise<void> {
  await openRecord(page, world(), 'P-Q3');
  // The peer check and the back translation are one step (same time): either may lead.
  const bt = page.getByRole('button', { name: 'Back-translate it', exact: true }).locator('visible=true');
  if (!(await bt.count())) await page.getByRole('button', { name: /^\d+\. Record Alpha to English back translation(, |$)/ }).locator('visible=true').first().click();
  await bt.last().click();
}

test('REV-035 Notes at a moment, for the consultant', async ({ page }) => {
  await btInProgress(page, 2);
  await button(page, /^Part 2(,|$)/).click();
  await button(page, 'Add a note at this moment').click();
  await expect(text(page, 'A note at 0:00 in part 2')).toBeVisible();
  await expect(text(page, 'What was hard to say here? The Consultant check hears it with your back translation.')).toBeVisible();
  await expect(button(page, 'Add note')).toBeDisabled();
  // The first note, by voice only.
  await speakInto(page, 'Say it');
  await button(page, 'Add note').click();
  await expect(text(page, '1 note for the Consultant check')).toBeVisible();
  // Decided (2026-10-13, interim): a back translation carries one spoken note, so the next is typed, and says so.
  await button(page, 'Add a note at this moment').click();
  await expect(text(page, 'One spoken note per back translation for now: type this one.')).toBeVisible();
  await expect(button(page, 'Say it')).toHaveCount(0);
  await expect(button(page, 'Add note')).toBeDisabled();
  await field(page, 'Or type it — e.g. a word with no English match').fill('No word for \'disciple\'');
  await button(page, 'Add note').click();
  await expect(text(page, '2 notes for the Consultant check')).toBeVisible();
  await button(page, 'Done').click();
  await expect(text(page, '✓ 2 notes at moments')).toBeVisible();
  // Done's "anything hard to say back?" is typed too: the one spoken note is taken.
  await expect(text(page, 'One spoken note per back translation for now: type this one.')).toBeVisible();
  await expect(button(page, 'Say it')).toHaveCount(0);
});

test('REV-036 Done with parts not said', async ({ page }) => {
  await btInProgress(page, 1);
  await button(page, 'Done').click();
  await expect(text(page, '✓ 1 of 3 parts said')).toBeVisible();
  await expect(text(page, 'Nothing yet for part 2, 3')).toBeVisible();
  await expect(button(page, 'Finish the back translation')).toBeEnabled();
  await button(page, 'Close').click();
  await expect(button(page, 'Finish the back translation')).toHaveCount(0);
  await expect(button(page, /^Part 1, \d+:\d\d in English/)).toBeVisible();
});

test('REV-037 Parts are kept on the device until Done', async ({ page }) => {
  await btInProgress(page, 2);
  await expect(button(page, /^Part 1, \d+:\d\d in English/)).toBeVisible();
  await expect(button(page, /^Part 2, \d+:\d\d in English/)).toBeVisible();
  await byId(page, 'header-close').click();
  await button(page, 'Back-translate it').click();
  await expect(button(page, /^Part 1, \d+:\d\d in English/)).toBeVisible();
  await expect(button(page, /^Part 2, \d+:\d\d in English/)).toBeVisible();
  await page.reload();
  await openRecord(page, world(), 'P-Q3');
  await button(page, 'Back-translate it').click();
  await expect(button(page, /^Part 1, \d+:\d\d in English/)).toBeVisible();
  await expect(button(page, /^Part 2, \d+:\d\d in English/)).toBeVisible();
});

test('REV-076 A part whose save failed is back after the app closes (LAN-611)', async ({ page }) => {
  await btInProgress(page, 0);
  const parts = button(page, /^Part \d, \d+:\d\d in English/);
  const before = await parts.count();
  // The device has no room for the part: what the browser throws when its storage is full.
  await page.evaluate(() => {
    const keep = Storage.prototype.setItem;
    Storage.prototype.setItem = function (this: Storage, key: string, value: string) {
      if (key.startsWith('bt-draft:')) throw new DOMException('full', 'QuotaExceededError');
      keep.call(this, key, value);
    };
  });
  // Part 3, not the first still to say: the part must come back where it was said.
  await button(page, /^Part 3(,|$)/).click();
  await button(page, 'Record part 3').click();
  await expect(visible(page.getByLabel(/[1-9]\d* pieces? so far/)).first()).toBeVisible({ timeout: 15_000 });
  await button(page, 'Stop recording').click();
  await button(page, 'Done').click();
  await expect(button(page, 'Retry saving')).toBeVisible({ timeout: 20_000 });
  await expect(parts).toHaveCount(before);
  // Closed without Retry, and opened again with room.
  await page.reload();
  await openBt(page);
  await expect(button(page, /^Part 3, \d+:\d\d in English/)).toBeVisible({ timeout: 20_000 });
  await expect(parts).toHaveCount(before + 1);
  await expect(button(page, 'Retry saving')).toHaveCount(0);
  await expect(undoButton(page)).toBeEnabled(); // its step is stored a moment after the part shows
  // Kept now: a second start has it once, and Undo takes it out like any part.
  await page.reload();
  await openBt(page);
  await expect(parts).toHaveCount(before + 1);
  await undoButton(page).click();
  await expect(parts).toHaveCount(before);
});

test('REV-038 Hearing the version while saying a part', async ({ page }) => {
  await btInProgress(page, 0);
  await button(page, /^Part 3(,|$)/).click();
  await button(page, 'Record part 3').click();
  await expect(button(page, 'Stop recording')).toBeVisible();
  await button(page, /^Play Alpha · Version 1 · part 3/).click();
  await expect(text(page, /^Paused while the (source|Bible) plays$/)).toBeVisible();
  await expect(button(page, 'Resume recording now')).toBeVisible();
  await button(page, 'Resume recording now').click();
  await expect(text(page, /^Paused while/)).toHaveCount(0);
  await button(page, 'Done').click();
});

test('REV-039 Parts made from an older version', async ({ page }) => {
  const w = world();
  await btInProgress(page, 1);
  await byId(page, 'header-close').click();
  // TRANS publishes Version 2 from another device; REV's comes in by sync.
  await publishVersion(w, 'TRANS', 'P-Q3', { parts: 1, note: 'One more part' });
  await openRecord(page, w, 'P-Q3');
  await expect(button(page, /^\d+\. Record\. Version 2/)).toBeVisible({ timeout: 60_000 });
  await button(page, 'Back-translate it').click();
  await expect(text(page, 'Your parts were made from Version 1')).toBeVisible();
  await expect(text(page, 'Version 2 is out now, and publishing puts your back translation with it. Listen again and redo any part that changed.')).toBeVisible();
  await expect(text(page, /^Alpha · Version 2 · part \d$/)).toBeVisible();
});

test('REV-056 A part that cannot be heard on this device is not said back from it', async ({ page, context }) => {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  // TRANS's Version 1 reached the server from a phone that has not been online since: its parts did not.
  // (A passage asked of REV is kept on REV's device, so its audio would come down before REV goes offline.)
  const v = await recordNotUploaded(w, 'TRANS', { label }, { publish: true, parts: 2 });
  const coord = await langAs(w, 'COORD');
  await act(coord, (s) => commands(s).ask({ commandId: randomUUID(), unitId: unitByLabel(s, label), profileId: w.accounts.REV.id, what: 'review', kindId: 'bt' } as never),
    'COORD asks REV for the back translation');
  await open(page, w, 'REV');
  await caughtUp(page, w, 'REV');
  await openLabel(page, label);
  await context.setOffline(true);
  const bt = page.getByRole('button', { name: 'Back-translate it', exact: true }).locator('visible=true');
  if (!(await bt.count())) await page.getByRole('button', { name: /^\d+\. Record Alpha to English back translation(, |$)/ }).locator('visible=true').first().click();
  await bt.last().click();
  await expect(text(page, 'Alpha · Version 1 · part 1')).toBeVisible();
  // Offline: Record and the player's Note wait, and the footer says why and what ends it.
  await expect(text(page, words(en, 'backTranslation.partNotHere', { n: 1 }))).toBeVisible({ timeout: 30_000 });
  await expect(button(page, 'Record part 1')).toBeDisabled();
  await expect(button(page, NOTE_HERE)).toBeDisabled();
  // Online, the server does not have it yet: the other reason.
  await context.setOffline(false);
  await expect(text(page, words(en, 'backTranslation.partNotUploaded', { n: 1 }))).toBeVisible({ timeout: 30_000 });
  await expect(button(page, 'Record part 1')).toBeDisabled();
  // The phone it was made on sends it: Record comes on by itself.
  await v.upload();
  await expect(button(page, 'Record part 1')).toBeEnabled({ timeout: 30_000 });
  await expect(text(page, /^Part 1 (is not on this device yet|has not been uploaded yet)/)).toHaveCount(0);
  await expect(button(page, NOTE_HERE)).toBeEnabled();
});

// ---- answering feedback ----

test('REV-040 "Hear the feedback" opens what the reviewer said', async ({ page }) => {
  await open(page, world(), 'TRANS');
  await openRecord(page, world(), 'P-NEEDS');
  await expect(button(page, /^\d+\. Hear the feedback\. Peer check · needs changes$/)).toBeVisible();
  await expect(button(page, /^\d+\. Fix it, or keep it and say why$/)).toBeVisible();
  await expect(primary(page)).toHaveText('Hear the feedback');
  await primary(page).click();
  await expect(text(page, label('P-NEEDS'))).toBeVisible();
  await expect(byId(page, 'header-close')).toBeVisible();
  // Decision 91: the check's one name.
  await expect(text(page, 'Peer check · needs changes')).toBeVisible();
  await expect(text(page, RITA)).toBeVisible();
  await expect(text(page, /· Version 1$/)).toBeVisible();
  await expect(button(page, `Play ${RITA}'s feedback`)).toBeVisible();
  await expect(text(page, '“Verse 18 is too fast”')).toBeVisible();
  await expect(button(page, 'Hear Version 1, the version they heard')).toBeVisible();
  await expect(button(page, 'Record a fix')).toBeVisible();
  await expect(button(page, 'Keep it, say why')).toBeVisible();
});

/** Record one part in the workspace with the voice file, then stop. */
async function recordAPart(page: Page): Promise<void> {
  await recordParts(page, 1);
}

test('REV-041 Record a fix answers the feedback with Version 2 @p0', async ({ page }) => {
  await open(page, world(), 'TRANS');
  await openRecord(page, world(), 'P-NEEDS');
  await button(page, 'Hear the feedback').click();
  await button(page, 'Record a fix').click();
  await expect(text(page, 'Recording Version 2')).toBeVisible();
  // The parts are Version 1's until something changes (LAN-83: no sentence says so).
  await expect(page.getByRole('button', { name: /^Version 1, \d+ parts? · / }).locator('visible=true').first()).toBeVisible();
  await deletePart(page, 3);
  await recordAPart(page);
  await publishButton(page).click();
  await expect(text(page, /^Answers the Peer (Review|check) feedback from Rita Reviewer$/)).toBeVisible();
  await expect(text(page, /Revised after the Peer (Review|check) feedback\./)).toBeVisible();
  // The feedback goes back to its check: Done's main button asks for the Peer check again.
  await expect(text(page, 'Next check')).toBeVisible();
  await expect(primary(page)).toHaveText(/^Ask /);
  await button(page, "Done, don't ask anyone").click();
  await sawToast(page, 'Version 2 published.');
  await expect(button(page, 'Versions and history')).toBeVisible();
  await expectSent(page, world());
  const p = await passageNow(world(), 'REV', 'P-NEEDS');
  expect(p.versions.length).toBe(2);
  expect(p.reviews.find((r) => r.kindId === 'peer')?.response).toBeTruthy();
});

test('REV-042 Record a fix offline', async ({ page, context }) => {
  await asPhone(page);
  await open(page, world(), 'TRANS');
  await openRecord(page, world(), 'P-Q2');
  // Kept on the device first: a fix starts from Version 2's parts, and a draft with a part that is not here is
  // locked offline (REC-062). What is missing offline here is only the voice feedback.
  await keepOnDevice(page);
  await button(page, 'Hear the feedback').click();
  await context.setOffline(true);
  await button(page, 'Record a fix').click();
  await expect(text(page, 'Recording Version 3')).toBeVisible();
  await recordAPart(page);
  await publishButton(page).click();
  await button(page, "Done, don't ask anyone").click();
  await sawToast(page, 'Version 3 published.');
  await context.setOffline(false);
  await expectSent(page, world(), 'A', 60_000);
  const p = await passageNow(world(), 'REV', 'P-Q2');
  expect(p.versions.length).toBe(3);
});

/** TRANS's Version 1 of a passage nobody else has recorded, its parts on the server, and REV's spoken-only "needs changes" whose voice note is not uploaded. */
async function spokenFeedbackAway(page: Page): Promise<{ label: string; upload: () => Promise<void> }> {
  const w = world();
  const label = await untouchedPassage(w, [JOHN]);
  const v = await recordNotUploaded(w, 'TRANS', { label }, { publish: true, parts: 2 });
  await v.upload();
  const feedback = await reviewNotUploaded(w, 'REV', { label });
  await open(page, w, 'TRANS');
  await caughtUp(page, w, 'TRANS');
  await openLabel(page, label);
  await button(page, 'Hear the feedback').click();
  return { label, upload: feedback.upload };
}

test('REV-057 Feedback said only aloud is heard before the version is kept as it is', async ({ page }) => {
  const feedback = await spokenFeedbackAway(page);
  // Keep waits and says why; Record a fix does not.
  await expect(text(page, words(en, 'passage.keep.waitsNotUploaded'))).toBeVisible({ timeout: 30_000 });
  await expect(button(page, 'Keep it, say why')).toBeDisabled();
  await expect(button(page, 'Record a fix')).toBeEnabled();
  // REV's phone sends the voice note: Keep comes on by itself.
  await feedback.upload();
  await expect(button(page, 'Keep it, say why')).toBeEnabled({ timeout: 30_000 });
  await expect(text(page, words(en, 'passage.keep.waitsNotUploaded'))).toHaveCount(0);
});

test('REV-058 Done says when the feedback it answers was said aloud and is not on this device', async ({ page }) => {
  await spokenFeedbackAway(page);
  await button(page, 'Record a fix').click();
  await recordAPart(page);
  await publishButton(page).click();
  await expect(text(page, words(en, 'recording.publish.answersUnheard'))).toBeVisible();
  // It says so, and does not hold Done.
  await button(page, "Done, don't ask anyone").or(button(page, /^Finish Version \d+$/)).first().click();
  await sawToast(page, 'Version 2 published.');
});

/** TRANS on a passage's feedback, at "Keep it, say why". */
async function toKeep(page: Page, key: 'P-Q1' | 'P-Q2' = 'P-Q1'): Promise<void> {
  await openRecord(page, world(), key);
  await button(page, 'Hear the feedback').click();
  await button(page, 'Keep it, say why').click();
  await expect(text(page, 'Keep it as it is?')).toBeVisible();
}

test('REV-043 Keep it, say why @p0', async ({ page, browser }) => {
  await open(page, world(), 'TRANS');
  await toKeep(page);
  await expect(text(page, 'Keep it, say why')).toBeVisible();
  await expect(byId(page, 'header-back')).toBeVisible();
  await expect(byId(page, 'header-close')).toHaveCount(0);
  await expect(text(page, `Say why. ${RITA} and the team will hear it.`)).toBeVisible();
  await expect(primary(page)).toHaveText('Keep it');
  await expect(primary(page)).toBeDisabled();
  await speakInto(page, 'Tap and say why', 4000);
  await field(page, 'Or type it').fill('Verse 12 is at the speed the elders asked for');
  await primary(page).click();
  await sawToast(page, 'Kept · your reason is on the record');
  await expect(button(page, 'Versions and history')).toBeVisible();
  await expect(primary(page)).not.toHaveText('Hear the feedback');
  await expectSent(page, world());
  const p = await passageNow(world(), 'REV', 'P-Q1');
  expect(p.versions.length).toBe(1);
  // REV hears and reads the reason.
  const rev = await device(browser, world(), 'REV');
  await openRecord(rev.page, world(), 'P-Q1');
  await button(rev.page, 'Versions and history').click();
  await button(rev.page, /^Reviews by version/).click();
  await button(rev.page, /^Peer (Review|check) from You$/).click();
  await expect(text(rev.page, new RegExp(`^${TOM} kept it`))).toBeVisible();
  await expect(text(rev.page, /Verse 12 is at the speed the elders asked for/)).toBeVisible();
  await rev.context.close();
});

test('REV-044 Undo after keeping', async ({ page }) => {
  // P-Q1 needs fresh feedback to keep and undo: REV asks for changes again on Version 1.
  await reviewLatest(world(), 'REV', 'P-Q1', 'peer', 'needs_changes', 'Still too fast');
  await open(page, world(), 'TRANS');
  await toKeep(page);
  await field(page, 'Or type it').fill('The elders chose this speed');
  await primary(page).click();
  await sawToast(page, 'Kept · your reason is on the record');
  // No toast offers Undo (decision 134): History's Undo on the keep, the newest entry, takes it back.
  await button(page, 'Versions and history').click();
  await text(page, 'History').click();
  await visible(page.getByRole('button', { name: 'Undo', exact: true })).first().click();
  await sawToast(page, 'Undone — the feedback is waiting again');
  await byId(page, 'header-close').click();
  await expect(primary(page)).toHaveText('Hear the feedback');
  await primary(page).click();
  await expect(button(page, 'Record a fix')).toBeVisible();
  await expect(button(page, 'Keep it, say why')).toBeVisible();
  // Keep it again, so later tests find it kept.
  await button(page, 'Keep it, say why').click();
  await field(page, 'Or type it').fill('The elders chose this speed');
  await primary(page).click();
  await sawToast(page, 'Kept · your reason is on the record');
  await expectSent(page, world());
});

test('REV-045 Keep it: a voice reason alone, and the way back', async ({ page }) => {
  await reviewLatest(world(), 'REV', 'P-Q2', 'peer', 'needs_changes', 'Verse 21 is unclear');
  await open(page, world(), 'TRANS');
  await toKeep(page, 'P-Q2');
  await byId(page, 'header-back').click();
  await expect(button(page, 'Record a fix')).toBeVisible();
  await button(page, 'Keep it, say why').click();
  await speakInto(page, 'Tap and say why', 3000);
  await expect(primary(page)).toBeEnabled();
  await primary(page).click();
  await sawToast(page, 'Kept · your reason is on the record');
  await expectSent(page, world());
  const p = await passageNow(world(), 'REV', 'P-Q2');
  const kept = p.departures.filter((d) => d.type === 'keep').at(-1);
  expect(kept?.reason).toBe('Said by voice');
  expect(kept?.reasonBlobHash).toBeTruthy();
});

test('REV-046 Only the author answers feedback', async ({ page }) => {
  await open(page, world(), 'TREV');
  await openRecord(page, world(), 'P-Q3');
  await expect(button(page, 'Hear the feedback')).toHaveCount(0);
  await button(page, 'Versions and history').click();
  await button(page, /^Reviews by version/).click();
  await visible(page.getByRole('button', { name: /^Peer (Review|check) from Rita Reviewer$/ })).first().click();
  await expect(text(page, 'Needs changes')).toBeVisible();
  await expect(button(page, 'Record a fix')).toHaveCount(0);
  await expect(button(page, 'Keep it, say why')).toHaveCount(0);
});

test('REV-048 Answering feedback on P-Q1 with a new version', async ({ page }) => {
  await reviewLatest(world(), 'REV', 'P-Q1', 'peer', 'needs_changes', 'Verse 15 needs a pause');
  // One line per feedback still open on Version 1 (the kept ones are answered).
  const open1 = (await passageNow(world(), 'TRANS', 'P-Q1')).awaitingResponse.length;
  await open(page, world(), 'TRANS');
  await openRecord(page, world(), 'P-Q1');
  await button(page, 'Hear the feedback').click();
  await button(page, 'Record a fix').click();
  await recordAPart(page);
  await publishButton(page).click();
  expect(open1).toBeGreaterThan(0);
  await expect(visible(page.getByText(/^Answers the Peer (Review|check) feedback from Rita Reviewer$/))).toHaveCount(open1);
  await button(page, "Done, don't ask anyone").click();
  await sawToast(page, 'Version 2 published.');
  await expectSent(page, world());
});

test('REV-049 Take back a review @p0', async ({ page }) => {
  await publishVersion(world(), 'TRANS', 'P-DRAFT');
  await ask(world(), 'TRANS', 'P-DRAFT', { kindId: 'peer', profile: 'REV' });
  await open(page, world(), 'REV');
  const approve = async () => {
    await startCheck(page, 'P-DRAFT');
    await primary(page).click();
    await button(page, 'Looks good').click();
    await sawToast(page, `Looks good · sent to ${TOM}`);
  };
  // Right away, from the review itself (no toast offers Undo, decision 134).
  await approve();
  await button(page, 'Versions and history').click();
  await button(page, /^Reviews by version/).click();
  await button(page, /^Peer (Review|check) from You$/).click();
  await button(page, 'Undo').click();
  await sawToast(page, 'Undone.');
  await openRecord(page, world(), 'P-DRAFT');
  await expect(doCheck(page, 'peer')).toBeVisible();
  // Later, from the check on the passage: the sheet offers Undo on REV's own check only.
  await approve();
  await openTeamRow(page, 'Peer check');
  await visible(sheet(page).getByRole('button', { name: 'Undo', exact: true })).click();
  await sawToast(page, 'Undone.');
  await expect(visible(sheet(page).getByRole('button', { name: 'Review it now' }))).toBeVisible();
  await closeSheet(page);
  // Later, from the history: the review taken back stays, crossed out.
  await approve();
  await button(page, 'Versions and history').click();
  await text(page, 'History').click();
  await expect(visible(page.getByText(/undone just now/))).toHaveCount(2);
  await visible(page.getByRole('button', { name: 'Undo', exact: true })).first().click();
  await expect(visible(page.getByText(/undone just now/))).toHaveCount(3);
  await expectSent(page, world());
  await expectNothingRefused(page, world());
  // The check is open again, and the request is back with REV.
  const p = await passageNow(world(), 'TRANS', 'P-DRAFT');
  expect(p.reviews.filter((r) => r.kindId === 'peer')).toEqual([]);
  expect(p.withdrawnReviews).toHaveLength(3);
  expect(p.requests.find((r) => r.kindId === 'peer')?.status).toBe('open');
});

test('REV-050 Notes on a check\'s help, a key word, and a reply', async ({ page }) => {
  const w = world();
  // A passage nobody has recorded yet, so this test's version is the one checked.
  const trans = await langAs(w, 'TRANS');
  const used = new Set([...Object.values(w.passages).map((p) => p.unitId)]);
  const [unitId, unit] = Object.entries(trans.getState().units)
    .find(([id, u]) => u.kind === 'passage' && !used.has(id) && u.label !== JOHN && !Object.values(trans.getState().takes).some((t) => t.unitId === id))!;
  const book = unit.parentUnitId ?? unitId;
  // COORD links a note to the Peer check (decision 91); TRANS adds a key word, a note, and Version 1 with the word tied to it.
  const coord = await langAs(w, 'COORD');
  const materialId = `note-${randomUUID()}`;
  await act(coord, (s) => commands(s).defineMaterial({ commandId: randomUUID(), materialId, kind: 'note', title: 'What to listen for', scope: {},
    fields: [{ fieldId: 'body', text: 'Is it clear who is speaking?' }] }), 'COORD writes a note for checkers');
  await act(coord, (s) => checkHelpSpecs(s, { commandId: randomUUID(), kindId: 'peer', help: { materialId }, linked: true }), 'COORD links it to the Peer check');
  const termId = `kt-${randomUUID()}`;
  await act(trans, (s) => commands(s).defineKeyTerm({ commandId: randomUUID(), termId, term: 'feast', gloss: '', unitScope: [book], rendering: 'big meal', note: 'For REV-050' }), 'TRANS adds "feast"');
  await act(trans, (s) => commands(s).addNote({ commandId: randomUUID(), unitId, anchor: { kind: 'passage' }, text: 'Not sure about the names' }), 'TRANS notes the passage');
  const takeId = await publishVersion(w, 'TRANS', { label: unit.label });
  const again = await langAs(w, 'TRANS');
  await act(again, (s) => commands(s).linkKeyTerms({ commandId: randomUUID(), takeId, termIds: [termId] }), 'TRANS ties "feast" to Version 1');

  await open(page, w, 'REV');
  await openLabel(page, unit.label);
  await doCheck(page, 'peer').click();
  const before = await eventCount(page);
  // The check's help, held (decisions.md 149; docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
  await holdToNote(page, button(page, /^What to listen for/));
  await expect(text(page, 'Note on What to listen for')).toBeVisible();
  await field(page, 'Or type it').fill('Ask about the names too');
  await button(page, 'Add a note').click();
  await sawToast(page, 'Added to your review.');
  // A key word tied to the version, held on its row on Listen; the sheet shows TRANS's word.
  await expect(text(page, 'Key words · 1')).toBeVisible();
  await holdToNote(page, button(page, /^feast/));
  await expect(text(page, 'Key word · feast')).toBeVisible();
  await expect(text(page, 'big meal')).toBeVisible();
  await field(page, 'Or type it').fill('Use the same word in every verse');
  await button(page, 'Add a note').click();
  await sawToast(page, 'Added to your review.');
  // A reply to TRANS's note.
  await button(page, /^Background/).click();
  await button(page, /^Notes · \d+$/).click();
  await button(page, 'Reply').click();
  await expect(text(page, `Reply to ${TOM_FIRST}`)).toBeVisible();
  await field(page, 'Or type it').fill('The names sound right');
  await button(page, 'Add a note').click();
  await sawToast(page, 'Added to your review.');
  await button(page, 'Close').click();
  // All three wait together in Feedback, each under what it is on; nothing is sent before the verdict.
  await openFeedback(page, 3);
  const feedback = byId(page, 'review-feedback');
  for (const on of ['For Peer check · 1', 'What to listen for', 'Key words · 1', 'feast', 'Replies · 1', `Reply to ${TOM_FIRST}`]) {
    await expect(feedback.getByText(on, { exact: true })).toBeVisible();
  }
  expect(await eventCount(page)).toBe(before);
  await primary(page).click();
  await expect(text(page, 'Feedback · 3')).toBeVisible();
  await button(page, 'Looks good').click();
  await sawToast(page, `Looks good · sent to ${TOM}`);
  await expectSent(page, w);
  // On the server, as TRANS's phone will read them: with the review, on the help, the word, and TRANS's note.
  const after = (await langAs(w, 'TRANS')).getState();
  const review = Object.values(after.kindReviews).find((r) => r.by === w.accounts.REV.id && after.takes[r.takeId]?.unitId === unitId)!;
  const notes = Object.values(after.notes).filter((n) => n.by === w.accounts.REV.id && n.unitId === unitId);
  expect(notes.map((n) => n.reviewId)).toEqual([review.id, review.id, review.id]);
  expect(notes.map((n) => n.anchor)).toEqual(expect.arrayContaining([
    { kind: 'passage', help: `material:${materialId}` },
    { kind: 'term', termId },
    expect.objectContaining({ kind: 'passage', replyTo: expect.stringMatching(/^note:/) })
  ]));
});

test('REV-060 A hold on a part or a key word adds a note on it, listed in Feedback, and it opens there', async ({ page, browser }) => {
  const w = world();
  // A passage of one chapter nobody has recorded, so its verses are chapter:verse from its label.
  const trans = await langAs(w, 'TRANS');
  const named = new Set(Object.values(w.passages).map((p) => p.unitId));
  const [unitId, unit] = Object.entries(trans.getState().units)
    .find(([id, u]) => u.kind === 'passage' && !named.has(id) && u.label !== JOHN && /^\D+ \d+:\d+–\d+$/.test(u.label)
      && !Object.values(trans.getState().takes).some((t) => t.unitId === id))!;
  const [, chapter, first, last] = /(\d+):(\d+)–(\d+)$/.exec(unit.label)!.map(Number) as [number, number, number, number];
  const verses = Array.from({ length: last - first + 1 }, (_, i) => `${chapter}:${first + i}`);
  const book = unit.parentUnitId ?? unitId;
  // TRANS: a key word tied to Version 1, whose first part says the first two verses.
  const termId = `kt-${randomUUID()}`;
  await act(trans, (s) => commands(s).defineKeyTerm({ commandId: randomUUID(), termId, term: 'mercy', gloss: '', unitScope: [book], rendering: 'kind heart', note: 'For REV-060' }), 'TRANS adds "mercy"');
  const takeId = await publishVersion(w, 'TRANS', { label: unit.label });
  const again = await langAs(w, 'TRANS');
  await act(again, (s) => commands(s).linkKeyTerms({ commandId: randomUUID(), takeId, termIds: [termId] }), 'TRANS ties "mercy" to Version 1');
  const cards = again.getState().takes[takeId]!.cardHashes;
  await act(again, (s) => cardVerseEvents(s, { commandId: randomUUID(), unitId, cards, verses,
    marks: [{ t: 'set', s: 0, e: 1 }, { t: 'set', s: 2, e: 2 }, { t: 'set', s: 3, e: verses.length - 1 }] }) as never, 'TRANS says which verses each part holds');

  await open(page, w, 'REV');
  await openLabel(page, unit.label);
  await doCheck(page, 'peer').click();
  // The first time, a line points at a finger that holds Part 1 (Caleb, 2026-12-03).
  await expect(byId(page, 'hold-tip')).toHaveText('Hold to add a note');
  await expect(text(page, 'Hold anything to add a note')).toHaveCount(0);
  // A hold on Part 1 opens its sheet: the whole part, or one of its two verses.
  await holdToNote(page, partRow(page, 1));
  const on = byId(page, 'note-on');
  await expect(on.getByRole('button', { name: 'Whole part', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(on.getByRole('button', { name: /^Verse \d+$/ })).toHaveCount(2);
  await on.getByRole('button', { name: `Verse ${first + 1}`, exact: true }).click();
  await expect(on.getByRole('button', { name: `Verse ${first + 1}`, exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(text(page, `${unit.label} · Part 1 · Verse ${first + 1}`)).toBeVisible();
  await field(page, 'Or type it').fill('A word is missing here');
  await button(page, 'Add a note').click();
  await sawToast(page, 'Added to your review.');
  // The first hold puts the line away for good; the small line stays.
  await expect(byId(page, 'hold-tip')).toHaveCount(0);
  await expect(text(page, 'Hold anything to add a note')).toBeVisible();
  // A hold on the key word tied to the version: the sheet shows TRANS's word.
  await holdToNote(page, button(page, /^mercy/));
  await expect(text(page, 'Key word · mercy')).toBeVisible();
  await expect(text(page, 'kind heart')).toBeVisible();
  await field(page, 'Or type it').fill('Is this the word the team uses?');
  await button(page, 'Add a note').click();
  await sawToast(page, 'Added to your review.');
  // Both in Feedback, each under what it is on.
  await openFeedback(page, 2);
  const feedback = byId(page, 'review-feedback');
  for (const said of ['Recording · 1', `Part 1 · Verse ${first + 1}`, 'A word is missing here', 'Key words · 1', 'mercy', 'Is this the word the team uses?']) {
    await expect(feedback.getByText(said, { exact: true })).toBeVisible();
  }
  // Decide shows the same Feedback; Needs changes sends both notes with it.
  await primary(page).click();
  await expect(byId(page, 'review-feedback').getByText(`Part 1 · Verse ${first + 1}`, { exact: true })).toBeVisible();
  await button(page, 'Needs changes').click();
  await button(page, 'Or type it').click();
  await field(page, 'Or type it — what worked, what didn\'t').fill('Check the first verses');
  await primary(page).click();
  await sawToast(page, `Feedback sent to ${TOM}`);
  await expectSent(page, w);
  const after = (await langAs(w, 'TRANS')).getState();
  const notes = Object.values(after.notes).filter((n) => n.by === w.accounts.REV.id && n.unitId === unitId);
  expect(notes.map((n) => n.anchor)).toEqual(expect.arrayContaining([
    { kind: 'version', takeId, part: cards[0], verse: verses[1] },
    { kind: 'term', termId }
  ]));
  // TRANS sees what each note is on, and each opens there.
  const t = await device(browser, w, 'TRANS');
  await openLabel(t.page, unit.label);
  await primary(t.page).click();
  await expect(text(t.page, `Part 1 · Verse ${first + 1}`)).toBeVisible();
  await expect(text(t.page, 'Key word · mercy')).toBeVisible();
  await button(t.page, 'mercy').click();
  await expect(text(t.page, 'kind heart', false)).toBeVisible();
  await back(t.page).click();
  await button(t.page, 'Part 1').click();
  await expect(button(t.page, 'Record Part 1 again')).toHaveAttribute('aria-pressed', 'true');
  await t.context.close();
});

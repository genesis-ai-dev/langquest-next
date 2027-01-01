// 05 The passage record (docs/ui-test-suite/05-passage-record.md): publishing
// and then asking, sending a check to its people, Ask someone, and
// withdrawing. These change passages, so this file has a world of its own.
// Recording itself belongs to 06 REC: here one part is recorded with
// Chrome's fake microphone (06-recording-helpers) only to reach the page
// publishing opens.
import type { Browser, Page } from '@playwright/test';
import { button, byId, enterPassage, expect, field, openAs, screenText, tab, test, text, type AccountKey } from './support';
import { catalog, say } from './account-helpers';
import { uploadVoice, useRunWorld } from './reviewing-helpers';

import {
  actAs, closeSheet, expand, header, id, mainButton, myWork, openTeamRow, pageFor, passageAs, pathStep, recordAs, recordOn, recordOnePart,
  refreshRecord, sheet, sheetButtons, somethingElse, sparePassages, teamRow, versionsPage, type Passage
} from './05-passage-helpers';

// One world for the run, kept when a failed test restarts the worker (reviewing-helpers.ts useRunWorld).
const world = useRunWorld('05-asking');
const nameOf = (who: AccountKey) => world().accounts[who].name;
const label = (p: Passage) => (typeof p === 'string' ? world().passages[p].label : p.label);

/** In the workspace: Done, the last look with the next check ready to ask (decision 127). */
async function openDone(page: Page): Promise<void> {
  await expect(byId(page, 'publish-button')).toHaveText('Done');
  await byId(page, 'publish-button').click();
  await expect(text(page, 'Next check')).toBeVisible({ timeout: 30_000 });
}

/** Done, then "Done, don't ask anyone": Version `n` is published and nobody is asked yet. */
async function publishLater(page: Page, n = 1): Promise<void> {
  await openDone(page);
  await button(page, "Done, don't ask anyone").click();
  await toast(page, `Version ${n} published.`);
}

/** From the record's main button (Record or Continue recording): record one part, unless the draft has some, then Done. */
async function recordAndDone(page: Page, opts: { record?: boolean } = {}): Promise<void> {
  await byId(page, 'primary-action').click();
  await expect(byId(page, 'record-button')).toBeVisible();
  if (opts.record !== false) await recordOnePart(page);
  await openDone(page);
}

async function toast(page: Page, message: string | RegExp): Promise<void> {
  await expect(byId(page, 'toast')).toBeVisible();
  await expect(byId(page, 'toast')).toContainText(message);
}

/** My Work's whole text, after pulling from the server. */

/**
 * P-DRAFT as PASS-012 leaves it: Version 1, with nothing asked of the Peer
 * check (`peerTo` asks it of someone first). A test that runs on a fresh
 * world (Playwright starts one after a failure) sets it up through the
 * server, as TRANS, instead of depending on the tests before it.
 */
async function draftPublished(peerTo?: AccountKey): Promise<void> {
  const w = world();
  const unitId = w.passages['P-DRAFT'].unitId;
  const p = await passageAs(w, 'TRANS', 'P-DRAFT');
  if (!p.recorded) {
    const cards = p.drafts[0]!.cardHashes;
    await actAs(w, 'TRANS', (c) => c.publishVersion({ commandId: id(), unitId, cardHashes: cards, actorId: w.accounts.TRANS.id }), 'TRANS publishes P-DRAFT');
  }
  const open = (await passageAs(w, 'TRANS', 'P-DRAFT')).openRequests.filter((r) => r.kindId === 'peer');
  if (!peerTo && open.length) await actAs(w, 'TRANS', (c) => open.flatMap((r) => c.withdrawRequest({ commandId: id(), requestId: r.id })), 'withdraw');
  if (peerTo && !open.some((r) => r.profileId === w.accounts[peerTo].id)) {
    await actAs(w, 'TRANS', (c) => c.ask({ commandId: id(), unitId, what: 'review', kindId: 'peer', profileId: w.accounts[peerTo].id }), 'ask');
  }
}

// ---- doing what the main button says --------------------------------------------------------

test('PASS-011 Record opens the workspace, and the record updates after publishing @p0', async ({ browser }) => {
  const L = label('P-Q1');
  const page = await recordAs(browser, world(), 'TRANS', 'P-Q1');
  expect(await mainButton(page)).toBe('Record');
  await byId(page, 'primary-action').click();
  await expect(byId(page, 'record-button')).toBeVisible();
  await expect(header(page)).toHaveText(L);
  await recordOnePart(page);
  await publishLater(page);
  await expect(header(page)).toHaveText(L);
  // Done is the button in the recording, not a step: Record says when it was published (Caleb Koster, 2026-12-18).
  expect(await pathStep(page, 'Record').getAttribute('aria-label')).toMatch(/^\d\. Record\. Version 1 · (.+ · )?Published (Just now|just now)$/);
  // My Work no longer asks TRANS to record it.
  expect(await myWork(page)).not.toContain(`${L} Record`);
});

test('PASS-012 Done, then asking: the check\'s people are picked @p0', async ({ browser }) => {
  const L = label('P-DRAFT');
  const page = await recordAs(browser, world(), 'TRANS', 'P-DRAFT');
  expect(await mainButton(page)).toBe('Continue recording');
  await recordAndDone(page, { record: false });
  // The last look: the next check and its people, before anything is published.
  const all = await screenText(page);
  expect(all).toContain('NEXT CHECK Peer check');
  expect(all).toMatch(/Peer check (\w\w )*(Rita Reviewer, Trevor Both|Trevor Both, Rita Reviewer) Back translation/);
  await expect(byId(page, 'primary-action')).toHaveText('Ask the Peer check team');
  await expect(button(page, 'Someone else')).toBeVisible();
  await expect(button(page, "Done, don't ask anyone")).toBeVisible();
  // One tap publishes Version 1 and asks.
  await byId(page, 'primary-action').click();
  await toast(page, 'Sent to the Peer check team — anyone on it will see it on My Work');
  await expect(header(page)).toHaveText(L);
  expect(await teamRow(page, 'Peer check').getAttribute('aria-label')).toMatch(/^\d+\. Peer check, asked the Peer check team$/);
  // The toast has no Undo (decision 134): History's Withdraw takes the request back.
  await versionsPage(page);
  await expand(page, 'History', /^Version \d+ published$|^Asked /);
  await button(page, 'Withdraw').click();
  await toast(page, 'Request withdrawn');
  await byId(page, 'header-close').click();
  await expect(teamRow(page, 'Peer check')).toHaveAttribute('aria-label', /^\d+\. Peer check$/);
  // REV's My Work does not hold it.
  const rev = await pageFor(browser, world(), 'REV');
  expect(await myWork(rev)).not.toContain(L);
});

test('PASS-013 Done, then asking someone else', async ({ browser }) => {
  const L = label('P-Q2');
  const page = await recordAs(browser, world(), 'TRANS', 'P-Q2');
  await recordAndDone(page);
  await button(page, 'Someone else').click();
  await expect(header(page)).toHaveText('Ask for Peer check');
  expect(await screenText(page)).toContain(`Ask for Peer check ${L} · Alpha`);
  await byId(page, 'header-close').click();
  await expect(header(page)).toHaveText(L);
  await expect(page.getByRole('heading', { name: 'Version 1 published' })).toHaveCount(0);
});

test('PASS-014 Done, then send later', async ({ browser }) => {
  const L = label('P-Q3');
  const page = await recordAs(browser, world(), 'TRANS', 'P-Q3');
  await recordAndDone(page);
  await button(page, "Done, don't ask anyone").click();
  await toast(page, 'Version 1 published.');
  await expect(header(page)).toHaveText(L);
  expect(await mainButton(page)).toBe('Ask for the peer check');
  await byId(page, 'primary-action').click();
  await expect(header(page)).toHaveText('Ask for a check');
  await expect(byId(page, 'header-close')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Version 1 published' })).toHaveCount(0);
});

test('PASS-015 Ask for the check from the main button', async ({ browser }) => {
  const L = label('P-SUBMITTED');
  const page = await recordAs(browser, world(), 'TRANS', 'P-SUBMITTED');
  expect(await mainButton(page)).toBe('Ask for the back translation');
  await byId(page, 'primary-action').click();
  await expect(header(page)).toHaveText('Ask for a check');
  await expect(byId(page, 'header-close')).toBeVisible();
  const all = await screenText(page);
  expect(all).toContain(`Ask for a check ${L} NEXT, ASK FOR A CHECK Back translation`);
  expect(all).toMatch(/Back translation (\w\w )*(Rita Reviewer, Trevor Both|Trevor Both, Rita Reviewer)/);
  await expect(byId(page, 'primary-action')).toHaveText('Ask the Back translation team');
  await button(page, 'Someone else').click();
  await expect(header(page)).toHaveText('Ask for Back translation');
});

// ---- the step sheet ----------------------------------------------------------------------------

test('PASS-022 Send to the check\'s people in one tap', async ({ browser }) => {
  const L = label('P-DRAFT');
  await draftPublished();
  const page = await recordAs(browser, world(), 'TRANS', 'P-DRAFT');
  await openTeamRow(page, 'Peer check');
  await button(page, 'Send to the Peer check team').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await toast(page, 'Sent to the Peer check team — anyone on it will see it on My Work');
  await expect(teamRow(page, 'Peer check')).toHaveAttribute('aria-label', /^\d+\. Peer check, asked the Peer check team$/);
  for (const who of ['REV', 'TREV'] as AccountKey[]) {
    const all = await myWork(await pageFor(browser, world(), who), `asked by ${nameOf('TRANS')}`);
    expect(all, who).toContain(L);
    expect(all, who).toContain(`asked by ${nameOf('TRANS')}`);
  }
  const mine = await myWork(page);
  expect(mine).toMatch(/Waiting on others/);
  // Resets: withdraw it from History, so PASS-037 finds the Peer check not asked.
  await refreshRecord(page, world(), 'P-DRAFT');
  await versionsPage(page);
  await expand(page, 'History', /^Version \d+ published$|^Asked /);
  await button(page, 'Withdraw').click();
  await toast(page, 'Request withdrawn');
});

// ---- Ask someone -------------------------------------------------------------------------------

test('PASS-037 Ask someone for a check: who is listed first @p0', async ({ browser }) => {
  const L = label('P-DRAFT');
  await draftPublished();
  const page = await recordAs(browser, world(), 'TRANS', 'P-DRAFT');
  await openTeamRow(page, 'Peer check');
  // The Peer check's own, the first in the sheet.
  await sheet(page).getByRole('button', { name: 'Send to someone else', exact: true }).first().click();
  await expect(header(page)).toHaveText('Ask for Peer check');
  const all = await screenText(page);
  expect(all).toContain(`Ask for Peer check ${L} · Alpha`);
  await expect(byId(page, 'header-close')).toBeVisible();
  expect(await tab(page, 'map').isVisible()).toBe(false);
  await expect(button(page, 'Someone on the team')).toBeVisible();
  await expect(button(page, 'Someone without the app')).toBeVisible();
  const radios = await page.getByRole('radio').evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent !== null)
    // Without the avatars' initials ("Ri", "Tr").
    .map((e) => (e as HTMLElement).innerText.replace(/\s+/g, ' ').replace(/(^| )([A-Z][a-z] )+/g, '$1').trim()));
  // The check's team first, then its people, then everyone else who holds Review here, by name.
  expect(radios[0]).toMatch(/^The Peer check team (Rita Reviewer, Trevor Both|Trevor Both, Rita Reviewer)$/);
  const people = radios.slice(1);
  expect(people).toEqual([
    `${nameOf('REV')} Reviewer`, `${nameOf('TREV')} Translator-Reviewer`,
    ...(['ADMIN', 'COORD', 'KEPT', 'LADMIN'] as AccountKey[]).map(nameOf).sort().map((n) => expect.stringMatching(new RegExp(`^${n} `)))
  ]);
  expect(all.toLowerCase()).toContain('everyone else');
  expect(all).not.toContain(nameOf('VIEW'));
  await expect(byId(page, 'primary-action')).toHaveText('Ask the Peer check team');
});

test('PASS-038 Ask a person, with directions and a question, and no due date @p0', async ({ browser }) => {
  const L = label('P-DRAFT');
  const trev = nameOf('TREV');
  await draftPublished();
  const page = await recordAs(browser, world(), 'TRANS', 'P-DRAFT');
  await openTeamRow(page, 'Peer check');
  // The Peer check's own, the first in the sheet.
  await sheet(page).getByRole('button', { name: 'Send to someone else', exact: true }).first().click();
  await page.getByRole('radio', { name: new RegExp(`^${trev}`) }).locator('visible=true').first().click();
  await expect(byId(page, 'primary-action')).toHaveText('Ask Trevor');
  await field(page, 'Or type them').fill("Listen for the parable's ending");
  await field(page, 'Ask something specific').fill("Is the host's anger clear?");
  await button(page, 'Add question').click();
  const listed = await screenText(page);
  expect(listed.toLowerCase()).toContain("they’ll answer");
  expect(listed).toContain("Is the host's anger clear? Yes/No");
  await expect(button(page, 'Remove question')).toBeVisible();
  // Due dates are gone (decision 126): no By when, no date to type.
  expect((await screenText(page)).toLowerCase()).not.toMatch(/by when|\bdue\b/);
  await expect(field(page, /^Or a date, like /)).toHaveCount(0);
  await byId(page, 'primary-action').click();
  await toast(page, `${trev} will see it on their My Work`);
  await expect(header(page)).toHaveText(L);
  await expect(teamRow(page, 'Peer check')).toHaveAttribute('aria-label', new RegExp(`^\\d+\\. Peer check, asked ${trev}$`));
  await versionsPage(page);
  await expand(page, 'History', /^Version \d+ published$|^Asked /);
  expect(await screenText(page)).toMatch(new RegExp(`Asked ${trev} for Peer check You · .+ — open Withdraw`));
  const all = await myWork(await pageFor(browser, world(), 'TREV'), `asked by ${nameOf('TRANS')}`);
  expect(all).toContain(L);
  expect(all).toContain(`asked by ${nameOf('TRANS')}`);
  expect(all).not.toMatch(/\bdue\b/);
});

/** PASS-039 for one role: asks Kept to record a spare passage (`at` picks the passage), then withdraws it from History. */
async function askToRecordThenWithdraw(browser: Browser, who: AccountKey, at: number): Promise<void> {
  const p = (await sparePassages(world(), 2))[at]!;
  const kept = nameOf('KEPT');
  const page = await recordAs(browser, world(), who, p);
  await somethingElse(page);
  await button(page, /^Someone else should do this/).click();
  await page.getByRole('radio', { name: new RegExp(`^${kept}`) }).locator('visible=true').first().click();
  await expect(byId(page, 'primary-action')).toHaveText('Ask Kept');
  await byId(page, 'primary-action').click();
  await toast(page, `${kept} will see it on their My Work`);
  await expect(header(page), who).toHaveText(p.label);
  expect(await pathStep(page, 'Record').getAttribute('aria-label'), who).toMatch(new RegExp(`Record\\. You asked ${kept}\\. Tell it`));
  // The toast has no Undo (decision 134): History's Withdraw takes the request back.
  await versionsPage(page);
  await expand(page, 'History', /^Version \d+ published$|^Asked /);
  await button(page, 'Withdraw').click();
  await toast(page, 'Request withdrawn');
  await expect.poll(() => screenText(page), { message: who }).toMatch(new RegExp(`Asked ${kept} to record .*withdrawn`));
  await byId(page, 'header-close').click();
  await expect.poll(async () => pathStep(page, 'Record').getAttribute('aria-label'), { message: who }).not.toContain('asked');
}

test('PASS-039 COORD Ask someone to record, then withdraw it', async ({ browser }) => {
  await askToRecordThenWithdraw(browser, 'COORD', 0);
});

test('PASS-039 LADMIN Ask someone to record, then withdraw it', async ({ browser }) => {
  await askToRecordThenWithdraw(browser, 'LADMIN', 1);
});

/** Ask someone for the Back translation of P-DRAFT, from its step sheet. */
async function askForBt(page: Page): Promise<void> {
  await openTeamRow(page, 'Back translation');
  // The Back translation's row is the sheet's last.
  await sheet(page).getByRole('button', { name: /^(Send to someone else|Ask someone)$/ }).last().click();
  await expect(header(page)).toHaveText('Ask for Back translation');
}

test('PASS-041 Your own questions', async ({ browser }) => {
  await draftPublished();
  const page = await recordAs(browser, world(), 'TRANS', 'P-DRAFT');
  await askForBt(page);
  await expect(button(page, 'Add question')).toBeDisabled();
  const type = page.getByRole('button', { name: /^Answer: / }).locator('visible=true').first();
  await expect(type).toHaveText('Answer: Yes/No');
  for (const next of ['Answer: Text', 'Answer: 1–5', 'Answer: Yes/No']) { await type.click(); await expect(type).toHaveText(next); }
  const ask = field(page, 'Ask something specific');
  await ask.fill('First question?');
  await button(page, 'Add question').click();
  await ask.fill('Second question?');
  await button(page, 'Add question').click();
  await page.getByRole('button', { name: 'Remove question' }).locator('visible=true').first().click();
  const all = await screenText(page);
  expect(all).not.toContain('First question?');
  expect(all).toContain('Second question?');
});

/** On the ask page: Someone without the app, Make a link, and the link the message then holds. */
async function makeLink(page: Page): Promise<string> {
  await expect(byId(page, 'primary-action')).toHaveText('Make a link');
  // A phone that has not pulled the upload's confirmation yet says to try again: the test closes the message and does so.
  await expect(async () => {
    const said = button(page, 'Close the message');
    if (await said.isVisible()) await said.click();
    if (await byId(page, 'primary-action').textContent() === 'Make a link') await byId(page, 'primary-action').click();
    await expect(byId(page, 'ask-link')).toBeVisible({ timeout: 4_000 });
  }).toPass({ timeout: 30_000 });
  await expect(byId(page, 'primary-action')).toHaveText('Share the link');
  return /https?:\/\/\S+\/r\/[A-Za-z0-9_-]{22}/.exec(await byId(page, 'ask-link').innerText())![0];
}

test('PASS-042 Ask someone without the app', async ({ browser }) => {
  // Why: someone who will never install the app can still listen and answer (docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md).
  const [p] = await sparePassages(world(), 1, 62);
  await recordOn(world(), 'TRANS', p!, { parts: 2, publish: true });
  const page = await recordAs(browser, world(), 'TRANS', p!);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await openTeamRow(page, 'Peer check');
  await sheet(page).getByRole('button', { name: 'Send to someone else', exact: true }).first().click();
  await button(page, 'Someone without the app').click();
  // Nothing to fill in first: no name, no phone number.
  const all = await screenText(page);
  expect(all).toContain('Anyone with the link can listen and answer.');
  expect(all).toContain('Counts toward the step · 14 days');
  expect(all).not.toContain('Phone number');
  await field(page, 'Add your own words').fill('Thank you for helping us');
  const url = await makeLink(page);
  await byId(page, 'primary-action').click();
  await toast(page, 'Copied.');
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(`Hi there — could you listen to ${p!.label} in Alpha and tell us what you understood?\n\nThank you for helping us\n\n${url}`);

  // Someone with no account opens it in a browser of their own, listens, and answers under the name they type.
  const theirs = await browser.newContext();
  const guest = await theirs.newPage();
  await guest.goto(url);
  await expect(guest.getByRole('heading', { name: p!.label })).toBeVisible();
  await guest.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(guest.locator('#time')).toHaveText(/^0:0[1-9]/);
  await guest.getByRole('button', { name: /Good$/ }).click();
  await guest.getByLabel('Your name').fill('Pastor Garang');
  await guest.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(guest.locator('#done')).toBeVisible();
  await theirs.close();

  // The answer finishes the Peer check, under that name.
  await refreshRecord(page, world(), p!);
  await expect(teamRow(page, 'Peer check')).toHaveAttribute('aria-label', '2. Peer check, looks good');
  const peer = (await passageAs(world(), 'TRANS', p!)).steps.flatMap((s) => s.kinds).find((k) => k.kindId === 'peer')!;
  expect(peer.state).toBe('approved');
  expect(peer.review).toMatchObject({ via: 'link', givenBy: 'Pastor Garang' });
});

test('PASS-074 A link for a back translation is feedback only', async ({ browser }) => {
  // Why: "Good" on a link makes no back translation, so it may not finish that step.
  await draftPublished();
  const page = await recordAs(browser, world(), 'TRANS', 'P-DRAFT');
  await askForBt(page);
  await button(page, 'Someone without the app').click();
  let all = await screenText(page);
  expect(all).toContain('Answers from this link are feedback. They do not finish this step.');
  expect(all).toContain('Feedback only · 14 days');
  await page.getByTestId('ask-link-options').locator('visible=true').click();
  await expect(button(page, 'Counts toward the step')).toHaveCount(0);
  await field(page, 'Who it is for · optional').fill('Pastor Garang');
  await button(page, '30 days').click();
  const first = await makeLink(page);
  // Another choice makes another link.
  await button(page, '7 days').click();
  await expect(byId(page, 'ask-link')).toBeHidden();
  expect(await makeLink(page)).not.toBe(first);
  all = await screenText(page);
  expect(all).toContain('Feedback only · 7 days');
});

test('PASS-075 Close a review link that went to the wrong people', async ({ browser }) => {
  // Why: a link sent to the wrong group played the recording for up to 90 days, and no screen could close it (LAN-687).
  const [p] = await sparePassages(world(), 1, 63);
  await recordOn(world(), 'TRANS', p!, { parts: 1, publish: true });
  const page = await recordAs(browser, world(), 'TRANS', p!);
  await openTeamRow(page, 'Peer check');
  await sheet(page).getByRole('button', { name: 'Send to someone else', exact: true }).first().click();
  await button(page, 'Someone without the app').click();
  await expect(text(page, 'Open links')).toBeHidden();
  await page.getByTestId('ask-link-options').locator('visible=true').click();
  await field(page, 'Who it is for · optional').fill('Kijiji group');
  const url = await makeLink(page);

  // Whoever has the link can play the recording.
  const theirs = await browser.newContext();
  const guest = await theirs.newPage();
  await guest.goto(url);
  await expect(guest.getByRole('heading', { name: p!.label })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Play', exact: true })).toBeVisible();

  // The sender sees the link among the passage's open links, and closes it.
  const row = page.getByTestId(/^open-link-/).locator('visible=true');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Kijiji group');
  await row.getByRole('button', { name: 'Close link', exact: true }).click();
  await expect(sheet(page)).toContainText('Close this link?');
  await sheet(page).getByRole('button', { name: 'Close link', exact: true }).click();
  await toast(page, 'Link closed.');
  await expect(row).toHaveCount(0);
  // The message that held it is gone too, so a closed link is not shared.
  await expect(byId(page, 'ask-link')).toBeHidden();
  await expect(byId(page, 'primary-action')).toHaveText('Make a link');

  // The link plays nothing now.
  await guest.reload();
  await expect(guest.getByRole('heading', { name: 'This link does not work' })).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Play', exact: true })).toHaveCount(0);
  await theirs.close();
});

/** COORD's request to record P-Q4 (the fixture's): the roles that may withdraw it, and those that may not. */
async function withdrawRequestOnQ4(browser: Browser, who: AccountKey, mayWithdraw: boolean): Promise<void> {
  const p = await recordAs(browser, world(), who, 'P-Q4');
  await versionsPage(p);
  await expand(p, 'History', /^Version \d+ published$|^Asked /);
  expect(await button(p, 'Withdraw').isVisible().catch(() => false), who).toBe(mayWithdraw);
  if (who === 'LADMIN') {
    await button(p, 'Withdraw').click();
    await toast(p, 'Request withdrawn');
  }
}

test('PASS-044 TRANS Withdraw a request from History', async ({ browser }) => {
  // TRANS withdraws its own request, to Pastor Garang: one an older build made, by name and number, before review links.
  await draftPublished();
  const open = (await passageAs(world(), 'TRANS', 'P-DRAFT')).openRequests.filter((r) => r.guest);
  if (!open.length) {
    await actAs(world(), 'TRANS', (c) => c.ask({ commandId: id(), unitId: world().passages['P-DRAFT'].unitId, what: 'review', kindId: 'bt',
      guest: { name: 'Pastor Garang', channel: 'sms', contact: '+211 555 0100' } }), 'ask Pastor Garang');
  }
  const page = await recordAs(browser, world(), 'TRANS', 'P-DRAFT');
  await versionsPage(page);
  await expand(page, 'History', /^Version \d+ published$|^Asked /);
  const row = page.getByRole('button', { name: /^Asked Pastor Garang for Back Translation/ }).locator('visible=true').first();
  await expect(row.or(text(page, /Asked Pastor Garang for/, false)).first()).toBeVisible();
  await button(page, 'Withdraw').click();
  await toast(page, 'Request withdrawn');
  await expect.poll(() => screenText(page)).toMatch(/Asked Pastor Garang for .*withdrawn/);
});

// COORD's request to record P-Q4: not TRANS's or TREV's to withdraw; COORD and LADMIN (Assign work) may. LADMIN goes last: it withdraws it.
test('PASS-044 TRANS cannot withdraw COORD\'s request', async ({ browser }) => { await withdrawRequestOnQ4(browser, 'TRANS', false); });
test('PASS-044 TREV cannot withdraw COORD\'s request', async ({ browser }) => { await withdrawRequestOnQ4(browser, 'TREV', false); });
test('PASS-044 COORD may withdraw its request', async ({ browser }) => { await withdrawRequestOnQ4(browser, 'COORD', true); });
test('PASS-044 LADMIN may withdraw COORD\'s request', async ({ browser }) => {
  await withdrawRequestOnQ4(browser, 'LADMIN', true);
  expect(await myWork(await pageFor(browser, world(), 'TRANS'))).not.toContain(label('P-Q4'));
  void sheetButtons;
});

test('PASS-076 A recording has one length', async ({ browser }) => {
  // Why: a version's card said 0:27 and the player under it 0:26, and a review link's page 0:26 (LAN-675).
  const w = world();
  const [p] = await sparePassages(w, 1, 64);
  // A phone times a part by its clock, so its file can be a little shorter than the record says.
  const cards: Awaited<ReturnType<typeof uploadVoice>>[] = [];
  for (let i = 0; i < 3; i++) cards.push({ ...await uploadVoice(w, 'TRANS', 1.5, 8.4), durationMs: 8600 });
  await actAs(w, 'TRANS', (c) => cards.flatMap((card) => {
    const recordingId = id();
    return c.addRecording({ commandId: recordingId, recordingId, unitId: p!.unitId, kind: 'target', card });
  }));
  await actAs(w, 'TRANS', (c) => c.publishVersion({ commandId: id(), unitId: p!.unitId, cardHashes: cards.map((x) => x.hash), actorId: w.accounts.TRANS.id }));

  const page = await recordAs(browser, w, 'TRANS', p!);
  await expect(text(page, '0:27')).toBeVisible();
  await versionsPage(page);
  await text(page, '3 parts · 0:27').click();
  await expect(page.getByText('0:09', { exact: true }).locator('visible=true')).toHaveCount(3);
  await expect(text(page, '3 parts · 0:27')).toBeVisible();
  await expect(text(page, '0:27')).toBeVisible();
  // It stays so once the player has the file, which knows a length of its own.
  await button(page, 'Play Version 1').click();
  await expect(text(page, '0:02')).toBeVisible({ timeout: 15_000 });
  await expect(text(page, '0:27')).toBeVisible();
  await button(page, 'Pause').first().click();

  // Someone without the app, on a review link.
  await refreshRecord(page, w, p!);
  await openTeamRow(page, 'Peer check');
  await sheet(page).getByRole('button', { name: 'Send to someone else', exact: true }).first().click();
  await button(page, 'Someone without the app').click();
  const url = await makeLink(page);
  const theirs = await browser.newContext();
  const guest = await theirs.newPage();
  await guest.goto(url);
  await expect(guest.locator('#time')).toHaveText('0:00 / 0:27');
  await theirs.close();
});

test('PASS-070 TRANS Ask for review on an older version, and the check hears it', async ({ browser }) => {
  // Why: a translator records two versions, likes Version 1 better, and sends that one to the peer check
  // (docs/decisions/2026-12-02-ask-for-review-on-any-version.md).
  const [p] = await sparePassages(world(), 1, 60);
  await recordOn(world(), 'TRANS', p!, { parts: 2, publish: true });
  await recordOn(world(), 'TRANS', p!, { parts: 3, publish: true, note: 'Second try' });
  const page = await recordAs(browser, world(), 'TRANS', p!);
  await versionsPage(page);
  // Every version has Ask for review, and keeps its trash.
  const asks = page.getByRole('button', { name: 'Ask for review', exact: true }).locator('visible=true');
  await expect(asks).toHaveCount(2);
  await expect(button(page, 'Delete Version 1')).toBeVisible();
  // Version 1 is the lower card: newest first.
  await asks.nth(1).click();
  await expect(header(page)).toHaveText('Ask for review');
  const all = await screenText(page);
  expect(all).toContain('Version 1');
  expect(all).not.toContain('Version 2');
  // Version 1's next check is picked; another may be picked instead.
  await expect(page.getByRole('radio', { name: /^Peer check/ }).locator('visible=true').first()).toBeChecked();
  await page.getByRole('radio', { name: /^Back translation/ }).locator('visible=true').first().click();
  await expect(byId(page, 'primary-action')).toContainText(/Back translation/i);
  await page.getByRole('radio', { name: /^Peer check/ }).locator('visible=true').first().click();
  await byId(page, 'primary-action').click();
  await toast(page, /./);
  await expect.poll(async () => (await passageAs(world(), 'TRANS', p!)).openRequests.map((r) => [r.kindId, r.versionN])).toEqual([['peer', 1]]);

  // The peer checker sees which version, and the check plays Version 1, not the latest.
  const rev = await recordAs(browser, world(), 'TREV', p!);
  await expect.poll(async () => (await teamRow(rev, 'Peer check').getAttribute('aria-label')) ?? '').toContain('Version 1');
  await byId(rev, 'primary-action').click();
  await expect(text(rev, /^Version 1 · /, false).first()).toBeVisible({ timeout: 30_000 });
  expect(await screenText(rev)).not.toMatch(/Version 2 · recorded/);
});

test('PASS-071 TRANS A new version can go to a check that an earlier version passed', async ({ browser }) => {
  // Why: Caleb, in a demo (2026-12-11): Version 1 passed the peer check; Version 2's Done offered only the
  // back translation, the other check of the same step, and not the peer check again. Edits after review
  // never force re-review, so the step the passage is at stays picked, and the peer check may be picked instead.
  const [p] = await sparePassages(world(), 1, 70);
  await recordOn(world(), 'TRANS', p!, { parts: 2, publish: true });
  const v1 = (await passageAs(world(), 'TRANS', p!)).latest!.takeId;
  await actAs(world(), 'REV', (c) => c.recordReview({ commandId: id(), takeIds: [v1], kindId: 'peer', outcome: 'looks_good', via: 'app' }), 'REV passes Version 1');
  const page = await recordAs(browser, world(), 'TRANS', p!);
  await versionsPage(page);
  await button(page, 'Edit').click();
  await expect(text(page, 'Recording Version 2')).toBeVisible();
  await recordOnePart(page);
  await openDone(page);
  const radio = (name: string) => page.getByRole('radio', { name: new RegExp(`^${name}`) }).locator('visible=true').first();
  await expect(radio('Back translation')).toBeChecked();
  await expect(radio('Peer check')).toBeVisible();
  await expect(radio('Peer check')).not.toBeChecked();
  await radio('Peer check').click();
  await expect(radio('Peer check')).toBeChecked();
  await button(page, /^Say what changed\. /).click();
  await page.getByPlaceholder('Or type it').fill('Slower in verse 2');
  await button(page, 'Done').click();
  await expect(byId(page, 'primary-action')).toBeEnabled();
  await byId(page, 'primary-action').click();
  await toast(page, /./);
  await expect.poll(async () => (await passageAs(world(), 'TRANS', p!)).openRequests.filter((r) => r.what === 'review').map((r) => r.kindId)).toEqual(['peer']);
  expect((await passageAs(world(), 'TRANS', p!)).versions.map((v) => v.n)).toEqual([1, 2]);
});

test('PASS-072 COORD Ask someone to record from the Record step', async ({ browser }) => {
  const [p] = await sparePassages(world(), 1, 50);
  const kept = nameOf('KEPT');
  const page = await recordAs(browser, world(), 'COORD', p!);
  const line = byId(page, 'record-ask-line').locator('visible=true').first();
  await expect(line).toHaveAttribute('aria-label', 'Ask someone');
  await line.click();
  await expect(header(page)).toHaveText('Ask someone to record');
  await page.getByRole('radio', { name: new RegExp(`^${kept}`) }).locator('visible=true').first().click();
  await byId(page, 'primary-action').click();
  await toast(page, `${kept} will see it on their My Work`);
  await expect(header(page)).toHaveText(p!.label);
  await expect(line).toHaveAttribute('aria-label', `${kept}. Ask someone`);
  await line.click();
  await expect(header(page)).toHaveText('Ask someone to record');
});

test('PASS-073 TRANS A check\'s team is named in the app\'s language', async ({ page }) => {
  // Why: the coordinator put the Peer check's people there with the app in English, and the French app
  // said "Demander à l'équipe Peer check" (LAN-654).
  const fr = catalog('fr');
  const [p] = await sparePassages(world(), 1, 50);
  await recordOn(world(), 'TRANS', p!, { parts: 1, publish: true });
  await page.addInitScript(() => localStorage.setItem('ui-language:v1', 'fr'));
  await openAs(page, world(), 'TRANS');
  await expect(tab(page, 'map')).toBeVisible({ timeout: 60_000 });
  await enterPassage(page, world(), p!.unitId);
  const peer = byId(page, 'team-row-peer');
  await expect(peer).toBeVisible({ timeout: 60_000 });
  await byId(page, 'primary-action').click();
  const check = say(fr, 'admin.kinds.peer.step');
  const team = say(fr, 'passage.record.theTeam', { team: check });
  await expect(byId(page, 'primary-action')).toHaveText(say(fr, 'passage.published.askTarget', { target: team }));
  await byId(page, 'primary-action').click();
  await toast(page, say(fr, 'passage.page.sentToTeam', { target: team }));
  await expect(peer).toContainText(say(fr, 'passage.path.status.askedWho', { who: team }));
});

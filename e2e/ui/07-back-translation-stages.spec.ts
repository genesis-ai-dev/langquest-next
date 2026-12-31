// 07 · Reviewing: a step makes something, or checks something (docs/ui-test-suite/07-reviewing.md,
// REV-061 to REV-063; docs/decisions/2026-12-04-back-translation-in-stages.md). Alpha back-translates into
// Swahili, then makes an English recording from the Swahili, and a check of its own checks it. Each test
// brings its own passage to the state its Preconditions name, through the real server as the person who would.
import type { Locator, Page } from '@playwright/test';
import { commands, deriveFlow, derivePassage, type Card, type LanguageState } from '@langquest-next/core';
import { randomUUID } from 'node:crypto';
import type { SyncClient } from '@langquest-next/sync';
import { button, expect, expectNothingRefused, expectSent, primary, screenText, test, text, useWorld, type UiWorld } from './support';
import { act, device, langAs, open, openLabel, publishVersion, sawToast, untouchedPassage, unitByLabel, uploadVoice, visible } from './reviewing-helpers';
import { goBack, languageChecks, languagePage } from './setup-helpers';
import { closeSheet, sheet } from './05-passage-helpers';

const world = useWorld({ keptByInvite: true });
const id = () => randomUUID();
const SHOTS = process.env['UI_SHOTS'];
/** The new step's name, as COORD types it: the same name as the shipped one; its language tells them apart. */
const MAKER = 'Back translation';
/** Its own check, named by the app for the work. */
const ITS_CHECK = 'Review Swahili to English back translation';
/** Its row on the passage. */
const MAKE_ROW = 'Record Swahili to English back translation';

/**
 * A picture for the pull request, only when UI_SHOTS names a folder: a red ring round each of `rings`, and one
 * ring round all of a list of them.
 */
async function shot(page: Page, name: string, ...rings: (Locator | Locator[])[]): Promise<void> {
  if (!SHOTS) return;
  const first = rings[0];
  // The first ring in the middle of the screen, clear of the header and the footer.
  if (first) await (Array.isArray(first) ? first[0]! : first).first().evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForTimeout(800); // sleep: lets a sheet or toast finish moving before a picture for the pull request
  const boxes = [];
  for (const r of rings) {
    const all = (await Promise.all((Array.isArray(r) ? r : [r]).map((l) => l.first().boundingBox()))).filter((b) => b !== null);
    if (!all.length) continue;
    const x = Math.min(...all.map((b) => b.x));
    const y = Math.min(...all.map((b) => b.y));
    boxes.push({ x, y, width: Math.max(...all.map((b) => b.x + b.width)) - x, height: Math.max(...all.map((b) => b.y + b.height)) - y });
  }
  await page.evaluate((all) => {
    // A toast says the last save; it would cover the screen in the picture.
    for (const t of document.querySelectorAll<HTMLElement>('[data-testid="toast"]')) { const box = t.parentElement?.parentElement; if (box) box.style.visibility = 'hidden'; }
    for (const b of all) {
      const ring = document.createElement('div');
      ring.className = 'ui-shot-ring';
      Object.assign(ring.style, {
        position: 'fixed', left: `${b.x - 8}px`, top: `${b.y - 6}px`, width: `${b.width + 16}px`, height: `${b.height + 12}px`,
        border: '4px solid #e11d48', borderRadius: '18px', zIndex: '99999', pointerEvents: 'none', boxSizing: 'border-box'
      });
      document.body.appendChild(ring);
    }
  }, boxes);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
  await page.evaluate(() => {
    for (const r of document.querySelectorAll('.ui-shot-ring')) r.remove();
    for (const t of document.querySelectorAll<HTMLElement>('[data-testid="toast"]')) { const box = t.parentElement?.parentElement; if (box) box.style.visibility = ''; }
  });
}

/** The shipped back translation says into Swahili, as Alpha's does (Preconditions). */
async function intoSwahili(w: UiWorld): Promise<void> {
  const c = await langAs(w, 'COORD');
  if (c.getState().reviewKinds['bt']?.value.produces?.into === 'Swahili') return;
  await act(c, (s) => commands(s).defineKind({
    commandId: id(), kindId: 'bt', name: 'Back translation', description: '', usualReviewer: '',
    produces: { what: 'back translation', into: 'Swahili', action: 'Back-translate it', checkedBy: 'consultant' }
  }), 'COORD: the back translation says into Swahili');
}

/** The English step, made from the Swahili one, and its own check right after it, as REV-061 adds them. */
async function englishToo(w: UiWorld): Promise<void> {
  await intoSwahili(w);
  const c = await langAs(w, 'COORD');
  if (c.getState().reviewKinds['back_translation']) return;
  await act(c, (s) => [
    ...commands(s).defineKind({
      commandId: id(), kindId: 'back_translation', name: MAKER, description: '', usualReviewer: '',
      produces: { what: MAKER, into: 'English', action: 'Record it', checkedBy: 'back_translation_check', from: 'bt' }
    }),
    ...commands(s).defineKind({ commandId: id(), kindId: 'back_translation_check', name: ITS_CHECK, description: '', usualReviewer: '' })
  ], 'COORD: an English step and its own check');
  await act(c, (s) => commands(s).saveFlowSteps({
    commandId: id(),
    steps: deriveFlow(s).steps.flatMap((x) => [
      { stepId: x.id, kindIds: x.kindIds, checkpoint: x.checkpoint },
      ...(x.kindIds.includes('bt') ? [{ kindIds: ['back_translation'], checkpoint: false }, { kindIds: ['back_translation_check'], checkpoint: false }] : [])
    ])
  }), 'COORD: the English steps go after the Swahili one');
}

/** `who` makes the content of `kindId` from the latest version of `label`, one piece for each part (`of`: made from that content). */
async function make(w: UiWorld, c: SyncClient<LanguageState>, who: string, label: string, kindId: string, of?: string): Promise<string> {
  const unitId = unitByLabel(c.getState(), label);
  const p = derivePassage(c.getState(), unitId);
  const version = p.latest!;
  const starts = version.cardHashes.map((_, i) => i * 3000);
  const cards: Card[] = [];
  for (const atMs of starts) cards.push({ ...(await uploadVoice(w, who as never)), atMs });
  const commandId = id();
  await act(c, (s) => commands(s).produceContent({ commandId, fromTakeId: version.takeId, kindId, cards, ...(of ? { of } : {}) }), `${who} makes ${kindId} of ${label}`);
  return `review:${commandId}`;
}

/** A passage with Version 1, the Swahili back translation and the English made from it. */
async function madeInEnglish(w: UiWorld): Promise<{ label: string; english: string }> {
  await englishToo(w);
  const label = await untouchedPassage(w);
  await publishVersion(w, 'TRANS', { label });
  const swahili = await make(w, await langAs(w, 'TREV'), 'TREV', label, 'bt');
  const english = await make(w, await langAs(w, 'REV'), 'REV', label, 'back_translation', swahili);
  return { label, english };
}

/** TREV opens the English step's check on `label` and goes on to "What should change?". */
async function needsChanges(page: Page, w: UiWorld, label: string, opts: { pictures?: boolean; /** Typed on the player's Note first. */ note?: string } = {}): Promise<void> {
  await open(page, w, 'TREV');
  await openLabel(page, label);
  await visible(page.getByRole('button', { name: new RegExp(`^\\d+\\. ${ITS_CHECK}(, |$)`) })).first().click();
  await visible(sheet(page).getByRole('button', { name: 'Review it now' })).first().click();
  await expect(button(page, 'Play the Swahili it was made from')).toBeVisible();
  if (opts.pictures) await shot(page, '10-check-hears-both', [button(page, 'Play the Swahili it was made from'), visible(page.getByRole('button', { name: /^Play the back translation/ }))]);
  if (opts.note) {
    await button(page, 'Add a note at this moment').click();
    await page.getByPlaceholder('Or type it', { exact: true }).locator('visible=true').last().fill(opts.note);
    await button(page, 'Add a note').click();
    await sawToast(page, 'Added to your review.');
  }
  while (await visible(page.getByRole('button', { name: /^Next/ })).count()) await visible(page.getByRole('button', { name: /^Next/ })).first().click();
  await button(page, 'Needs changes').click();
  await expect(text(page, 'Say it in your words. Tom will hear it.')).toBeVisible();
}

test('REV-061 A step makes something from an earlier step, and a check of its own checks it', async ({ page, browser }) => {
  test.setTimeout(300_000); // ceiling: publishes, uploads voices and back-translates through the real server before the screens
  const w = world();
  await intoSwahili(w);
  const label = await untouchedPassage(w);
  await publishVersion(w, 'TRANS', { label });
  await make(w, await langAs(w, 'TREV'), 'TREV', label, 'bt');

  // COORD: each card shows by its icon what people do there (make or check), with an arrow down to each step;
  // a step that makes something shows its language, what goes in (←) and which check hears it (→).
  await open(page, w, 'COORD');
  await languagePage(page, w, 'Alpha');
  await languageChecks(page);
  const bt = visible(page.getByRole('button', { name: /^1\. Back translation, Swahili$/ })).first();
  expect(await bt.innerText()).toMatch(/Back translation[\s\S]*Swahili[\s\S]*The version[\s\S]*Alpha[\s\S]*Consultant check/);
  await shot(page, '1-checks-before', bt);

  // A new step: one that makes something.
  await button(page, 'Add a check').click();
  await page.getByPlaceholder('A new kind of check, e.g. Elder check').fill(MAKER);
  await expect(visible(page.getByRole('radio', { name: 'Check something' })).first()).toBeVisible();
  await visible(page.getByRole('radio', { name: 'Make something' })).first().click();
  await expect(button(page, `Add ${MAKER}`)).toBeVisible();
  await shot(page, '2-add-a-step', [page.getByPlaceholder('A new kind of check, e.g. Elder check'), visible(page.getByRole('radio', { name: 'Make something' }))], button(page, `Add ${MAKER}`));
  await button(page, `Add ${MAKER}`).click();

  // Its page opens: made from the last step that makes something, in a team language, with a check of its own.
  await expect(visible(page.getByRole('button', { name: /^Made from/ })).first()).toContainText('Back translation');
  await expect(visible(page.getByRole('button', { name: /^Made from/ })).first()).toContainText('Swahili');
  await expect(visible(page.getByRole('button', { name: /^Language/ })).first()).toContainText('English');
  await expect(visible(page.getByRole('button', { name: /^Checked at/ })).first()).toContainText(ITS_CHECK);
  await shot(page, '3-maker-page', [visible(page.getByRole('button', { name: /^Made from/ })), visible(page.getByRole('button', { name: /^Checked at/ }))]);
  // Each choice shows the language of what it is: the version is in Alpha, the back translation in Swahili.
  await visible(page.getByRole('button', { name: /^Made from/ })).first().click();
  await expect(visible(sheet(page).getByRole('radio', { name: /^The version/ })).first()).toContainText('Alpha');
  await expect(visible(sheet(page).getByRole('radio', { name: /^Back translation/ })).first()).toContainText('Swahili');
  await shot(page, '4-made-from', [visible(sheet(page).getByRole('radio', { name: /^The version/ })), visible(sheet(page).getByRole('radio', { name: /^Back translation/ }))]);
  await closeSheet(page);
  await goBack(page, 'Add a check');

  // Right after the step with Back translation, its check after it, before the checks that follow.
  const maker = visible(page.getByRole('button', { name: new RegExp(`^2\\. ${MAKER}, English$`) })).first();
  const itsCheck = visible(page.getByRole('button', { name: new RegExp(`^3\\. ${ITS_CHECK}$`) })).first();
  await expect(maker).toBeVisible();
  await expect(itsCheck).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^4\. Community check$/ })).first()).toBeVisible();
  expect(await maker.innerText()).toMatch(new RegExp(`Back translation[\\s\\S]*English[\\s\\S]*Back translation[\\s\\S]*Swahili[\\s\\S]*${ITS_CHECK}`));
  expect(await itsCheck.innerText()).toMatch(/Back translation[\s\S]*English/);
  await shot(page, '5-checks-after', [maker, itsCheck]);
  // Each card's icon: a microphone to make something, a magnifying glass to check something.
  await shot(page, '17-icons-checks', ...[2, 0, 1, 3, 4, 5].map((i) => page.getByTestId('check-card-icon').locator('visible=true').nth(i)));

  // The check's page says what people check there, and they can check what another step makes.
  await itsCheck.click();
  const whatToCheck = visible(page.getByRole('button', { name: /^What to check/ })).first();
  await expect(whatToCheck).toContainText(MAKER);
  await expect(whatToCheck).toContainText('English');
  await shot(page, '6-check-page', whatToCheck);
  await whatToCheck.click();
  const english = visible(sheet(page).getByRole('radio', { name: new RegExp(`^${MAKER}`) }).filter({ hasText: 'English' })).first();
  await expect(english).toBeVisible();
  await expect(english).toHaveAttribute('aria-checked', 'true');
  await expect(visible(sheet(page).getByRole('radio', { name: new RegExp(`^${MAKER}`) }).filter({ hasText: 'Swahili' })).first()).toBeVisible();
  await expect(visible(sheet(page).getByRole('radio', { name: /^The version/ })).first()).toBeVisible();
  await shot(page, '7-checks-what', english);
  await closeSheet(page);
  await expectNothingRefused(page, w);

  // REV makes the English from the Swahili: each part plays what the Swahili said for it.
  const rev = await device(browser, w, 'REV');
  await openLabel(rev.page, label);
  // Its row says the work, with both languages.
  const row = visible(rev.page.getByRole('button', { name: new RegExp(`^\\d+\\. ${MAKE_ROW}(, |$)`) })).first();
  await shot(rev.page, '8-passage-make-it', row);
  // A ring round each row, clear of the icon and the small mark on its corner.
  const rows = rev.page.locator('[data-testid^="team-row-"]:not([data-testid="team-row-icon"])').locator('visible=true');
  await shot(rev.page, '18-icons-passage', ...[3, 0, 1, 2, 4, 5, 6].map((i) => rows.nth(i)));
  await row.click();
  await visible(sheet(rev.page).getByRole('button', { name: 'Record it', exact: true })).first().click();
  await expect(text(rev.page, 'Swahili · Version 1 · part 1')).toBeVisible();
  await expect(text(rev.page, 'Trevor · drag back and forth as often as you like')).toBeVisible();
  await shot(rev.page, '9-made-from-swahili', text(rev.page, 'Swahili · Version 1 · part 1'));
  await rev.context.close();
});

test('REV-062 Needs changes goes to the translator, or to whoever made what the check hears', async ({ page, browser }) => {
  test.setTimeout(300_000); // ceiling: publishes, uploads voices and back-translates through the real server before the screens
  const w = world();
  const { label, english } = await madeInEnglish(w);

  // TREV checks the English, hearing the Swahili it was made from.
  await needsChanges(page, w, label, { pictures: true });
  // By default it goes to the translator; the small link sends it to whoever made what the check hears.
  await expect(button(page, 'Goes to Tom')).toBeVisible();
  await shot(page, '11-what-should-change', button(page, 'Goes to Tom'));
  await button(page, 'Goes to Tom').click();
  await expect(text(page, 'Who changes it?')).toBeVisible();
  await shot(page, '12-who-changes-it', visible(page.getByRole('radio', { name: /^Rita Reviewer/ })));
  await visible(page.getByRole('radio', { name: /^Rita Reviewer/ })).first().click();
  await expect(text(page, 'Say it in your words. Rita will hear it.')).toBeVisible();
  await expect(button(page, 'Goes to Rita')).toBeVisible();
  await shot(page, '13-goes-to-rita', [text(page, 'Say it in your words. Rita will hear it.')], button(page, 'Goes to Rita'));
  await button(page, 'Or type it').click();
  await page.getByTestId('feedback-text').locator('visible=true').last().fill('Verse 3 is missing in the English.');
  await button(page, 'Send feedback').click();
  await sawToast(page, 'Feedback sent to Rita Reviewer');
  await expectSent(page, w);
  await expectNothingRefused(page, w);

  // On the server the review names the English; the translator has nothing to answer.
  const s = (await langAs(w, 'COORD')).getState();
  const p = derivePassage(s, unitByLabel(s, label));
  expect(p.madeFeedback.map((r) => [r.of, r.about?.by])).toEqual([[english, w.accounts.REV.id]]);
  expect(p.awaitingResponse).toEqual([]);

  // Rita makes it again, with the feedback above the parts.
  const rev = await device(browser, w, 'REV');
  await openLabel(rev.page, label);
  await expect(primary(rev.page)).toHaveText('Record it again');
  await shot(rev.page, '14-record-it-again', primary(rev.page));
  await primary(rev.page).click();
  await expect(text(rev.page, `Trevor Both asks for changes · ${ITS_CHECK}`)).toBeVisible();
  await expect(text(rev.page, 'Verse 3 is missing in the English.')).toBeVisible();
  await shot(rev.page, '15-feedback-for-maker', [text(rev.page, `Trevor Both asks for changes · ${ITS_CHECK}`), text(rev.page, 'Verse 3 is missing in the English.')]);
  expect(await screenText(rev.page)).toContain('Swahili · Version 1 · part 1');
  await rev.context.close();
});

test('REV-079 A note alone, sent to whoever made the back translation, is on the screen where they make it again (LAN-731)', async ({ page, browser }) => {
  test.setTimeout(300_000); // ceiling: publishes, uploads voices and back-translates through the real server before the screens
  const w = world();
  const { label, english } = await madeInEnglish(w);

  await needsChanges(page, w, label, { note: 'The end is missing in the English.' });
  await button(page, 'Goes to Tom').click();
  await visible(page.getByRole('radio', { name: /^Rita Reviewer/ })).first().click();
  await expect(text(page, '1 note goes with your review')).toBeVisible();
  await button(page, 'Send feedback').click();
  await sawToast(page, 'Feedback sent to Rita Reviewer');
  await expectSent(page, w);
  await expectNothingRefused(page, w);

  const s = (await langAs(w, 'COORD')).getState();
  const p = derivePassage(s, unitByLabel(s, label));
  expect(p.madeFeedback.map((r) => [r.of, r.about?.by, r.comment])).toEqual([[english, w.accounts.REV.id, undefined]]);

  // Rita reads the note above the parts, where she makes it again: only read, since nothing opens from here.
  const rev = await device(browser, w, 'REV');
  await openLabel(rev.page, label);
  await primary(rev.page).click();
  await expect(text(rev.page, `Trevor Both asks for changes · ${ITS_CHECK}`)).toBeVisible();
  await expect(text(rev.page, `Notes from ${ITS_CHECK}`)).toBeVisible();
  await expect(text(rev.page, 'The end is missing in the English.')).toBeVisible();
  await expect(button(rev.page, 'Reply')).toHaveCount(0);
  await shot(rev.page, '19-note-for-maker', text(rev.page, 'The end is missing in the English.'));
  await rev.context.close();
});

test('REV-063 By default needs changes from that check goes to the translator', async ({ page, browser }) => {
  test.setTimeout(300_000); // ceiling: publishes, uploads voices and back-translates through the real server before the screens
  const w = world();
  const { label } = await madeInEnglish(w);

  await needsChanges(page, w, label);
  await button(page, 'Or type it').click();
  await page.getByTestId('feedback-text').locator('visible=true').last().fill('Verse 3 is missing.');
  await button(page, 'Send feedback').click();
  await sawToast(page, 'Feedback sent to Tom Translator');
  await expectSent(page, w);
  await expectNothingRefused(page, w);

  // On the server the translator answers it; nobody else has feedback to answer.
  const s = (await langAs(w, 'COORD')).getState();
  const p = derivePassage(s, unitByLabel(s, label));
  expect(p.awaitingResponse.length).toBe(1);
  expect(p.madeFeedback).toEqual([]);

  // Tom hears it on the passage.
  const trans = await device(browser, w, 'TRANS');
  await openLabel(trans.page, label);
  await expect(primary(trans.page)).toHaveText('Hear the feedback');
  await shot(trans.page, '16-translator-hears-it', primary(trans.page));
  await trans.context.close();
});

test("REV-064 A step's language: the organization's languages first, then the team's, and an unlinked one is linked later", async ({ page }) => {
  test.setTimeout(240_000); // ceiling: sets up the steps through the real server before the screens
  const w = world();
  await englishToo(w);
  // Preconditions: the team also reads Swahili, and the English step's language was typed as "Anglais" (not linked).
  const c = await langAs(w, 'COORD');
  await act(c, () => [{ type: 'v1.ReferenceLanguageAdded', payload: { language: 'swh', added: true } }] as never, 'COORD: the team reads Swahili too');
  await act(c, (s) => commands(s).defineKind({
    commandId: id(), kindId: 'back_translation', name: MAKER, description: '', usualReviewer: '',
    produces: { what: MAKER, into: 'Anglais', action: 'Record it', checkedBy: 'back_translation_check', from: 'bt' }
  }), 'COORD: the English step says Anglais, typed');

  await open(page, w, 'COORD');
  await languagePage(page, w, 'Alpha');
  await languageChecks(page);
  await visible(page.getByRole('button', { name: new RegExp(`^\\d+\\. ${MAKER}, Anglais$`) })).first().click();
  await visible(page.getByRole('button', { name: /^Language/ })).first().click();

  // The organization's own languages first, under its name; then the team's reference languages; the one it has
  // now, not linked, last, with a way to link it.
  const bravo = visible(sheet(page).getByRole('radio', { name: 'Bravo' })).first();
  const english = visible(sheet(page).getByRole('radio', { name: 'English' })).first();
  const swahili = visible(sheet(page).getByRole('radio', { name: 'Swahili' })).first();
  const anglais = visible(sheet(page).getByRole('radio', { name: 'Anglais' })).first();
  const linkIt = visible(sheet(page).getByRole('button', { name: 'Link it' })).first();
  await expect(bravo).toBeVisible();
  await expect(visible(sheet(page).getByText(w.orgName, { exact: true })).first()).toBeVisible();
  await expect(visible(sheet(page).getByText('Reference material', { exact: true })).first()).toBeVisible();
  await expect(english).toBeVisible();
  await expect(swahili).toBeVisible();
  await expect(anglais).toHaveAttribute('aria-checked', 'true');
  await expect(anglais).toContainText('Not linked yet');
  await expect(linkIt).toBeVisible();
  // Bravo comes before the reference languages, once the sheet has stopped: read one after the other while it
  // slid up, Bravo was still below the screen (y 1251 of 932) and English already above it (run of 2026-12-10).
  await expect.poll(async () => {
    const [b, e] = await Promise.all([bravo.boundingBox(), english.boundingBox()]);
    return b && e ? b.y < e.y : false;
  }).toBe(true);
  await shot(page, 'L2-language-sheet', bravo, [english, swahili], [anglais, linkIt]);

  // Link it: a search of the language list for its name, which keeps the name.
  await linkIt.click();
  await expect(visible(sheet(page).getByPlaceholder('Its name or code')).first()).toHaveValue('Anglais');
  if (SHOTS) {
    // Only where the stack has the language list loaded (CI leaves it out): pick English for it.
    // The match the search found, below the languages offered: English, also called anglais.
    const hit = visible(sheet(page).getByRole('radio', { name: /^English/ }).filter({ hasText: /also called/ })).first();
    await expect(hit).toBeVisible();
    await shot(page, 'L3-link-it', visible(sheet(page).getByPlaceholder('Its name or code')), hit);
    await hit.click();
    await expect.poll(async () => (await langAs(w, 'COORD')).getState().reviewKinds['back_translation']?.value.produces?.languoid?.code).toBe('eng');
    await expect(visible(page.getByRole('button', { name: /^Language/ })).first()).toContainText('Anglais');
    await visible(page.getByRole('button', { name: /^Language/ })).first().click();
    await expect(visible(sheet(page).getByRole('radio', { name: 'English' })).first()).toHaveAttribute('aria-checked', 'true');
    await shot(page, 'L4-linked', visible(sheet(page).getByRole('radio', { name: 'English' })));
  }
  await closeSheet(page);

  // An organization's language is a step's language too.
  await visible(page.getByRole('button', { name: /^Language/ })).first().click();
  await visible(sheet(page).getByRole('radio', { name: 'Bravo' })).first().click();
  await expect(visible(page.getByRole('button', { name: /^Language/ })).first()).toContainText('Bravo');
  await expect.poll(async () => (await langAs(w, 'COORD')).getState().reviewKinds['back_translation']?.value.produces?.into).toBe('Bravo');
  await expectNothingRefused(page, w);
});

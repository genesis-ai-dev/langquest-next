// 07 · Reviewing: back translation in stages (docs/ui-test-suite/07-reviewing.md, REV-061 and REV-062;
// docs/decisions/2026-12-04-back-translation-in-stages.md). Alpha back-translates into Swahili, then the
// Swahili into English, each with a check of its own. Each test brings its own passage to the state its
// Preconditions name, through the real server as the person who would.
import type { Locator, Page } from '@playwright/test';
import { commands, deriveFlow, derivePassage, type Card, type LanguageState } from '@langquest-next/core';
import { randomUUID } from 'node:crypto';
import type { SyncClient } from '@langquest-next/sync';
import { button, expect, expectNothingRefused, primary, screenText, test, text, useWorld, type UiWorld } from './support';
import { act, device, langAs, open, openLabel, publishVersion, sawToast, untouchedPassage, unitByLabel, uploadVoice, visible } from './reviewing-helpers';
import { languageChecks, languagePage } from './setup-helpers';
import { sheet } from './05-passage-helpers';

const world = useWorld({ keptByInvite: true });
const id = () => randomUUID();
const SHOTS = process.env['UI_SHOTS'];

/** A picture for the pull request, with a red ring round each of `rings`, only when UI_SHOTS names a folder. */
async function shot(page: Page, name: string, ...rings: Locator[]): Promise<void> {
  if (!SHOTS) return;
  if (rings[0]) await rings[0].first().scrollIntoViewIfNeeded();
  // Sheets and toasts finish moving first.
  await page.waitForTimeout(800); // sleep: lets a sheet or toast finish moving before a picture for the pull request
  const boxes = (await Promise.all(rings.map((r) => r.first().boundingBox()))).filter((b) => b !== null);
  await page.evaluate((all) => {
    for (const b of all) {
      const ring = document.createElement('div');
      ring.className = 'ui-shot-ring';
      Object.assign(ring.style, {
        position: 'fixed', left: `${b.x - 10}px`, top: `${b.y - 8}px`, width: `${b.width + 20}px`, height: `${b.height + 16}px`,
        border: '4px solid #e11d48', borderRadius: '999px', zIndex: '99999', pointerEvents: 'none', boxSizing: 'border-box'
      });
      document.body.appendChild(ring);
    }
  }, boxes);
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
  await page.evaluate(() => { for (const r of document.querySelectorAll('.ui-shot-ring')) r.remove(); });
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

/** The English back translation, made from the Swahili one, and its check, right after it (as REV-061 adds them). */
async function intoEnglishToo(w: UiWorld): Promise<void> {
  await intoSwahili(w);
  const c = await langAs(w, 'COORD');
  if (c.getState().reviewKinds['bt_english']) return;
  await act(c, (s) => [
    ...commands(s).defineKind({
      commandId: id(), kindId: 'bt_english', name: 'Back translation into English', description: '', usualReviewer: '',
      produces: { what: 'back translation', into: 'English', action: 'Back-translate it', checkedBy: 'bt_english_check', from: 'bt' }
    }),
    ...commands(s).defineKind({ commandId: id(), kindId: 'bt_english_check', name: 'English check', description: '', usualReviewer: '' })
  ], 'COORD: a back translation into English and its check');
  await act(c, (s) => commands(s).saveFlowSteps({
    commandId: id(),
    steps: deriveFlow(s).steps.flatMap((x) => [
      { stepId: x.id, kindIds: x.kindIds, checkpoint: x.checkpoint },
      ...(x.kindIds.includes('bt') ? [{ kindIds: ['bt_english'], checkpoint: false }, { kindIds: ['bt_english_check'], checkpoint: false }] : [])
    ])
  }), 'COORD: the English steps go after the Swahili one');
}

/** `who` back-translates the latest version of `label` with one piece for each part (`of`: made from that content). */
async function backTranslate(w: UiWorld, c: SyncClient<LanguageState>, who: string, label: string, kindId: string, of?: string): Promise<string> {
  const unitId = unitByLabel(c.getState(), label);
  const p = derivePassage(c.getState(), unitId);
  const version = p.latest!;
  const starts = version.cardHashes.map((_, i) => i * 3000);
  const cards: Card[] = [];
  for (const atMs of starts) cards.push({ ...(await uploadVoice(w, who as never)), atMs });
  const commandId = id();
  await act(c, (s) => commands(s).produceContent({ commandId, fromTakeId: version.takeId, kindId, cards, ...(of ? { of } : {}) }), `${who} back-translates ${label}`);
  return `review:${commandId}`;
}

test('REV-061 Another back translation is made from the one before it, part by part', async ({ page, browser }) => {
  test.setTimeout(300_000); // ceiling: publishes, uploads voices and back-translates through the real server before the screens
  const w = world();
  await intoSwahili(w);
  const label = await untouchedPassage(w);
  await publishVersion(w, 'TRANS', { label });
  await backTranslate(w, await langAs(w, 'TREV'), 'TREV', label, 'bt');

  // COORD adds the English one on Alpha's checks.
  await open(page, w, 'COORD');
  await languagePage(page, w, 'Alpha');
  await languageChecks(page);
  await button(page, 'Add a check').click();
  await visible(page.getByRole('button', { name: /^Another back translation/ })).first().click();
  await visible(page.getByRole('radio', { name: /^English/ })).first().click();
  // Right after the Swahili one, with its own check, before the checks that follow.
  const english = visible(page.getByRole('button', { name: /^2\. Back translation into English/ })).first();
  await expect(english).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^3\. English check/ })).first()).toBeVisible();
  await expect(visible(page.getByRole('button', { name: /^4\. Community check/ })).first()).toBeVisible();
  // The new step says what it is made from: the back translation before it.
  expect(await english.innerText()).toMatch(/Back translation into English[\s\S]*Back translation/);
  await shot(page, '1-checks-list', english, visible(page.getByRole('button', { name: /^3\. English check/ })));
  await english.click();
  await expect(text(page, 'Made from')).toBeVisible();
  await shot(page, '2-made-from', visible(page.getByRole('button', { name: /^Made from/ })));
  await expectNothingRefused(page, w);

  // REV says the English back from the Swahili: each part plays what the Swahili said for it.
  const rev = await device(browser, w, 'REV');
  await openLabel(rev.page, label);
  await visible(rev.page.getByRole('button', { name: /^Back translation into English · make it, / })).first().click();
  await visible(sheet(rev.page).getByRole('button', { name: 'Back-translate it', exact: true })).first().click();
  await expect(text(rev.page, 'Swahili · Version 1 · part 1')).toBeVisible();
  await expect(text(rev.page, 'Trevor · drag back and forth as often as you like')).toBeVisible();
  await shot(rev.page, '3-english-from-swahili', text(rev.page, 'Swahili · Version 1 · part 1'));
  await rev.context.close();
});

test('REV-062 Needs changes goes to the translator, or to whoever made the back translation', async ({ page, browser }) => {
  test.setTimeout(300_000); // ceiling: publishes, uploads voices and back-translates through the real server before the screens
  const w = world();
  await intoEnglishToo(w);
  const label = await untouchedPassage(w);
  await publishVersion(w, 'TRANS', { label });
  const swahili = await backTranslate(w, await langAs(w, 'TREV'), 'TREV', label, 'bt');
  const english = await backTranslate(w, await langAs(w, 'REV'), 'REV', label, 'bt_english', swahili);

  // TREV checks the English, hearing the Swahili it was made from.
  await open(page, w, 'TREV');
  await openLabel(page, label);
  await visible(page.getByRole('button', { name: /^English check, / })).first().click();
  await visible(sheet(page).getByRole('button', { name: 'Review it now' })).first().click();
  await expect(button(page, 'Play the Swahili it was made from')).toBeVisible();
  await shot(page, '4-check-hears-both', button(page, 'Play the Swahili it was made from'), text(page, 'Swahili'));
  while (await visible(page.getByRole('button', { name: /^Next/ })).count()) await visible(page.getByRole('button', { name: /^Next/ })).first().click();
  await button(page, 'Needs changes').click();
  // By default it goes to the translator.
  await expect(text(page, 'Say it in your words. Tom will hear it.')).toBeVisible();
  await expect(button(page, 'Goes to Tom')).toBeVisible();
  await shot(page, '5-what-should-change', button(page, 'Goes to Tom'));
  await button(page, 'Goes to Tom').click();
  await expect(text(page, 'Who changes it?')).toBeVisible();
  await shot(page, '6-who-changes-it', visible(page.getByRole('radio', { name: /^Rita Reviewer/ })));
  await visible(page.getByRole('radio', { name: /^Rita Reviewer/ })).first().click();
  await expect(text(page, 'Say it in your words. Rita will hear it.')).toBeVisible();
  await expect(button(page, 'Goes to Rita')).toBeVisible();
  await shot(page, '7-goes-to-rita', button(page, 'Goes to Rita'), text(page, 'Say it in your words. Rita will hear it.'));
  await button(page, 'Or type it').click();
  await page.getByTestId('feedback-text').locator('visible=true').last().fill('Verse 3 is missing in the English.');
  await button(page, 'Send feedback').click();
  await sawToast(page, 'Feedback sent to Rita Reviewer');
  await expectNothingRefused(page, w);

  // On the server the review names the English back translation; the translator has nothing to answer.
  const s = (await langAs(w, 'COORD')).getState();
  const p = derivePassage(s, unitByLabel(s, label));
  expect(p.madeFeedback.map((r) => [r.of, r.about?.by])).toEqual([[english, w.accounts.REV.id]]);
  expect(p.awaitingResponse).toEqual([]);

  // Rita says it back again, with the feedback above the parts.
  const rev = await device(browser, w, 'REV');
  await openLabel(rev.page, label);
  await expect(primary(rev.page)).toHaveText('Back-translate it again');
  await primary(rev.page).click();
  await expect(text(rev.page, 'Trevor Both asks for changes · English check')).toBeVisible();
  await expect(text(rev.page, 'Verse 3 is missing in the English.')).toBeVisible();
  await shot(rev.page, '8-back-translate-again', text(rev.page, 'Trevor Both asks for changes · English check'));
  expect(await screenText(rev.page)).toContain('Swahili · Version 1 · part 1');
  await rev.context.close();
});

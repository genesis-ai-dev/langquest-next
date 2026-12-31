// SETUP: reference material and the guide editor (docs/ui-test-suite/09-language-setup.md,
// SETUP-049 to SETUP-057, SETUP-081 for key word fields, and SETUP-082 for shared key words). The local library has FIA's study guides and
// LangQuest's question sets, but no Bible (no source@1 is seeded), so the
// Bible rows are checked as far as an empty list goes.
import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { commands } from '@langquest-next/core';
import {
  back, button, byId, deviceFor, expect, expectNothingRefused, expectSent, expectToast, field, openAs, pathTo, primary, screenText, syncNow, test, text,
  useWorld
} from './support';
import { closeSheet, expectNotOnScreen, expectOnScreen, expectOrgSent, goBack, languagePage, openKind, orgHome, orgRefused, referenceLibrary, referenceMaterial, setup } from './setup-helpers';
import { act, langAs } from './reviewing-helpers';
import { catalog, say } from './account-helpers';

const world = useWorld();

/** Alpha's page → Reference material → All reference material (decision 138). */
async function alphaReference(page: Page, who: 'ADMIN' | 'COORD' = 'ADMIN'): Promise<void> {
  const w = world();
  await openAs(page, w, who);
  await languagePage(page, w, 'Alpha');
  await referenceLibrary(page);
  await expectOnScreen(page, 'Reference material', 'What translators are offered');
}

/** The names of the buttons and fields in sight that a control's touch area lies over (a list's rows end where the list does). */
function coveredBy(control: Locator): Promise<string[]> {
  return control.evaluate((el) => {
    const a = el.getBoundingClientRect();
    const names: string[] = [];
    for (const other of document.querySelectorAll<HTMLElement>('[role="button"], button, input, textarea')) {
      if (other === el || el.contains(other) || other.contains(el) || !other.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const b = other.getBoundingClientRect();
      let { top, bottom } = b;
      for (let up = other.parentElement; up; up = up.parentElement) {
        if (getComputedStyle(up).overflowY === 'visible') continue;
        const clip = up.getBoundingClientRect();
        top = Math.max(top, clip.top);
        bottom = Math.min(bottom, clip.bottom);
      }
      if (b.width > 0 && bottom - top > 0.5 && Math.min(bottom, a.bottom) - Math.max(top, a.top) > 0.5 && Math.min(b.right, a.right) - Math.max(b.left, a.left) > 0.5) {
        names.push(other.getAttribute('aria-label') ?? other.textContent ?? other.tagName);
      }
    }
    return names;
  });
}

for (const who of ['ADMIN', 'COORD'] as const) {
  test(`SETUP-049 ${who} Reference material for a language`, async ({ page, browser }) => {
    const w = world();
    const d = who === 'ADMIN' ? null : await deviceFor(browser, w, who);
    const p = d?.page ?? page;
    await alphaReference(p, who);
    await expectOnScreen(p, 'Alpha', 'Add material', 'Alpha\'s own material adds to what the organization recommends; nothing is copied.',
      'Bibles', /\d+ recommended · text, audio, offline use and timings/, 'Guides and notes', /\d+ recommended guides? · \d+ notes?/,
      'Coverage', 'What reaches each passage in Alpha', 'Key Words', /\d+ concepts? · Alpha words/, /Library · your organization · \d+/i,
      /Study material · \d+/i, /Review questions · \d+/i, 'Question sets for the same kind add up', /General · Alpha · \d+/i);
    await expectOnScreen(p, /Study guides · English/);
    // One way to make something (UI audit, finding 59): Add material asks which kind.
    await primary(p).click();
    await expectOnScreen(p, 'Guidelines, a brief or questions', 'Write a guide', 'Steps with text and audio, pictures, maps and key words', 'A note placed by verses');
    await closeSheet(p);
    if (d) await d.context.close();
  });
}

test('SETUP-050 Bibles: the organization\'s and a language\'s', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await setup(page);
  await text(page, 'Reference material').click();
  const media = byId(page, 'open-media');
  await expect(media).toHaveAttribute('aria-checked', 'true');
  await media.click();
  await expect(media).toHaveAttribute('aria-checked', 'false');
  await expectOrgSent(page, w);
  await media.click();
  await expect(media).toHaveAttribute('aria-checked', 'true');
  await expectOrgSent(page, w);
  await text(page, 'Bibles').click();
  await expectOnScreen(page, 'What the organization recommends to every language.', /Recommended · \d+/i);
  await back(page).click();
  await back(page).click();
  await languagePage(page, w, 'Alpha');
  await referenceLibrary(page);
  await text(page, 'Bibles').click();
  await expectOnScreen(page, 'What this language’s team is offered', /Recommended · \d+/i);
  // No Bible is in the local library, so Recommend here and Stop recommending here are not covered.
  await expectOnScreen(page, /No Bible is recommended here yet\.|Not recommended here/);
});

test('SETUP-051 Add a Bible', async ({ page }) => {
  await alphaReference(page);
  await text(page, 'Bibles').click();
  await button(page, 'Add a Bible').click();
  await expectOnScreen(page, 'It is recommended here once added. Translators see whether it has audio and whether it can be kept offline.');
  const said = await screenText(page);
  // Bible Brain search needs a key on the local Worker; LangQuest's own Bibles need source@1 in the library.
  test.info().annotations.push({ type: 'bible brain', description: said.includes('This server does not offer Bible Brain search yet.') ? 'no key on this server' : 'searchable' });
  await closeSheet(page);
});

test('SETUP-052 Guides and notes, filtered', async ({ page }) => {
  await alphaReference(page);
  await text(page, 'Guides and notes').click();
  await expectOnScreen(page, 'Guides and Notes', 'Study guides and notes reach the passages they are placed on', 'New note for translators');
  await expectOnScreen(page, /FIA study guides \(English\)/, /Study guide · English/);
  await text(page, 'Filter').click();
  await text(page, 'Guides').click();
  await text(page, 'Covers this language’s passages').click();
  await button(page, /^Show \d+ items?$/).click();
  await expectOnScreen(page, /Filter · \d+/);
  await text(page, 'Clear').click();
  await expectOnScreen(page, 'Filter');
});

test('SETUP-053 Coverage and a passage\'s reference', async ({ page }) => {
  const w = world();
  await alphaReference(page);
  await text(page, 'Coverage').click();
  await expectOnScreen(page, 'Coverage', /\d+ passages/, /\d+ with a Bible · \d+ with a guide · \d+ with a note/, /\d+ passages without a guide or note/,
    'Nothing recommended reaches it', 'No guide');
  await text(page, /^No guide or note/).click();
  await text(page, /^All/).click();
  await page.getByRole('button', { name: /Luke 15:11–32/ }).first().click().catch(async () => {
    for (let i = 0; i < 12 && !(await page.getByText('Luke 15:11–32').count()); i++) await text(page, /^Show 25 more/).click();
    await text(page, 'Luke 15:11–32').click();
  });
  await expectOnScreen(page, 'What helps here');
  const guide = page.getByRole('radio', { name: 'Hide here' }).first();
  if (await guide.count()) {
    await guide.click();
    await expectToast(page, /is hidden on this passage\.$/);
    // No toast offers Undo (decision 134): Show here, on the same card, puts it back.
    await page.getByRole('radio', { name: 'Show here' }).first().click();
    await expectToast(page, /shows on this passage again\.$/);
  }
  await text(page, 'Add a help').click();
  await expectOnScreen(page, 'Write a note for translators', 'From your library');
  await closeSheet(page);
  await expectSent(page, w);
  await expectNothingRefused(page, w);
});

test('SETUP-054 Write a note and a question set', async ({ page, browser }) => {
  const w = world();
  const title = `Names in Luke ${w.run.slice(-4)}`;
  await alphaReference(page);
  await primary(page).click();
  await text(page, 'Guidelines, a brief or questions').click();
  await expectOnScreen(page, 'What kind', 'Translation Guidelines', 'Review Questions', 'Where it applies', 'Alpha', 'All languages');
  await field(page, 'Title').fill(title);
  await page.getByPlaceholder('Guidance for Body…').fill('Say each name the same way in every passage.');
  await primary(page).click();
  await expectToast(page, `${title} added.`);
  await text(page, title).click();
  await button(page, 'Publish to library').click();
  await expectToast(page, `${title} is in your library. Share it from there.`);
  await back(page).click();
  // A question set for the peer check.
  await primary(page).click();
  await text(page, 'Guidelines, a brief or questions').click();
  await text(page, 'Review Questions').click();
  await field(page, 'Title').fill(`Peer questions ${w.run.slice(-4)}`);
  // The kinds of review are listed by their kind names here ("Peer Check").
  await text(page, 'Peer Check').click();
  await page.getByPlaceholder('The question').first().fill('Does it sound natural?');
  await primary(page).click();
  await expectToast(page, `Peer questions ${w.run.slice(-4)} added.`);
  await expectSent(page, w);
  await expectNothingRefused(page, w);
  await expectOrgSent(page, w);
  expect(await orgRefused(page, w)).toEqual([]);
  void browser;
});

test('SETUP-055 Library material: verses and numbering', async ({ page }) => {
  const w = world();
  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await setup(page);
  await text(page, 'Reference material').click();
  await primary(page).click();
  await text(page, 'A note placed by verses').click();
  await expectOnScreen(page, /Verses|verses/);
  const verses = page.getByLabel(/Verses/).or(page.getByPlaceholder(/RUT 1:1-16|LUK/)).first();
  await verses.fill('LUK 15:11-32\nLUKE fifteen');
  await expectOnScreen(page, 'Could not read “LUKE fifteen”. Write them like RUT 1:1-16.');
  await verses.fill('LUK 15:11-32');
  await expectNotOnScreen(page, 'Could not read');
});

test('SETUP-056 Write a guide and publish it', async ({ page }) => {
  const w = world();
  const title = `The lost son ${w.run.slice(-4)}`;
  await alphaReference(page);
  await primary(page).click();
  await text(page, 'Write a guide').click();
  await expectOnScreen(page, 'Write a guide', 'Details', 'Steps', 'Media', 'Glossary');
  // The page is longer than the screen: its round down arrow covers no choice, at any height of the window (LAN-479).
  const arrow = byId(page, 'more-below');
  const size = page.viewportSize()!;
  for (const less of [0, 16, 32, 48, 64]) {
    await page.setViewportSize({ width: size.width, height: size.height - less });
    await expect(arrow).toBeVisible();
    await expect.poll(() => coveredBy(arrow), `${less} shorter`).toEqual([]);
  }
  await page.setViewportSize(size);
  await button(page, 'Done').click();
  await expectToast(page, /things? to fix before publishing\./);
  await expectOnScreen(page, 'Before publishing', 'Give the guide a title.');
  await field(page, 'Title').fill(title);
  // The draft is kept on this device as it is written (decision 127): the header's saved mark turns into a check.
  await expect(byId(page, 'saved-mark')).toHaveAttribute('aria-label', 'Saved');
  // A new guide starts with FIA's six steps; choosing another start replaces them, with no toast.
  await expectOnScreen(page, 'Now: 6 steps.');
  await text(page, 'One empty step').click();
  await expectOnScreen(page, 'Now: 1 step.');
  await text(page, 'FIA\'s six steps').click();
  await expectOnScreen(page, 'Now: 6 steps.');
  // No toast offers Undo (decision 134): the header's Undo and Redo arrows step back and forth through every change.
  await byId(page, 'undo').click();
  await expectOnScreen(page, 'Now: 1 step.');
  await byId(page, 'redo').click();
  await expectOnScreen(page, 'Now: 6 steps.');
  await page.getByLabel(/^Verses/).first().fill('LUK 15:11-32');
  await expectOnScreen(page, 'Numbered as in');
  await text(page, /^English · LangQuest|Like most English Bibles/).click().catch(() => undefined);
  await button(page, 'Done').click();
  await expectToast(page, `${title} is published. Devices get it when they next sync.`);
  await expectOrgSent(page, w);
  expect(await orgRefused(page, w)).toEqual([]);
});

/** Choices whose pill runs past a side of the window, by name; each must be on the screen at all. */
async function pastTheEdge(page: Page, names: string[]): Promise<string[]> {
  const past: string[] = [];
  for (const name of names) {
    const chip = button(page, name);
    await expect(chip, name).toBeVisible();
    const box = (await chip.boundingBox())!;
    if (box.x < 0 || box.x + box.width > page.viewportSize()!.width) past.push(name);
  }
  return past;
}

// The step choices stood in a row that scrolls sideways: in Tagalog the second one was cut at the screen's edge (LAN-605).
for (const code of ['tl', 'pt']) {
  test(`SETUP-056 ${code} every step, language and licence choice of a new guide is in sight`, async ({ page }) => {
    const words = catalog(code);
    await page.addInitScript((c) => localStorage.setItem('ui-language:v1', c), code);
    await openAs(page, world(), 'COORD', { path: pathTo('org-language') });
    await text(page, say(words, 'org.language.referenceMaterial')).click();
    await text(page, say(words, 'getReady.helps.all')).click();
    await expect(text(page, say(words, 'config.reference.addMaterial'))).toBeVisible();
    await primary(page).click();
    await text(page, say(words, 'config.reference.writeGuide')).click();
    const steps = [say(words, 'guides.methods.fia'), say(words, 'guides.methods.blank')];
    const licences = ['allRightsReserved', 'ccByNcNd', 'ccByNcSa', 'ccBySa', 'ccBy', 'cc0'].map((l) => say(words, `core.licenses.${l}.name`));
    for (const width of [430, 360]) {
      await page.setViewportSize({ width, height: 932 });
      await expect.poll(() => pastTheEdge(page, steps), `step choices at ${width}`).toEqual([]);
      await expect.poll(() => pastTheEdge(page, [say(words, 'reference.language.another')]), `language choices at ${width}`).toEqual([]);
      await expect.poll(() => pastTheEdge(page, licences), `licence choices at ${width}`).toEqual([]);
    }
  });
}

test('SETUP-057 Edit a guide; a draft is kept', async ({ page }) => {
  await alphaReference(page);
  await primary(page).click();
  await text(page, 'Write a guide').click();
  await field(page, 'Title').fill('Draft kept');
  // Kept on this device a moment after the change: the saved mark turns into a check.
  await expect(byId(page, 'saved-mark')).toHaveAttribute('aria-label', 'Saved');
  // Back leaves at once and publishes nothing; writing a guide again opens the draft as it was left.
  await back(page).click();
  await expect(byId(page, 'toast')).toHaveCount(0);
  await primary(page).click();
  await text(page, 'Write a guide').click();
  await expect(field(page, 'Title')).toHaveValue('Draft kept');
  await expect(byId(page, 'saved-mark')).toHaveAttribute('aria-label', 'Saved');
  void syncNow;
});

test('SETUP-081 Key word fields: hide one in a language, add one, set it on a word', async ({ page }) => {
  const w = world();
  const name = `Part of speech ${w.run.slice(-4)}`;
  // A word of Alpha's for the field to be set on, added by TRANS before ADMIN opens the app.
  const word = `heaven ${w.run.slice(-4)}`;
  const trans = await langAs(w, 'TRANS');
  const unitId = Object.values(w.passages)[0]!.unitId;
  const book = trans.getState().units[unitId]?.parentUnitId ?? unitId;
  await act(trans, (s) => commands(s).defineKeyTerm({ commandId: randomUUID(), termId: `kt-${randomUUID()}`, term: word, gloss: '', unitScope: [book], note: 'For SETUP-081' }), `TRANS adds "${word}"`);
  await openAs(page, w, 'ADMIN');
  await languagePage(page, w, 'Alpha');
  await referenceMaterial(page);
  await openKind(page, 'words');
  await text(page, 'Key word fields').click();
  await expectOnScreen(page, 'Recording', 'Definition', 'Proper noun', 'Status', 'Other forms', 'Notes on this word', 'History');
  // Hidden in Alpha only, it differs from the organization; on again, Alpha follows the organization.
  await byId(page, 'kwf-status').click();
  await expectToast(page, 'Status is hidden.');
  await expectOnScreen(page, 'Not as the organization');
  await byId(page, 'kwf-status').click();
  await expectToast(page, 'Status is shown.');
  await expect(text(page, 'Not as the organization')).toBeHidden();
  // A field of Alpha's own, with two choices.
  await button(page, 'Add a field').click();
  await field(page, 'Name').fill(name);
  await byId(page, 'kwf-kind-choice').click();
  await byId(page, 'kwf-choice-0').fill('Noun');
  await button(page, 'Add a choice').click();
  await byId(page, 'kwf-choice-1').fill('Verb');
  await button(page, 'Save').click();
  await expectToast(page, `${name} is added.`);
  await expectOnScreen(page, 'One choice · Added for this language');
  // Set on a word: its page has a row for the field. Alpha's own words are the row above Key word fields.
  await back(page).click();
  await text(page, /with a Alpha word$/).click();
  await text(page, word).click();
  await expectOnScreen(page, name, 'Not set');
  await text(page, name).click();
  await text(page, 'Noun').click();
  await expectToast(page, `${name} is saved.`);
  await expectOnScreen(page, 'Noun');
  await expectSent(page, w);
  await expectNothingRefused(page, w);
});

test.describe('in Bangla', () => {
  test.use({ locale: 'bn-BD' });
  test('SETUP-081 The Key word fields row counts in Bangla digits', async ({ page }) => {
    const w = world();
    const bn = JSON.parse(readFileSync(new URL('../../apps/mobile/src/i18n/bn.json', import.meta.url), 'utf8'));
    const counted = /^[০-৯]+টির মধ্যে [০-৯]+টি দেখানো হচ্ছে$/;
    await openAs(page, w, 'COORD');
    await languagePage(page, w, 'Alpha');
    await text(page, bn.org.language.referenceMaterial).click();
    await byId(page, 'material-words').click();
    await expect(byId(page, 'key-word-fields').getByText(counted)).toBeVisible();
    // All reference material has the same row.
    await text(page, bn.getReady.helps.all).click();
    await expect(text(page, bn.config.reference.keyTermsSection)).toBeVisible();
    await expect(byId(page, 'key-word-fields').getByText(counted)).toBeVisible();
  });
});

test('SETUP-082 Shared key words: add two, put them in a row, put a word of Alpha\'s in the row, note on the row', async ({ page }) => {
  const w = world();
  const tag = w.run.slice(-4);
  const english = `spirit ${tag}`;
  const nepali = `आत्मा ${tag}`;
  const word = `ruach ${tag}`;
  const note = `Closer to breath ${tag}`;
  // A word of Alpha's to link, added by TRANS before ADMIN opens the app.
  const trans = await langAs(w, 'TRANS');
  const unitId = Object.values(w.passages)[0]!.unitId;
  const book = trans.getState().units[unitId]?.parentUnitId ?? unitId;
  await act(trans, (s) => commands(s).defineKeyTerm({ commandId: randomUUID(), termId: `kt-${randomUUID()}`, term: word, gloss: '', unitScope: [book], note: 'For SETUP-082' }), `TRANS adds "${word}"`);
  const picked = (name: string) => page.getByTestId(/^pick-/).filter({ hasText: name }).locator('visible=true').last();
  const wordRows = () => page.getByTestId('word-rows').locator('visible=true').last();

  await openAs(page, w, 'ADMIN');
  await orgHome(page, w);
  await setup(page);
  await text(page, 'Reference material').click();
  await text(page, 'Shared key words').click();
  await expectOnScreen(page, 'Key Words', 'Organization list');
  // Two shared words, English and Nepali.
  await button(page, 'New').click();
  await field(page, 'Word').fill(english);
  await field(page, 'What it means').fill('The Spirit of God');
  await button(page, 'Save').click();
  await expectToast(page, `${english} is added.`);
  await button(page, 'New').click();
  await button(page, 'More languages').click();
  await button(page, 'Nepali').click();
  await field(page, 'Word').fill(nepali);
  await button(page, 'Save').click();
  await expectToast(page, `${nepali} is added.`);
  // Two columns, English and Nepali; + in the English word's row puts the Nepali word in the row.
  await expectOnScreen(page, 'English', 'Nepali');
  await button(page, `Link a Nepali word to ${english}`).click();
  await page.getByTestId(/^kw-pick-/).filter({ hasText: nepali }).locator('visible=true').last().click();
  await expectToast(page, `${english} and ${nepali} are linked.`);
  await closeSheet(page);
  const row = page.getByTestId(/^kw-row-/).filter({ hasText: english }).locator('visible=true').last();
  await expect(row.getByText(nepali, { exact: true })).toBeVisible();
  // + stays on the row once it has a link.
  await expect(button(page, `Link a Nepali word to ${english}`)).toBeVisible();
  // The Nepali word opens its page, with its row.
  await row.getByText(nepali, { exact: true }).click();
  await expect(wordRows().getByText(english, { exact: true })).toBeVisible();
  await expectOrgSent(page, w);
  // Back to the organization's page, where the tabs are.
  await goBack(page, 'Organization list');
  await goBack(page, 'Reference material');
  await goBack(page, w.orgName);

  // Alpha's word goes in the Nepali word's row, so the English word is in it too (docs/decisions/2026-12-07-key-words-in-rows.md).
  await languagePage(page, w, 'Alpha');
  await referenceMaterial(page);
  await openKind(page, 'words');
  await text(page, /with a Alpha word$/).click();
  await text(page, word).click();
  await button(page, 'Link to a shared word').click();
  await picked(nepali).click();
  await expectToast(page, `${word} and ${nepali} are linked.`);
  await expect(wordRows().getByText(nepali, { exact: true })).toBeVisible();
  await expect(wordRows().getByText(english, { exact: true })).toBeVisible();
  await expect(wordRows().getByText(word, { exact: true })).toBeVisible();
  // A note on the row.
  await page.getByTestId('word-rows-0').locator('visible=true').last().click();
  await field(page, 'Or type a note').fill(note);
  await button(page, 'Add note').click();
  await expectToast(page, 'The note is saved.');
  await expectOnScreen(page, note);
  await expectSent(page, w);
  await expectNothingRefused(page, w);
  expect(await orgRefused(page, w)).toEqual([]);
});

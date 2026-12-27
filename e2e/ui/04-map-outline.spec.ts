// 04 The Map of a language with an outline (docs/ui-test-suite/04-map.md,
// MAP-038 and MAP-039): changing its folders and lessons where they are used
// (LAN-239), and their titles in the team's language, typed or said (LAN-48).
import type { Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { canonicalJson, selectTemplateSpecs, type LanguageState, type TemplateDoc } from '@langquest-next/core';
import type { SyncClient } from '@langquest-next/sync';
import { clientAs, send, signIn } from './fixture';
import { invite, settled } from './nav-helpers';
import { addBareLanguage, expectOrgSent, openAsIn, orgRefused } from './setup-helpers';
import { back, button, byId, deviceEvents, expect, expectToast, field, savingNow, screenText, tab, test, text, useWorld, type AccountKey } from './support';

const world = useWorld();

const lessons: TemplateDoc = {
  format: 'template@1', name: 'Health lessons', description: '', structure: 'outline', deps: [], levels: [{ name: 'Section' }, { name: 'Lesson' }],
  outline: [
    { id: 'water', title: 'Clean water', children: [{ id: 'boil', title: 'Boil the water' }, { id: 'wash', title: 'Wash your hands' }] },
    { id: 'children', title: 'Healthy children', children: [{ id: 'food', title: 'Good food' }, { id: 'rest', title: 'Rest and sleep' }] }
  ]
};

/** A language of its own that uses the lessons above; its id. */
async function lessonLanguage(name: string, code: string): Promise<string> {
  const w = world();
  const { sb } = await signIn(w, 'ADMIN');
  const { data, error } = await sb.rpc('library_put_document', { p_org: w.orgId, p_body: canonicalJson(lessons) });
  if (error) throw new Error(error.message);
  const docHash = data as string;
  const itemId = `T-${randomUUID().slice(0, 8)}`;
  const org = await clientAs(w, 'ADMIN', 'org');
  await org.appendMany([
    { type: 'v1.LibraryItemDefined', payload: { itemId, kind: 'template', name: lessons.name, description: '' } },
    { type: 'v1.LibraryVersionPublished', payload: { itemId, kind: 'template', docHash } }
  ] as never);
  await send(org as never, 'the lessons template');
  const languageId = await addBareLanguage(w, name, code);
  const stream = await clientAs({ ...w, languages: { ...w.languages, B: { ...w.languages.B, languageId } } }, 'ADMIN', 'B') as unknown as SyncClient<LanguageState>;
  await stream.appendMany(selectTemplateSpecs(stream.getState(), { commandId: randomUUID(), itemId, docHash, doc: lessons, versification: null }) as never);
  await send(stream as never, `${name} uses the lessons`);
  return languageId;
}

/** Its map, opened as a person opens it: from All languages for someone who lands there. */
async function openMap(page: Page, who: AccountKey, languageId: string, name: string): Promise<void> {
  await openAsIn(page, world(), who, languageId);
  await settled(page);
  await expect(async () => {
    await tab(page, 'map').click({ timeout: 5_000 });
    if (!(await text(page, 'Boil the water').isVisible())) await text(page, name).click({ timeout: 5_000 });
    await expect(text(page, 'Boil the water')).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 60_000 });
}

/** The lessons and folders on screen, in order. The map writes a folder's name in capital letters. */
const order = async (page: Page, names: string[]) => {
  const all = (await screenText(page)).toLowerCase();
  const at = (n: string) => all.lastIndexOf(n.toLowerCase());
  return names.filter((n) => at(n) >= 0).sort((a, b) => at(a) - at(b));
};

/** Everything this device wrote reached the server, and none of it was refused. */
async function allSent(page: Page, languageId: string): Promise<void> {
  const events = () => deviceEvents(page, world().orgId, languageId);
  await expect.poll(async () => (await savingNow(page)) || (await events()).filter((e) => e.status === 'pending').length, { timeout: 30_000, message: 'waiting to upload' }).toBe(0);
  expect((await events()).filter((e) => e.status === 'rejected')).toEqual([]);
}

test("MAP-038 ADMIN Folders and lessons are added, moved and removed on the map, in the team's own words", async ({ page }) => {
  const tessa = await lessonLanguage('Tessa', 'tes');
  await openMap(page, 'ADMIN', tessa, 'Tessa');
  // The buttons say the template's own words, never "story".
  await expect(button(page, 'Add section')).toBeVisible();
  // The first section's own button: `button` takes the last one on screen.
  await page.getByRole('button', { name: 'Add lesson', exact: true }).locator('visible=true').first().click();
  await field(page, 'Name').fill('Store the water');
  await button(page, 'Add').click();
  await expectToast(page, 'Store the water added');
  await expect(text(page, 'Store the water')).toBeVisible();

  await button(page, 'Move or remove').click();
  await button(page, 'Edit Good food').click();
  await button(page, 'Move to another place').click();
  await button(page, /^Clean water/).last().click();
  await button(page, 'Done').click();
  await button(page, 'Edit Rest and sleep').click();
  await button(page, 'Remove this item').click();
  // What goes is named before it is saved.
  await button(page, 'Save').click();
  await expect(text(page, 'Remove from the map?')).toBeVisible();
  await expect(text(page, 'Rest and sleep').last()).toBeVisible();
  await button(page, 'Remove').click();
  await expectToast(page, 'Map saved');
  await expect(button(page, 'Move or remove')).toBeVisible();
  await expect(text(page, 'Rest and sleep')).toHaveCount(0);
  const all = ['Clean water', 'Boil the water', 'Wash your hands', 'Store the water', 'Good food', 'Healthy children'];
  await expect.poll(() => order(page, all)).toEqual(all);
  await allSent(page, tessa);
  await expectOrgSent(page, world());
  expect(await orgRefused(page, world())).toEqual([]);
});

test("MAP-039 TRANS A title is typed or said in the team's language, and the map shows and plays it", async ({ page }) => {
  const swahili = await lessonLanguage('Swahili', 'swh');
  await invite(world(), 'ADMIN', 'TRANS', 'translator', { level: 'language', languageId: swahili });
  await openMap(page, 'TRANS', swahili, 'Swahili');
  // A translator titles; only someone who may edit templates changes what there is.
  await expect(button(page, 'Move or remove')).toHaveCount(0);
  await expect(button(page, 'Add lesson')).toHaveCount(0);
  await button(page, 'Translate titles').click();
  await expect(text(page, '0 of 6 titles translated')).toBeVisible();
  await button(page, /^Boil the water/).click();
  await byId(page, 'title-field').fill('Chemsha maji');
  await button(page, 'Save and go to the next').click();
  // The next title, only said.
  await expect(byId(page, 'title-field')).toHaveValue('');
  await button(page, 'Record the title').click();
  await expect(button(page, 'Stop recording')).toBeVisible();
  await page.waitForTimeout(1_500); // sleep: the recording's own length
  await button(page, 'Stop recording').click();
  await expect(button(page, 'Delete voice note')).toBeVisible();
  await button(page, 'Save and go to the next').click();
  await expect(text(page, 'Healthy children').last()).toBeVisible();
  await page.getByRole('button', { name: 'Close', exact: true }).locator('visible=true').last().click();
  await expect(text(page, '2 of 6 titles translated')).toBeVisible();
  await back(page).click();
  await expect(text(page, 'Chemsha maji')).toBeVisible();
  await expect(text(page, 'Boil the water')).toHaveCount(0);
  // Only said: the template's title stays to be read, with the recording beside it.
  await expect(text(page, 'Wash your hands')).toBeVisible();
  await button(page, 'Play the title of Wash your hands').click();
  await expect(button(page, 'Pause')).toBeVisible();
  await allSent(page, swahili);
});

// 08 · Study, a guide in each person's language (docs/ui-test-suite/08-study-and-reference.md, STUDY-090 to 093;
// decision 84 amended 2026-12-08): an admin ticks two languages for a guide set, and a
// reviewer who knows Swahili reads the Swahili guide; where a passage has none in
// Swahili, the English one shows, marked. Then what shows while guides have not
// come yet, on a slow connection or none (Carl, 2026-12-10). Then a guide's picture opens on the
// whole screen, to pinch and zoom (Caleb, 2026-12-16; STUDY-094). With SHOTS=<folder> it also saves a
// screenshot of each step, the parts that matter ringed.
import type { Locator, Page, Route } from '@playwright/test';
import { canonicalJson, libraryItemView, validateDoc, withDeps, type CollectionDoc, type LibraryDoc, type OrgState, type StudyDoc } from '@langquest-next/core';
import type { SyncClient } from '@langquest-next/sync';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { button, expect, expectSent, tab, test, text } from './support';
import { open, openRecord, toTabs, useRunWorld, visible } from './reviewing-helpers';
import { clientAs, send, signIn, type UiWorld } from './fixture';
import { guideSetRow, languagePage, openKind, referenceMaterial } from './setup-helpers';
import { sheet } from './05-passage-helpers';

test.use({ deviceScaleFactor: process.env['SHOTS'] ? 2 : 1 });

const SET = 'Test FIA study guides';
const PICTURE_URL = 'https://pictures.ui-test.example/carob-pods.png';
const PICTURE = fileURLToPath(new URL('../fixtures/carob-pods.png', import.meta.url));
const SWAHILI_STEP = 'Sikia kwa Moyo';
const SWAHILI_STEPS = [SWAHILI_STEP, 'Kuandaa Mazingira', 'Kufafanua Matukio', 'Kuigiza Maandiko', 'Kujaza Mapengo', 'Kusema Neno'];

type Shared = { item_id: string; latest_hash: string };
type Row = { hash: string; body: string };

/**
 * A guide set of the organization's own, following FIA, in English and Swahili:
 * English covers Luke 15:11-32 (P-SUBMITTED) and Luke 15:1-10 (P-CHECK),
 * Swahili only Luke 15:11-32. Only English is offered to the team at first.
 */
async function guidesInTwoLanguages(world: UiWorld): Promise<void> {
  const { sb } = await signIn(world, 'ADMIN');
  const rpc = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(`${fn}: ${error.message}`);
    return data as T;
  };
  const put = async (doc: LibraryDoc): Promise<string> => {
    const body = withDeps(doc);
    const invalid = validateDoc(body);
    if (invalid) throw new Error(`${body.format}: ${invalid}`);
    const hash = await rpc<string>('library_put_document', { p_org: world.orgId, p_body: canonicalJson(body) });
    if (hash !== createHash('sha256').update(canonicalJson(body)).digest('hex')) throw new Error(`the server named a ${body.format} differently`);
    return hash;
  };
  const read = async (hash: string): Promise<LibraryDoc> => {
    const [row] = await rpc<Row[]>('library_get_documents', { p_org: world.orgId, p_hashes: [hash] });
    if (!row) throw new Error(`the library has no document ${hash}`);
    return JSON.parse(row.body) as LibraryDoc;
  };
  const shared = await rpc<Shared[]>('library_shared_items', { p_kind: 'material', p_query: null, p_limit: 500, p_offset: 0 });
  const examples = shared.find((r) => r.item_id === 'langquest.examples.eng');
  if (!examples) throw new Error('The library has no "Example study guides (English)"; run npm run library:seed');
  const collection = await read(examples.latest_hash) as CollectionDoc;
  const entry = collection.entries.find((e) => /^LUK 15:11/.test(e.ref));
  if (!entry) throw new Error('the example guides lack Luke 15:11-32');
  const luke = await read(entry.doc) as StudyDoc;

  // The carob pods have a picture (FIA's have one each); the test serves it (STUDY-094).
  const resources = luke.resources?.map((r) => r.ref !== 'm1' ? r : { ...r, media: r.media?.map((m) => m.id === 'm1a' ? { ...m, url: PICTURE_URL } : m) });
  const english = { ...luke, pattern: 'FIA', deps: [], ...(resources ? { resources } : {}) } satisfies StudyDoc;
  const lostSheep = { ...english, ref: 'LUK 15:1-10', title: 'Luke 15:1–10' } satisfies StudyDoc;
  const swahili = {
    ...english, language: 'swh', source: 'fia.bible · Kiswahili', about: 'Hatua sita.',
    steps: english.steps.map((s, i) => ({ ...s, title: SWAHILI_STEPS[i] ?? s.title, text: `Kiswahili. ${s.text}` }))
  } satisfies StudyDoc;
  const set = async (language: string, name: string, docs: StudyDoc[]) => put({
    format: 'collection@1', title: `${SET} (${name})`, description: `Written for the UI tests, in ${name}.`, language, pattern: 'FIA',
    versification: collection.versification, entries: await Promise.all(docs.map(async (d) => ({ ref: d.ref, title: d.title, doc: await put(d) }))), deps: []
  } satisfies CollectionDoc);
  const eng = await set('eng', 'English', [english, lostSheep]);
  const swh = await set('swh', 'Swahili', [swahili]);

  const org = await clientAs(world, 'ADMIN', 'org') as SyncClient<OrgState>;
  const events: unknown[] = [];
  for (const [itemId, name, docHash] of [['test-fia.eng', `${SET} (English)`, eng], ['test-fia.swh', `${SET} (Swahili)`, swh]] as const) {
    events.push(
      { id: randomUUID(), type: 'v1.LibraryItemDefined', payload: { itemId, kind: 'material', name, description: '' } },
      { id: randomUUID(), type: 'v1.LibraryVersionPublished', payload: { itemId, kind: 'material', docHash } }
    );
  }
  events.push({ id: randomUUID(), type: 'v1.ReferenceRecommended', payload: { itemId: 'test-fia.eng', recommended: true } });
  await org.appendMany(events as never);
  await send(org as SyncClient<unknown>, 'ADMIN adds a guide set in English and Swahili');
}

const world = useRunWorld('08-study-languages', guidesInTwoLanguages);

/** Save the screen as `<name>.png` when SHOTS names a folder, with a red ring round each part given. */
async function shot(page: Page, name: string, ...ring: Locator[]): Promise<void> {
  const dir = process.env['SHOTS'];
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const r of ring) await r.evaluateAll((els) => els.forEach((el) => { (el as HTMLElement).style.outline = '4px solid #e5322d'; (el as HTMLElement).style.outlineOffset = '-4px'; (el as HTMLElement).style.borderRadius = '10px'; }));
  await page.waitForTimeout(400); // sleep: the ring's outline paints before the screenshot; nothing else signals it
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
  for (const r of ring) await r.evaluateAll((els) => els.forEach((el) => { (el as HTMLElement).style.outline = ''; }));
}

const studyRow = (page: Page) => button(page, /^\d+\. Study\. /);
const chip = (page: Page, name: string) => visible(sheet(page).getByRole('button', { name, exact: true })).first();

test('STUDY-090 An admin offers a guide set in two languages', async ({ page }) => {
  const w = world();
  await open(page, w, 'ADMIN');
  await languagePage(page, w, 'Alpha');
  await referenceMaterial(page);
  await openKind(page, 'guide');
  const row = guideSetRow(page, SET);
  await row.scrollIntoViewIfNeeded();
  await shot(page, 'admin-1-reference', row);
  await row.click();
  await expect(text(page, `Which languages should ${SET.replace(/ study guides$/, '')} be in?`)).toBeVisible();
  const swahili = visible(page.getByRole('checkbox', { name: /^Swahili/ })).first();
  await expect(visible(page.getByRole('checkbox', { name: /^English/ })).first()).toBeChecked();
  await swahili.click();
  await expect(swahili).toBeChecked();
  const use = button(page, /^Use English and Swahili/);
  await shot(page, 'admin-2-tick', swahili, use);
  await use.click();
  await expect(text(page, /study guides are now in English and Swahili/).first()).toBeVisible();
  await expectSent(page, w);
});

test('STUDY-091 A reviewer who knows Swahili reads the Swahili guide, and the English one where Swahili has none, marked', async ({ page }) => {
  const w = world();
  await open(page, w, 'TREV');
  // Me → Languages I know: Swahili only.
  await toTabs(page);
  await tab(page, 'me').click();
  await button(page, /^Languages I know/).click();
  await chip(page, 'Add Swahili').click();
  await expect(chip(page, 'Remove Swahili')).toBeVisible();
  await chip(page, 'Remove English').click();
  await expect(chip(page, 'Add English')).toBeVisible();
  await button(page, 'Done').click();
  await expect(button(page, /^Languages I know/)).toContainText('Swahili');

  // Luke 15:11-32 has a Swahili guide: it shows, with no mark.
  await openRecord(page, w, 'P-SUBMITTED');
  await studyRow(page).click();
  const step = text(page, SWAHILI_STEP).first();
  await expect(step).toBeVisible();
  await expect(page.getByLabel(/^No guide in Swahili/)).toHaveCount(0);
  await shot(page, 'trevor-1-swahili-guide', step);

  // Luke 15:1-10 has none in Swahili: the English guide shows, marked.
  await openRecord(page, w, 'P-CHECK');
  await studyRow(page).click();
  const mark = visible(page.getByLabel('No guide in Swahili for this passage. It shows English.')).first();
  await expect(mark).toBeVisible();
  await expect(text(page, 'Hear and Heart').first()).toBeVisible();
  await shot(page, 'trevor-2-english-marked', mark);
});

/** Library documents this page asks for, kept waiting as on a slow connection: all, or the requests `which` picks. Then refused, as with no connection, or given. */
async function holdDocuments(page: Page, which: (hashes: string[]) => boolean = () => true): Promise<(then: 'refuse' | 'give') => Promise<void>> {
  let how: 'hold' | 'refuse' | 'give' = 'hold';
  const held: Route[] = [];
  const answer = (route: Route) => (how === 'refuse' ? route.abort('connectionfailed') : route.continue());
  await page.route('**/rest/v1/rpc/library_get_documents', async (route) => {
    if (!which((route.request().postDataJSON() as { p_hashes: string[] }).p_hashes)) await route.continue();
    else if (how === 'hold') held.push(route);
    else await answer(route);
  });
  return async (then) => {
    how = then;
    await Promise.all(held.splice(0).map(answer));
  };
}

test('STUDY-092 A passage whose guide has not come yet says so', async ({ page }) => {
  const w = world();
  const documents = await holdDocuments(page);
  await open(page, w, 'TRANS');
  await openRecord(page, w, 'P-SUBMITTED');
  const wait = page.getByTestId('path-guide-wait');
  await expect(wait).toHaveText('Looking for study guides…');
  await expect(studyRow(page)).toHaveCount(0);
  await shot(page, 'trans-1-looking', wait);
  await documents('refuse');
  await expect(wait).toHaveText('Connect to load the study guides.');
  await shot(page, 'trans-2-connect', wait);
  // It comes by itself once it can.
  await documents('give');
  await expect(studyRow(page)).toBeVisible();
  await expect(wait).toHaveCount(0);
});

test('STUDY-093 The guides the organization has show in Reference material before what others share', async ({ page }) => {
  const w = world();
  const org = await clientAs(w, 'ADMIN', 'org') as SyncClient<OrgState>;
  const ours = libraryItemView(org.getState().library, 'test-fia.eng')!.current!;
  const documents = await holdDocuments(page, (hashes) => !hashes.includes(ours));
  await open(page, w, 'ADMIN');
  await languagePage(page, w, 'Alpha');
  await referenceMaterial(page);
  await openKind(page, 'guide');
  const row = visible(page.getByRole('switch', { name: new RegExp(`^${SET}`) })).first();
  const looking = text(page, 'Looking for study guides…');
  await expect(row).toBeChecked();
  await expect(looking).toBeVisible();
  // Its languages are chosen once every one is known.
  await expect(row).toBeDisabled();
  await row.scrollIntoViewIfNeeded();
  await shot(page, 'admin-3-own-first', row, looking);
  await documents('give');
  await expect(looking).toHaveCount(0);
  await expect(row).toBeEnabled();
  await row.click();
  await expect(text(page, /^Which languages should/)).toBeVisible();
});

test('STUDY-094 A picture in a guide opens on the whole screen, and two fingers pinch it bigger', async ({ page }) => {
  const w = world();
  await page.route(PICTURE_URL, (route) => route.fulfill({ path: PICTURE, contentType: 'image/png' }));
  await open(page, w, 'ADMIN');
  await openRecord(page, w, 'P-SUBMITTED');
  await studyRow(page).click();
  // Step 2, Setting the Stage, links the carob pods.
  await visible(page.getByRole('button', { name: 'Next step', exact: true })).first().click();
  await visible(page.getByRole('button', { name: 'Picture: Carob pods' })).first().click();
  const tapIt = visible(page.getByTestId('picture-zoom-open')).first();
  await expect(tapIt).toBeVisible();
  await shot(page, 'admin-1-tap-the-picture', tapIt);
  await tapIt.click();

  const zoom = visible(page.getByTestId('picture-zoom')).first();
  await expect(zoom).toBeVisible();
  const picture = page.getByTestId('picture-zoom-picture');
  const width = async () => (await picture.evaluate((el) => el.getBoundingClientRect().width));
  const fitted = await width();
  await shot(page, 'admin-2-whole-screen', zoom);

  // Two fingers spread apart over the picture: it grows.
  const box = await zoom.boundingBox();
  if (!box) throw new Error('the picture has no box');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const cdp = await page.context().newCDPSession(page);
  const fingers = (d: number) => [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(30) });
  for (const d of [40, 50, 60, 70, 80, 90, 100]) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(d) });
    await page.waitForTimeout(40); // sleep: a finger's moves come a frame apart, as on a phone; nothing else paces them
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(width).toBeGreaterThan(fitted * 2);
  await shot(page, 'admin-3-pinched-bigger', zoom);

  // Two taps: back to the whole picture.
  await zoom.dblclick({ position: { x: box.width / 2, y: box.height / 2 } });
  await expect.poll(width).toBeLessThan(fitted * 1.05);

  await visible(page.getByTestId('picture-zoom-close')).first().click();
  await expect(page.getByTestId('picture-zoom')).toHaveCount(0);
});

// 07 · Reviewing, Languages I know (docs/ui-test-suite/07-reviewing.md, REV-070 to 072;
// docs/decisions/2026-12-04-each-person-sees-their-languages-first.md): two
// reviewers of the same check, who know different languages, each see the
// check's helps and the Bibles in their own languages first, and the others
// under Other languages. With SHOTS=<folder> it also saves a screenshot of
// each step, the parts that matter ringed.
import type { Page } from '@playwright/test';
import { canonicalJson, checkHelpSpecs, validateDoc, withDeps, type LibraryDoc, type OrgState, type SourceBookDoc, type SourceDoc } from '@langquest-next/core';
import type { SyncClient } from '@langquest-next/sync';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { button, expect, tab, test, text } from './support';
import { act, doCheck, langAs, open, openRecord, toTabs, useRunWorld, visible } from './reviewing-helpers';
import { clientAs, send, signIn, type UiWorld } from './fixture';
import { sheet } from './05-passage-helpers';

test.use({ deviceScaleFactor: process.env['SHOTS'] ? 2 : 1 });

const NOTES = { eng: 'Translation notes', fra: 'Notes de traduction', swh: 'Maelezo ya tafsiri' } as const;
const BIBLES = { eng: ['Test English Bible', 'TEB'], fra: ['Bible de test', 'BDT'], swh: ['Biblia ya majaribio', 'BYM'] } as const;
const VERSES: Record<keyof typeof BIBLES, string> = {
  eng: 'A man had two sons.', fra: 'Un homme avait deux fils.', swh: 'Mtu mmoja alikuwa na wana wawili.'
};

/** Notes and a Bible in English, French and Swahili, all on the Peer check (decision 91), and the Bibles offered to every language. */
async function helpsInThreeLanguages(world: UiWorld): Promise<void> {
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
  const shared = await rpc<{ item_id: string; latest_hash: string }[]>('library_shared_items', { p_kind: 'versification', p_query: null, p_limit: 500, p_offset: 0 });
  const versification = shared.find((r) => r.item_id === 'langquest.versification.eng')?.latest_hash;
  if (!versification) throw new Error('The library has no English versification; run npm run library:seed');
  const events: unknown[] = [];
  const items: string[] = [];
  for (const lang of ['eng', 'fra', 'swh'] as const) {
    const notes = await put({ format: 'material@1', kind: 'tmf', title: NOTES[lang], language: lang, body: VERSES[lang], deps: [] });
    const book = await put({ format: 'sourceBook@1', book: 'LUK', chapters: [{ chapter: 15, verses: [[11, 11, VERSES[lang]]] }], deps: [] } satisfies SourceBookDoc);
    const [name, abbreviation] = BIBLES[lang];
    const bible = await put({
      format: 'source@1', name, abbreviation, language: lang, description: 'Written for the UI tests; Luke 15:11 only.',
      versification, provider: { kind: 'library' }, offline: 'allowed', copyright: { text: 'Written for the UI tests.' },
      books: [{ book: 'LUK', name: 'Luke', doc: book }], deps: []
    } satisfies SourceDoc);
    for (const [itemId, title, docHash] of [[`notes-${lang}`, NOTES[lang], notes], [`bible-${lang}`, name, bible]] as const) {
      events.push(
        { id: randomUUID(), type: 'v1.LibraryItemDefined', payload: { itemId, kind: 'material', name: title, description: '' } },
        { id: randomUUID(), type: 'v1.LibraryVersionPublished', payload: { itemId, kind: 'material', docHash } }
      );
      items.push(itemId);
    }
    events.push({ id: randomUUID(), type: 'v1.ReferenceRecommended', payload: { itemId: `bible-${lang}`, recommended: true } });
  }
  const org = await clientAs(world, 'ADMIN', 'org') as SyncClient<OrgState>;
  await org.appendMany(events as never);
  await send(org as SyncClient<unknown>, 'ADMIN adds notes and Bibles in three languages');
  const coord = await langAs(world, 'COORD');
  for (const itemId of items.filter((i) => i.startsWith('notes-'))) {
    await act(coord, (s) => checkHelpSpecs(s, { commandId: randomUUID(), kindId: 'peer', help: { itemId }, linked: true }), `COORD puts ${itemId} on the Peer check`);
  }
}

const world = useRunWorld('07-reviewing-languages', helpsInThreeLanguages);

/** Save the screen as `<n>-<name>.png` when SHOTS names a folder, with a red ring round each part given. */
async function shot(page: Page, name: string, ...ring: ReturnType<Page['locator']>[]): Promise<void> {
  const dir = process.env['SHOTS'];
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  for (const r of ring) await r.evaluateAll((els) => els.forEach((el) => { (el as HTMLElement).style.outline = '4px solid #e5322d'; (el as HTMLElement).style.outlineOffset = '-4px'; (el as HTMLElement).style.borderRadius = '10px'; }));
  await page.waitForTimeout(400); // sleep: the ring's outline paints before the screenshot; nothing else signals it
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
  for (const r of ring) await r.evaluateAll((els) => els.forEach((el) => { (el as HTMLElement).style.outline = ''; }));
}

const centre = (l: ReturnType<Page['locator']>) => l.evaluate((el) => el.scrollIntoView({ block: 'center' }));

const chip = (page: Page, name: string) => visible(sheet(page).getByRole('button', { name, exact: true })).first();

/** Me → Languages I know: add each of `on` with its + pill, take each of `off` off with its ×, then Done. */
async function chooseLanguages(page: Page, who: string, on: string[], off: string[]): Promise<void> {
  await toTabs(page);
  await tab(page, 'me').click();
  const row = button(page, /^Languages I know/);
  await expect(row).toContainText('English');
  await shot(page, `${who}-1-me`, row);
  await row.click();
  const add = (name: string) => chip(page, `Add ${name}`);
  const remove = (name: string) => chip(page, `Remove ${name}`);
  // The list holds English alone, with no × (one language always stays); the rest are pills with +.
  await expect(visible(sheet(page).getByText('English', { exact: true }))).toBeVisible();
  await expect(add('English')).toBeHidden();
  await expect(remove('English')).toBeHidden();
  await expect(add(on[0]!)).toBeVisible();
  await shot(page, `${who}-2-sheet-before`, ...on.map(add));
  // One button finds any other language: it adds the common languages and a search.
  const another = chip(page, 'Another language');
  await another.click();
  await expect(add('Spanish')).toBeVisible();
  await expect(visible(sheet(page).getByRole('textbox'))).toBeVisible();
  await shot(page, `${who}-2b-another`, sheet(page).getByRole('button', { name: 'Another language', exact: true }), sheet(page).getByRole('textbox'));
  await another.click();
  await expect(add('Spanish')).toBeHidden();
  for (const name of on) {
    await add(name).click();
    await expect(remove(name)).toBeVisible();
    await expect(add(name)).toBeHidden();
  }
  await shot(page, `${who}-3-sheet-added`, ...off.map(remove));
  for (const name of off) {
    await remove(name).click();
    await expect(add(name)).toBeVisible();
  }
  await expect(visible(sheet(page).getByText(on[0]!, { exact: true }))).toBeVisible();
  await shot(page, `${who}-4-sheet-after`, ...off.map(add));
  await button(page, 'Done').click();
  await expect(row).toContainText(on[0]!);
  await shot(page, `${who}-5-me-after`, row);
}

test('REV-070 A reviewer who knows French sees French helps and the French Bible first', async ({ page }) => {
  const w = world();
  await open(page, w, 'REV');
  await chooseLanguages(page, 'rita', ['French'], ['English']);
  await openRecord(page, w, 'P-SUBMITTED');
  await doCheck(page, 'peer').click();
  await expect(text(page, 'Listen')).toBeVisible();
  const helps = page.getByRole('button', { name: /^(Translation notes|Notes de traduction|Maelezo ya tafsiri|Other languages)/ });
  await expect(helps.filter({ visible: true })).toHaveCount(2);
  await expect(helps.filter({ visible: true }).first()).toContainText(NOTES.fra);
  const other = button(page, /^Other languages/);
  await expect(other).toContainText('2');
  await centre(other);
  await shot(page, 'rita-6-review', button(page, /^Notes de traduction/), other);
  await other.click();
  await expect(button(page, /^Translation notes/)).toBeVisible();
  await expect(button(page, /^Maelezo ya tafsiri/)).toBeVisible();
  await shot(page, 'rita-7-other-open', button(page, /^Translation notes/), button(page, /^Maelezo ya tafsiri/));
  // Background opens on the French Bible, and its list puts French first.
  await button(page, /^Background/).click();
  const picker = visible(page.getByRole('button', { name: /^Choose a Bible/ })).last();
  await expect(picker).toContainText(BIBLES.fra[1]);
  await shot(page, 'rita-8-background', picker);
  await picker.click();
  const otherBibles = visible(page.getByRole('button', { name: /^Other languages/ })).last();
  await expect(otherBibles).toBeVisible();
  await shot(page, 'rita-9-bibles', visible(page.getByRole('radio', { name: new RegExp(`^${BIBLES.fra[1]}`) })), otherBibles);
  await otherBibles.click();
  await expect(visible(page.getByRole('radio', { name: new RegExp(`^${BIBLES.swh[1]}`) }))).toBeVisible();
  await shot(page, 'rita-10-bibles-open', visible(page.getByRole('radio', { name: new RegExp(`^(${BIBLES.eng[1]}|${BIBLES.swh[1]})`) })));
});

test('REV-071 A reviewer of the same check who knows Swahili sees Swahili first', async ({ page }) => {
  const w = world();
  await open(page, w, 'TREV');
  await chooseLanguages(page, 'trevor', ['Swahili'], ['English']);
  await openRecord(page, w, 'P-SUBMITTED');
  await doCheck(page, 'peer').click();
  await expect(text(page, 'Listen')).toBeVisible();
  const first = button(page, /^Maelezo ya tafsiri/);
  await expect(first).toBeVisible();
  await expect(button(page, /^Notes de traduction/)).toBeHidden();
  const other = button(page, /^Other languages/);
  await centre(other);
  await shot(page, 'trevor-6-review', first, other);
  await button(page, /^Background/).click();
  const picker = visible(page.getByRole('button', { name: /^Choose a Bible/ })).last();
  await expect(picker).toContainText(BIBLES.swh[1]);
  await shot(page, 'trevor-7-background', picker);
});

test('REV-072 A reviewer who chose no language sees the app language first, and the list follows the account', async ({ page }) => {
  const w = world();
  await open(page, w, 'COORD');
  await toTabs(page);
  await tab(page, 'me').click();
  await expect(button(page, /^Languages I know/)).toContainText('English');
  // REV's choice went to the account: a fresh device reads it back.
  const { sb } = await signIn(w, 'REV');
  await expect.poll(async () => ((await sb.rpc('get_user_state')).data as { languagesKnown?: string[] } | null)?.languagesKnown).toEqual(['fra']);
});

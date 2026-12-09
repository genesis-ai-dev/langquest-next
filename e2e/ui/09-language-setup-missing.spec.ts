// SETUP: a language the language list lacks, asked for from a search of the
// list (docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md,
// docs/ui-test-suite/09-language-setup.md SETUP-085). An admin's search finds
// nothing and asks to add it; it is in the list at once, pending, and is
// linked; another search finds it marked pending; staff merge it into the
// language the list has (as the ops dashboard and the script do, with the
// service role); the app links the language to that one.
import { randomInt } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import { localServer } from './fixture';
import { button, expect, expectToast, field, openAs, test, text, useWorld } from './support';
import { addBareLanguage, closeSheet, expectOnScreen, languagePage } from './setup-helpers';

const world = useWorld();

/** A picture of the screen with `ring` circled, kept with the test's results. */
async function shot(page: Page, name: string, ring?: Locator): Promise<void> {
  await page.waitForTimeout(800); // sleep: a sheet slides in, and the picture waits for it to stop
  const box = ring ? await ring.boundingBox() : null;
  if (box) {
    await page.evaluate((b) => {
      const d = document.createElement('div');
      d.id = 'test-ring';
      Object.assign(d.style, { position: 'fixed', left: `${b.x - 6}px`, top: `${b.y - 6}px`, width: `${b.width + 12}px`, height: `${b.height + 12}px`,
        border: '4px solid #e0261b', borderRadius: '14px', zIndex: '99999', pointerEvents: 'none' });
      document.body.appendChild(d);
    }, box);
  }
  await page.screenshot({ path: test.info().outputPath(`${name}.png`) });
  await page.evaluate(() => document.getElementById('test-ring')?.remove());
}

/** The service role's REST, as staff's tools use it. */
async function service<T>(path: string, body: unknown, prefer?: string): Promise<T> {
  const s = localServer();
  const res = await fetch(`${s.url}/rest/v1/${path}`, { method: 'POST', body: JSON.stringify(body),
    headers: { apikey: s.service, Authorization: `Bearer ${s.service}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) } });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/**
 * The language list has the language under another name (as Glottolog
 * would), and staff merge the pending one into it (npm run language-requests -- found).
 */
async function staffMerge(name: string, into: string, glottocode: string): Promise<void> {
  const [l] = await service<{ id: string }[]>('languoid', { name: into, level: 'language' }, 'return=representation');
  await service('languoid_source', { name: 'glottolog', languoid_id: l!.id, unique_identifier: glottocode }, 'return=representation');
  const rows = await service<{ id: string; name: string }[]>('rpc/languoid_request_list', { p_status: 'waiting' });
  const row = rows.find((r) => r.name === name);
  if (!row) throw new Error(`no pending request for ${name}: ${JSON.stringify(rows)}`);
  expect(await service('rpc/languoid_request_found', { p_request: row.id, p_languoid: l!.id, p_by: 'ui test' })).toBe('found');
}

test('SETUP-085 Ask to add a language the list lacks from its search; others find it pending; staff merge it', async ({ page }) => {
  const w = world();
  const name = 'Rasuwa Tamang';
  // Glottolog's name for it; the code changes each run, so the test runs again on the same database.
  const into = 'Western Tamang';
  const glottocode = `rasu${randomInt(1000, 9999)}`;
  await addBareLanguage(w, name, 'ras');
  await openAs(page, w, 'ADMIN');
  await languagePage(page, w, name);
  await text(page, 'Languages').click();
  await text(page, 'They translate into').click();
  await expectOnScreen(page, `Link ${name}`);
  const ask = text(page, `Not found? Ask to add "${name}"`);
  await expect(ask).toBeVisible();
  await shot(page, '1-search-ask', ask);

  // The form in place of the matches: the name is the one searched for.
  await ask.click();
  await expectOnScreen(page, 'Ask LangQuest to add it');
  await expect(field(page, 'Its name')).toHaveValue(name);
  await field(page, 'Other names').fill('Tamang (Rasuwa)\nWestern Tamang');
  await field(page, 'Where people speak it').fill('Rasuwa district, Nepal');
  await shot(page, '2-ask-form', button(page, 'Send to LangQuest'));
  await button(page, 'Send to LangQuest').click();

  // It is in the list at once, picked and marked pending; linking it works as with any language.
  await expectOnScreen(page, 'In the language list', 'Pending', /X-RASUWA-TAMANG/);
  await shot(page, '3-picked-pending', text(page, 'Pending'));
  await button(page, 'Link it').click();
  await expectToast(page, new RegExp(`${name} is linked to ${name}`));
  await text(page, 'Languages').click();
  await expectOnScreen(page, 'Pending', /Linked to Rasuwa Tamang/);
  await shot(page, '4-language-page-pending', text(page, 'Pending'));

  // Another search finds it under another of its names, marked pending.
  await text(page, 'They translate into').click();
  await page.getByPlaceholder('Its name or code').fill('Western Tamang');
  await expectOnScreen(page, 'Pending', /also called Western Tamang/);
  await shot(page, '5-others-find-it-pending', text(page, 'Pending'));
  await closeSheet(page);

  // Staff merge it into the language the list has; the app links the language to that one.
  await staffMerge(name, into, glottocode);
  await page.reload();
  await languagePage(page, w, name);
  await expectToast(page, `LangQuest found ${name} in the list as ${into}. It is linked to ${into} now.`);
  await text(page, 'Languages').click();
  await expectOnScreen(page, new RegExp(`Linked to ${into}.*${glottocode.toUpperCase()}`));
  await expect(text(page, 'Pending')).toHaveCount(0);
  await shot(page, '6-merged-relinked', text(page, new RegExp(`^Linked to ${into}`)));
});

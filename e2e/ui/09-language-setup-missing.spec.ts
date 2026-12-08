// SETUP: a language the language list lacks, sent to LangQuest from its page
// (docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md,
// docs/ui-test-suite/09-language-setup.md SETUP-085). An admin asks, sees the
// request wait and takes it back, asks again; staff add it (as the ops
// dashboard does, with the service role); the app links the language.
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

/** Staff's Add on the ops dashboard: the request added to the language list as sent. */
async function staffAdds(name: string): Promise<void> {
  const s = localServer();
  const headers = { apikey: s.service, Authorization: `Bearer ${s.service}`, 'Content-Type': 'application/json' };
  const list = await fetch(`${s.url}/rest/v1/rpc/languoid_request_list`, { method: 'POST', headers, body: JSON.stringify({ p_status: 'waiting' }) });
  const rows = (await list.json()) as { id: string; name: string }[];
  const row = rows.find((r) => r.name === name);
  if (!row) throw new Error(`no waiting request for ${name}: ${JSON.stringify(rows)}`);
  const res = await fetch(`${s.url}/rest/v1/rpc/languoid_request_add`, { method: 'POST', headers, body: JSON.stringify({ p_request: row.id, p_by: 'ui test' }) });
  expect(await res.json()).toBe('added');
}

test('SETUP-085 Ask LangQuest to add a language the list lacks, and the app links it', async ({ page }) => {
  const w = world();
  const name = 'Rasuwa Tamang';
  await addBareLanguage(w, name, 'ras');
  await openAs(page, w, 'ADMIN');
  await languagePage(page, w, name);
  await text(page, 'Languages').click();
  await text(page, 'They translate into').click();
  await expectOnScreen(page, `Link ${name}`);
  const ask = text(page, 'Not in the list? Ask LangQuest to add it');
  await expect(ask).toBeVisible();
  await shot(page, '1-link-sheet-ask', ask);

  await ask.click();
  await expectOnScreen(page, 'Ask LangQuest to add it', 'LangQuest adds it to the language list. Then the app links it.');
  await expect(field(page, 'Its name')).toHaveValue(name);
  await field(page, 'Other names').fill('Tamang (Rasuwa)\nWestern Tamang');
  await field(page, 'Where people speak it').fill('Rasuwa district, Nepal');
  await shot(page, '2-request-form', button(page, 'Send to LangQuest'));
  await button(page, 'Send to LangQuest').click();
  await expectToast(page, `${name} is sent to LangQuest.`);
  await expectOnScreen(page, 'Sent to LangQuest', 'Tamang (Rasuwa), Western Tamang', 'Rasuwa district, Nepal', 'Take back the request');
  await shot(page, '3-request-waiting', text(page, /^Sent on /));

  // Taken back, then sent again.
  await button(page, 'Take back the request').click();
  await expectToast(page, 'The request is taken back.');
  await text(page, 'Languages').click();
  await text(page, 'They translate into').click();
  await text(page, 'Not in the list? Ask LangQuest to add it').click();
  await field(page, 'Where people speak it').fill('Rasuwa district, Nepal');
  await button(page, 'Send to LangQuest').click();
  await expectToast(page, `${name} is sent to LangQuest.`);
  await closeSheet(page);
  await text(page, 'Languages').click();
  await expectOnScreen(page, 'Not linked yet: LangQuest is adding it to the list');
  await shot(page, '4-row-waiting', text(page, 'Not linked yet: LangQuest is adding it to the list'));
  await closeSheet(page);

  // Staff add it; the next read of the requests links the language.
  await staffAdds(name);
  await page.reload();
  await languagePage(page, w, name);
  await expectToast(page, `${name} is now in the language list, and it is linked.`);
  await text(page, 'Languages').click();
  await expectOnScreen(page, /Linked to Rasuwa Tamang · X-RASUWA-TAMANG/);
  await shot(page, '5-linked', text(page, /^Linked to /));
});

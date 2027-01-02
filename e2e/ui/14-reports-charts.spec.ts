// 14. Reports, the words in its charts (docs/ui-test-suite/14-reports.md,
// RPT-004 and RPT-013): in each app language every number, date and name in a
// chart is whole. The server's answer is filled in with figures as large as a
// busy organization's, because the fixture world's own are too short to be cut.
import type { Page } from '@playwright/test';
import { UI_LANGUAGES, type OrgReportsResponse } from '@langquest-next/core';
import { expect, openAs, tab, test, text, useWorld } from './support';
import { catalog, say } from './account-helpers';
import { quietReloads } from './sync-helpers';

const world = useWorld();
test.beforeEach(async ({ context }) => { await quietReloads(context); });

const DAY = 86_400_000;
const chip = (page: Page, name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }).locator('visible=true').first();

// Days since the last upload: some languages went quiet on the same day, and some long ago.
const QUIET: [name: string, days: number][] = [
  ['Alpha', 2], ['Bravo of the Upper River', 15], ['Charlie', 15], ['Delta Highlands', 16], ['Echo', 17], ['Foxtrot Coast', 23],
  ['Golf', 23], ['Hotel Valley North', 30], ['India', 36], ['Juliett of the Islands', 44], ['Kilo', 58], ['Lima of the Western Plains', 200]
];

/** The organization's answer with busy figures: about 12,000 recordings on the best day, every day and week of the charts in use. */
async function busyReports(page: Page): Promise<void> {
  await page.route(`**/api/orgs/${world().orgId}/reports*`, async (route) => {
    const response = await route.fetch({ headers: { ...route.request().headers(), 'if-none-match': '' } });
    const body = await response.json() as OrgReportsResponse;
    const now = Date.now();
    const iso = (ago: number) => new Date(now - ago * DAY).toISOString();
    const some = (i: number) => 900 + ((i * 7919) % 11_100);
    const from = body.rows.find((r) => r.languageId === world().languages.A.languageId) ?? body.rows[0]!;
    body.rows = QUIET.map(([name, days], n) => {
      const { report: r } = structuredClone(from);
      const languageId = n === 0 ? from.languageId : `${from.languageId.slice(0, -2)}${10 + n}`;
      Object.assign(r, { languageId, name });
      Object.assign(r.progress, { total: 5984, recorded: 5284, done: 4584 });
      r.progressDaily = r.progressDaily.map((d, i, all) => ({ ...d, recorded: Math.round((5284 * (i + 1)) / all.length), done: Math.round((4584 * i) / all.length) }));
      r.activity = r.activity.map((w, i) => ({ ...w, cards: some(i), versions: 40 + i, reviews: 30 + i, requests: 20 + i }));
      r.uploads.daily = r.uploads.daily.map((d, i) => ({ ...d, cards: some(i), chapters: 3 }));
      Object.assign(r.uploads, { cards: 250_000, lastAt: iso(days) });
      r.target = { scope: 'nt', startDate: iso(300).slice(0, 10), targetDate: iso(-300).slice(0, 10) } as typeof r.target;
      r.ledger = Array.from({ length: 12 }, (_, i) => ({ month: iso(30 * (11 - i)).slice(0, 7), chapters: 1000 + 100 * i, books: [] }))
        .filter((m, i, all) => all.findIndex((x) => x.month === m.month) === i);
      return { languageId, report: r };
    });
    await route.fulfill({ response, json: body });
  });
}

/** What is wrong with the words of the charts on screen: words past the drawing's edge, on other words, or with a line through them. */
const chartFaults = (page: Page) => page.evaluate(async () => {
  // The tap or the new width is drawn first: a chart measures its words, then draws.
  for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
  const out: string[] = [];
  let words = 0;
  for (const chart of document.querySelectorAll('[role=img][aria-label]')) {
    const r = chart.getBoundingClientRect(), svg = chart.querySelector('svg')?.getBoundingClientRect();
    if (r.width >= 240 && r.height > 0 && Math.abs((svg?.width ?? 0) - r.width) > 1) out.push('a chart is not drawn at its width');
  }
  for (const svg of document.querySelectorAll('[role=img] svg')) {
    const box = svg.getBoundingClientRect();
    if (box.height === 0) continue;
    const texts = [...svg.querySelectorAll('text')].map((el) => ({ said: `"${el.textContent}"`, r: el.getBoundingClientRect() }));
    words += texts.length;
    const lines = [...svg.querySelectorAll('line')].map((el) => el.getBoundingClientRect()).filter((r) => r.width > r.height);
    for (const [i, a] of texts.entries()) {
      const past = Math.max(box.left - a.r.left, a.r.right - box.right, a.r.bottom - box.bottom);
      if (past > 0.5) out.push(`${a.said} is cut off by ${Math.round(past)} px`);
      for (const b of texts.slice(i + 1)) {
        // Closer than a space's width, two labels read as one.
        if (Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left) > -4 && Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top) > 6) out.push(`${a.said} and ${b.said} run together`);
      }
      if (lines.some((l) => l.top > a.r.top && l.top < a.r.bottom && Math.min(l.right, a.r.right) - Math.max(l.left, a.r.left) > 0.5)) out.push(`a line goes through ${a.said}`);
    }
  }
  return words ? out : ['no words in a chart'];
});

// 1 January 2027 is a Friday: the year's first recordings are in a week that starts in the year before, which the chart left out (LAN-772).
test('RPT-004 Year to date shows the recordings of 1 January in its chart @wide', async ({ page }) => {
  const jan1 = Date.parse('2027-01-01T12:00:00Z');
  const day = (ago: number) => new Date(jan1 - ago * DAY).toISOString().slice(0, 10);
  await page.route(`**/api/orgs/${world().orgId}/reports*`, async (route) => {
    const response = await route.fetch({ headers: { ...route.request().headers(), 'if-none-match': '' } });
    const body = await response.json() as OrgReportsResponse;
    body.rows = body.rows.slice(0, 1);
    const r = body.rows[0]!.report;
    // 5 recordings on 31 December and 3 on 1 January, in the week of Monday 28 December.
    r.activity = Array.from({ length: 53 }, (_, i) => ({ weekStart: day(4 + 7 * (52 - i)), cards: i === 52 ? 8 : 0, versions: 0, reviews: 0, requests: 0 }));
    r.uploads.daily = Array.from({ length: 35 }, (_, i) => ({ day: day(34 - i), cards: i === 34 ? 3 : i === 33 ? 5 : 0, chapters: 0 }));
    Object.assign(r.uploads, { cards: 8, lastAt: new Date(jan1).toISOString() });
    await route.fulfill({ response, json: body });
  });
  await openAs(page, world(), 'COORD');
  await page.clock.setFixedTime(jan1);
  await tab(page, 'reports').click();
  await chip(page, 'Field report').click({ timeout: 60_000 });
  await chip(page, 'Year to date').click();
  await expect(text(page, '2027 so far')).toBeVisible();
  const chart = page.getByRole('img', { name: 'Recordings per week: 3', exact: true });
  await expect(chart).toBeVisible();
  // One bar stands, as high as the axis: the week of 28 December, the newest.
  await expect.poll(() => chart.locator('svg rect').evaluateAll((bars) => bars.map((b) => Math.round(b.getBoundingClientRect().height)).filter((h) => h > 0).length)).toBe(1);
  await expect(chart.locator('svg text', { hasText: 'Dec 28' })).toBeVisible();
  await expect(text(page, 'No recordings this year.')).toHaveCount(0);
});

// The room for the axis numbers was fixed, dates came every 64 px however long, and a right-to-left page turned the labels' anchors round (LAN-672).
for (const { code } of UI_LANGUAGES) {
  test(`RPT-013 In ${code} the words of each chart are whole @wide`, async ({ page }) => {
    const words = catalog(code);
    await busyReports(page);
    await page.addInitScript((c) => localStorage.setItem('ui-language:v1', c), code);
    await openAs(page, world(), 'COORD');
    await tab(page, 'reports').click();
    const look = async (where: string) => {
      // 768 px is the narrowest window that has Reports.
      for (const width of [768, 1280]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.configure({ soft: true }).poll(() => chartFaults(page), { message: `${code}, ${width} px: ${where}`, timeout: 5_000 }).toEqual([]);
      }
    };
    const sections = ['activity', 'languages', 'field', 'ledger', 'pace'] as const;
    for (const s of sections) {
      await chip(page, say(words, `reports.sections.${s}`)).click({ timeout: 60_000 });
      await look(s);
      if (s === 'field') for (const period of ['monthly', 'yearToDate']) { await chip(page, say(words, `reports.field.${period}`)).click(); await look(`${s}, ${period}`); }
    }
    await chip(page, say(words, 'reports.sections.languages')).click();
    await text(page, 'Alpha').click();
    await expect(text(page, say(words, 'reports.language.books'))).toBeVisible();
    await look('Alpha\'s page');
  });
}

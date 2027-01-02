// Shared helpers for the UI test suite on the web (docs/ui-test-suite,
// decisions.md 95). Each spec file builds its own fixture world once
// (`useWorld`), opens the app signed in as a fixture account (`openAs`), and
// reads the screen through the same words a person sees, plus the few
// testIDs the kit carries (header-back, header-close, header-help,
// primary-action, record-button, publish-button, toast, undo, redo, tab-*).
// No toast offers Undo (decision 134): the way back is where the thing is.
import { expect, test as base, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildWorld, browserStateFor, type UiWorld } from './fixture';
import { installMic } from './mic';

export { expect };
export type { UiWorld };
export type AccountKey = keyof UiWorld['accounts'];
export type PassageKey = keyof UiWorld['passages'];

/**
 * Spec files call `const w = useWorld()` at the top; `w()` is the world inside tests.
 * One world per spec file per project per run: when a test fails Playwright
 * starts a new worker, and a fresh world there would strand the file's later
 * tests (they build on what earlier ones did). The world is kept beside the
 * results under the run's id (ui.config.ts sets UI_RUN_ID once, in the runner
 * process). The phone and wide projects can run one file at the same time, so
 * each builds its own.
 */
export function useWorld(opts: Parameters<typeof buildWorld>[0] = {}): () => UiWorld {
  let world: UiWorld | null = null;
  base.beforeAll(async ({}, testInfo) => {
    base.setTimeout(300_000);
    const run = process.env['UI_RUN_ID'];
    const key = createHash('sha1').update(`${testInfo.project.name}:${testInfo.file}:${JSON.stringify(opts)}`).digest('hex').slice(0, 12);
    const file = run ? path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'results', 'worlds', `${run}-${key}.json`) : null;
    if (file && existsSync(file)) {
      world = JSON.parse(readFileSync(file, 'utf8')) as UiWorld;
      return;
    }
    world = await buildWorld(opts);
    if (file) {
      mkdirSync(path.dirname(file), { recursive: true });
      // Written whole, then named: under --repeat-each another worker of the same file reads it meanwhile, and read
      // half a file (SyntaxError at JSON.parse).
      writeFileSync(`${file}.${process.pid}`, JSON.stringify(world));
      renameSync(`${file}.${process.pid}`, file);
    }
  });
  return () => {
    if (!world) throw new Error('The fixture world is not built yet (useWorld must be called at the top of the file).');
    return world;
  };
}

/**
 * The shared dev server hot-reloads every open page when anyone edits the app,
 * which would reload a test mid-step (and trip the one-tab rule). Metro's
 * hot-reload socket is refused for every context the suite opens.
 */
export async function noHotReload(context: BrowserContext): Promise<void> {
  await context.routeWebSocket(/\/hot|\/message\?/, () => { /* no hot reloads from others' edits */ });
  recordProblems(context);
}

/**
 * What each page has said went wrong (console errors, uncaught errors, failed
 * requests), kept from the page's creation, so a timeout waiting for the app
 * (`waitForApp`) can say why it never opened its store.
 */
const problems = new WeakMap<Page, string[]>();
const watchedContexts = new WeakSet<BrowserContext>();
function watchPage(page: Page): void {
  if (problems.has(page)) return;
  const lines: string[] = [];
  problems.set(page, lines);
  const note = (line: string) => { if (lines.length < 40) lines.push(line.slice(0, 500)); };
  page.on('console', (m) => { if (m.type() === 'error') note(`console.error: ${m.text()}`); });
  page.on('pageerror', (e) => note(`pageerror: ${e.message}`));
  page.on('requestfailed', (r) => {
    const why = r.failure()?.errorText ?? '';
    note(`requestfailed: ${r.method()} ${r.url()} ${why}`);
    if (why === NETWORK_CHANGED && r.url().includes('/_expo/static/js/')) droppedCode.set(page, dropped(page) + 1);
  });
}

/**
 * Chrome gives up every request in flight when the machine's network changes, as a CI runner's does when Docker adds
 * a container's interface.
 */
const NETWORK_CHANGED = 'net::ERR_NETWORK_CHANGED';
/** How many files of the app's own code each page has lost that way. */
const droppedCode = new WeakMap<Page, number>();
const dropped = (page: Page): number => droppedCode.get(page) ?? 0;

function recordProblems(context: BrowserContext): void {
  for (const page of context.pages()) watchPage(page);
  if (watchedContexts.has(context)) return;
  watchedContexts.add(context);
  context.on('page', watchPage);
}

export const test = base.extend({
  context: async ({ context }, use) => {
    await noHotReload(context);
    await use(context);
  }
});

/** The app's read-only device log probe, present once the store is open (dev web builds). */
export async function waitForApp(page: Page): Promise<void> {
  watchPage(page);
  try {
    await page.waitForFunction(() => !!(globalThis as { __langquestLog?: unknown }).__langquestLog, undefined, { timeout: 120_000 });
  } catch (error) {
    const seen = problems.get(page) ?? [];
    const shown = (await page.locator('body').innerText({ timeout: 2_000 }).catch(() => '(page not readable)')).replace(/\s+/g, ' ').slice(0, 300);
    throw new Error(`The app never opened its store within 120 s at ${page.url()}.\n`
      + `Page shows: ${shown}\n`
      + `Console and page errors since the page opened (${seen.length}):\n${seen.join('\n') || '(none)'}\n${String(error)}`);
  }
}

/**
 * Load the app at `path`, again when the runner's network changed under the
 * load (NETWORK_CHANGED): the page itself did not come (SETUP-072 on the
 * nightly of 2026-12-03), or it came without a file of the app's code, and
 * would stay blank until the test timed out (runs 48443660674, 48507797755
 * and 48631458070, 2026-12-10). Any other failure is the app's or the
 * server's: it throws at once, or fails the test as it always did.
 */
async function loadApp(page: Page, path: string): Promise<void> {
  watchPage(page);
  for (let tries = 1; ; tries++) {
    const before = dropped(page);
    try {
      await page.goto(path);
      if (tries === 3 || dropped(page) === before) return;
    } catch (error) {
      if (tries === 3 || !String(error).includes(NETWORK_CHANGED)) throw error;
    }
    console.warn(`The runner's network changed while ${path} loaded (try ${tries} of 3); loading it again.`);
  }
}

/**
 * Open the app signed in as `who`, in a language (default Alpha), at `path`.
 * The session goes in before the first load, the way the app keeps it.
 */
export async function openAs(page: Page, world: UiWorld, who: AccountKey, opts: { language?: 'A' | 'B' | 'C'; path?: string } = {}): Promise<void> {
  await noHotReload(page.context());
  // Every capture its own bytes: Chrome replays the voice file from the start for each microphone (mic.ts).
  await page.addInitScript(installMic);
  await page.addInitScript((entries) => {
    for (const [k, v] of Object.entries(entries)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v);
  }, browserStateFor(world, who, opts.language ?? 'A'));
  await loadApp(page, opts.path ?? '/');
  await waitForApp(page);
}

/** A second person on their own device: a fresh browser context signed in as `who`. */
export async function deviceFor(browser: Browser, world: UiWorld, who: AccountKey, opts: { language?: 'A' | 'B' | 'C'; path?: string } = {}): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ viewport: { width: 430, height: 932 }, permissions: ['microphone'] });
  const page = await context.newPage();
  await openAs(page, world, who, opts);
  return { context, page };
}

/** Open the app signed out, on Sign In. */
export async function openSignedOut(page: Page): Promise<void> {
  await noHotReload(page.context());
  await loadApp(page, '/');
  await expect(page.getByText('Create Account', { exact: true }).first()).toBeVisible({ timeout: 120_000 });
}

const visible = (l: Locator) => l.locator('visible=true');

/** A button by its spoken name (exact string, or a pattern). */
export function button(page: Page, name: string | RegExp): Locator {
  return visible(page.getByRole('button', { name, exact: typeof name === 'string' })).last();
}

/** Text on screen, exact by default. */
export function text(page: Page, value: string | RegExp, exact = true): Locator {
  return visible(page.getByText(value, { exact: typeof value === 'string' ? exact : undefined })).first();
}

/** A field by its label or placeholder. */
export function field(page: Page, label: string | RegExp): Locator {
  return visible(page.getByLabel(label, { exact: typeof label === 'string' })).first()
    .or(visible(page.getByPlaceholder(label, { exact: typeof label === 'string' })).first()).first();
}

/**
 * A passage's row in a book's list, which shows 25 rows at a time (UI audit,
 * finding 122): taps "Show N more" until the row shows.
 */
export async function bookRow(page: Page, name: RegExp): Promise<Locator> {
  const row = visible(page.getByRole('button', { name })).first();
  const more = visible(page.getByRole('button', { name: /^Show \d+ more · / })).last();
  for (let i = 0; i < 20; i++) {
    await row.or(more).first().waitFor();
    if (await row.isVisible()) return row;
    await more.click();
  }
  return row;
}

export const byId = (page: Page, id: string): Locator => visible(page.getByTestId(id)).last();
export const tab = (page: Page, id: 'work' | 'map' | 'reports' | 'manage' | 'inbox' | 'me'): Locator => byId(page, `tab-${id}`);
export const primary = (page: Page): Locator => byId(page, 'primary-action');
export const back = (page: Page): Locator => byId(page, 'header-back').or(byId(page, 'header-close')).first();

/** The tabs showing, by id, in order. */
export async function tabsShown(page: Page): Promise<string[]> {
  const ids = await page.locator('[data-testid^="tab-"]').evaluateAll((els) => els
    .filter((e) => (e as HTMLElement).offsetParent !== null)
    .map((e) => e.getAttribute('data-testid')!.slice(4)));
  return [...new Set(ids)];
}

/** Expect a toast with this message; returns its locator. */
export async function expectToast(page: Page, message: string | RegExp): Promise<Locator> {
  const t = byId(page, 'toast');
  await expect(t).toBeVisible();
  await expect(t).toContainText(message);
  return t;
}

/** Whole visible text of the page, whitespace collapsed. */
export async function screenText(page: Page): Promise<string> {
  return (await page.locator('body').innerText()).replace(/\s+/g, ' ');
}

/** Ask the app to sync now, as pulling down or Sync now does, through the same screen a person uses. */
export async function syncNow(page: Page): Promise<void> {
  await page.evaluate(() => (globalThis as { __langquestSyncNow?: () => Promise<void> }).__langquestSyncNow?.());
}

/** What the app says it is doing: the test probe in App.tsx (test builds only). */
export interface TestState {
  syncing: boolean; pending: number; rejected: number; lastSyncAt: number | null; lastPullMore: boolean; orgId: string | null; languageId: string | null;
  /** The open language's first download still brings passages' rows (decisions.md 147). */
  filling: boolean;
  /** The organization, and the open language, read up to date from the server since this page loaded, and drawn (useTestProbes.ts). */
  orgPulled: boolean; languagePulled: boolean;
  /**
   * Writes of the organization and the open language that the screen already shows and the
   * device's log does not hold yet: `pending` and the log's rows count them only once they land.
   */
  saving: number;
}

export async function testState(page: Page): Promise<TestState> {
  return page.evaluate(async () => {
    const probe = (globalThis as { __langquestTestState?: () => Promise<unknown> }).__langquestTestState;
    if (!probe) throw new Error('__langquestTestState is not installed: not signed in yet, or not a test build.');
    return await probe();
  }) as Promise<TestState>;
}

/** Wait until no sync is running and nothing is waiting to upload (organization and open language). */
export async function expectSyncIdle(page: Page, timeoutMs = 30_000): Promise<void> {
  await expect.poll(async () => {
    const t = await testState(page).catch(() => null);
    return t !== null && !t.syncing && t.pending === 0 && !t.saving;
  }, { timeout: timeoutMs, message: 'waiting for sync to go idle' }).toBe(true);
}

/**
 * A fresh device draws a record before its language has arrived (no versions,
 * "Record" as the main button, a note whose removal is a later page), and a
 * reloaded one draws what it kept before the pull brings what others wrote
 * since: a team row "after the peer check" on a passage that is done (PASS-008),
 * no History on a published one (PASS-062). It redraws as the pull lands, so
 * wait until both the organization and the language have been read up to date
 * since the page loaded, and that render is the one on screen, with nothing more
 * to pull or send. `lastSyncAt` alone was not that: the organization's sync sets
 * it too, and between the two syncs nothing is running, so a busy machine passed
 * this before the language had pulled (nightly 2026-10-28, 17 05-passage-* tests).
 * Offline, the record is what the device has.
 */
export async function languageArrived(page: Page, timeoutMs = 30_000): Promise<void> {
  await expect.poll(async () => {
    if (!(await page.evaluate(() => navigator.onLine))) return true;
    const s = await testState(page).catch(() => null);
    return !!s && upToDate(s);
  }, { timeout: timeoutMs, message: 'waiting for the language to arrive' }).toBe(true);
}

const upToDate = (s: TestState): boolean => s.orgPulled && s.languagePulled && !s.syncing && s.pending === 0 && !s.saving && !s.lastPullMore;

/**
 * Writes the screen already shows that are not in the device's log yet. A tap redraws at once
 * and its write lands later, after any write before it: a "nothing pending" read of the log
 * alone passed before the write was there, and the test closed the page and lost it (LAN-434:
 * SETUP-044's last lock change never reached the server, and SETUP-075 and SETUP-070 after it
 * found the lock still on). Zero before a probe is installed (not signed in yet).
 */
export async function savingNow(page: Page): Promise<number> {
  return (await testState(page).catch(() => null))?.saving ?? 0;
}

/**
 * Before a test takes the connection away: the language has arrived and its first download has brought every
 * passage's rows (decisions.md 147). My Work shows before that download ends, and offline a passage it has not
 * reached opens as "Not on this device yet", with the passage's title and no record (STUDY-009, nightly runs of
 * 2026-12-14 and 15, LAN-446).
 */
export async function languageOnDevice(page: Page, timeoutMs = 60_000): Promise<void> {
  await expect.poll(async () => {
    const s = await testState(page).catch(() => null);
    return !!s && upToDate(s) && !s.filling;
  }, { timeout: timeoutMs, message: 'waiting for the language\'s first download' }).toBe(true);
}

/** Device log rows for a stream: status and type, oldest first. */
export async function deviceEvents(page: Page, orgId: string, streamId: string): Promise<{ status: string; type: string; rejectReason: string | null }[]> {
  return page.evaluate(async ([org, stream]) => {
    const log = (globalThis as { __langquestLog?: { select(sql: string, p?: unknown[]): Promise<unknown[]> } }).__langquestLog!;
    const rows = await log.select('select status, reject_reason, json from events where org_id = ? and stream_id = ? order by hlc', [org, stream]) as
      { status: string; reject_reason: string | null; json: string }[];
    return rows.map((r) => ({ status: r.status, type: (JSON.parse(r.json) as { type: string }).type, rejectReason: r.reject_reason }));
  }, [orgId, streamId] as const);
}

/** G10.2: nothing refused on this device, unless the test expects it. */
export async function expectNothingRefused(page: Page, world: UiWorld, language: 'A' | 'B' | 'C' = 'A'): Promise<void> {
  const rows = await deviceEvents(page, world.languages[language].orgId, world.languages[language].languageId);
  expect(rows.filter((r) => r.status === 'rejected'), 'refused by the server').toEqual([]);
}

/** Wait until this device has nothing waiting to send (G10.3): nothing still being written, then no pending row. */
export async function expectSent(page: Page, world: UiWorld, language: 'A' | 'B' | 'C' = 'A', timeoutMs = 30_000): Promise<void> {
  await expect.poll(async () => (await savingNow(page)) || (await deviceEvents(page, world.languages[language].orgId, world.languages[language].languageId)).filter((r) => r.status === 'pending').length,
    { timeout: timeoutMs, message: 'waiting to upload' }).toBe(0);
}

/** Open a passage by its fixture key through the Map's search, as a person would. */
export async function openPassage(page: Page, world: UiWorld, key: keyof UiWorld['passages']): Promise<void> {
  const label = world.passages[key].label;
  await tab(page, 'map').click();
  // Admins land on All languages; workers on their language's map. Wait for one of the two
  // before choosing: a device that has just signed in may show neither yet.
  const lang = text(page, 'Alpha');
  // The field by its test id too, so the passage opens in any interface language (A11Y-019).
  const search = visible(page.getByRole('searchbox')).or(visible(page.getByPlaceholder(/Search|Find/))).or(visible(page.getByTestId('map-search'))).first();
  await expect(search.or(lang).first()).toBeVisible({ timeout: 60_000 });
  // Under load a tap on the language's card can open nothing on a device that has just signed in
  // (REC-004's second device stayed on All languages for 20 s, guardrails run of 2026-11-12, the
  // runner's CPU at 0% idle), as a tap on a row can below: the tap is made again until the map is open.
  await expect(async () => {
    if (!(await search.isVisible())) await lang.click({ timeout: 5_000 });
    await expect(search).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
  await search.fill(label.replace(/^Luke /, 'Luke '));
  // The passage is open when its title is the screen's heading; the row's own words are no sign of it.
  // Under load the list can move between finding the row and the tap landing (the search filters a
  // beat behind the field), so a tap that opened nothing is made again on the row where it is now.
  const heading = visible(page.getByRole('heading', { name: label })).first();
  await expect(async () => {
    if (!(await heading.isVisible())) await visible(page.getByText(label, { exact: false })).first().click({ timeout: 5_000 });
    await expect(heading).toBeVisible({ timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

/**
 * Press the visible Back (or ✕) and wait until that very button is gone, so the
 * next look sees the screen behind it. Returns false when there was none.
 */
export async function leaveScreen(page: Page): Promise<boolean> {
  const b = back(page);
  const handle = await b.elementHandle({ timeout: 2_000 }).catch(() => null);
  if (!handle) return false;
  await b.click();
  await handle.waitForElementState('hidden', { timeout: 5_000 }).catch(() => { /* the screen may reuse the button */ });
  return true;
}

/** Wait until the page's words differ from `before` (a screen moved on); false when they never did. */
export async function screenChanged(page: Page, before: string, timeoutMs = 5_000): Promise<boolean> {
  return expect.poll(async () => (await screenText(page)) !== before, { timeout: timeoutMs }).toBe(true).then(() => true, () => false);
}

/**
 * The round down arrow at the foot of a page longer than the screen keeps off `target` (LAN-730): makes the window a
 * small phone's, as high as puts the page's foot level with the target, and taps the target's middle. The arrow lay there
 * and took the tap, which scrolled the page. Returns where the target was.
 */
export async function tapLevelWithArrow(page: Page, target: Locator): Promise<{ y: number }> {
  const arrow = visible(page.getByTestId('more-below')).last();
  const small = { width: 360, height: 640 };
  await page.setViewportSize(small);
  await expect(arrow).toBeVisible();
  const middle = async (of: Locator) => { const b = (await of.boundingBox())!; return b.y + b.height / 2; };
  await page.setViewportSize({ ...small, height: Math.round(small.height + await middle(target) - await middle(arrow)) });
  await expect.poll(async () => Math.abs(await middle(target) - await middle(arrow))).toBeLessThan(2);
  await expectStill(arrow);
  const at = (await target.boundingBox())!;
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  return at;
}

/** Wait until the element has stopped moving (same box on two looks in a row), e.g. a list settling after a row arrives. */
export async function expectStill(target: Locator): Promise<void> {
  let last = '';
  await expect.poll(async () => {
    const now = JSON.stringify(await target.boundingBox());
    const same = now === last;
    last = now;
    return same;
  }, { intervals: [100, 100, 200], timeout: 10_000, message: 'waiting for the element to settle' }).toBe(true);
}

// ---- entering by address -------------------------------------------------------------------

/**
 * The web app's addresses name sections only (apps/mobile/src/web/webPaths.ts, decision 58): a deeper
 * screen has no address, because its place depends on what was opened before it. `pathTo` is the
 * address of a section; `openAs(page, world, who, { path: pathTo('map') })` lands there.
 * A role that may not open a section lands on its own home, as a person typing the address would.
 */
const SECTION_PATH = {
  work: '/work', map: '/map', language: '/map/language', reports: '/reports',
  org: '/manage', 'org-language': '/manage/language', inbox: '/inbox', me: '/settings'
} as const;
export type Section = keyof typeof SECTION_PATH;
export const pathTo = (section: Section): string => SECTION_PATH[section];

/**
 * Open a passage's record without walking through the Map's search: the test build's
 * `__langquestOpenPassage` opens it the way a pushed notification does (the role's home under it).
 * Needs the app signed in and on a tab (the hook is installed once the workspace is up).
 * Returns false when this build has no hook (the caller falls back to the search).
 */
export async function enterPassage(page: Page, world: UiWorld, unitId: string, language: 'A' | 'B' | 'C' = 'A'): Promise<boolean> {
  const languageId = world.languages[language].languageId;
  const has = await page.waitForFunction(() => typeof (globalThis as { __langquestOpenPassage?: unknown }).__langquestOpenPassage === 'function', undefined, { timeout: 10_000 }).then(() => true, () => false);
  if (!has) return false;
  // The workspace is up and has pulled (so its folds are in): before that the app is still choosing its home, and would put it back.
  await expect.poll(async () => {
    const t = await testState(page).catch(() => null);
    if (!t?.orgId || !t.languageId) return false;
    return (await page.evaluate(() => navigator.onLine)) ? upToDate(t) : t.lastSyncAt !== null && !t.syncing;
  }, { timeout: 30_000, message: 'waiting for the workspace' }).toBe(true);
  await page.evaluate(([lang, unit]) => (globalThis as unknown as { __langquestOpenPassage: (l: string, u: string) => void }).__langquestOpenPassage(lang!, unit!), [languageId, unitId] as const);
  return true;
}

// The phones of the agents that use the app (README.md): one program that owns the browser, a fixture world, and one
// phone for each person. An agent reaches its own phone through phone.mjs with its own key; the program that runs the
// agents holds the control key (phones.mjs). It answers on this machine only, and nothing it opens can reach the
// internet: the app here speaks to the local stack alone.
//
//   npx tsx e2e/agents/phone-server.ts <settings.json>     (phones.mjs startPhones starts it, or a person by hand)
import { chromium, type Browser, type BrowserContext, type CDPSession, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import { appendFileSync, chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { asPhone } from '../asPhone';
import { writeVoice } from '../fixtures/voice';
import { cutOff } from '../ui/17-a11y-helpers';
import { issueInvite, newAccount } from '../ui/auth-helpers';
import { browserStateFor, buildWorld, signIn, type AccountKey, type LanguageKey, type UiWorld, type WorldNames } from '../ui/fixture';
import { installMic } from '../ui/mic';
import type { TestState } from '../ui/support';
import { appWords, catalog, closedWords, screenChecks, type Check, type Words } from './phone-checks';
import { installEyes, type Eyes, type Look, type Spot } from './phone-eyes';
import { filesFor } from './phone-files';
import { errorsShown, lineFor, listOf, notWritten, parseCommand, partsRead, screenName, type Command, type Line, type Reads } from './phone-words';

const HERE = path.dirname(fileURLToPath(import.meta.url));

export interface Person {
  id: string;
  start: 'new' | 'no-team' | { account: AccountKey; language?: LanguageKey };
  locale?: string;
  size?: 'phone' | 'small' | 'wide';
  reads?: Reads;
}
export interface Settings { out: string; port?: number; names?: WorldNames; people: Person[] }

/** A common phone, a small cheap one, and a computer. The picture has `dots` for each pt. */
const SIZES = {
  phone: { width: 412, height: 892, dots: 1.5, touch: true },
  small: { width: 360, height: 640, dots: 1.75, touch: true },
  wide: { width: 1280, height: 860, dots: 1, touch: false }
} as const;

declare const __eyes: Eyes;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Message { from: string; words: string; link: string }

class Phone {
  readonly key = randomBytes(18).toString('hex');
  readonly reads: Reads;
  private readonly size: (typeof SIZES)[keyof typeof SIZES];
  private readonly words: Words;
  private context: BrowserContext | null = null;
  /** The pages open, the one that shows last. None: the app is closed, and the phone shows its first screen. */
  private pages: Page[] = [];
  private home: Page | null = null;
  private offline = false;
  private seen: Look = { items: [], width: 1, height: 1 };
  private lines: Line[] = [];
  private shot: Buffer = Buffer.alloc(0);
  private steps = 0;
  private ended = false;
  private news: string[] = [];
  private problems: string[] = [];
  private said: string[] = [];
  private message: Message | null = null;
  private readonly flying = new Map<unknown, number>();
  private readonly checks = new Map<string, Check & { screen: string; picture: string; n: number; steps: number }>();
  private last: Promise<unknown> = Promise.resolve();

  constructor(readonly person: Person, private readonly dir: string, private readonly browser: Browser, private readonly base: string,
    /** What the app finds in its storage when it first opens: who is signed in. */
    private readonly start: () => Promise<Record<string, string>>, private readonly closed: string[], private readonly password?: string) {
    this.reads = person.reads ?? 'all';
    this.size = SIZES[person.size ?? 'phone'];
    const code = person.locale ?? 'en';
    this.words = appWords(catalog('en'), code, catalog(code));
    mkdirSync(dir, { recursive: true });
    chmodSync(dir, 0o755);
  }

  /** One thing at a time, in the order asked. */
  queue<T>(run: () => Promise<T>): Promise<T> {
    const mine = this.last.then(run, run);
    this.last = mine.catch(() => undefined);
    return mine;
  }

  // ---- the phone and the app on it ----

  private get page(): Page { return this.pages.at(-1) ?? this.home!; }

  private async ready(): Promise<BrowserContext> {
    if (this.context) return this.context;
    const state = await this.start();
    const { width, height, dots, touch } = this.size;
    const context = await this.browser.newContext({
      baseURL: this.base, viewport: { width, height }, deviceScaleFactor: dots, hasTouch: touch, isMobile: touch, locale: this.person.locale ?? 'en', permissions: ['microphone', 'local-network-access'],
      storageState: { cookies: [], origins: [{ origin: this.base, localStorage: Object.entries(state).map(([name, value]) => ({ name, value })) }] }
    });
    this.context = context;
    // tsx keeps functions' names with a __name helper, which the page lacks.
    await context.addInitScript({ content: 'globalThis.__name ??= (f) => f;' });
    await context.addInitScript(installEyes, this.closed);
    await context.addInitScript(installMic);
    if (touch) await asPhone(context);
    // The clipboard of one browser is one for all its phones, so each keeps its own.
    await context.exposeBinding('__copied', (_s, text: string) => { this.said.push(text); });
    await context.addInitScript(() => {
      const copied = (globalThis as unknown as { __copied: (t: string) => Promise<void> }).__copied;
      if (navigator.clipboard) navigator.clipboard.writeText = (t: string) => copied(String(t));
    });
    context.on('page', (p) => void this.newPage(p));
    this.home = await this.ownPage(context);
    const icon = readFileSync(path.join(HERE, '../../apps/mobile/assets/icon.png')).toString('base64');
    await this.home.setContent(`<meta name="viewport" content="width=device-width"><body style="margin:0;height:100vh;background:#33475b;display:grid;place-items:center"><div role="button" style="text-align:center;font:16px sans-serif;color:#fff"><img src="data:image/png;base64,${icon}" style="width:72px;border-radius:18px"><div>LangQuest</div></div>`);
    return context;
  }

  private opening = false;
  private async ownPage(context: BrowserContext): Promise<Page> {
    this.opening = true;
    try { return await context.newPage(); } finally { this.opening = false; }
  }

  /** Any page that opens: ours, or one a link opened in a tab of its own. */
  private async newPage(p: Page): Promise<void> {
    const note = (line: string) => { if (this.problems.length < 30) this.problems.push(line.replace(/\?\S*/g, '').slice(0, 300)); };
    const ours = (url: string) => /^https?:\/\/(localhost|127\.0\.0\.1)[:/]/.test(url);
    p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED/.test(m.text())) note(`console: ${m.text()}`); });
    p.on('pageerror', (e) => note(`the page failed: ${e.message}`));
    p.on('request', (r) => { if (ours(r.url()) && r.resourceType() !== 'websocket' && r.resourceType() !== 'media') this.flying.set(r, Date.now()); });
    p.on('requestfinished', (r) => { this.flying.delete(r); });
    p.on('response', (r) => { if (r.status() >= 400 && ours(r.url())) note(`${r.status()} from ${r.request().method()} ${new URL(r.url()).pathname}`); });
    p.on('requestfailed', (r) => {
      this.flying.delete(r);
      const why = r.failure()?.errorText ?? '';
      if (!ours(r.url())) { this.tell('Something here is on the internet, and this phone opens only the app: not possible here.'); return; }
      if (!this.offline && why !== 'net::ERR_ABORTED') note(`no answer to ${r.method()} ${new URL(r.url()).pathname} (${why})`);
    });
    p.on('dialog', (d) => { this.tell(`The phone asked "${d.message()}", and you said yes.`); void d.accept().catch(() => undefined); });
    p.on('download', (d) => { this.tell(`The phone saved a file: "${d.suggestedFilename()}".`); void d.delete().catch(() => undefined); });
    p.on('filechooser', (c) => void this.giveFile(c.isMultiple(), c));
    p.on('crash', () => { note('the page crashed'); this.pages = this.pages.filter((x) => x !== p); });
    p.on('close', () => { this.pages = this.pages.filter((x) => x !== p); });
    if (this.opening) return;
    await p.waitForLoadState('domcontentloaded', { timeout: 10_000 }).catch(() => undefined);
    if (p.url().startsWith(this.base)) this.pages.push(p);
    else { this.tell('That opens a page outside the app: not possible here.'); await p.close().catch(() => undefined); }
  }

  private tell(words: string): void { if (!this.news.includes(words)) this.news.push(words); }

  private async giveFile(several: boolean, c: { element(): { getAttribute(n: string): Promise<string | null> }; setFiles(f: ReturnType<typeof filesFor> & object): Promise<void> }): Promise<void> {
    const accept = await c.element().getAttribute('accept').catch(() => '') ?? '';
    const files = filesFor(accept, several);
    if (!files) { this.tell('The app asks for a file of a kind that this phone does not have: not possible here.'); return; }
    await c.setFiles(files).then(() => this.tell(`The app asked for a file, and you gave it ${files.map((f) => `"${f.name}"`).join(', ')}.`), () => this.tell('The app asks for a folder: not possible here.'));
  }

  private async openApp(at = '/'): Promise<void> {
    const context = await this.ready();
    for (const p of [...this.pages]) await p.close().catch(() => undefined);
    const page = await this.ownPage(context);
    this.pages = [page];
    await page.goto(at).catch(() => this.tell('The app did not open.'));
    await page.waitForFunction(() => __eyes.look().items.length > 0 && !__eyes.quiet().busy, undefined, { timeout: 45_000, polling: 200 }).catch(() => undefined);
    // The app opens on what this phone holds and then hears what the team did since. A person who works here every day
    // has most of it already, so they look once it is in; without internet it is what the phone holds.
    if (!this.offline && (await page.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('selection:'))).catch(() => false))) {
      for (const until = Date.now() + 25_000; Date.now() < until; await sleep(200)) {
        const s = await page.evaluate(() => (globalThis as { __langquestTestState?: () => Promise<TestState> }).__langquestTestState?.()).catch(() => null);
        if (s && s.orgPulled && s.languagePulled && !s.syncing && !s.lastPullMore && !s.filling) break;
      }
    }
    await this.settle(Date.now(), 15_000);
  }

  private async closeApp(): Promise<void> {
    await this.ready();
    for (const p of [...this.pages]) await p.close({ runBeforeUnload: false }).catch(() => undefined);
    this.pages = [];
    this.flying.clear();
  }

  private async net(on: boolean): Promise<void> {
    const context = await this.ready();
    this.offline = !on;
    await context.setOffline(!on);
    // A phone has the app's own files, so it opens with no internet. A browser asks the server for them: they come from here.
    const files = `${this.base}/**`;
    await context.unroute(files);
    if (on) return;
    await context.route(files, async (route) => {
      const url = new URL(route.request().url());
      if (route.request().method() !== 'GET' || /^\/(api\/|version\.json)/.test(url.pathname)) return route.abort('internetdisconnected');
      const got = await fetch(url).catch(() => null);
      if (!got) return route.abort('internetdisconnected');
      return route.fulfill({ status: got.status, body: Buffer.from(await got.arrayBuffer()), headers: Object.fromEntries([...got.headers].filter(([k]) => !/^content-(encoding|length)$/.test(k))) });
    });
  }

  /** Waits until the screen is still, and says how long after `from` the last thing on it changed. */
  private async settle(from: number, most = 8_000, moving = 2_500): Promise<{ ms: number; still: boolean }> {
    for (;;) {
      await sleep(70);
      const q = await this.page.evaluate(() => __eyes.quiet()).catch(() => null);
      const gone = Date.now() - from;
      const waiting = [...this.flying.values()].some((at) => at >= from);
      // A page that is loading has no eyes yet. One that keeps changing with nothing to wait for is a recorder or a player.
      if (q && gone >= 350 && q.ms >= 300 && !q.busy && (!waiting || q.ms >= 1_000)) return { ms: Math.max(0, Math.round(q.changedAt - from)), still: true };
      if (gone > (!q || q.busy || waiting ? most : moving)) return { ms: gone, still: false };
    }
  }

  // ---- what a person does ----

  /** One command, and what the phone answers. */
  async act(args: string[]): Promise<string> {
    const cmd = parseCommand(args);
    if ('wrong' in cmd) return cmd.wrong;
    if (this.ended) return 'You ended. This phone does nothing more.';
    // It opens the first time a person takes it.
    if (!this.context) { await this.openApp(); await this.look(); }
    const target = 'at' in cmd && cmd.at !== null ? lineFor(this.lines, cmd.at, this.reads) : null;
    if (target && 'wrong' in target) return target.wrong;
    const before = this.shot;
    const from = Date.now();
    const did = await this.do(cmd, target);
    if (typeof did === 'object') return did.wrong;
    const calm = cmd.do === 'look' || cmd.do === 'end' ? { ms: 0, still: true } : cmd.do === 'wait' ? await this.settle(Date.now(), 1_000, 400) : await this.settle(from);
    const picture = await this.look();
    // By the picture, not the list: a slider that moved has the same words.
    const same = this.shot.equals(before) && !['look', 'wait', 'end'].includes(cmd.do) ? ' The screen looks the same as before.' : '';
    await this.record(cmd, target, from, cmd.do === 'wait' ? { ms: 0, still: calm.still } : calm, picture);
    if (cmd.do === 'end') return 'Good. You are finished: do nothing more on this phone.';
    const news = this.news.splice(0);
    if (this.message) news.push(`A message from ${this.message.from} is on this phone: "${this.message.words}" It has a link. To open the link: open`);
    if (this.offline) news.push('The phone has no internet now.');
    return [`${did}${same}`, ...news, `Picture: ${path.join(this.dir, picture)}`, 'On the screen now:', ...this.lines.map((l) => `${l.n}. ${l.text}`)].join('\n');
  }

  private async do(cmd: Command, target: Line | null): Promise<string | { wrong: string }> {
    const item = target?.item;
    const finger = async (of: Line | null = target) => this.page.evaluate((n) => __eyes.point(n), of ? this.seen.items.indexOf(of.item) : -1);
    const gone = { wrong: 'That is not on the screen any more. Look again.' };
    switch (cmd.do) {
      case 'look': return 'You look.';
      case 'end': this.ended = true; return 'end';
      case 'wait': await sleep(cmd.seconds * 1000); return `You waited ${cmd.seconds} seconds.`;
      case 'tap': case 'hold': {
        const at = await finger();
        if (!at) return gone;
        if (this.page === this.home) { await this.openApp(); return 'You opened LangQuest.'; }
        if (cmd.do === 'tap') await this.press([at], 0); else await this.press([at], cmd.seconds * 1000);
        return `You ${cmd.do === 'tap' ? 'tapped' : 'held'} ${target!.n}.`;
      }
      case 'type': case 'paste': {
        if (cmd.do === 'paste' && !this.said.length) return { wrong: 'The phone has copied nothing.' };
        const not = cmd.do === 'type' ? notWritten(cmd.text) : null;
        if (not) return { wrong: not };
        if (item && item.kind !== 'field') return { wrong: `Number ${target!.n} is not a field.` };
        if (item) {
          const at = await finger();
          if (!at) return gone;
          await this.press([at], 0);
          await sleep(80);
        }
        if (!(await this.page.evaluate(() => __eyes.typing()))) return { wrong: 'No field has the cursor. Say the number of the field.' };
        await this.page.keyboard.press('Control+A');
        await this.page.keyboard.press('Backspace');
        const text = cmd.do === 'paste' ? this.copied! : cmd.text;
        if (cmd.do === 'paste') await this.page.keyboard.insertText(text); else await this.page.keyboard.type(text);
        return cmd.do === 'paste' ? 'You pasted.' : 'You wrote.';
      }
      case 'enter': await this.page.keyboard.press('Enter'); return 'You pressed the big key of the keyboard.';
      case 'scroll': {
        const n = target ? this.seen.items.indexOf(target.item) : null;
        const s = await this.page.evaluate(([way, i]) => __eyes.swipe(way, i), [cmd.way, n] as const);
        if (!s) return `Nothing here scrolls ${cmd.way}.`;
        const was = await this.page.evaluate(() => __eyes.scrolled());
        if (this.size.touch) await this.press([s.from, s.to], 0);
        else {
          await this.page.mouse.move(s.from.x, s.from.y);
          await this.page.mouse.wheel(s.from.x - s.to.x, s.from.y - s.to.y);
        }
        await sleep(200);
        return (await this.page.evaluate(() => __eyes.scrolled())) === was ? `There is nothing more ${cmd.way === 'down' ? 'below' : cmd.way === 'up' ? 'above' : `to the ${cmd.way}`}.` : `You scrolled ${cmd.way}.`;
      }
      case 'drag': {
        const at = await finger();
        const to = typeof cmd.to === 'number' ? lineFor(this.lines, cmd.to, this.reads) : null;
        if (to && 'wrong' in to) return to;
        if (!at) return gone;
        if (typeof cmd.to === 'object') {
          const x = item!.x + (item!.w * cmd.to.along) / 100;
          await this.press([{ x: item!.x + item!.w / 2, y: at.y }, { x: Math.min(item!.x + item!.w - 1, Math.max(item!.x + 1, x)), y: at.y }], 150);
          return `You put ${target!.n} at ${cmd.to.along}%.`;
        }
        const end = await finger(to);
        if (!end) return gone;
        await this.press([at, end], 300);
        return `You dragged ${target!.n} to the place of ${cmd.to}.`;
      }
      case 'open': {
        const m = this.message;
        if (!m) return { wrong: 'No message with a link came to this phone.' };
        this.message = null;
        await this.openLink(m.link);
        return 'You opened the link.';
      }
      case 'back': return this.goBack();
    }
  }

  private get copied(): string | undefined { return this.said.at(-1); }

  /**
   * A phone's Back. The web build has no such key, so this does what it does on a phone: it closes a sheet, else it is
   * the screen's own Back or ✕ (decision 137), else the screen before.
   */
  private async goBack(): Promise<string> {
    const page = this.page;
    if (page === this.home) return 'You pressed Back.';
    const sheet = await page.evaluate(() => [...document.querySelectorAll('[aria-modal=true],[role=dialog]')].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }));
    const arrow = this.seen.items.findIndex((i) => i.id === 'header-back' || i.id === 'header-close');
    const at = arrow >= 0 ? await page.evaluate((n) => __eyes.point(n), arrow) : null;
    if (sheet) await page.keyboard.press('Escape');
    else if (at) await this.press([at], 0);
    else if (this.pages.length > 1) await page.close();
    else if (await page.evaluate(() => Number((history.state as { lq?: number } | null)?.lq ?? 0) > 0)) await page.evaluate(() => history.back());
    return 'You pressed Back.';
  }

  private links = new WeakMap<Page, CDPSession>();
  private async cdp(): Promise<CDPSession> {
    let s = this.links.get(this.page);
    if (!s) this.links.set(this.page, (s = await this.context!.newCDPSession(this.page)));
    return s;
  }

  /** A finger (or a mouse) goes down on the first place, stays `ms`, goes to the last one, and comes up. */
  private async press(places: Spot[], ms: number): Promise<void> {
    const [a, b] = [places[0]!, places.at(-1)!];
    if (!this.size.touch) {
      await this.page.mouse.move(a.x, a.y);
      await this.page.mouse.down();
      await sleep(ms);
      if (a !== b) await this.page.mouse.move(b.x, b.y, { steps: 12 });
      await this.page.mouse.up();
      return;
    }
    if (a === b && !ms) { await this.page.touchscreen.tap(a.x, a.y); return; }
    const cdp = await this.cdp();
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Spot) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
    await touch('touchStart', a);
    await sleep(ms);
    if (a !== b) for (let i = 1; i <= 12; i++) { await touch('touchMove', { x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 }); await sleep(16); }
    // A finger that rests before it lifts throws nothing: the list stops where it is.
    if (a !== b) await sleep(80);
    await touch('touchEnd');
  }

  private async openLink(link: string): Promise<void> {
    // The app's own addresses (apps/mobile/src/invites/inviteCode.ts) are this machine's here.
    const to = new URL(link.replace(/^langquestnext:\/\/(\w+)\?/, `${this.base}/$1#`), this.base);
    if (/(^|\.)langquest\.org$/.test(to.hostname)) to.host = new URL(this.base).host, to.protocol = 'http:';
    if (to.origin !== this.base) { this.tell('That link opens a page outside the app: not possible here.'); return; }
    await this.openApp(to.pathname + to.search + to.hash);
  }

  // ---- what a person sees, and what is kept ----

  /** Takes the list and the picture, again when the screen changed between the two. A person who does not read gets a picture with the words blurred. */
  private async look(): Promise<string> {
    const page = this.page;
    const name = `${String(this.steps + 1).padStart(2, '0')}.jpg`;
    for (let tries = 1; ; tries++) {
      try {
        this.seen = await page.evaluate(() => __eyes.look());
        const listed = Date.now();
        this.lines = listOf(this.seen.items, this.reads, this.seen);
        const known = this.reads === 'all' ? null : this.seen.items.flatMap((i) => [...i.words, i.value, i.hint]).map((w): [string, string[]] => [w, partsRead(w, this.reads)]);
        if (known) await page.evaluate((k) => __eyes.blur(k), known);
        this.shot = await page.screenshot({ path: path.join(this.dir, name), type: 'jpeg', quality: 62 });
        if (known) await page.evaluate(() => __eyes.sharp());
        if (tries >= 3 || (await page.evaluate(() => __eyes.quiet().changedAt)) < listed) break;
      } catch (e) {
        // The page is loading again.
        if (tries >= 40) throw e;
        await sleep(250);
      }
    }
    chmodSync(path.join(this.dir, name), 0o644);
    return name;
  }

  private async record(cmd: Command, target: Line | null, from: number, calm: { ms: number; still: boolean }, picture: string): Promise<void> {
    const n = ++this.steps;
    const screen = this.page === this.home ? 'The phone\'s first screen' : screenName(this.seen.items);
    // The trail goes into a public artifact: a field that shows dots, before or after the typing, holds a password.
    const secret = [target?.item, ...this.seen.items.filter((i) => i.typing)].some((i) => i?.kind === 'field' && i.value.startsWith('•')) || (cmd.do === 'type' && !!this.password && cmd.text.includes(this.password));
    const wrote = cmd.do === 'type' ? ` ← "${secret ? '•••' : cmd.text}"` : '';
    const aim = target ? `${target.n}. ${target.text}${wrote}` : cmd.do === 'type' ? wrote.trim() : cmd.do === 'scroll' ? cmd.way : cmd.do === 'wait' ? `${cmd.seconds} s` : cmd.do === 'end' ? cmd.how : '';
    const extra = cmd.do === 'scroll' && target ? { way: cmd.way } : cmd.do === 'hold' ? { seconds: cmd.seconds } : cmd.do === 'drag' ? { to: cmd.to } : cmd.do === 'end' ? { ended: cmd.how, why: cmd.why } : {};
    const { dots } = this.size;
    const line = {
      n, at: new Date(from).toISOString(), action: cmd.do, target: aim, ...(target ? { name: target.item.label || target.item.id } : {}), ...extra, screen, settleMs: calm.ms, still: calm.still,
      elements: this.lines.length, problems: [...this.problems.splice(0), ...errorsShown(this.seen.items)], ...(this.offline ? { offline: true } : {}), ...(this.said.length > this.told ? { said: this.said.slice(this.told) } : {}), picture,
      items: this.lines.map((l) => ({ n: l.n, text: l.text, box: [l.item.x, l.item.y, l.item.w, l.item.h].map((v) => Math.round(v * dots)) }))
    };
    this.told = this.said.length;
    // The record and the checks hold names that a person does not see, so an agent's user cannot read them.
    appendFileSync(path.join(this.dir, 'trail.jsonl'), `${JSON.stringify(line)}\n`, { mode: 0o600 });
    if (calm.still && this.page !== this.home) await this.check(screen, picture, n);
  }
  private told = 0;

  private async check(screen: string, picture: string, n: number): Promise<void> {
    const cut = await cutOff(this.page).catch(() => []);
    const found = screenChecks(this.seen.items, cut, this.words, this.size.touch);
    for (const c of found) {
      const key = `${c.kind}:${c.words}`;
      const had = this.checks.get(key);
      if (had) had.steps++; else this.checks.set(key, { ...c, screen, picture, n, steps: 1 });
    }
    if (found.length || !this.checks.size) writeFileSync(path.join(this.dir, 'checks.json'), `${JSON.stringify([...this.checks.values()], null, 1)}\n`, { mode: 0o600 });
  }

  /** What the program that runs the agents does to a phone. */
  async control(op: string, args: Record<string, unknown> = {}): Promise<unknown> {
    switch (op) {
      case 'offline': await this.net(false); return true;
      case 'online': await this.net(true); return true;
      case 'close-app': await this.closeApp(); return true;
      case 'open-app': await this.openApp(); return true;
      case 'reset-end': this.ended = false; return true;
      case 'end': this.ended = true; return true;
      case 'link': {
        const link = String(args['link'] ?? '');
        if (args['open']) { this.message = null; await this.openLink(link); } else this.message = { link, from: String(args['from'] ?? 'your team'), words: String(args['words'] ?? 'Here is a link for you.') };
        return true;
      }
      default: throw new Error(`no such control: ${op}`);
    }
  }

  async close(): Promise<void> { await this.context?.close().catch(() => undefined); }
}

// ---- the program -------------------------------------------------------------------

/** Who is on a phone when it is first opened. */
async function startOf(person: Person, world: UiWorld, first: boolean): Promise<{ who: Record<string, string | undefined>; state: () => Promise<Record<string, string>> }> {
  if (person.start === 'new') return { who: { email: `${person.id.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${world.run}@example.test`, password: `quiet-river-${randomBytes(2).toString('hex')}` }, state: async () => ({}) };
  if (person.start === 'no-team' && !first) {
    // One account cannot be two people, so the second one with no team gets an account of their own.
    const who = await newAccount(world, person.id);
    const as = { ...world, accounts: { ...world.accounts, NOORG: who } } as UiWorld;
    return { who: { id: who.id, name: who.name, email: who.email, password: who.password }, state: async () => browserStateFor(as, 'NOORG', 'A', who.session) };
  }
  const key = person.start === 'no-team' ? 'NOORG' : person.start.account;
  const language = person.start === 'no-team' ? 'A' : person.start.language ?? 'A';
  const { id, name, email, password } = world.accounts[key];
  return { who: { id, name, email, password: password ?? undefined, key }, state: async () => browserStateFor(world, key, language, (await signIn(world, key)).session) };
}

async function body(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = '';
  for await (const c of req) { text += c; if (text.length > 100_000) throw new Error('too long'); }
  return JSON.parse(text || '{}') as Record<string, unknown>;
}

async function main(): Promise<void> {
  const settings = JSON.parse(readFileSync(process.argv[2] ?? 0, 'utf8')) as Settings;
  const out = path.resolve(settings.out);
  const base = `http://localhost:${settings.port || Number(process.env['UI_PORT']) || 8787}`;
  if (!(await fetch(`${base}/version.json`).then((r) => r.ok, () => false))) throw new Error(`The app does not answer at ${base} (bash e2e/ui-web.sh).`);
  mkdirSync(out, { recursive: true });
  chmodSync(out, 0o755);
  const cli = path.join(out, 'phone.mjs');
  copyFileSync(path.join(HERE, 'phone.mjs'), cli);
  chmodSync(cli, 0o644);

  const voice = writeVoice();
  const [browser, world] = await Promise.all([
    chromium.launch({ ...(process.env['PW_CHROME'] ? { channel: 'chrome' } : {}), args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${voice}`,
      // Nothing outside this machine is ever reached, whatever an agent taps.
      '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1'] }),
    buildWorld(settings.names ? { names: settings.names } : {})
  ]);
  const invite = await issueInvite(world, base, { label: null, maxUses: 50 });
  const closed = closedWords();
  const phones = new Map<string, Phone>();
  const people: Record<string, Record<string, string | undefined>> = {};
  let noTeam = 0;
  for (const p of settings.people) {
    const { who, state } = await startOf(p, world, p.start === 'no-team' && noTeam++ === 0);
    people[p.id] = who;
    phones.set(p.id, new Phone(p, path.join(out, p.id), browser, base, state, closed, who.password));
  }
  const byKey = new Map([...phones.values()].map((p) => [p.key, p]));
  const control = randomBytes(18).toString('hex');

  const server = createServer((req, res) => {
    const answer = (status: number, text: string) => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text); };
    void (async () => {
      const key = String(req.headers['x-phone-key'] ?? '');
      const given = await body(req);
      if (req.url === '/do') {
        const phone = byKey.get(key);
        if (!phone) return answer(403, 'This key opens no phone.');
        return answer(200, await phone.queue(() => phone.act(Array.isArray(given['args']) ? given['args'].map(String) : [])));
      }
      if (req.url === '/control' && key === control) {
        const phone = phones.get(String(given['id']));
        if (!phone) return answer(404, `no phone for ${String(given['id'])}`);
        return answer(200, JSON.stringify(await phone.queue(() => phone.control(String(given['op']), given['args'] as Record<string, unknown> | undefined))));
      }
      return answer(404, 'nothing here');
    })().catch((e: unknown) => answer(500, `The phone failed: ${String(e instanceof Error ? e.message : e).split('\n')[0]}`));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const at = server.address();
  const url = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`;
  const stop = async () => { server.close(); await Promise.race([browser.close(), sleep(10_000)]); process.exit(0); };
  process.on('SIGTERM', () => void stop());
  process.on('SIGINT', () => void stop());
  const ready = { url, cli, control, keys: Object.fromEntries([...phones].map(([id, p]) => [id, p.key])), world: { ...world, invite: { link: invite.link }, people } };
  if (process.send) {
    process.on('disconnect', () => void stop());
    process.send(ready);
  } else {
    for (const [id, key] of Object.entries(ready.keys)) console.log(`${id}:\n  export PHONE_URL=${url} PHONE_KEY=${key}\n  node ${cli} look`);
    console.log(`Control key: ${control}\nInvite link: ${invite.link}\nPeople: ${JSON.stringify(people)}`);
  }
}

void main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });

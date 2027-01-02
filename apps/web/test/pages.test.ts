import { connectPage } from '../worker/agent/connectPage';
import { reviewPage } from '../worker/agent/reviewPage';
import { PAGE_CATALOGS, pageLanguage } from '../worker/i18n/pages';
import { pageVideos, videosPage, type PageVideo } from '../worker/videosPage';
import { roadmapPage, type RoadmapItem } from '../worker/roadmapPage';
import { UI_LANGUAGES } from '../../mobile/src/i18n/languages';

/** The shared review link page in the reader's language (LAN-42, worker/i18n/pages.ts). */

type Tree = { [k: string]: string | Tree };
const keys = (o: Tree, prefix = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [prefix + k] : keys(v, `${prefix}${k}.`))).sort();
const marked = (o: Tree): Tree => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' ? v.replace(/[^{}\s]+(?![^{]*\}\})/g, 'ж') : marked(v)]));

/** Runs a page's inline script once, against stand-ins for the browser, and throws what it throws at load. */
function runPageScript(script: string, given: Record<string, unknown> = {}) {
  const element = (): Record<string, unknown> => new Proxy({ addEventListener() {}, value: '', checked: false, hidden: false, innerHTML: '', textContent: '' }, {
    get: (t, k) => (k in t ? t[k as keyof typeof t] : element()),
    set: () => true
  });
  const storage = { getItem: () => null, setItem() {}, removeItem() {} };
  const browser = {
    document: { getElementById: element, querySelectorAll: () => [], addEventListener() {}, documentElement: { lang: 'en' } },
    location: { href: 'https://x/connect', search: '', origin: 'https://x', replace() {} },
    localStorage: storage, sessionStorage: storage,
    navigator: { clipboard: { writeText: async () => {} } },
    fetch: () => new Promise(() => {}),
    window: { scrollTo() {} },
    ...given
  };
  new Function(...Object.keys(browser), script)(...Object.values(browser));
}

describe('pages the Worker serves, in the reader’s language', () => {
  it('follows ?lang=, then the browser’s approved languages, then English', () => {
    const req = (url: string, accept = '') => new Request(url, { headers: { 'accept-language': accept } });
    expect(pageLanguage(req('https://x/r/abc?lang=ar'))).toBe('ar');
    expect(pageLanguage(req('https://x/r/abc?lang=xx'))).toBe('en');
    expect(pageLanguage(req('https://x/r/abc', 'es-MX,es;q=0.9'))).toBe('es');
    expect(pageLanguage(req('https://x/r/abc', 'de-DE,de;q=0.9'))).toBe('en');
  });

  it('lays Arabic out right to left and offers every language by its own name', async () => {
    const html = await reviewPage('a'.repeat(22), 'ar').text();
    expect(html).toContain('<html lang="ar" dir="rtl">');
    for (const l of UI_LANGUAGES) expect(html).toContain(`<option value="${l.code}"`);
  });

  // A video's title and playlist come from the database, in the video's language.
  const video = (tutorial: string, youtube: boolean): PageVideo => ({ tutorial, sha256: 'a'.repeat(64), title: 'ж', playlist: 'ж', seconds: 93, bytes: 12_900_000, youtube });
  // A roadmap item's words come from the dashboard, in the team's language.
  const item = (state: RoadmapItem['state'], picture: number | null): RoadmapItem => ({ id: `0000000${['progress', 'planned', 'considering', 'done'].indexOf(state)}-0000-4000-8000-000000000000`, state, title: 'ж', body: 'ж', picture, doneAt: state === 'done' ? '2026-11-20T10:00:00Z' : null });
  const pages = {
    review: (lang: 'my' | 'es') => reviewPage('a'.repeat(22), lang),
    connect: (lang: 'my' | 'es') => connectPage({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, lang),
    videos: (lang: 'my' | 'es') => videosPage(lang, [video('record-a-passage', true), video('do-a-check', false)]),
    'empty videos': (lang: 'my' | 'es') => videosPage(lang, []),
    'failed videos': (lang: 'my' | 'es') => videosPage(lang, null),
    roadmap: (lang: 'my' | 'es') => roadmapPage(lang, [item('progress', 1), item('planned', null), item('done', null)]),
    'empty roadmap': (lang: 'my' | 'es') => roadmapPage(lang, []),
    'failed roadmap': (lang: 'my' | 'es') => roadmapPage(lang, null)
  };

  for (const [name, page] of Object.entries(pages)) {
    it(`writes no English words of its own into the ${name} page, and its script runs`, async () => {
      const saved = PAGE_CATALOGS.my;
      PAGE_CATALOGS.my = marked(PAGE_CATALOGS.en as unknown as Tree) as typeof saved;
      try {
        const html = await page('my').text();
        const [, body = ''] = /<body>([\s\S]*)<\/body>/.exec(html) ?? [];
        const markup = body.replace(/<script>[\s\S]*<\/script>/, '');
        const script = /<script>([\s\S]*)<\/script>/.exec(body)?.[1] ?? '';
        // Parsing is not enough: a name used before its `const` (LAN-42's
        // language picker) parses and then stops the whole page at load.
        expect(() => runPageScript(script)).not.toThrow();
        // Text between tags, and the words in attributes people see or hear.
        const shown = [...markup.matchAll(/>([^<]+)</g)].map((m) => m[1]!.trim()).filter(Boolean)
          .concat([...markup.matchAll(/(?:aria-label|placeholder|title)="([^"]*)"/g)].map((m) => m[1]!));
        const names = new Set(UI_LANGUAGES.map((l) => l.name));
        // A code's shape (BCDF-GHJK) has no lower-case letters and is not a word.
        expect(shown.filter((t) => /[a-z]{2,}/.test(t) && !names.has(t))).toEqual([]);
        // Strings in the page's script that read like prose (the words themselves ride in as JSON).
        const literals = [...script.replace(/^const (W|CFG) = .*$/m, '').matchAll(/'([^'\n]*)'/g)].map((m) => m[1]!);
        // Markup built in the script is not prose: what is left after its tags and attributes is.
        // 'Bearer ' is the HTTP scheme, not a word anyone reads.
        const words = (t: string) => t.replace(/<\/?[\w-]+|\/?>|[\w-]+="[^"]*"?|"|^-[\w-]+\b|\b(checked|hidden|selected)\b/g, ' ').trim();
        expect(literals.filter((t) => t !== 'Bearer ' && /[A-Za-z]{2,}\s+[A-Za-z]{2,}|^[A-Z][a-z]+[.!]?$/.test(words(t)))).toEqual([]);
      } finally {
        PAGE_CATALOGS.my = saved;
      }
    });
  }

  it('lists the videos by who they are for, each to play, download, and watch on YouTube once it is up (decisions.md 187)', async () => {
    const v = (tutorial: string, playlist: string, youtube: boolean, sha = 'a'): PageVideo =>
      ({ tutorial, sha256: sha.repeat(64), title: `<${tutorial}>`, playlist, seconds: 93, bytes: 12_900_000, youtube });
    const r = videosPage('es', [v('record-a-passage', 'Traductores', true), v('do-a-check', 'Revisores', false, 'b'), v('hear-parts', 'Traductores', false, 'c')]);
    expect(r.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(r.headers.get('vary')).toBe('accept-language');
    const html = await r.text();
    expect([...html.matchAll(/<h2>([^<]*)<\/h2>/g)].map((m) => m[1])).toEqual(['Traductores', 'Revisores']);
    expect(html).toContain('&lt;record-a-passage&gt;');
    expect(html).not.toContain('<record-a-passage>');
    expect(html).toContain(`href="/api/tutorials/es/record-a-passage/${'a'.repeat(64)}.mp4"`);
    expect(html).toContain(`href="/api/tutorials/es/record-a-passage/${'a'.repeat(64)}.mp4?download" download`);
    expect(html).toContain('href="/v/es/record-a-passage"');
    expect(html).not.toContain('href="/v/es/do-a-check"');
    expect(html).toContain('12,3 MB');
    expect(html).toContain('1:33');
    // YouTube's API audit asks for the privacy policy beside the links to YouTube (decisions.md 186, amended).
    expect(html).toContain('<a href="/privacy#youtube">Privacidad</a>');
  });

  it('keeps only videos the database described whole', () => {
    const good = { tutorial: 'record-a-passage', sha256: 'a'.repeat(64), title: 'Grabar', playlist: 'Traductores', seconds: 93, bytes: 1, youtube: true };
    expect(pageVideos([good, { ...good, tutorial: '../x' }, { ...good, sha256: 'z' }, { ...good, seconds: null }, null])).toEqual([good]);
    expect(pageVideos({ not: 'a list' })).toEqual([]);
  });

  it('uses the session signed in on /connect even when the web app left an expired one', async () => {
    // The web app's session in localStorage goes stale whenever the
    // web app is closed. Signing in on /connect must not be undone by it.
    const html = await connectPage({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, 'en').text();
    const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? '';
    const now = Math.floor(Date.now() / 1000);
    const stored = (value: unknown) => ({ getItem: () => JSON.stringify(value), setItem() {}, removeItem() {} });
    const sent: string[] = [];
    runPageScript(script, {
      localStorage: stored({ access_token: 'stale', expires_at: now - 60 }),
      sessionStorage: stored({ access_token: 'fresh', expires_at: now + 3600 }),
      fetch: (_url: string, init: { headers: Record<string, string> }) => {
        sent.push(init.headers.authorization!);
        return new Promise(() => {});
      }
    });
    expect(sent).toEqual(['Bearer fresh']);
  });

  // An iPhone writes Bengali with 0 to 9, and Chrome has no Burmese: it writes 12/27/2026 (LAN-771).
  const NodeDates = Intl.DateTimeFormat;
  const browser = (given: (locale: string) => string | null) => Object.create(Intl, { DateTimeFormat: { value: function (locales: string[], options: Intl.DateTimeFormatOptions) {
    return new NodeDates(locales.map(given).find((l) => l !== null) ?? 'en-US', { ...options, timeZone: 'UTC' });
  } } }) as typeof Intl;
  for (const [language, intl, want] of [
    ['bn', browser((l) => (l === 'bn' ? 'bn-u-nu-latn' : l)), '২৭/১২/২০২৬'],
    ['my', browser((l) => (l === 'my' ? null : l)), '၂၇/၁၂/၂၀၂၆'],
    ['es', Intl, '27/12/2026']
  ] as const) {
    it(`writes a token's days on /connect in ${language} with the language's own digits, whatever the browser does`, async () => {
      const html = await connectPage({ supabaseUrl: 'https://x.supabase.co', anonKey: 'k' }, language).text();
      const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? '';
      const at = '2026-12-27T12:07:09Z';
      const answers: Record<string, unknown> = {
        '/orgs': [{ orgId: 'o', name: 'x', languages: [], scopes: [] }],
        '/tokens': [{ id: 't', name: 'x', orgId: 'o', languageIds: null, scopes: [], createdAt: at, lastUsedAt: at, expiresAt: null, revokedAt: null }]
      };
      const tokens = { innerHTML: '' };
      // Every other element, and whatever is asked of it: itself.
      const other: object = new Proxy(() => {}, { get: (_, k) => (k === Symbol.toPrimitive ? () => '' : k === 'value' ? 'o' : other), set: () => true, apply: () => other });
      runPageScript(script, {
        Intl: intl,
        // The browser's own Date writes with the browser's Intl too.
        Date: class extends Date {
          override toLocaleString(locale?: unknown): string {
            return new intl.DateTimeFormat([String(locale)], { year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).format(this.getTime());
          }
        },
        document: { getElementById: (id: string) => (id === 'tokens-body' ? tokens : other), querySelector: () => other, querySelectorAll: () => [], documentElement: { lang: language } },
        localStorage: { getItem: () => JSON.stringify({ access_token: 'a', expires_at: Date.now() / 1000 + 3600 }) },
        fetch: async (url: string) => ({ ok: true, status: 200, json: async () => answers[url.replace('/api/v1/session', '')] ?? {} })
      });
      await vi.waitFor(() => expect(tokens.innerHTML).not.toBe(''));
      const said = /<small>([^<]*)</.exec(tokens.innerHTML)?.[1] ?? '';
      expect(said).toContain(want);
      if (language !== 'es') expect(said).not.toMatch(/[0-9]/);
    });
  }

  it('writes a recording’s time on a shared link in the language’s own digits', async () => {
    const script = /<script>([\s\S]*)<\/script>/.exec(await reviewPage('a'.repeat(22), 'bn').text())?.[1] ?? '';
    const time = new Function(`${/^const own = .*$/m.exec(script)?.[0]}\n${/^const fmt = .*$/m.exec(script)?.[0]}\nreturn fmt(74500);`) as () => string;
    expect(time()).toBe('১:১৫');
  });

  it('has the same words in every language as in English', () => {
    const want = keys(PAGE_CATALOGS.en as unknown as Tree);
    for (const l of UI_LANGUAGES) expect(keys(PAGE_CATALOGS[l.code] as unknown as Tree), l.code).toEqual(want);
  });
});


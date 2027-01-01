// Why: the web's update line and a new app language also wait up to 5 seconds for writes before they restart the app,
// and a recording begun in that time was cut off (LAN-729; the phones' line is updateRestartWhileRecording.test.ts).
const fake = vi.hoisted(() => ({ R: null as unknown as typeof import('./fakeReact'), chosen: [] as unknown[], reloads: 0,
  /** The help audio this phone holds in another language, what was removed of it, and what happens while it is removed. */
  oldAudio: [] as { language: string; bytes: number }[], removed: [] as string[], onRemove: () => {} }));

vi.mock('react', async () => { fake.R = await import('./fakeReact'); return fake.R.fakeReact; });
const jsx = vi.hoisted(() => {
  const el = (type: unknown, props: unknown) => ({ type, props });
  return { jsx: el, jsxs: el, jsxDEV: el, Fragment: 'Fragment' };
});
vi.mock('react/jsx-runtime', () => jsx);
vi.mock('react/jsx-dev-runtime', () => jsx);
vi.mock('react-native', () => ({
  Platform: { OS: 'web' }, Pressable: 'Pressable', View: 'View', StyleSheet: { create: <T>(s: T) => s, hairlineWidth: 1 }
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { setItem: async () => {} } }));
vi.mock('../src/shell/nav', () => ({ navRef: { isReady: () => false } }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => {}, reportError: () => 'E1' }));
vi.mock('../src/audio/audioTally', () => ({ countAudio: () => {} }));
vi.mock('../src/build/webBuild', () => ({ BUILD_ID: 'this-build' }));
vi.mock('../src/ui/text', () => ({ Text: 'Text' }));
vi.mock('../src/ui/theme', () => ({ C: {}, radius: {}, space: {}, target: {}, type: {} }));
vi.mock('../src/ui/textStyles', () => ({ txt: {} }));
vi.mock('../src/ui/kit', () => ({ GhostBtn: 'GhostBtn', Ico: 'Ico', PrimaryBtn: 'PrimaryBtn', Row: 'Row', Sheet: 'Sheet' }));
vi.mock('../src/helpMode/helpAudio', () => ({
  helpAudioNotIn: () => fake.oldAudio,
  removeHelpAudio: async (languages: string[]) => { fake.removed.push(...languages); if (languages.length > 0) fake.onRemove(); }
}));
vi.mock('../src/helpMode/helpBadge', () => ({ HelpBadge: 'HelpBadge' }));
vi.mock('../src/helpMode/useHelpMode', () => ({ useHelpSpot: () => ({}) }));
vi.mock('../src/i18n', () => ({
  t: (key: string) => key, currentLanguage: () => 'en', currentLocale: () => 'en', languageInfo: (code: string) => ({ name: code, approved: true }),
  UI_LANGUAGES: [{ code: 'en', name: 'English', approved: true }, { code: 'fr', name: 'Français', approved: true }]
}));
vi.mock('../src/i18n/coreText', () => ({ commandErrorText: () => 'refused' }));
vi.mock('../src/i18n/start', () => ({
  chooseLanguage: (code: unknown) => { fake.chosen.push(code); }, chosenLanguage: () => 'en', deviceTags: () => ['en'], phoneLanguage: () => 'en'
}));

import { startActivity } from '../src/recording/recorderState';
import { keepSaves } from '../src/storage/savesBeforeRestart';

const landAll: (() => Promise<void>)[] = [];
/** Writes that land when told, as a sync's do on a big language. */
function slowWrites(): () => Promise<void> {
  let land!: () => void;
  const landed = new Promise<void>((r) => { land = r; });
  keepSaves({ saved: () => landed })();
  const all = async () => { land(); await vi.advanceTimersByTimeAsync(0); };
  landAll.push(all);
  return all;
}

beforeEach(() => {
  vi.useFakeTimers();
  fake.chosen.length = 0;
  fake.reloads = 0;
  fake.oldAudio = [];
  fake.removed.length = 0;
  fake.onRemove = () => {};
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ build: 'a-newer-build' }) }));
  vi.stubGlobal('document', { visibilityState: 'visible', addEventListener: () => {}, removeEventListener: () => {} });
  vi.stubGlobal('window', { location: { reload: () => { fake.reloads += 1; } } });
});
afterEach(async () => { for (const land of landAll.splice(0)) await land(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('the web update line', () => {
  async function line() {
    const { UpdateBanner } = await import('../src/appVersion/UpdateBanner.web');
    const banner = fake.R.drawn(() => UpdateBanner({}), undefined);
    await vi.advanceTimersByTimeAsync(0);
    return {
      says: () => fake.R.findElement(banner.result(), 'Text')!.props.children,
      tap: async () => { (fake.R.findElement(banner.result(), 'Pressable')!.props.onPress as () => void)(); await vi.advanceTimersByTimeAsync(0); },
      close: banner.close
    };
  }

  it('says it restarts while it waits, and a recording begun meanwhile stops the reload until a later tap', async () => {
    const land = slowWrites();
    const l = await line();
    await l.tap();
    expect(l.says()).toBe('account.update.restarting');
    const stopped = startActivity();
    expect(l.says()).toBe('account.update.afterRecording');
    await land();
    expect(fake.reloads).toBe(0);
    stopped();
    expect(l.says()).toBe('account.update.webReady');
    await l.tap();
    expect(fake.reloads).toBe(1);
    // The person was asked before leaving and stayed: the line is there to tap again.
    expect(l.says()).toBe('account.update.webReady');
    l.close();
  });
});

describe('a new app language', () => {
  async function sheet() {
    const { LanguageRow } = await import('../src/account/uiLanguage');
    const { drawn, findElement } = fake.R;
    const row = drawn(() => LanguageRow({}), undefined).result() as unknown as { props: { children: { type: (p: unknown) => unknown }[] } };
    const LanguageSheet = row.props.children[1]!.type;
    const shown = drawn(() => LanguageSheet({ visible: true, onClose: () => {} }), undefined);
    const rows = (tree: unknown): { props: Record<string, unknown> }[] => {
      if (Array.isArray(tree)) return tree.flatMap(rows);
      if (typeof tree !== 'object' || tree === null) return [];
      const el = tree as { type?: unknown; props?: Record<string, unknown> };
      return el.type === 'Row' ? [el as { props: Record<string, unknown> }] : el.props ? rows(el.props['children']) : [];
    };
    return {
      changing: () => findElement(shown.result(), 'Row') === null,
      pick: async (name: string) => { (rows(shown.result()).find((r) => r.props['label'] === name)!.props['onPress'] as () => void)(); await vi.advanceTimersByTimeAsync(50); },
      /** The question about the old help audio: its red button, which removes it and changes the language. */
      remove: async () => {
        const footer = (shown.result() as unknown as { props: { footer: unknown } }).props.footer;
        (findElement(footer, 'PrimaryBtn')!.props.onPress as () => void)();
        await vi.advanceTimersByTimeAsync(50);
      }
    };
  }

  it('restarts the app once the writes land', async () => {
    const land = slowWrites();
    const s = await sheet();
    await s.pick('Français');
    expect(s.changing()).toBe(true);
    expect(fake.chosen).toEqual([]);
    await land();
    expect(fake.chosen).toEqual(['fr']);
  });

  it('is not changed while a recording begun during the wait runs, and can be picked again after it', async () => {
    const land = slowWrites();
    const s = await sheet();
    await s.pick('Français');
    const stopped = startActivity();
    await land();
    expect(fake.chosen).toEqual([]);
    expect(s.changing()).toBe(false);
    stopped();
    await s.pick('Français');
    expect(fake.chosen).toEqual(['fr']);
  });

  it('keeps the old help audio too when a recording stops the change', async () => {
    fake.oldAudio = [{ language: 'en', bytes: 35 * 1024 ** 2 }];
    const land = slowWrites();
    const s = await sheet();
    await s.pick('Français');
    await s.remove();
    const stopped = startActivity();
    await land();
    expect({ removed: fake.removed, chosen: fake.chosen }).toEqual({ removed: [], chosen: [] });
    stopped();
    await s.pick('Français');
    await s.remove();
    expect({ removed: fake.removed, chosen: fake.chosen }).toEqual({ removed: ['en'], chosen: ['fr'] });
  });

  it('is not changed when the recording begins while the old help audio is removed', async () => {
    fake.oldAudio = [{ language: 'en', bytes: 35 * 1024 ** 2 }];
    let stopped = () => {};
    fake.onRemove = () => { stopped = startActivity(); };
    const s = await sheet();
    await s.pick('Français');
    await s.remove();
    expect({ removed: fake.removed, chosen: fake.chosen }).toEqual({ removed: ['en'], chosen: [] });
    stopped();
  });
});

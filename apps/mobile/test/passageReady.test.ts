import { emptyLanguageState, type LanguageState } from '@langquest-next/core';
import type { Ctx } from '../src/shell/ctx';
import type { OpenLanguageInput } from '../src/sync/openLanguage';
import { drawn } from './fakeReact';

/**
 * Whether a passage's screen may draw (src/shell/usePassageReady.ts), with the language it reads as the shell opens it
 * (src/sync/useLanguage.ts, src/shell/usePassagesInMemory.ts) and only the language's session faked. Two languages on one
 * template have the same passage ids, so the passages here have the same id in both (LAN-657).
 */
const phone = vi.hoisted(() => ({ online: true, sessions: {} as Record<string, { say: (next: object) => void; asked: string[][] }> }));

vi.mock('react', async () => (await import('./fakeReact')).fakeReact);
vi.mock('../src/sync/osNetwork', () => ({ readOsNetworkAgain: () => undefined }));
vi.mock('../src/sync/useOsNetwork', () => ({ useOsNetwork: () => ({}) }));
vi.mock('../src/sync/networkWake', () => ({ saysOffline: () => !phone.online }));
vi.mock('../src/sync/useServerReach', () => ({ useServerReach: () => ({ quiet: false, heard }) }));
vi.mock('../src/server/blobTransport', () => ({ streamUrl: async () => '', wholeFileUri: async () => '' }));
vi.mock('../src/sync/recoverRecordings', () => ({ recoverRecordings: async () => undefined }));
vi.mock('../src/sync/appLanguage', () => ({ appLanguagePlatform: async () => ({}), appRecoveryEnv: () => ({}) }));
vi.mock('../src/sync/firstContactGate', () => ({ onGateOpen: () => () => undefined }));
vi.mock('../src/sync/wake', () => ({ onWake: () => () => undefined }));
vi.mock('../src/storage/savesBeforeRestart', () => ({ countTap: async (p: unknown) => p }));
vi.mock('../src/i18n', () => ({ t: (key: string) => key }));
vi.mock('../src/diagnostics/report', () => ({ noteExpected: () => undefined, reportError: () => 'E-0' }));
vi.mock('../src/sync/openLanguage', () => ({
  keepOpening: (open: () => Promise<unknown>) => open(),
  openLanguage: async (input: OpenLanguageInput) => {
    const now = { units: [] as string[], loaded: false, filled: false };
    const asked: string[][] = [];
    let revision = 0;
    const session = {
      state: emptyLanguageState(),
      status: {} as object,
      isLoaded: () => now.loaded,
      isFilled: () => now.filled,
      loadUnits: async (units: string[]) => { asked.push(units); }
    };
    const say = (next: object) => {
      Object.assign(now, next);
      session.state = listing(now.units);
      session.status = { revision: ++revision, online: null, fill: null };
      input.onChange(session as never);
    };
    phone.sessions[input.languageId] = { say, asked };
    input.onOpen(session as never, {} as never);
    say({});
    return { session, close: () => undefined };
  }
}));

const heard = () => undefined;
const { useLanguage } = await import('../src/sync/useLanguage');
const { usePassagesInMemory } = await import('../src/shell/usePassagesInMemory');
const { usePassageReady } = await import('../src/shell/usePassageReady');

const PASSAGE = 'template/LUK.1.1-4';

function listing(units: readonly string[]): LanguageState {
  const state = emptyLanguageState();
  for (const unitId of units) {
    state.units[unitId] = { value: { unitId, kind: 'passage', label: 'Luke 1:1–4', parentUnitId: null, order: 'b0042' } } as unknown as LanguageState['units'][string];
  }
  return state;
}

const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });

/** The shell: the language the top screen names is open, and each screen on the stack draws with it. */
function app() {
  type Route = Record<string, string>;
  const stack: { route: Route | undefined; says: (ctx: Ctx) => string }[] = [];
  let says: string[] = [];
  const shell = drawn((top: Route | undefined) => {
    const language = useLanguage('org', top?.['languageId'] ?? 'bravo', 'me');
    usePassagesInMemory(language, top?.['unitId']);
    says = stack.map((screen) => screen.says({ language } as unknown as Ctx));
  }, undefined);
  return {
    push: async (route: Route | undefined) => {
      let screen: ReturnType<typeof drawn<Ctx, string>> | null = null;
      stack.push({ route, says: (ctx) => {
        if (screen) screen.props(ctx); else screen = drawn((c: Ctx) => usePassageReady(c, route), ctx);
        return screen.result();
      } });
      shell.props(route);
      await settle();
    },
    pop: async () => { stack.pop(); shell.props(stack.at(-1)?.route); await settle(); },
    connected: (online: boolean) => { phone.online = online; shell.props(stack.at(-1)?.route); },
    /** What the screen at the top of the stack does now. */
    top: () => says.at(-1),
    close: shell.close
  };
}

let shown: ReturnType<typeof app>;
beforeEach(async () => {
  phone.online = true;
  phone.sessions = {};
  shown = app();
  await settle();
});
afterEach(() => shown.close());

const inAlpha = { unitId: PASSAGE, languageId: 'alpha' };
const inBravo = { unitId: PASSAGE, languageId: 'bravo' };
const language = (id: string) => phone.sessions[id]!;

describe('a passage of another language than the open one', () => {
  for (const [when, here] of [
    ['which lists no passage of this id', { units: [] }],
    ['which has the passage of this id in memory', { units: [PASSAGE], loaded: true, filled: true }]
  ] as const) {
    describe(`opened from a language ${when}`, () => {
      beforeEach(async () => {
        language('bravo').say(here);
        await shown.push(inAlpha);
      });

      it('says it is not here when the connection drops before its rows came', () => {
        shown.connected(false);
        language('alpha').say({ units: [PASSAGE] });
        expect(shown.top()).toBe('notHere');
      });

      it('waits for its rows with a connection, then draws', () => {
        language('alpha').say({ units: [PASSAGE] });
        expect(shown.top()).toBe('waiting');
        language('alpha').say({ filled: true });
        expect(shown.top()).toBe('waiting');
        language('alpha').say({ loaded: true });
        expect(shown.top()).toBe('ready');
      });

      it('lets the screen say so when that language does not have the passage', () => {
        language('alpha').say({ units: ['template/LUK.1.5-25'] });
        expect(shown.top()).toBe('ready');
      });

      it('asks for the passage once the language lists it, so its rows come before the rest', () => {
        const { asked, say } = language('alpha');
        const before = asked.length;
        say({ units: [PASSAGE] });
        expect(asked.length).toBe(before + 1);
        expect(asked.at(-1)).toContain(PASSAGE);
        // Each later change of the language asks for nothing more.
        say({ filled: true });
        expect(asked.length).toBe(before + 1);
      });
    });
  }
});

it('keeps a screen once its passage was shown, though memory lets go of the passage or another language opens over it', async () => {
  language('bravo').say({ units: [PASSAGE], loaded: true, filled: true });
  await shown.push(inBravo);
  expect(shown.top()).toBe('ready');
  language('bravo').say({ loaded: false });
  expect(shown.top()).toBe('ready');
  await shown.push(inAlpha);
  await shown.pop();
  language('bravo').say({ units: [PASSAGE], filled: true });
  expect(shown.top()).toBe('ready');
});

it('draws a screen that is about no passage at once', async () => {
  await shown.push({ languageId: 'alpha' });
  expect(shown.top()).toBe('ready');
});

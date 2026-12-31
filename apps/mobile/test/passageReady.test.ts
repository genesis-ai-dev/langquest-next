import type { Ctx } from '../src/shell/ctx';

/**
 * Whether a passage's screen may draw, asked again at each draw as the stack's host asks (src/shell/stackHosts.tsx).
 * React is a stand-in that keeps the hook's state from one draw to the next, since the app's own tests render no components.
 */
const react = vi.hoisted(() => ({ slots: [] as unknown[], at: 0 }));
vi.mock('react', () => ({
  useState: (init: unknown) => {
    const k = react.at++;
    if (!(k in react.slots)) react.slots[k] = init;
    return [react.slots[k], (v: unknown) => { react.slots[k] = v; }];
  }
}));

const { usePassageReady } = await import('../src/shell/usePassageReady');

interface Now { open: string; units: string[] | null; loaded?: boolean; filled?: boolean; online?: boolean | null }

/** One draw of the screen of `route`, with the app as `now` says. */
function draw(now: Now, route: Record<string, string> | undefined = { unitId: 'luke-1', languageId: 'alpha' }) {
  react.at = 0;
  const language = {
    languageId: now.open,
    state: now.units && { units: Object.fromEntries(now.units.map((u) => [u, {}])) },
    online: now.online ?? null,
    isLoaded: () => now.loaded ?? false,
    isFilled: () => now.filled ?? false
  };
  return usePassageReady({ language } as unknown as Ctx, route);
}

beforeEach(() => { react.slots = []; });

/** The draws before the other language's passages are listed: Bravo still open, Alpha named with Bravo's state, nothing yet, Alpha empty. */
function openAlphaFromBravo() {
  draw({ open: 'bravo', units: ['mark-1'], loaded: true, filled: true });
  draw({ open: 'alpha', units: ['mark-1'] });
  draw({ open: 'alpha', units: null });
  draw({ open: 'alpha', units: [] });
}

describe('a passage of another language than the open one', () => {
  it('says it is not here when the connection drops before its rows came', () => {
    openAlphaFromBravo();
    expect(draw({ open: 'alpha', units: ['luke-1'], online: false })).toBe('notHere');
  });

  it('waits for its rows with a connection, then draws', () => {
    openAlphaFromBravo();
    expect(draw({ open: 'alpha', units: ['luke-1'], online: true })).toBe('waiting');
    expect(draw({ open: 'alpha', units: ['luke-1'], online: true, filled: true })).toBe('waiting');
    expect(draw({ open: 'alpha', units: ['luke-1'], online: true, filled: true, loaded: true })).toBe('ready');
  });

  it('lets the screen say so when that language never opens or does not have the passage', () => {
    openAlphaFromBravo();
    expect(draw({ open: 'bravo', units: ['mark-1'], loaded: true, filled: true })).toBe('ready');
    expect(draw({ open: 'alpha', units: ['luke-2'], online: true })).toBe('ready');
  });
});

it('waits when the app starts on a passage, before its language has opened', () => {
  draw({ open: 'alpha', units: null });
  expect(draw({ open: 'alpha', units: ['luke-1'], online: false })).toBe('notHere');
});

it('keeps a screen once its passage was shown, though memory lets go of the passage or another language opens over it', () => {
  expect(draw({ open: 'alpha', units: ['luke-1'], loaded: true, filled: true })).toBe('ready');
  expect(draw({ open: 'alpha', units: ['luke-1'], filled: true })).toBe('ready');
  draw({ open: 'bravo', units: ['mark-1'] });
  expect(draw({ open: 'alpha', units: ['luke-1'], filled: true })).toBe('ready');
});

it('draws a screen that is about no passage at once', () => {
  expect(draw({ open: 'alpha', units: null }, undefined)).toBe('ready');
  expect(draw({ open: 'alpha', units: null }, { languageId: 'bravo' })).toBe('ready');
});

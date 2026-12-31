import { emptyLanguageState, type LanguageState } from '@langquest-next/core';
import type { LanguageHandle } from '../src/sync/useLanguage';

/**
 * When the shell asks for the passage on screen (src/shell/usePassagesInMemory.ts). React is a stand-in that keeps refs
 * and runs an effect when what it depends on changed, since the app's own tests render no components.
 */
const react = vi.hoisted(() => ({ slots: [] as unknown[], at: 0 }));
vi.mock('react', () => ({
  useRef: (init: unknown) => (react.slots[react.at++] ??= { current: init }),
  useInsertionEffect: (run: () => void) => run(),
  useEffect: (run: () => void, deps: unknown[]) => {
    const k = react.at++;
    const before = react.slots[k] as unknown[] | undefined;
    react.slots[k] = deps;
    if (!before || deps.some((d, i) => !Object.is(d, before[i]))) run();
  }
}));

const { usePassagesInMemory } = await import('../src/shell/usePassagesInMemory');

it('asks for the passage again once a language new to this phone lists it, so its rows come before the rest', () => {
  const asked: (readonly string[])[] = [];
  const loadUnits = (units: readonly string[]) => { asked.push(units); };
  const draw = (state: LanguageState | null) => {
    react.at = 0;
    usePassagesInMemory({ state, loadUnits } as unknown as LanguageHandle, 'luke-1');
  };
  draw(null);
  expect(asked).toHaveLength(0);
  draw(emptyLanguageState());
  expect(asked).toHaveLength(1);
  const listed = () => {
    const state = emptyLanguageState();
    state.units['luke-1'] = { value: { unitId: 'luke-1', kind: 'passage', label: 'Luke 1', parentUnitId: null, order: 1 } } as unknown as LanguageState['units'][string];
    return state;
  };
  draw(listed());
  expect(asked).toHaveLength(2);
  expect(asked[1]).toContain('luke-1');
  // Each later change of the language asks for nothing more.
  draw(listed());
  expect(asked).toHaveLength(2);
});

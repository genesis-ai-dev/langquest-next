import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * What a nearby hook keeps of the phone's permissions and radios goes stale where the person changes them without
 * leaving the app, so no focus and no return to the front reads them again (2026-12-08):
 * - Android's permission question takes the app to the background, which the hooks do not count as leaving
 *   (`askingForNearby`), and an iPhone's leaves it `inactive`. A hook that keeps the permissions but does not ask
 *   them itself hears each answer (`onPromptAnswered`): the one sharing room did not, and an Android turned on
 *   offline showed "Starting…" for good once it allowed nearby devices on Share nearby's page; the header's
 *   button kept its "needs you" dot there.
 * - Android's quick settings turn Wi-Fi on over the app, which stays in front. A hook that keeps the radios to say
 *   one is off reads them again while one is (`useRadiosRecheck`, 2026-12-01): the header and the room did, but
 *   Share nearby's page and Let someone in kept saying Wi-Fi was off.
 * - Airplane mode takes Wi-Fi and Bluetooth with the internet, over the app. The recheck above runs only once a radio is
 *   known to be off, so a hook that says one is off also reads as the phone goes offline: Share nearby's page did not,
 *   and went on saying "Starting…" (2026-12-23, found by NEAR-001).
 * A read made when the person presses (Join offline, Give the app) is fresh each time and keeps nothing.
 */

const NEARBY = join(import.meta.dirname, '..', 'src', 'nearby');

/** The nearby hooks a phone runs, with their source. */
const hooks = readdirSync(NEARBY)
  .filter((f) => /^use\w+\.(android|ios|native)\.ts$/.test(f))
  .map((file) => ({ file, src: readFileSync(join(NEARBY, file), 'utf8') }));

/** Keeps a permissions read: a check whose answer is stored, not awaited where the person pressed. */
const keepsPermissions = (src: string) => /checkNearbyPermissions\([^)]*\)\.then\(/.test(src);
/** Keeps a radios read: facts whose answer is stored, not awaited where the person pressed. */
const keepsRadios = (src: string) => /\.facts\(\)\.then\(/.test(src);

describe('a nearby hook that keeps the permissions', () => {
  const kept = hooks.filter(({ src }) => keepsPermissions(src));

  it('finds them', () => {
    expect(kept.map((h) => h.file)).toEqual(expect.arrayContaining([
      'useNearbyWhileOpen.native.ts', 'useNearbySwitch.native.ts', 'useNearby.native.ts', 'useLetIn.android.ts'
    ]));
  });

  it.each(kept.filter(({ src }) => !src.includes('askNearbyPermissions(')).map((h) => [h.file, h.src]))(
    '%s asks none itself, so hears every answer', (_file, src) => {
      expect(src).toMatch(/useSyncExternalStore\(onPromptAnswered, promptsAnswered\)/);
    }
  );

  it.each(kept.filter(({ src }) => src.includes('askNearbyPermissions(')).map((h) => [h.file, h.src]))(
    '%s asks itself, and keeps what its prompt answered', (_file, src) => {
      expect(src).toMatch(/afterPrompt\(/);
    }
  );
});

describe('a nearby hook that keeps the radios', () => {
  const kept = hooks.filter(({ file, src }) => file !== 'useRadiosRecheck.native.ts' && keepsRadios(src));

  it('finds them', () => {
    expect(kept.map((h) => h.file)).toEqual(expect.arrayContaining([
      'useNearbyWhileOpen.native.ts', 'useNearbySwitch.native.ts', 'useNearby.native.ts', 'useLetIn.android.ts'
    ]));
  });

  it.each(kept.map((h) => [h.file, h.src]))('%s reads them again while one is off and it is in front', (_file, src) => {
    expect(src).toContain('useRadiosRecheck(');
  });

  it.each(['useNearby.native.ts', 'useNearbySwitch.native.ts'])('%s, which says one is off, reads them as the phone goes offline', (file) => {
    const { src } = kept.find((h) => h.file === file)!;
    // The effect that runs its read, keyed on `offline`.
    expect(src).toMatch(/useEffect\((refresh|read), \[[^\]]*\boffline\b[^\]]*\]\)/);
  });
});

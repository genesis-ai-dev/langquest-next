import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

// The tests Stryker runs: vitest.config.ts without the two that cannot run in its sandbox.
// linesVersion.test.ts hashes passage.ts as written, and the sandbox holds it instrumented,
// so it fails the initial run and with it every nightly mutation run; it holds no mutant.
// stryker.config.json leaves scripts/ out of the sandbox, all but scripts/unit-shards.ts,
// which vitest.config.ts imports. It keeps all of library/ (under 2 MB): core's tests read
// its versifications and FIA's passages, and keeping only the files one test read left the
// next test that read another out (LAN-273, LAN-321). noStoredStatus.test.ts reads supabase/, apps/ and
// packages/sync, which stay out of the sandbox; it scans files and kills no mutant.
//
// Nothing else: Stryker's vitest runner 10.1 supports vitest 5 itself. Under 10.0 this file
// also listed the runner's setup file and loaded a shim that matched test names joined by
// ' ' instead of ' > '. Under 10.1, which joins them by ' > ' itself, that shim made every
// filter match nothing, so from 2026-11-11 every mutant ran no test and the nightly scored
// 0% (decisions.md 167, amended 2026-12-04). scripts/mutation-shards.mjs now fails a run that
// kills nothing.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: [
        '**/node_modules/**',
        'packages/core/test/linesVersion.test.ts',
        'packages/core/test/noStoredStatus.test.ts'
      ]
    }
  })
);

import { defineConfig } from 'vitest/config';
import base from './vitest.config';

// The tests Stryker runs over packages/sync (stryker.sync.config.json): sync's own, and none of the
// rest, so sync's score says what its own tests notice, as core's says of core's.
// Left out, each for its reason:
// - integration.test.ts needs the local stack, and reads server/ and apps/web/worker, which stay out
//   of the sandbox.
// - projectionFingerprint.test.ts tests server/projectionWorker.ts, outside the sandbox.
// - boundary.test.ts scans sync's files for imports; it kills no mutant.
// - fleet.test.ts is the fleet simulation, 20 s of 14 tests, which every mutant in the sync client
//   would rerun; it runs nightly on its own (nightly-fleet).
// - memory/keptMemory.test.ts measures memory in child processes, which Stryker's coverage does not
//   see, so it would only slow the run.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['packages/sync/test/**/*.test.ts'],
    exclude: [
      '**/node_modules/**',
      'packages/sync/test/integration.test.ts',
      'packages/sync/test/projectionFingerprint.test.ts',
      'packages/sync/test/boundary.test.ts',
      'packages/sync/test/fleet.test.ts',
      'packages/sync/test/memory/**'
    ]
  }
});

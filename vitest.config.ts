import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { WeightedSequencer } from './scripts/unit-shards';

// One shard of the guardrails `unit` job (VITEST_COVERAGE_SHARD=1) covers a third of the code, so its
// thresholds would fail; they are checked once, on the shards' merged report (the `coverage` job).
const shard = process.env['VITEST_COVERAGE_SHARD'] === '1';

// Unit tests run in UTC everywhere, as on CI and in cloud threads, where most of them are written. A fixture at
// midnight UTC is the day before west of Greenwich, so the dashboard's local dates failed on a Mac in Eastern time
// and nowhere else (2026-12-16). Set here, before the workers start, so each one inherits it.
process.env['TZ'] = 'UTC';

export default defineConfig({
  resolve: {
    // The nearby and backup entries first: an alias also matches what starts with it and a slash.
    alias: {
      '@langquest-next/core/nearby': fileURLToPath(new URL('./packages/core/src/nearby.ts', import.meta.url)),
      '@langquest-next/core/backup': fileURLToPath(new URL('./packages/core/src/backup.ts', import.meta.url)),
      '@langquest-next/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url))
    }
  },
  test: {
    globals: true,
    // Some suites are CPU-bound (the catalog scan, the library build, the fleet): a second or two alone, past
    // vitest's 5 s default on a busy CI runner or a Mac running other builds, where they failed as timeouts
    // (2026-10-14). A test that truly hangs still fails, after 30 s.
    testTimeout: 30_000,
    include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts', 'scripts/**/*.test.ts', 'e2e/**/*.test.ts'],
    // `--shard` splits by weight, so the slow files do not share a runner (scripts/unit-shards.ts).
    sequence: { sequencer: WeightedSequencer },
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json-summary', 'lcov'],
      reportsDirectory: 'coverage',
      include: [
        'packages/core/src/**',
        'packages/sync/src/**',
        'packages/v2-import/src/**',
        'packages/own-content/src/**',
        'apps/mobile/src/**',
        'apps/web/worker/**',
        'scripts/**'
      ],
      exclude: [
        // Folders' READMEs (apps/mobile/src/server/README.md): not code, and parsing them prints a stack.
        '**/*.md',
        '**/*.test.{ts,tsx}',
        '**/*.d.ts',
        '**/tsconfig.json',
        '**/generated/**',
        '**/*.generated.*',
        'apps/mobile/src/shell/flow.ts',
        'scripts/**/*.{sh,mjs}',
        'scripts/fleet/**',
        'scripts/bench/**'
      ],
      thresholds: shard ? undefined : {
        'packages/core/src/**': { lines: 95, branches: 83, functions: 92, statements: 90 },
        'packages/sync/src/**': { lines: 95, branches: 85, functions: 91, statements: 92 },
        'packages/v2-import/src/**': { lines: 76, branches: 66, functions: 67, statements: 73 },
        'packages/own-content/src/**': { lines: 90, branches: 70, functions: 86, statements: 83 },
        // Screen models (docs/testing.md layer 3): pure, so they stay covered. model.ts and <thing>Model.ts under apps/mobile/src.
        'apps/mobile/src/**/{model,*Model}.ts': { lines: 88, branches: 79, functions: 87, statements: 86 }
      }
    }
  }
});

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  byTarget, coreFiles, FELL_POINTS, fileScores, mergeReports, mutationScore, mutationVerdict, scoreDetail, shardConfig, shardOf, SLOW_SECONDS, targetFiles, TARGETS
} from './mutation-shards.mjs';

describe('the nightly mutation shards', () => {
  it('deal every core file to exactly one shard', () => {
    const files = coreFiles() as string[];
    const dealt = [1, 2, 3, 4].flatMap((i) => shardOf(files, i, 4) as string[]);
    expect(dealt.sort()).toEqual([...files].sort());
    expect(new Set(dealt).size).toBe(files.length);
  });

  it('leave out declaration files, as Stryker does', () => {
    expect((coreFiles() as string[]).some((p) => p.endsWith('.d.ts'))).toBe(false);
    expect(coreFiles()).toContain('packages/core/src/reducer.ts');
  });

  it('give each of the two slowest files a shard of its own, and the rest end about together', () => {
    const files = coreFiles() as string[];
    const shards = [1, 2, 3, 4].map((i) => shardOf(files, i, 4) as string[]);
    expect(shards.filter((s) => s.length === 1).flat().sort()).toEqual(['packages/core/src/passage.ts', 'packages/core/src/validate.ts']);
  });

  it('give sync its slowest file, syncClient.ts, a shard of its own, and deal every sync file once', () => {
    const files = targetFiles('sync') as string[];
    const n = TARGETS.sync.shards;
    const shards = Array.from({ length: n }, (_, i) => shardOf(files, i + 1, n) as string[]);
    expect(shards.filter((s) => s.length === 1).flat()).toEqual(['packages/sync/src/syncClient.ts']);
    expect(shards.flat().sort()).toEqual([...files].sort());
  });

  it("run in the workflow as the shards each package's target names", () => {
    const yml = readFileSync(new URL('../.github/workflows/guardrails.yml', import.meta.url), 'utf8');
    const rows = [...yml.matchAll(/- \{ target: (\w+), shard: (\d+), of: (\d+), config: ([\w.]+),/g)].map((m) => `${m[1]} ${m[2]}/${m[3]} ${m[4]}`);
    const want = Object.entries(TARGETS).flatMap(([name, t]) => Array.from({ length: t.shards }, (_, i) => `${name} ${i + 1}/${t.shards} ${t.config}`));
    expect(rows).toEqual(want);
  });

  it('list only files that still exist', () => {
    const all = Object.keys(TARGETS).flatMap((t) => targetFiles(t) as string[]);
    expect(Object.keys(SLOW_SECONDS).filter((f) => !all.includes(f))).toEqual([]);
  });

  it('give each shard its own incremental file and reports, and four workers', () => {
    const c = shardConfig({ mutate: ['packages/core/src/**/*.ts'], concurrency: 7, reporters: ['clear-text', 'progress', 'json'] }, ['x.ts'], 'sync', 3);
    expect(c).toMatchObject({
      mutate: ['x.ts'], concurrency: 4, incrementalFile: '.stryker-tmp/incremental-sync-3.json',
      jsonReporter: { fileName: 'reports/mutation/sync-shard-3/mutation.json' }, reporters: ['clear-text', 'progress-append-only', 'json']
    });
  });

  it('let no shard break alone: the floor is over the whole package, checked when they merge', () => {
    const c = shardConfig({ thresholds: { high: 80, low: 60, break: 50 } }, ['x.ts'], 'core', 1);
    expect(c.thresholds).toEqual({ high: 80, low: 60, break: null });
  });

  it('fail a night that killed no mutant, whatever the floor', () => {
    const none = { Killed: 0, Timeout: 0, Survived: 16970, NoCoverage: 1570, score: 0 };
    expect(mutationVerdict(none, 50)).toMatch(/no mutant was killed/);
    expect(mutationVerdict(none, undefined)).toMatch(/no mutant was killed/);
  });

  it('fail a score under the floor, and pass one at or over it', () => {
    const at = (score: number) => ({ Killed: 10, Timeout: 0, Survived: 10, NoCoverage: 0, score });
    expect(mutationVerdict(at(49.9), 50)).toMatch(/under the floor of 50%/);
    expect(mutationVerdict(at(50), 50)).toBeNull();
    expect(mutationVerdict(at(12), undefined)).toBeNull();
  });

  it("keep each package's floor in its Stryker config, where a whole run on a laptop reads it too", () => {
    for (const t of Object.values(TARGETS)) {
      const config = JSON.parse(readFileSync(new URL(`../${t.config}`, import.meta.url), 'utf8'));
      expect(config.thresholds.break, t.config).toBeGreaterThan(0);
      expect(config.mutate[0], t.config).toBe(`${t.source}/**/*.ts`);
    }
  });

  it('merge the shards into one report and score it over all of them', () => {
    const m = (status: string) => ({ id: status, status });
    const merged = mergeReports([
      { schemaVersion: '1', thresholds: { high: 80, low: 60 }, files: { 'a.ts': { mutants: [m('Killed'), m('Survived')] } } },
      { schemaVersion: '1', thresholds: { high: 80, low: 60 }, files: { 'b.ts': { mutants: [m('Timeout'), m('NoCoverage'), m('Ignored')] } } }
    ]);
    expect(Object.keys(merged.files)).toEqual(['a.ts', 'b.ts']);
    expect(merged.testFiles).toEqual({});
    expect(mutationScore(merged)).toEqual({ Killed: 1, Timeout: 1, Survived: 1, NoCoverage: 1, score: 50 });
    expect(() => mergeReports([])).toThrow(/no shard/);
  });

  it('split one report by package, by where each file lives', () => {
    const file = { mutants: [{ id: '1', status: 'Killed' }] };
    const split = byTarget({ schemaVersion: '1', files: { 'packages/core/src/a.ts': file, 'packages/sync/src/b.ts': file, 'apps/x.ts': file } });
    expect(Object.keys(split.core!.files)).toEqual(['packages/core/src/a.ts']);
    expect(Object.keys(split.sync!.files)).toEqual(['packages/sync/src/b.ts']);
    expect(byTarget({ files: { 'packages/core/src/a.ts': file } })).not.toHaveProperty('sync');
  });

  it("score each file over the mutants a test could notice, leaving out a file with none", () => {
    const m = (status: string) => ({ id: status, status });
    expect(fileScores({ files: {
      'a.ts': { mutants: [m('Killed'), m('Timeout'), m('Survived'), m('NoCoverage'), m('Ignored'), m('CompileError')] },
      'b.ts': { mutants: [m('Ignored')] }
    } })).toEqual({ 'a.ts': { score: 50, mutants: 4 } });
  });
});

describe('the line a mutation night leaves', () => {
  const files = (entries: [string, number, number][]) => Object.fromEntries(entries.map(([f, score, mutants]) => [f, { score, mutants }]));
  const floors = { core: 72, sync: 66 };

  it("says each package's score and floor, and nothing more on a first night", () => {
    const now = { at: '2026-12-15T03:00:00Z', targets: { core: { score: 75.1, files: {} }, sync: { score: 70.4, files: {} } } };
    expect(scoreDetail(now, null, floors)).toBe('Core 75.1% (floor 72%). Sync 70.4% (floor 66%).');
  });

  it('says how each moved since the night before, and names the files that fell or came in weak', () => {
    const prior = { at: '2026-12-14T03:00:00Z', targets: {
      core: { score: 74.2, files: files([['packages/core/src/changes.ts', 47.8, 245], ['packages/core/src/hlc.ts', 59.5, 84], ['packages/core/src/tiny.ts', 90, 5]]) }
    } };
    const now = { at: '2026-12-15T03:00:00Z', targets: {
      core: { score: 75.1, files: files([
        ['packages/core/src/changes.ts', 40.1, 245], // fell 7.7
        ['packages/core/src/hlc.ts', 59.5 - FELL_POINTS + 0.1, 84], // fell under five points
        ['packages/core/src/tiny.ts', 20, 5], // fell, but too few mutants to say
        ['packages/core/src/fresh.ts', 31, 40], // new, under the floor
        ['packages/core/src/fine.ts', 90, 40] // new, over it
      ]) },
      sync: { score: 70.4, files: files([['packages/sync/src/syncClient.ts', 10, 900]]) }
    } };
    expect(scoreDetail(now, prior, floors)).toBe(
      'Core 75.1% (+0.9 since 2026-12-14; floor 72%). Sync 70.4% (floor 66%). ' +
      'Fell 5 points or more: changes.ts 47.8% → 40.1% (core). New and under the floor: fresh.ts 31% (core).'
    );
  });

  it('says a fall as a fall, and no change as none', () => {
    const at = (score: number) => ({ at: '2026-12-14T03:00:00Z', targets: { core: { score, files: {} } } });
    expect(scoreDetail(at(73), at(74.2), floors)).toBe('Core 73% (−1.2 since 2026-12-14; floor 72%).');
    expect(scoreDetail(at(73), at(73), floors)).toBe('Core 73% (±0 since 2026-12-14; floor 72%).');
  });

  it('names five files in a list, and counts the rest', () => {
    const many = Array.from({ length: 7 }, (_, i) => `packages/core/src/f${i}.ts`);
    const prior = { at: '2026-12-14', targets: { core: { score: 80, files: files(many.map((f) => [f, 90, 50])) } } };
    const now = { at: '2026-12-15', targets: { core: { score: 70, files: files(many.map((f, i) => [f, 80 - i, 50])) } } };
    expect(scoreDetail(now, prior, floors)).toMatch(/Fell 5 points or more: f6\.ts 90% → 74% \(core\), f5\.ts .*, f2\.ts 90% → 78% \(core\) and 2 more\.$/);
  });

  it('every package is mutated from its own source, and sync leaves its test helpers alone', () => {
    expect(targetFiles('sync')).toContain('packages/sync/src/syncClient.ts');
    expect((targetFiles('sync') as string[]).some((f) => f.includes('/testing/'))).toBe(false);
    expect(() => targetFiles('toString')).toThrow(/no mutation target/);
  });
});

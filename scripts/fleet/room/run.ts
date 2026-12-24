/**
 * Rooms of phones sharing nearby with no internet, on simulated time, set from field records
 * (docs/fleet-simulation.md, Rooms).
 *
 *   npm run fleet:room -- --list
 *   npm run fleet:room -- fieldTest --timeline
 *   npm run fleet:room -- team --phones=5 --seeds=20
 */
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { ROOMS } from './scenarios';
import { linesOf, summaryOf } from './report';
import { World, type RoomResult, type SessionSeen } from './world';

const args = process.argv.slice(2);
const flags = new Map(args.filter((a) => a.startsWith('--')).map((a) => {
  const [k, v] = a.slice(2).split('=');
  return [k, v ?? 'true'] as const;
}));
const name = args.find((a) => !a.startsWith('--'));
const room = name ? ROOMS[name] : undefined;
if (!room) {
  console.log('Rooms (npm run fleet:room -- <name> [--knob=value ...] [--seeds=n] [--seed=first] [--timeline] [--json=path]):\n');
  for (const [k, r] of Object.entries(ROOMS)) console.log(`  ${k.padEnd(12)} ${r.summary}\n  ${''.padEnd(12)} ${Object.entries(r.defaults).map(([a, b]) => `--${a}=${b}`).join(' ')}\n`);
  process.exit(flags.has('list') ? 0 : 1);
}
const knobs = { ...room.defaults };
for (const [k, v] of flags) if (k in knobs) knobs[k] = Number(v);
const seeds = Number(flags.get('seeds') ?? 1);
const first = Number(flags.get('seed') ?? 1);
const results: RoomResult[] = [];
const min = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;
// Many rooms go to a few processes at once, each a share of the seeds: half the cores, so the computer stays usable.
const jobs = flags.has('timeline') ? 1 : Math.min(seeds, Number(flags.get('jobs') ?? Math.max(1, Math.floor(availableParallelism() / 2))));
if (jobs > 1) {
  const dir = mkdtempSync(join(tmpdir(), 'fleet-room-'));
  const rest = process.argv.slice(2).filter((a) => !/^--(seeds?|json|jobs|each)(=|$)/.test(a));
  const shares = Array.from({ length: jobs }, (_, j) => ({ from: first + Math.floor((j * seeds) / jobs), to: first + Math.floor(((j + 1) * seeds) / jobs), out: join(dir, `${j}.json`) }));
  await Promise.all(shares.map((x) => new Promise<void>((done, failed) => {
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1], ...rest, `--seed=${x.from}`, `--seeds=${x.to - x.from}`, '--jobs=1', `--json=${x.out}`], { stdio: ['ignore', 'ignore', 'inherit'] });
    child.on('exit', () => done());
    child.on('error', failed);
  })));
  for (const x of shares) results.push(...(JSON.parse(readFileSync(x.out, 'utf8')) as { results: RoomResult[] }).results);
  if (flags.has('each')) for (const r of results) console.log(linesOf(r).join('\n'));
} else for (let seed = first; seed < first + seeds; seed++) {
  const seen: SessionSeen[] = [];
  const world = new World({ ...room.world(knobs, seed), onSession: (s) => seen.push(s) });
  const r = await world.run();
  results.push(r);
  if (flags.has('timeline')) for (const s of seen) console.log(`${min(s.atMs).padStart(7)}  ${s.phone.padEnd(8)} with ${String(s.with).padEnd(8)} ${s.how.padEnd(14)} ${String(s.link).padEnd(12)} ${Math.round(s.ms / 1000)} s  files ${s.filesGot}  docs ${s.docsGot}  recordings ${s.recordingsGot}`);
  if (seeds === 1 || flags.has('each')) console.log(linesOf(r).join('\n'));
}
if (seeds > 1) console.log(summaryOf(results).join('\n'));
const out = flags.get('json');
if (out) writeFileSync(out, JSON.stringify({ name, knobs, results }, null, 1));
process.exit(results.some((r) => r.errors.length > 0) ? 1 : 0);

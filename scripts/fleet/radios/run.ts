/**
 * A room of phones that share nearby on real Android radios: the app's own room, session and radio adapter here, its own
 * Kotlin on emulators (docs/fleet-simulation.md, Real radios).
 *
 *   scripts/fleet/radios/emulators.sh build && scripts/fleet/radios/emulators.sh up <avd>:5580 ... && scripts/fleet/radios/emulators.sh put 5580 ...
 *   npm run fleet:radios -- 5580 5582 5584 --files=40 --turnS=30
 */
import { registerHooks } from 'node:module';
import { PERSON, PHONES } from '../room/field';
import { linesOf } from '../room/report';
import { World, type SessionSeen } from '../room/world';
import { Emulator, type RadioCall } from './emulator';
import { EmulatorRadios, WallClock } from './radios';

const args = process.argv.slice(2);
const ports = args.filter((a) => /^\d+$/.test(a)).map(Number);
const knobs = {
  files: 40, fileKb: 1200, docKb: 60, records: 0, turnS: 30, yieldS: 25, waitAgainS: 4, lookUpS: 45, fileSlowKb: 100, limitMin: 10, seed: 1,
  /** The links the phones say they have: 2 Wi-Fi Direct and all below, 1 a hotspot, 0 Bluetooth alone. */
  links: 2,
  /** A phone then taking files goes: `goneAtS` when, `stopped` 1 for LangQuest closed, 0 for the whole phone off at once with nothing said, as when its battery ends or it is carried away. */
  goneAtS: 0, stopped: 0,
  /** 1: every call to the radios is printed. */
  all: 0,
  /** 1: the same room on the simulator's radios and time instead, to compare. */
  modelled: 0
};
for (const a of args) {
  if (!a.startsWith('--')) continue;
  const [k, v] = a.slice(2).split('=') as [keyof typeof knobs, string | undefined];
  if (!(k in knobs) || !Number.isFinite(Number(v ?? NaN))) throw new Error(`not a setting and its number: ${a} (one of ${Object.keys(knobs).join(', ')})`);
  knobs[k] = Number(v);
}
if (ports.length < 2) throw new Error('name two emulators or more by port: npm run fleet:radios -- 5580 5582 5584');

// The adapter's file asks Expo for the native module, which only a phone has.
registerHooks({
  resolve: (name, context, next) => (name === 'expo' ? { url: new URL('./noExpo.ts', import.meta.url).href, shortCircuit: true } : next(name, context))
});
const { nearbyRadioOver } = await import('../../../apps/mobile/src/nearby/nearbyLink.native');

const caps: Record<string, boolean> = { ...(knobs.links < 2 ? { directByName: false } : {}), ...(knobs.links < 1 ? { hotspot: false, joinHotspot: false } : {}) };
const phones = new Map(ports.map((port, i) => [`phone${i + 1}`, new Emulator(port, caps)]));
if (!knobs.modelled) await Promise.all([...phones.values()].map((p) => p.open()));
const size = knobs.fileKb * 1000;
if (!knobs.modelled) await Promise.all([...phones.values()].map((p) => p.prepare([size])));

const began = performance.now();
const at = (ms = performance.now()) => ((ms - began) / 1000).toFixed(1).padStart(7);
const calls: (RadioCall & { phone: string })[] = [];
const quiet = new Set(['send', 'receive', 'updateFind', 'configureLinks', 'deleteFile', 'capabilities', 'holdScan', 'holdSalt', 'sendFile', 'receiveFile', 'secure', 'sendOpening', 'receiveOpening', 'makeFile', 'stopFind', 'startFind', 'closeLink', 'takeDown']);
for (const [phone, p] of phones) {
  p.wentAlone = () => {
    console.error(`${at()}  ${phone}: the test app ended by itself, so this run says nothing (adb logcat says why)`);
    process.exit(2);
  };
  p.onCall((c) => {
    calls.push({ ...c, phone });
    if (knobs.all || c.code || !quiet.has(c.cmd)) console.log(`${at(c.atMs)}  ${phone}  ${c.cmd} ${Math.round(c.ms)} ms${c.code ? `  ${c.code}` : ''}`);
  });
  p.onEvent('onFindError', ((e: { code: string }) => { console.log(`${at()}  ${phone}  finding failed: ${e.code}`); }) as (body: never) => void);
  let heard = -Infinity;
  // Once in ten seconds: enough to see which phones hear nothing.
  p.onEvent('onFound', () => {
    if (performance.now() - heard < 10_000) return;
    heard = performance.now();
    console.log(`${at()}  ${phone}  hears someone`);
  });
  p.onEvent('onPipe', () => { console.log(`${at()}  ${phone}  a pipe came`); });
  p.onEvent('onLinkDown', ((e: { linkId: string; code: string }) => { console.log(`${at()}  ${phone}  ${e.linkId} went: ${e.code}`); }) as (body: never) => void);
}
const air = new EmulatorRadios(phones, nearbyRadioOver, (id) => {
  // `adb` takes a moment, so what the others see is timed from their own last word of it.
  console.log(`${at()}  *** ${id}: ${knobs.stopped ? 'LangQuest is closed' : 'the phone is gone'}`);
  void phones.get(id)!.vanish(knobs.stopped === 1).catch(() => undefined);
});
const patient = { ...PERSON, patienceMs: [Infinity, Infinity] as [number, number] };
const world = new World({
  seed: knobs.seed, files: Array.from({ length: knobs.files }, () => size), filesPerDoc: 18, docKb: knobs.docKb, docsNobodyHas: 20, recordingBytes: 300_000, limitMs: knobs.limitMin * 60_000,
  ...(knobs.modelled ? {} : { real: { time: new WallClock(), air } }), ...(knobs.goneAtS > 0 ? { oneLeavesAtMs: knobs.goneAtS * 1000, leavesInAnySession: knobs.links === 0 } : {}),
  session: { turnMs: knobs.turnS * 1000, fileSlowest: knobs.fileSlowKb * 1000 },
  room: { tunables: { waitAgainMs: knobs.waitAgainS * 1000, yieldMs: knobs.yieldS * 1000, lookUp: { onMs: 6_000, everyMs: knobs.lookUpS * 1000 } } },
  phones: [...phones.keys()].map((id, i) => ({
    id, model: PHONES.android, person: patient, files: i === 0 ? Array.from({ length: knobs.files }, (_, k) => k) : [], docs: i === 0 ? Array.from({ length: Math.ceil(knobs.files / 18) }, (_, k) => k) : [],
    records: knobs.records, comesAtMs: i * 1_000
  })),
  onSession: (s: SessionSeen) => { console.log(`${knobs.modelled ? (s.atMs / 1000).toFixed(1).padStart(7) : at()}  ${s.phone}  session with ${String(s.with)} over ${String(s.link)}: ${s.how} after ${Math.round(s.ms / 1000)} s, files ${s.filesGot}, documents ${s.docsGot}, recordings ${s.recordingsGot}`); }
});
const result = await world.run();
console.log(linesOf(result).join('\n'));
const middle = (xs: number[], p: number) => Math.round(xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0);
for (const cmd of ['openPipe', 'host', 'join', 'receiveFile']) {
  const all = calls.filter((c) => c.cmd === cmd);
  const good = all.filter((c) => !c.code).map((c) => c.ms);
  const codes = all.flatMap((c) => (c.code ? [c.code] : []));
  if (all.length) console.log(`  ${cmd}: ${good.length} went through, middle ${middle(good, 0.5)} ms, p90 ${middle(good, 0.9)}, worst ${middle(good, 1)}${codes.length ? `; failed ${codes.length}: ${[...new Set(codes)].map((c) => `${c} ${codes.filter((x) => x === c).length}`).join(', ')}` : ''}`);
}
if (!knobs.modelled) {
  // A phone that went answers nothing.
  await Promise.race([Promise.all([...phones.values()].map((p) => p.call('stopAll').catch(() => undefined))), new Promise((done) => { setTimeout(done, 2_000); })]);
  for (const p of phones.values()) p.close();
}
process.exit(result.errors.length > 0 ? 1 : 0);

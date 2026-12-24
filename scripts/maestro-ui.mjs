#!/usr/bin/env node
/**
 * The UI test suite's phone flows (docs/ui-test-suite, decisions.md 95):
 *
 *   npm run test:ui:phone -- --platform ios|android [--device <udid|serial>]
 *     [--app build|dev] [--port 8095] [--tags p0,auth] [--exclude-tags rec]
 *     [--label run] [--reuse-world] [--flow <file>]... [--shards N]
 *     [--voice | --mic] [--wrapped] [--quarantine]
 *
 * Flows a run cannot hold are skipped, and the run says which and why
 * (scripts/maestro-plan.mjs): flows tagged `voice` need a microphone signal
 * (--voice loops e2e/fixtures/voice.wav into the host input; --mic says the
 * input already carries voice, as on a device with a person speaking),
 * `android-only` flows need Android (its airplane mode, or the disguise),
 * and `wrapped` flows
 * need a step from outside mid-run (--wrapped, and their headers say which),
 * and `quarantine` flows fail without a product cause (--quarantine runs them).
 * Flows named with --flow run as asked.
 *
 * When Maestro's driver on the phone stops, the flow it stopped at and those
 * after it get no result. The run then starts a new driver for them, up to
 * three times, and puts their results in report.xml (scripts/maestro-plan.mjs,
 * decision 208); driver.json says where the driver stopped, report-first.xml
 * is the report as the first start left it. Not with --shards.
 *
 * --shards N runs the flows across N devices (name each with a repeated
 * --device; an iOS run with none uses N booted simulators), through Maestro's
 * --shard-split. Maestro keeps flowsOrder only inside one shard, so the flows
 * config.yaml orders run first, in order, on the first device; the rest are
 * split across all N. --voice (macOS) loops e2e/fixtures/voice.wav
 * into a virtual audio device for the run (the Maestro section of
 * docs/ui-test-suite/README.md).
 *
 * Builds a fresh fixture world on the local stack (e2e/ui/fixture.ts),
 * hands its accounts and passages to Maestro as variables, and runs
 * apps/mobile/test/maestro on the test build installed on the device
 * (`npm run test:ui:build`, its JavaScript inside). With `--app dev` it runs
 * on a dev client instead, loading this checkout's code from Metro on --port
 * (start it with `npm start -w mobile -- --dev-client --port 8095`). Results
 * go to e2e/results/maestro/<platform>/<label>/.
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { flowTags, NEW_DRIVERS, plannedSkips, reportCases, skippedFlows, skipReport, withNewDrivers } from './maestro-plan.mjs';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const args = process.argv.slice(2);
const value = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};
const all = (name) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] ? [args[i + 1]] : []));

const platform = value('platform', 'ios');
if (!['ios', 'android'].includes(platform)) throw new Error('--platform is ios or android');
const port = value('port', '8095');
/**
 * The booted simulator, for an iOS run given no device. Without one Maestro
 * picks the first device it finds, which is the Android emulator when both
 * are running: an "iOS" run then tests whatever Android build is installed.
 */
function bootedSimulators() {
  const r = spawnSync('xcrun', ['simctl', 'list', 'devices', 'booted', '-j'], { encoding: 'utf8' });
  return Object.values(JSON.parse(r.stdout || '{}').devices ?? {}).flat().filter((d) => d.state === 'Booted').map((d) => d.udid);
}
const shards = Number(value('shards', '1'));
if (!Number.isInteger(shards) || shards < 1) throw new Error('--shards is a whole number of devices');
function pickDevices() {
  const named = all('device');
  if (named.length) return named;
  if (platform === 'android') return shards > 1 ? [] : ['emulator-5554'];
  if (process.env.UI_IOS_DEVICE && shards === 1) return [process.env.UI_IOS_DEVICE];
  const booted = bootedSimulators();
  if (booted.length !== shards) throw new Error(`${booted.length} simulators are booted but ${shards} wanted: name them with --device <udid> (or UI_IOS_DEVICE)`);
  return booted;
}
const devices = pickDevices();
if (devices.length !== shards) throw new Error(`--shards ${shards} needs ${shards} devices named with --device (got ${devices.length})`);
const device = devices[0];
const results = join(root, 'e2e/results/maestro', platform, value('label', 'run'));
mkdirSync(results, { recursive: true });

function run(cmd, cmdArgs, opts = {}) {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: 'inherit', ...opts });
  return r.status ?? 1;
}

// The emulator reaches this machine's Metro, Supabase and Worker through adb reverse.
// adbd runs as root so the offline watcher below can use iptables.
if (platform === 'android') {
  for (const dev of devices) {
    run('adb', ['-s', dev, 'root'], { stdio: 'ignore' });
    run('adb', ['-s', dev, 'wait-for-device']);
    for (const p of [port, '54421', '8787']) run('adb', ['-s', dev, 'reverse', `tcp:${p}`, `tcp:${p}`]);
  }
}

// Animations off while the run lasts, as Android's guidance for UI tests has
// it, and put back as they were when it ends. Maestro reads the screen once it
// is idle, and a screen that animates every frame (the header's sync ring
// during a transfer) is never idle, so a check comes late: after a 9-second
// clip has finished, or a toast has gone. React Native reads a zero
// transition scale as Reduce Motion, which the app honours.
const ANIMATION_SCALES = ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'];
if (platform === 'android') for (const dev of devices) {
  const setting = (...a) => spawnSync('adb', ['-s', dev, 'shell', 'settings', ...a], { encoding: 'utf8' });
  const before = ANIMATION_SCALES.map((s) => setting('get', 'global', s).stdout.trim());
  for (const s of ANIMATION_SCALES) setting('put', 'global', s, '0');
  process.on('exit', () => ANIMATION_SCALES.forEach((s, i) => {
    const was = before[i];
    if (was && was !== 'null') setting('put', 'global', s, was); else setting('delete', 'global', s);
  }));
}

// Accessibility's "Time to take action" at 10 s while the run lasts, and put
// back as it was. A toast shows 3.5 s unless this asks for longer (decision 159),
// and Maestro, which reads the screen once it is idle, often reads it after a
// 3.5 s toast has gone on an emulator: its Back or tap settles in about 4 s.
const UI_TIMEOUTS = ['accessibility_interactive_ui_timeout_ms', 'accessibility_non_interactive_ui_timeout_ms'];
if (platform === 'android') for (const dev of devices) {
  const setting = (...a) => spawnSync('adb', ['-s', dev, 'shell', 'settings', ...a], { encoding: 'utf8' });
  const before = UI_TIMEOUTS.map((s) => setting('get', 'secure', s).stdout.trim());
  for (const s of UI_TIMEOUTS) setting('put', 'secure', s, '10000');
  process.on('exit', () => UI_TIMEOUTS.forEach((s, i) => {
    const was = before[i];
    if (was && was !== 'null') setting('put', 'secure', s, was); else setting('delete', 'secure', s);
  }));
}

// The on-screen keyboard shows while the run lasts, as on a phone, even on an
// emulator with a hardware keyboard (CI's, hw.keyboard=yes), and is put back as
// it was. Android 16 leaves it off there, and Maestro's hideKeyboard is a
// plain Back: with no keyboard up, it closed the sheet the flow was typing in
// (P0-coordinator-ask-override, JRN-006, PASS-068, ACCT-057 and
// P0-signout-handover on an Android 16.1 emulator, 2026-12-09).
if (platform === 'android') for (const dev of devices) {
  const setting = (...a) => spawnSync('adb', ['-s', dev, 'shell', 'settings', ...a], { encoding: 'utf8' });
  const was = setting('get', 'secure', 'show_ime_with_hard_keyboard').stdout.trim();
  setting('put', 'secure', 'show_ime_with_hard_keyboard', '1');
  process.on('exit', () => {
    if (was && was !== 'null') setting('put', 'secure', 'show_ime_with_hard_keyboard', was); else setting('delete', 'secure', 'show_ime_with_hard_keyboard');
  });
}

// A memory card in the emulator while the run lasts, for the kept copy of a backup (BKUP-006): the emulator's own
// card does not count as one that can be taken out, and the app keeps its copy only on such a card. Android makes it up
// (`sm set-virtual-disk`), empty and formatted as a phone formats a new one, and it goes with the run. A phone that is no
// emulator, or has one already, is left as it is; without a card, only the flow that needs it fails.
if (platform === 'android') for (const dev of devices.filter((d) => d.startsWith('emulator-'))) {
  const sm = (...a) => (spawnSync('adb', ['-s', dev, 'shell', 'sm', ...a], { encoding: 'utf8' }).stdout ?? '').trim();
  const until = (look) => {
    for (let i = 0; i < 30; i++) {
      const found = look();
      if (found) return found;
      spawnSync('sleep', ['1']);
    }
    return null;
  };
  if (/mounted/.test(sm('list-volumes', 'public'))) continue;
  sm('set-virtual-disk', 'true');
  process.on('exit', () => { sm('set-virtual-disk', 'false'); });
  const disk = until(() => sm('list-disks').split(/\s+/)[0]);
  if (disk) sm('partition', disk, 'public');
  if (!disk || !until(() => /mounted/.test(sm('list-volumes', 'public')))) console.log(`No memory card could be made on ${dev}: BKUP-006 will fail`);
}

// Reduce Motion on in the simulator while the run lasts, as Android's zero
// animation scales are, and put back as it was. XCUITest reads the screen once
// the app is idle, and a toast's bar running down kept it busy until the toast
// had gone (decision 159). Each flow's clean start reads the setting afresh.
if (platform === 'ios') for (const dev of devices) {
  const defaults = (...a) => spawnSync('xcrun', ['simctl', 'spawn', dev, 'defaults', a[0], 'com.apple.Accessibility', 'ReduceMotionEnabled', ...a.slice(1)], { encoding: 'utf8' });
  const was = defaults('read');
  defaults('write', '-bool', 'true');
  process.on('exit', () => {
    if (was.status === 0) defaults('write', '-bool', was.stdout.trim() === '1' ? 'true' : 'false');
    else defaults('delete');
  });
}

// AutoFill Passwords off in the simulator while the run lasts, and put back as
// it was (Settings → General → AutoFill & Passwords). iOS offers to save each
// password typed on Sign In, and its "Save Password?" box covers the app, which
// Maestro then cannot read past. sign-in.yaml waits 30 s for the box, but once
// it came minutes later, over the Map's keyboard, and the next tap found
// nothing (P0-coordinator-ask-override, iOS nightly 2026-12-19, LAN-553).
if (platform === 'ios') for (const dev of devices) {
  const defaults = (...a) => spawnSync('xcrun', ['simctl', 'spawn', dev, 'defaults', a[0], 'com.apple.WebUI', 'AutoFillPasswords', ...a.slice(1)], { encoding: 'utf8' });
  const was = defaults('read');
  defaults('write', '-bool', 'false');
  process.on('exit', () => {
    if (was.status === 0) defaults('write', '-bool', was.stdout.trim() === '1' ? 'true' : 'false');
    else defaults('delete');
  });
}

// Airplane mode does not cut adb reverse ports, and a connection already open
// through one stays open, so a flow that "goes offline" with setAirplaneMode
// would still reach the local server. While the run lasts, a watcher rejects
// the phone's traffic to the Supabase and Worker ports (iptables, in the
// emulator) when it is in airplane mode and lets it through when it is not.
// Metro's port stays open.
//
// It checks rather than trusts: while airplane mode is on, every look makes
// sure each rule is there (iptables -C) and puts back one that is not. As
// airplane mode comes on, Android's netd rewrites its own rules and holds
// iptables' lock, so a rule put in then can fail (-w waits for the lock); a
// rule that once failed was never tried again, and the phone sent a note made
// "offline" (P0-signout-handover, Android nightly 2026-11-30, LAN-349). A look
// that cannot read airplane mode changes nothing, and none of it can stop the
// watcher.
const OFFLINE_PORTS = ['54421', '8787'];
const offlineRule = (p) => ['OUTPUT', '-p', 'tcp', '-d', '127.0.0.1', '--dport', p, '-j', 'REJECT', '--reject-with', 'tcp-reset'];
if (platform === 'android') for (const device of devices) {
  const script = `
    const { spawnSync } = require('node:child_process');
    const dev = ${JSON.stringify(device)}, ports = ${JSON.stringify(OFFLINE_PORTS)};
    const rules = ${JSON.stringify(Object.fromEntries(OFFLINE_PORTS.map((p) => [p, offlineRule(p)])))};
    let cut = false;
    const adb = (...a) => {
      const r = spawnSync('adb', ['-s', dev, ...a], { encoding: 'utf8', timeout: 10000 });
      return { ok: r.status === 0, out: (r.stdout ?? '').trim() };
    };
    const iptables = (op, p) => adb('shell', 'iptables', '-w', op, ...rules[p]).ok;
    const look = () => {
      const mode = adb('shell', 'settings', 'get', 'global', 'airplane_mode_on');
      if (!mode.ok || !['0', '1', 'null'].includes(mode.out)) return;
      if (mode.out === '1') {
        for (const p of ports) if (!iptables('-C', p)) iptables('-I', p);
        cut = true;
      } else if (cut) {
        for (const p of ports) for (let i = 0; i < 3 && iptables('-C', p); i++) iptables('-D', p);
        cut = false;
      }
    };
    setInterval(() => { try { look(); } catch {} }, 400);
  `;
  const watcher = spawn(process.execPath, ['-e', script], { stdio: 'ignore' });
  process.on('exit', () => {
    watcher.kill();
    // Leave nothing rejected behind (a rule may be there once or not at all).
    for (const p of OFFLINE_PORTS) {
      for (let i = 0; i < 3; i++) spawnSync('adb', ['-s', device, 'shell', 'iptables', '-w', '-D', ...offlineRule(p)], { stdio: 'ignore' });
    }
  });
}

// A fresh world for this run (a world per run keeps runs apart on the shared local database).
const worldFile = join(results, 'world.json');
if (!args.includes('--reuse-world')) {
  // Backup and Share nearby are off for every organization until staff turn them on: on for ORG2 here, for the flows of
  // docs/ui-test-suite/18-backup.md and 19-share-nearby.md, and off for ORG, where every other flow works.
  const status = run('npx', ['tsx', 'scripts/ui-fixture.ts', '--out', worldFile, '--second-org-features', 'backup,nearby']);
  if (status !== 0) process.exit(status);
}
const world = JSON.parse(readFileSync(worldFile, 'utf8'));

// The test build (npm run test:ui:build) by default; --app dev for a dev client on Metro.
const appKind = value('app', 'build');
if (!['build', 'dev'].includes(appKind)) throw new Error('--app is build or dev');
const env = {
  DEV_CLIENT: appKind === 'dev' ? 'true' : 'false',
  DEV_CLIENT_URL: `${platform === 'ios' ? 'langquestnext' : 'exp+langquest-next'}://expo-development-client/?url=${encodeURIComponent(`http://127.0.0.1:${port}`)}`,
  METRO_URL: `http://127.0.0.1:${port}`,
  ORG_NAME: world.orgName,
  ORG2_NAME: world.org2Name
};
for (const [key, a] of Object.entries(world.accounts)) {
  const k = key.toUpperCase();
  env[`${k}_EMAIL`] = a.email ?? '';
  env[`${k}_PASSWORD`] = a.password ?? '';
  env[`${k}_NAME`] = a.name ?? '';
  env[`${k}_FIRST`] = (a.name ?? '').split(' ')[0];
  // Rows that list people carry the profile id in their testID (ask-person-<id>).
  env[`${k}_ID`] = a.id ?? '';
  if (a.signInName) env[`${k}_SIGNIN`] = a.signInName;
}
for (const [key, p] of Object.entries(world.passages)) {
  const k = key.toUpperCase().replace(/-/g, '_');
  env[k] = p.label;
  env[`${k}_REF`] = p.ref;
  // Its download button in a list carries its id in the testID (download-<id>).
  env[`${k}_UNIT`] = p.unitId;
  // What to type in the Map's search to list it: its book and chapter ("Luke 13").
  env[`${k}_SEARCH`] = p.ref.replace(/:.*$/, '');
}
for (const [key, l] of Object.entries(world.languages)) env[`LANG_${key}`] = l.name;

const flows = all('flow');
const tags = value('tags', '');
const flowsDir = join(root, 'apps/mobile/test/maestro');
const flowFiles = readdirSync(join(flowsDir, 'flows')).filter((f) => f.endsWith('.yaml')).sort().map((f) => join(flowsDir, 'flows', f));

// What this run cannot hold is skipped and said, not failed (scripts/maestro-plan.mjs).
const skips = plannedSkips({ platform, voice: args.includes('--voice'), mic: args.includes('--mic'), wrapped: args.includes('--wrapped'), quarantine: args.includes('--quarantine'), flows });
const flowList = flowFiles.map((f) => ({ name: f.replace(/^.*\//, '').replace(/\.yaml$/, ''), tags: flowTags(readFileSync(f, 'utf8')) }));
for (const line of skipReport(skips, flowList)) console.log(line);
// What was left out and why, for the nightly report (scripts/phone-tests.mjs).
writeFileSync(join(results, 'skipped.json'), JSON.stringify(skippedFlows(skips, flowList), null, 2));
const excludeTags = [...value('exclude-tags', '').split(',').filter(Boolean), ...skips.map((s) => s.tag)].join(',');

// --voice: the simulator and emulator hear the host's input, so loop the voice
// clip into a virtual audio device (BlackHole or similar) for the run.
if (args.includes('--voice')) startVoice();
function startVoice() {
  const wav = join(root, 'e2e/fixtures/voice.wav');
  if (process.platform !== 'darwin') throw new Error('--voice is for macOS hosts: on Linux, loop voice.wav into a PulseAudio null sink and make its monitor the default source');
  const out = spawnSync('system_profiler', ['SPAudioDataType'], { encoding: 'utf8' }).stdout ?? '';
  const virtual = [...out.matchAll(/^\s{8}(.+):$/gm)].map((m) => m[1]).find((n) => /blackhole|loopback|soundflower|vb-cable|virtual/i.test(n));
  if (!virtual) {
    throw new Error([
      '--voice needs a virtual audio device and none is installed.',
      '  1. brew install --cask blackhole-2ch   (then restart CoreAudio or log out and in)',
      '  2. System Settings > Sound > Input: choose "BlackHole 2ch" (the iOS Simulator and the',
      '     Android emulator use the Mac\'s input; for the emulator also turn on',
      '     Extended controls > Microphone > "Virtual microphone uses host audio input").',
      '  3. Send voice.wav to the device: Audio MIDI Setup > create a Multi-Output Device with',
      '     BlackHole 2ch and set it as the output (afplay plays to the system output).',
      '  Then run again with --voice.'
    ].join('\n'));
  }
  console.log(`--voice: looping voice.wav to the default output (found ${virtual}; set it as the Mac's input, and the output to it or a Multi-Output Device)`);
  // afplay has no device switch: it plays to the system output, so the output must be the virtual device
  // (or a Multi-Output Device that includes it). Loop until the run ends.
  const player = spawn('bash', ['-c', `while true; do afplay ${JSON.stringify(wav)}; done`], { stdio: 'ignore', detached: true });
  process.on('exit', () => { try { process.kill(-player.pid); } catch { /* already gone */ } });
}

const baseArgs = (deviceIds) => [
  ...(deviceIds.length ? ['--device', deviceIds.join(',')] : []), 'test',
  ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]),
  ...(tags ? ['--include-tags', tags] : []),
  ...(excludeTags ? ['--exclude-tags', excludeTags] : [])
];
const report = (name) => ['--format', 'junit', '--output', join(results, name), '--test-output-dir', results];

const files = flows.length ? flows : flowFiles;
// A file named with --flow that is not there is Maestro's to report.
const nameOf = (f) => (existsSync(f) ? /^name:\s*"?(.+?)"?\s*$/m.exec(readFileSync(f, 'utf8'))?.[1] : undefined);
const byName = new Map(files.map((f) => [nameOf(f), f]));

if (shards === 1) {
  // A report an earlier run left here is not this run's.
  for (const f of readdirSync(results)) if (/^report(-first|-again-\d+)?\.xml$|^driver\.json$/.test(f)) rmSync(join(results, f));
  const status = run('maestro', [...baseArgs(devices), ...report('report.xml'), ...(flows.length ? flows : [flowsDir])]);
  process.exit(afterDriverStops(status));
}

/**
 * A driver that stops leaves the flow it stopped at, and every flow after
 * it, without a result (scripts/maestro-plan.mjs). Each new start of Maestro
 * starts a new driver: run those flows with one, in the order they first
 * ran, and put their results in the run's report. Named files run in the
 * order given; config.yaml's order, which the first start kept, is for the
 * folder. Returns the run's status: that of its report, once a flow ran again.
 */
function afterDriverStops(status) {
  const reportFile = join(results, 'report.xml');
  if (!existsSync(reportFile)) return status;
  const first = readFileSync(reportFile, 'utf8');
  // A flow's file, as the report names it (from the repository's root); its name finds it where the report does not.
  const fileOf = new Map(reportCases(first).map((c) => {
    const said = c.file ? (isAbsolute(c.file) ? c.file : join(root, c.file)) : null;
    return [c.name, said && existsSync(said) ? said : byName.get(c.name)];
  }));
  const { report: merged, stops } = withNewDrivers(first, (stop, n) => {
    const again = stop.again.map((name) => fileOf.get(name)).filter(Boolean);
    console.log(`Maestro's driver on the phone stopped at "${stop.at}": ${stop.again.length} ${stop.again.length === 1 ? 'flow has' : 'flows have'} no result.`);
    if (!again.length) return null;
    console.log(`Starting a new driver for ${again.length === 1 ? 'it' : `these ${again.length}`} (new driver ${n} of at most ${NEW_DRIVERS}).`);
    const name = `report-again-${n}.xml`;
    run('maestro', [...baseArgs(devices), ...report(name), ...again]);
    if (existsSync(join(results, name))) return readFileSync(join(results, name), 'utf8');
    console.log('That start of Maestro left no report.');
    return null;
  });
  if (!stops.length) return status;
  const end = stops[stops.length - 1];
  if (!end.again.length) console.log(`The run starts no new driver now (the driver last stopped at "${end.at}"): what has no result keeps none.`);
  writeFileSync(join(results, 'report-first.xml'), first);
  writeFileSync(reportFile, merged);
  // Where the driver stopped and what ran again, for the nightly report (scripts/phone-tests.mjs).
  writeFileSync(join(results, 'driver.json'), JSON.stringify({ stops }, null, 2));
  const failed = reportCases(merged).filter((c) => c.failed).length;
  console.log(failed ? `${failed} ${failed === 1 ? 'flow' : 'flows'} failed, with what the new drivers ran counted.` : 'Every flow passed, with what the new drivers ran counted.');
  return failed ? status || 1 : 0;
}

// Sharded. Maestro orders flows only within a shard, so run the ordered ones
// first, one after another on the first device, then split the rest.
const config = readFileSync(join(flowsDir, 'config.yaml'), 'utf8');
// A name with quotes in it is written with \" (REV-008 Back from "What should change?" …).
const ordered = [...(config.split('flowsOrder:')[1] ?? '').matchAll(/^\s+-\s+"((?:[^"\\]|\\.)+)"/gm)].map((m) => m[1].replace(/\\(.)/g, '$1'));
const first = ordered.map((n) => byName.get(n)).filter(Boolean);
const rest = files.filter((f) => !first.includes(f));
let status = 0;
if (first.length) status = run('maestro', [...baseArgs([device]), ...report('report-ordered.xml'), ...first]);
if (rest.length) {
  // Maestro writes one junit report for the run, covering every shard.
  status = run('maestro', [...baseArgs(devices), '--shard-split', String(shards), ...report('report.xml'), ...rest]) || status;
}
process.exit(status);

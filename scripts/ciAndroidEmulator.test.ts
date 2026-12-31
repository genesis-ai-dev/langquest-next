import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

/**
 * The nightly's Android emulator keeps its network after the start script says it is ready
 * (scripts/ci-android-emulator.sh, LAN-695). The whole script runs here on a made-up phone: `adb` answers from files,
 * and `sleep` only moves the phone's clock. As Android does, the phone deletes a Wi-Fi network some seconds after the
 * app that saved it is turned off. Its mobile data never comes up, as in 5 of the 43 starts read on 2026-12-31 that
 * looked after the network was gone.
 */

let dir: string;
let bin: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'ci-emulator-'));
  bin = join(dir, 'sdk', 'platform-tools');
  mkdirSync(bin, { recursive: true });
  mkdirSync(join(dir, '.android', 'avd', 'phone-tests.avd'), { recursive: true });
  writeFileSync(join(dir, '.android', 'avd', 'phone-tests.avd', 'config.ini'), '');
  writeFileSync(join(dir, 'kvm'), '');
  writeFileSync(join(dir, 'clock'), '0');
  command('adb', ADB);
  command('sleep', 'echo $(( $(cat "$PHONE/clock") + $1 )) > "$PHONE/clock"');
  // Nothing of this machine is changed, started or stopped.
  for (const name of ['sdkmanager', 'emulator', 'pkill']) command(name, 'exit 0');
  // These two read what the script sends them, as the real ones do. One that ends first breaks the pipe, and
  // `pipefail` then stops the script (seen on GitHub on 2026-12-31).
  for (const name of ['sudo', 'avdmanager']) command(name, 'cat > /dev/null');
  command('pgrep', 'exit 1');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function command(name: string, body: string): void {
  writeFileSync(join(bin, name), `#!/bin/bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}

/** The phone. `saved-by` says who saved its Wi-Fi network (`app` or `shell`), `forget-at` when Android deletes it. */
const ADB = `
now=$(cat "$PHONE/clock")
if [ -f "$PHONE/forget-at" ] && [ "$now" -ge "$(cat "$PHONE/forget-at")" ]; then rm -f "$PHONE/saved-by" "$PHONE/forget-at"; fi
low() { cat "$PHONE/low" 2> /dev/null || echo 307; } # MB: Android's own limit, 5% of 6 GB
free=$(cat "$PHONE/free" 2> /dev/null || echo 5000)
case "$*" in
  'shell df -k /data') printf 'Filesystem 1K-blocks Used Available Use%% Mounted\n/dev/block/dm-6 6000000 1 %s 1%% /data\n' $((free * 1024)) ;;
  'shell settings put global sys_storage_threshold_max_bytes '*) echo $((\${*: -1} / 1048576)) > "$PHONE/low" ;;
  'shell fallocate -l '*) size=$(echo "$*" | cut -d ' ' -f 4); echo $((free - \${size%M})) > "$PHONE/free" ;;
  'install helper.apk') [ "$free" -gt "$(low)" ] || { echo 'not enough space'; exit 1; } ;;
  'shell getprop sys.boot_completed') echo 1 ;;
  'shell settings get global wifi_on') if [ -f "$PHONE/saved-by" ]; then echo 1; else echo 0; fi ;;
  'shell settings get global device_provisioned') echo 1 ;;
  'shell pm disable-user'*) if [ "$(cat "$PHONE/saved-by" 2> /dev/null)" = app ]; then echo $((now + 6)) > "$PHONE/forget-at"; fi ;;
  'shell cmd wifi status') echo 'Wifi is enabled' ;;
  'shell cmd wifi list-networks') if [ -f "$PHONE/saved-by" ]; then echo '0  AndroidWifi  open'; else echo 'No networks'; fi ;;
  'shell cmd wifi connect-network AndroidWifi open') [ -f "$PHONE/saved-by" ] || echo shell > "$PHONE/saved-by" ;;
  'shell dumpsys connectivity')
    if [ -f "$PHONE/saved-by" ]; then
      printf 'Active default network: 100\\n  NetworkAgentInfo{network{100} ni{WIFI CONNECTED} VALIDATED}\\n'
    else echo 'Active default network: none'; fi ;;
esac
exit 0`;

const env = () => ({ ...process.env, HOME: dir, PHONE: dir, ANDROID_HOME: join(dir, 'sdk'), GITHUB_PATH: '' });

/** Starts the phone, then says how the script ended and the phone's default network a minute of its clock later. */
function start() {
  const script = readFileSync('scripts/ci-android-emulator.sh', 'utf8').replaceAll('/dev/kvm', join(dir, 'kvm'));
  const { status, stdout } = spawnSync('bash', ['-c', script, 'ci-android-emulator.sh', join(dir, 'emulator.log')], { env: env(), encoding: 'utf8' });
  spawnSync(join(bin, 'sleep'), ['60'], { env: env() });
  const { stdout: later } = spawnSync(join(bin, 'adb'), ['shell', 'dumpsys', 'connectivity'], { env: env(), encoding: 'utf8' });
  return { status, stdout, later: later.split('\n')[0] };
}

describe('the Android emulator of the nightly phone tests', () => {
  it('still has a network a minute after it is ready, when its own setup app had saved it', () => {
    writeFileSync(join(dir, 'saved-by'), 'app');
    const { status, stdout, later } = start();
    expect(stdout).toContain('setup app has set up the phone');
    expect({ status, later }).toEqual({ status: 0, later: 'Active default network: 100' });
  });

  it('still installs the helper of the flows when its storage is almost full', () => {
    const script = readFileSync('scripts/ci-android-emulator.sh', 'utf8');
    const { status, stdout } = spawnSync('bash', ['-c', script, 'ci-android-emulator.sh', '--fill', '200'], { env: { ...env(), PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
    expect({ status, stdout }).toEqual({ status: 0, stdout: 'The phone has 200 MB of storage left\n' });
    expect(spawnSync(join(bin, 'adb'), ['install', 'helper.apk'], { env: env() }).status).toBe(0);
  });

  it('gets a network from the script when the setup app saved none', () => {
    const { status, stdout, later } = start();
    expect(stdout).toContain('did not set up the phone');
    expect({ status, later }).toEqual({ status: 0, later: 'Active default network: 100' });
  });
});

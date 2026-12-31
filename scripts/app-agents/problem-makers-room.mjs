// Where the problem makers work and where their tests run (scripts/app-agents/problem-makers.mjs).
//
// A maker works in a copy of the repository that is thrown away: the files of the last commit, with no .git and no
// packages, so nothing in it can be committed or pushed. Its session may write one test file there (the maker's
// allow-list) and has no shell but the command `problem-makers-try.mjs`, which asks this process to run that test.
//
// The test itself is code that Claude wrote, so it runs in a closed room: its own mount, process and network spaces
// (unshare), as a user with no rights, in which the whole copy and the real node_modules are mounted read-only and no
// network is there. node_modules is never linked into a copy: a link once got committed from a worktree and emptied
// the folder. scripts/appAgentsProblems.test.ts proves that a test cannot change either. A browser test gets the two
// ports of the local stack, each through a socket this process opens, and nothing else.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { connect, createServer as createSocketServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LEVELS, levelOfFile, tellMaker, testFileProblems, testPath } from './problem-makers-model.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO = join(HERE, '..', '..');
const ROOT = process.getuid?.() === 0;
const asRoot = (cmd, args) => (ROOT ? [cmd, args] : ['sudo', ['-n', cmd, ...args]]);

/** Whether this machine can make the closed room: Linux, as root or with sudo that asks no password. */
export function canClose() {
  if (process.platform !== 'linux') return false;
  const [cmd, args] = asRoot('unshare', ['--mount', '--net', '--pid', '--fork', 'setpriv', '--reuid=65534', '--regid=65534', '--clear-groups', 'true']);
  return spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
}

/**
 * The folder of a run, outside the runner's home when the sessions have their own user (it cannot read there), and
 * never inside the output, which becomes public. `tools` holds the two small scripts a session and a room run.
 */
export function makeWork() {
  const work = mkdtempSync(join(process.env.APP_AGENTS_USER && existsSync('/srv/app-agents') ? '/srv/app-agents' : tmpdir(), 'problem-makers-work-'));
  chmodSync(work, 0o755);
  mkdirSync(join(work, 'tools'));
  for (const f of ['problem-makers-try.mjs', 'problem-makers-ports.mjs']) copyFileSync(join(HERE, f), join(work, 'tools', f));
  return work;
}

/** Removes a folder of the run, also what a session or a test left there as another user. */
export function removeTree(dir) {
  try { rmSync(dir, { recursive: true, force: true }); } catch { /* another user's files: below */ }
  if (existsSync(dir)) { const [cmd, args] = asRoot('rm', ['-rf', '--', dir]); spawnSync(cmd, args, { stdio: 'ignore' }); }
}

/** The workspaces that hold packages, as paths from the top of the repository ('' is the top). */
const packageDirs = (repo) => ['', ...['apps', 'packages'].flatMap((d) => readdirSync(join(repo, d)).map((n) => `${d}/${n}`))].filter((d) => existsSync(join(repo, d, 'node_modules')));

/** A copy of the last commit at `dir`. Another user may add files in the test folders only. */
export function makeCopy(dir, repo = REPO) {
  mkdirSync(dir, { recursive: true });
  const r = spawnSync('sh', ['-c', 'git -C "$1" archive --format=tar HEAD | tar -x -C "$2"', 'sh', repo, dir], { encoding: 'utf8' });
  if (r.status !== 0 || !existsSync(join(dir, 'package.json'))) throw new Error(`could not copy the repository: ${String(r.stderr).slice(0, 200)}`);
  for (const f of ['.env.production', '.mcp.json']) rmSync(join(dir, f), { force: true });
  for (const d of packageDirs(repo)) mkdirSync(join(dir, d, 'node_modules'), { recursive: true });
  // A browser test writes its voice file and its results; in the room both go to folders of the run.
  rmSync(join(dir, 'e2e/results'), { recursive: true, force: true });
  symlinkSync('/mnt/out/results', join(dir, 'e2e/results'));
  symlinkSync('/mnt/tmp/voice.wav', join(dir, 'e2e/fixtures/voice.wav'));
  for (const l of Object.values(LEVELS)) chmodSync(join(dir, l.dir), 0o777);
  return dir;
}

/** Every file of a folder with what it holds: path -> hash, a link by where it points. */
export function filesOf(dir) {
  const out = new Map();
  const walk = (at) => {
    for (const e of readdirSync(join(dir, at), { withFileTypes: true })) {
      const p = at ? `${at}/${e.name}` : e.name;
      if (e.isDirectory()) walk(p);
      else out.set(p, e.isSymbolicLink() ? `-> ${readlinkSync(join(dir, p))}` : e.isFile() ? createHash('sha1').update(readFileSync(join(dir, p))).digest('hex') : 'not a file');
    }
  };
  walk('');
  return out;
}

/** The paths that are new, gone or different between two lists of filesOf. */
export function changedFiles(before, now) {
  return [...new Set([...before.keys(), ...now.keys()])].filter((p) => before.get(p) !== now.get(p)).sort();
}

/** A plain file's text, or null: never through a link that a session or a test left. */
export function plainText(path, max = 4_000_000) {
  try { const s = lstatSync(path); return s.isFile() && s.size <= max ? readFileSync(path, 'utf8') : null; } catch { return null; }
}

/**
 * The room, as a shell script that root runs in its new spaces. $1 the copy, $2 the repository, $3 the output folder,
 * $4 the tools, $5 the folder of the ports ('' for none), $6 the browsers ('' for none), $7 the seconds, $8 PATH, $9
 * the workspaces with packages, then the command. The sources are mounted first, as they may lie under a folder that
 * the empty ones cover after that.
 */
const ROOM = `
copy=$1; repo=$2; out=$3; tools=$4; ports=$5; pw=$6; secs=$7; path=$8; dirs=$9; shift 9
mount -t tmpfs tmpfs /mnt
mkdir /mnt/app /mnt/tmp /mnt/out /mnt/tools /mnt/ports /mnt/pw; chmod 1777 /mnt/tmp
mount --bind "$copy" /mnt/app
for d in $dirs; do
  mount --bind "$repo/$d/node_modules" "/mnt/app/$d/node_modules"
  mount -o remount,ro,bind "/mnt/app/$d/node_modules"
done
mount -o remount,ro,bind /mnt/app
mount --bind "$tools" /mnt/tools; mount -o remount,ro,bind /mnt/tools
if [ -n "$ports" ]; then mount --bind "$ports" /mnt/ports; mount -o remount,ro,bind /mnt/ports; fi
if [ -n "$pw" ]; then mount --bind "$pw" /mnt/pw; mount -o remount,ro,bind /mnt/pw; fi
mount --bind "$out" /mnt/out
mount -t proc proc /proc
ip link set lo up 2>/dev/null || ifconfig lo up 2>/dev/null || python3 -c 'import fcntl,socket,struct; s=socket.socket(); fcntl.ioctl(s,0x8914,struct.pack("16sh",b"lo",0x1|0x8|0x40))' 2>/dev/null || true
for d in /tmp /var/tmp /dev/shm /root /home; do [ -d "$d" ] && case "$path:" in *"$d/"*) ;; *) mount -t tmpfs tmpfs "$d";; esac; done
cd /mnt/app
umask 0
exec timeout -k 5 "$secs" setpriv --reuid=65534 --regid=65534 --clear-groups --bounding-set=-all --no-new-privs env -i PATH="$path" HOME=/mnt/tmp TMPDIR=/mnt/tmp LANG=C.UTF-8 CI=1 NO_COLOR=1 NODE_OPTIONS=--max-old-space-size=4096 "$@"
`;

const browsersHere = () => [process.env.PLAYWRIGHT_BROWSERS_PATH, join(homedir(), '.cache/ms-playwright')].find((d) => d && existsSync(d)) ?? '';

/** Runs a command in the room of a copy. Resolves { code, output, timedOut }; never rejects. */
export function inRoom({ copy, out, command, tools, seconds = 120, stack = null, repo = REPO }) {
  const [cmd, args] = asRoot('unshare', ['--mount', '--net', '--pid', '--fork', '--kill-child', '--propagation', 'private', 'sh', '-euc', ROOM, 'sh',
    copy, repo, out, tools, stack?.dir ?? '', stack ? browsersHere() : '', String(seconds), `${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`, packageDirs(repo).map((d) => d || '.').join(' '), ...command]);
  return new Promise((done) => {
    let output = '';
    const add = (c) => { output = (output + c).slice(-200_000); };
    const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('error', (e) => done({ code: -1, output: e.message, timedOut: false }));
    child.on('close', (code) => done({ code, output, timedOut: code === 124 || code === 137 }));
  });
}

/** Runs one maker's test file in the room of `copy`. Resolves { code, output, timedOut, report, results }. */
export async function runTest({ copy, file, work, stack = null }) {
  const ui = levelOfFile(file) === 'ui';
  if (ui && !stack) return { code: -1, output: 'The local server is not here, so a browser test cannot run.', timedOut: false, report: null, results: null };
  const out = mkdtempSync(join(work, 'out-'));
  mkdirSync(join(out, 'results'));
  for (const d of [out, join(out, 'results')]) chmodSync(d, 0o777);
  const env = ui ? [`PLAYWRIGHT_BROWSERS_PATH=/mnt/pw`, 'AGENT_STACK=1', 'SUPABASE_STATUS_FILE=/mnt/ports/status.json', `UI_PORT=${stack.port}`, 'UI_WORKERS=1', `ROOM_PORTS=${stack.ports.join(',')}`] : [];
  const command = ui
    ? ['env', ...env, 'node', '/mnt/tools/problem-makers-ports.mjs', 'node', 'node_modules/@playwright/test/cli.js', 'test', '-c', 'e2e/ui.config.ts', '--project=phone', file]
    // The room's copy is read-only, and Vite's other loader writes a file beside the config.
    : ['node', 'node_modules/vitest/vitest.mjs', 'run', '--configLoader', 'runner', '--no-cache', '--fsModuleCache=false', '--reporter=json', '--outputFile=/mnt/out/report.json', file];
  const r = await inRoom({ copy, out, command, tools: join(work, 'tools'), seconds: ui ? 420 : 150, stack: ui ? stack : null });
  let report = null;
  try { report = JSON.parse(plainText(join(out, ui ? 'results/ui/report.json' : 'report.json')) ?? 'null'); } catch { /* it ended while it wrote: no report */ }
  return { ...r, report, results: out };
}

/** The local stack, for browser tests: { dir, port, ports, close }, or null when it is not on this machine. */
export async function stackHere(work, { port = Number(process.env.UI_PORT || 8787) } = {}) {
  try {
    if (!(await fetch(`http://127.0.0.1:${port}/version.json`, { signal: AbortSignal.timeout(5000) })).ok) return null;
    const said = spawnSync('npx', ['supabase', 'status', '-o', 'json'], { cwd: REPO, encoding: 'utf8', timeout: 60_000 }).stdout ?? '';
    const status = JSON.parse(said.slice(said.indexOf('{')));
    const api = Number(new URL(status.API_URL).port);
    if (!/^(127\.0\.0\.1|localhost)$/.test(new URL(status.API_URL).hostname) || !browsersHere()) return null;
    const dir = mkdtempSync(join(work, 'ports-'));
    chmodSync(dir, 0o755);
    writeFileSync(join(dir, 'status.json'), JSON.stringify({ API_URL: status.API_URL, ANON_KEY: status.ANON_KEY, SERVICE_ROLE_KEY: status.SERVICE_ROLE_KEY }));
    const ports = [port, api];
    const servers = await Promise.all(ports.map((p) => new Promise((done, fail) => {
      const s = createSocketServer((from) => {
        const to = connect(p, '127.0.0.1');
        from.pipe(to).pipe(from);
        for (const [a, b] of [[from, to], [to, from]]) a.on('error', () => b.destroy()).on('close', () => b.destroy());
      });
      s.on('error', fail).listen(join(dir, `${p}.sock`), () => { chmodSync(join(dir, `${p}.sock`), 0o777); done(s); });
    })));
    return { dir, port, ports, close: () => servers.forEach((s) => s.close()) };
  } catch {
    return null;
  }
}

/** At most `max` things at the same time: a test run waits here for its turn. */
export function turns(max) {
  let busy = 0;
  const waiting = [];
  return async (work) => {
    if (busy >= max) await new Promise((go) => waiting.push(go));
    else busy += 1;
    try { return await work(); } finally { const next = waiting.shift(); if (next) next(); else busy -= 1; }
  };
}

/** The most test runs one maker may ask for. */
const RUNS_EACH = 25;

/**
 * The door a maker's one command knocks on: it runs that maker's own test file in the room of its copy, and says what
 * the run shows. One address for each maker, which only that maker's session knows. `makers` is a list of { n, copy }.
 */
export async function openDoor({ makers, work, stack, turn }) {
  const keys = new Map(makers.map((m) => [randomBytes(18).toString('hex'), { ...m, runs: 0 }]));
  const server = createServer((req, res) => {
    const m = keys.get(String(req.url).slice(1));
    const say = (code, text) => res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }).end(text);
    if (!m || req.method !== 'POST') return say(404, 'No such door.');
    req.resume();
    req.on('end', async () => {
      const mine = Object.keys(LEVELS).map((l) => testPath(l, m.n)).filter((p) => (stack || levelOfFile(p) !== 'ui') && existsSync(join(m.copy, p)));
      if (mine.length !== 1) return say(200, mine.length ? `You have ${mine.length} test files (${mine.join(', ')}). Empty files count too: say in your answer which one counts, and write only one.` : 'Your test file is not there yet.');
      const lacks = testFileProblems(plainText(join(m.copy, mine[0])));
      if (lacks.length) return say(200, `The test did not run. Mend this first:\n${lacks.map((l) => `- ${l}`).join('\n')}`);
      if (++m.runs > RUNS_EACH) return say(200, `You had your ${RUNS_EACH} runs. Give your answer now.`);
      const run = await turn(() => runTest({ copy: m.copy, file: mine[0], work, stack }));
      say(200, tellMaker(run, mine[0]));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const at = `http://127.0.0.1:${server.address().port}/`;
  return { of: (n) => at + [...keys].find(([, m]) => m.n === n)[0], runs: (n) => [...keys.values()].find((m) => m.n === n).runs, close: () => { server.closeAllConnections(); server.close(); } };
}

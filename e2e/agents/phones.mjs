// The phones of the agents that use the app, for the programs that run those agents (README.md): starts phone-server.ts
// and speaks to it. Plain Node. The control key stays in here, so an agent with a key to its own phone has no other.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * One fixture world, and a phone for each person in it. `out` gets a folder for each person: the pictures, trail.jsonl
 * and checks.json. `port` is where the app answers (UI_PORT or 8787 when it is left out); the phones' own server takes a
 * free one. `people`: [{ id, start, locale, size, reads }], `start` being 'new' (no account), 'no-team', or
 * { account: 'TRANS', language: 'A' } (e2e/ui/fixture.ts; OWNER2 with 'C' is the second organization, ADMIN is in both).
 * `names` (WorldNames) are the names a person sees on the screen.
 *
 * Resolves { url, cli, world, people: { [id]: { key } }, control(id, op, args), trail(id), stop() }. A session gets
 * PHONE_URL=url and PHONE_KEY=people[id].key, and may run `node <cli>` alone. `world` holds passwords of the local
 * stack: never write it into a folder that is kept.
 */
export async function startPhones({ out, port, names, people }) {
  const dir = mkdtempSync(join(tmpdir(), 'phones-'));
  const settings = join(dir, 'settings.json');
  writeFileSync(settings, JSON.stringify({ out: resolve(out), port: port || undefined, names, people }), { mode: 0o600 });
  // The phones need no Claude, so they do not get its token.
  const { CLAUDE_CODE_OAUTH_TOKEN: _token, ...env } = process.env;
  const child = spawn(process.execPath, ['--import', 'tsx', join(HERE, 'phone-server.ts'), settings], { cwd: resolve(HERE, '..', '..'), env, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  let err = '';
  child.stderr.on('data', (c) => (err = (err + c).slice(-3000)));
  const over = new Promise((done) => child.once('exit', done));
  let ready;
  try {
    ready = await new Promise((done, fail) => {
      const timer = setTimeout(() => fail(new Error('the phones did not start in 5 minutes')), 300_000);
      child.once('message', (m) => { clearTimeout(timer); done(m); });
      child.once('error', (e) => { clearTimeout(timer); fail(e); });
      child.once('exit', (code) => { clearTimeout(timer); fail(new Error(`the phones did not start (code ${code}): ${err.trim().split('\n').at(-1) ?? ''}`)); });
    });
  } catch (e) {
    child.kill('SIGKILL');
    throw e;
  } finally { rmSync(dir, { recursive: true, force: true }); }

  const folder = (id) => join(resolve(out), id);
  return {
    url: ready.url, cli: ready.cli, world: ready.world,
    people: Object.fromEntries(Object.entries(ready.keys).map(([id, key]) => [id, { key }])),
    /**
     * 'offline', 'online', 'close-app' (as a phone that kills the app), 'open-app', 'reset-end' (the same person may
     * start again), 'end' (this phone does nothing more until then), and 'link' with { link, from, words, open }: a link someone sent, opened at once with `open: true`.
     */
    async control(id, op, args = {}) {
      const res = await fetch(`${ready.url}/control`, { method: 'POST', headers: { 'x-phone-key': ready.control }, body: JSON.stringify({ id, op, args }) });
      const text = await res.text();
      if (!res.ok) throw new Error(text);
      return JSON.parse(text);
    },
    /** What the person did, one step after another, each with the absolute path of its picture. */
    trail(id) {
      let text = '';
      try { text = readFileSync(join(folder(id), 'trail.jsonl'), 'utf8'); } catch { /* no step yet */ }
      return text.split('\n').filter(Boolean).map((l) => { const s = JSON.parse(l); return { ...s, picture: join(folder(id), s.picture) }; });
    },
    async stop() {
      if (child.exitCode !== null) return;
      child.kill('SIGTERM');
      const timer = setTimeout(() => child.kill('SIGKILL'), 15_000);
      await over;
      clearTimeout(timer);
    }
  };
}

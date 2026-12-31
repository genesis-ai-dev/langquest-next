// The folder beside a group's own (docs/app-agents.md): what a Claude session needs and the public artifact must not
// hold, such as its working folder and a copy of the app's code. On GitHub the sessions run as another
// Linux user (APP_AGENTS_USER), who can read neither the checkout nor the runner's home and temp folder, so all of it is
// here, open to read, and a session's own folder open to write.
import { chmodSync, mkdirSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

/** `<out>-work`, made when it is not there. */
export function workDir(out) {
  const dir = join(dirname(resolve(out)), `${basename(resolve(out))}-work`);
  mkdirSync(dir, { recursive: true, mode: 0o755 });
  return dir;
}

/** An empty folder of its own for one session: no CLAUDE.md, no code, nothing that tells it about the app. */
export function sessionDir(out, name) {
  const dir = join(workDir(out), 'sessions', name.replace(/[^a-z0-9]+/gi, '-'));
  mkdirSync(dir, { recursive: true });
  chmodSync(dir, 0o777);
  return dir;
}

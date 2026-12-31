// `gh`, for the files of a language's release, tried again when GitHub itself fails (put-in-release.ts,
// take-test-films.ts). gh tries only an upload again, never a delete, and `gh release upload --clobber` deletes the old
// file before it puts the new one there. So one HTTP 500 stopped a language half way: on 2026-12-31 GitHub deleted
// Hindi's list of films, answered 500, and the new list was never put in its place. A second try reads the release as
// it is then, so it is right whether or not GitHub did what it answered 500 to.
import { spawnSync } from 'node:child_process';

/** The pauses before each try again. */
export const WAITS_MS = [2_000, 5_000, 15_000];

function runGh(args) {
  const { status, stdout, stderr, error } = spawnSync('gh', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
  return { status, stdout: stdout ?? '', stderr: `${stderr ?? ''}${error ? error.message : ''}` };
}
const pause = (ms) => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** GitHub failed, not what was asked of it: a missing file or a refusal gets the same answer again. */
const serverFailed = (stderr) => /\bHTTP 5\d\d\b/.test(stderr);

function tried(args, { run = runGh, wait = pause } = {}) {
  let said = run(args);
  for (const ms of WAITS_MS) {
    if (said.status === 0 || !serverFailed(said.stderr)) break;
    console.log(`gh ${args.slice(0, 3).join(' ')}: ${said.stderr.trim().split('\n')[0]}; trying again in ${ms / 1000} s`);
    wait(ms);
    said = run(args);
  }
  return said;
}

/** What gh printed; throws when it failed. */
export function gh(args, tries) {
  const said = tried(args, tries);
  if (said.status !== 0) throw new Error(`gh ${args.join(' ')}: ${said.stderr.trim() || `ended with ${said.status}`}`);
  return said.stdout;
}

/** Whether gh did it: for a file that may not be there. */
export const ghDid = (args, tries) => tried(args, tries).status === 0;

/**
 * Takes files no one names any more out of a release, and says how many went. One that will not go only warns: the
 * new films are in by then, and the next filming of the language finds the file still there and takes it out.
 */
export function takeOut(tag, names, tries) {
  let gone = 0;
  for (const name of names) {
    const said = tried(['release', 'delete-asset', tag, name, '--yes'], tries);
    // "asset … not found in release …": GitHub deleted it and answered 500 all the same.
    if (said.status === 0 || /\bnot found in release\b/.test(said.stderr)) gone += 1;
    else console.log(`::warning::${name} stays in the release ${tag} until the next filming: ${said.stderr.trim().split('\n')[0]}`);
  }
  return gone;
}

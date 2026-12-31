import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { gh, takeOut, WAITS_MS, type Said } from './release-files.mjs';

/** Putting films in a language's release while GitHub answers HTTP 500 now and then (tutorial-review.yml, 2026-12-31). */

// `gh release` over folders: a folder for each release. As gh 2.107 does, `upload --clobber` deletes the old file, then
// puts the new one there, and tries no delete again. `fault` names the delete that answers 500, once, and whether
// GitHub did it all the same.
const FAKE_GH = `#!/usr/bin/env node
const fs = require('node:fs'), path = require('node:path');
const root = process.env.FAKE_RELEASES;
const [, verb, tag, ...rest] = process.argv.slice(2);
const dir = path.join(root, tag), faultFile = path.join(root, 'fault.json');
const end = (said) => { console.error(said); process.exit(1); };
const flag = (name) => rest[rest.indexOf(name) + 1];
function remove(name) {
  const fault = fs.existsSync(faultFile) ? JSON.parse(fs.readFileSync(faultFile, 'utf8')) : null;
  const failed = fault && fault.name === name;
  if (failed) fs.rmSync(faultFile);
  if (!failed || fault.done) fs.rmSync(path.join(dir, name));
  if (failed) end('HTTP 500 (https://api.github.com/repos/o/r/releases/assets/1)');
}
if (verb === 'create') { fs.mkdirSync(dir); process.exit(0); }
if (!fs.existsSync(dir)) end('release not found');
if (verb === 'view') { if (rest.includes('assets')) console.log(fs.readdirSync(dir).join('\\n')); }
else if (verb === 'upload') for (const file of rest.filter((a) => a !== '--clobber')) {
  const name = path.basename(file);
  if (fs.existsSync(path.join(dir, name))) remove(name);
  fs.copyFileSync(file, path.join(dir, name));
}
else if (verb === 'download') {
  if (!fs.existsSync(path.join(dir, flag('-p')))) end('no assets match the file pattern');
  fs.copyFileSync(path.join(dir, flag('-p')), path.join(flag('-D'), flag('-p')));
}
else if (verb === 'delete-asset') {
  if (!fs.existsSync(path.join(dir, rest[0]))) end('asset ' + rest[0] + ' not found in release ' + tag);
  remove(rest[0]);
}
else end('unknown ' + verb);
`;

describe('putting a language\'s films in its release', () => {
  let root = '';
  beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), 'put-in-release-')); });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  /** put-in-release.ts, as the workflows run it, on a French release that holds an old list and a held still no one names. */
  function putIn(fault: { name: string; done: boolean }) {
    const [bin, out, releases] = ['bin', 'out', 'releases'].map((d) => path.join(root, d)) as [string, string, string];
    const release = path.join(releases, 'tutorials-fr');
    for (const d of [bin, out, release]) mkdirSync(d, { recursive: true });
    writeFileSync(path.join(bin, 'gh'), FAKE_GH);
    chmodSync(path.join(bin, 'gh'), 0o755);
    const status = (commit: string) => JSON.stringify({ language: 'fr', commit, at: '2026-12-31T12:00:00Z', videos: [] });
    for (const [dir, commit] of [[release, 'old'], [out, 'new']] as const) {
      writeFileSync(path.join(dir, 'manifest-fr.json'), JSON.stringify({ language: 'fr', films: [] }));
      writeFileSync(path.join(dir, 'status-fr.json'), status(commit));
    }
    writeFileSync(path.join(release, 'held.fr.0123456789abcdef.jpg'), 'still');
    writeFileSync(path.join(releases, 'fault.json'), JSON.stringify(fault));
    const output = path.join(root, 'output');
    const ran = spawnSync(path.resolve('node_modules/.bin/tsx'), [path.resolve('e2e/tutorials/put-in-release.ts'), 'fr', out], {
      encoding: 'utf8', env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env['PATH']}`, FAKE_RELEASES: releases, GITHUB_OUTPUT: output }
    });
    return { ran, files: readdirSync(release).sort(), commit: () => (JSON.parse(readFileSync(path.join(release, 'status-fr.json'), 'utf8')) as { commit: string }).commit, output: () => readFileSync(output, 'utf8') };
  }

  it('ends well when GitHub answers 500 to one delete of an old still', () => {
    const { ran, files, commit, output } = putIn({ name: 'held.fr.0123456789abcdef.jpg', done: false });
    expect(ran.status, ran.stderr).toBe(0);
    expect(files).toEqual(['manifest-fr.json', 'status-fr.json']);
    expect(commit()).toBe('new');
    expect(output()).toContain('films=0');
  }, 60_000);

  it('never leaves the release without its list of films when GitHub deletes the old list and answers 500', () => {
    const { ran, files, commit } = putIn({ name: 'manifest-fr.json', done: true });
    expect(files).toContain('manifest-fr.json');
    expect(ran.status, ran.stderr).toBe(0);
    expect(commit()).toBe('new');
  }, 60_000);
});

describe('gh, tried again', () => {
  const answers = (...said: Partial<Said>[]) => {
    const waits: number[] = [];
    let asked = 0;
    return { waits, asked: () => asked, run: () => ({ status: 1, stdout: '', stderr: '', ...said[Math.min(asked++, said.length - 1)] }), wait: (ms: number) => void waits.push(ms) };
  };
  const failed = { stderr: 'HTTP 500 (https://api.github.com/x)' };

  it('asks again only when GitHub failed, and says so when it keeps failing', () => {
    const missing = answers({ stderr: 'release not found' });
    expect(() => gh(['release', 'view', 'x'], missing)).toThrow('release not found');
    expect(missing.asked()).toBe(1);
    const down = answers(failed);
    expect(() => gh(['release', 'upload', 'x', 'y'], down)).toThrow('HTTP 500');
    expect(down.waits).toEqual(WAITS_MS);
  });

  it('counts a file GitHub deleted and answered 500 to as gone, and goes on past one that will not go', () => {
    expect(takeOut('x', ['a'], answers(failed, { stderr: 'asset a not found in release x' }))).toBe(1);
    const down = answers(failed);
    expect(takeOut('x', ['a', 'b'], down)).toBe(0);
    expect(down.asked()).toBe(2 * (WAITS_MS.length + 1));
  });
});

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { STILLS, stillTimes, truthOf, truthPrompt } from './tutorial-truth.mjs';
import { RATINGS_MAX, WRONG } from '../server/tutorialTruth';

// docs/decisions/2026-12-28-the-upload-order-is-a-score.md
const PAIR = { tutorial: 'record-a-passage', language: 'sw', youtubeId: '73rTniugies', upSha256: 'a'.repeat(64), upMadeAt: '2026-10-30T00:00:00Z', sha256: 'b'.repeat(64) };

describe('how untrue a film on YouTube is', () => {
  it('takes stills through the whole film, inside it', () => {
    const times = stillTimes(60);
    expect(times).toHaveLength(STILLS);
    expect(times[0]).toBeGreaterThan(1);
    expect(times.at(-1)).toBeLessThan(59);
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('gives Claude the same words for each number as the dashboard', () => {
    for (const n of [0, 1, 3] as const) expect(truthPrompt()).toContain(`- ${n}, ${WRONG[n].name}: ${WRONG[n].means}`);
  });

  it('counts a highlight on the wrong place as not true, also when the steps are the same', () => {
    // On 2026-12-28 the first run gave 1 to a film whose light was behind the open window and cut off the check boxes.
    for (const words of ['behind an open window', 'on an empty place', 'cuts through that thing', 'check boxes']) expect(truthPrompt()).toContain(words);
    expect(WRONG[3].means).toContain('a highlight on the wrong place');
  });

  it('keeps an answer only with a number of the scale and a reason', () => {
    expect(truthOf(PAIR, { wrong: 3, why: ' The light is\n on the wrong button. ' })).toEqual({ youtubeId: PAIR.youtubeId, sha256: PAIR.sha256, wrong: 3, why: 'The light is on the wrong button.' });
    for (const bad of [null, { wrong: 2, why: 'x' }, { wrong: 3, why: '' }, { why: 'x' }]) expect(truthOf(PAIR, bad)).toBeNull();
  });

  it('runs beside the changes, with the Claude token and nothing that writes', () => {
    const yml = readFileSync('.github/workflows/tutorial-review.yml', 'utf8');
    const job = yml.slice(yml.indexOf('\n  truth:\n'), yml.indexOf('\n  films:\n'));
    expect(job).toContain("if: ${{ github.event.schedule == '50 * * * *' || inputs.changes }}");
    expect(job).toContain('run: node scripts/tutorial-truth.mjs run');
    expect(job).not.toMatch(/: write(?<!id-token: write)|secrets\.(?!CLAUDE_CODE_OAUTH_TOKEN)/);
    expect(RATINGS_MAX).toBeLessThanOrEqual(50);
  });

  it('has one place for the order, which names its decision', () => {
    const sql = readFileSync('supabase/migrations/20261228193000_tutorial_upload_score.sql', 'utf8');
    expect(sql).toContain('docs/decisions/2026-12-28-the-upload-order-is-a-score.md');
    expect(sql).toMatch(/from ops\.tutorial_queue\(\) q\s+join ops\.tutorial_videos v/);
  });
});

/** The job's command on a machine with no ffmpeg, with stand-ins for the Worker, apt and Claude Code. */
describe('the run that compares the films', () => {
  let dir: string;
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'truth-run-')); });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  function run(pairs: unknown[], installs = true) {
    const [bin, store, apt] = [join(dir, 'bin'), join(dir, 'store'), join(dir, 'apt.txt')];
    mkdirSync(bin);
    mkdirSync(store);
    const tool = (folder: string, name: string, line: string) => writeFileSync(join(folder, name), `#!/bin/bash\n${line}\n`, { mode: 0o755 });
    tool(store, 'ffprobe', 'echo 60');
    tool(store, 'ffmpeg', 'out="${@: -1}"; echo still > "${out/\\%d/1}"');
    tool(bin, 'bash', 'exec /bin/bash "$@"');
    tool(bin, 'timeout', 'shift; exec "$@"');
    tool(bin, 'sudo', `echo "$2 token=$CLAUDE_CODE_OAUTH_TOKEN" >> '${apt}'; [ "$2" = update ] || ${installs ? `/bin/ln -s '${store}/ffmpeg' '${store}/ffprobe' '${bin}'` : 'exit 100'}`);
    tool(bin, 'npx', `echo '{"type":"result","is_error":false,"structured_output":{"why":"Another button is lit.","wrong":1}}'`);
    const worker = join(dir, 'worker.mjs');
    writeFileSync(worker, `globalThis.fetch = async (url, init) => String(url).startsWith('https://oidc.test') ? Response.json({ value: 't' })
      : String(url).endsWith('.mp4') ? new Response('film') : Response.json(init?.method === 'POST' ? { kept: 1 } : ${JSON.stringify(pairs)});`);
    const got = spawnSync(process.execPath, ['--import', pathToFileURL(worker).href, 'scripts/tutorial-truth.mjs', 'run'], {
      encoding: 'utf8',
      env: { PATH: bin, HOME: dir, TMPDIR: dir, CLAUDE_CODE_OAUTH_TOKEN: 'made-up', ACTIONS_ID_TOKEN_REQUEST_URL: 'https://oidc.test/?a=1', ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'made-up' }
    });
    return { status: got.status, said: got.stdout + got.stderr, apt: existsSync(apt) ? readFileSync(apt, 'utf8').trim().split('\n') : [] };
  }

  it('installs nothing when no film waits', () => {
    const got = run([]);
    expect(got.said).toContain('nothing to compare');
    expect(got).toMatchObject({ status: 0, apt: [] });
  });

  it('installs ffmpeg when a film waits, without the Claude token, and compares', () => {
    const got = run([PAIR]);
    expect(got.said).toContain('compared: 1 of 1 kept');
    expect(got).toMatchObject({ status: 0, apt: ['update token=', 'install token='] });
  });

  it('fails after three tries when a film waits and ffmpeg does not install', () => {
    const got = run([PAIR], false);
    expect(got.said).toContain('ffmpeg did not install: 1 wait for the next run');
    expect(got.status).toBe(1);
    expect(got.apt.filter((l) => l.startsWith('install'))).toHaveLength(3);
  });
});

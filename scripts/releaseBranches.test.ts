import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { posix } from 'node:path';
import { describe, expect, it } from 'vitest';
import { afterLive, afterMerge, atLeast, changesTheApp, BLOCKED_LABEL, CLAUDE_LABEL, CONFLICT_LABEL, citedDecisions, commitOfCopy, commitsOfCopy, CLAUDE_MINUTES, copiedOn, conflictNote, copyBranch, copyResult, DISPATCH_EVENT, FIX_TRIES, isTry, listedRebuilds, liveOf, liveTag, liveVersion, MACHINERY, mergeName, mergesToCopy, needsHand, nextForCopy, PERSON_LABEL, servesAnother, newBuildPublic, platformsFrom, startFrom, storeVersion } from './release-branches.mjs';

/**
 * The public build keeps getting fixes while a new build is in store review
 * (scripts/release-branches.mjs, decisions.md 155).
 */

describe('after a merge into main', () => {
  it('starts a release branch when the merge needs a new build', () => {
    expect(afterMerge({ oldFingerprint: 'a', newFingerprint: 'b', branchExists: false })).toBe('start');
  });

  it('keeps the release branch for the public build when another new build follows', () => {
    expect(afterMerge({ oldFingerprint: 'b', newFingerprint: 'c', branchExists: true })).toBe('tag');
  });

  it('copies every merge that needs no new build onto the release branch', () => {
    expect(afterMerge({ oldFingerprint: 'b', newFingerprint: 'b', branchExists: true })).toBe('copy');
  });

  it('does nothing when no new build is in review', () => {
    expect(afterMerge({ oldFingerprint: 'b', newFingerprint: 'b', branchExists: false })).toBe('none');
  });

  it('copies nothing that the phone app does not run', () => {
    expect(afterMerge({ oldFingerprint: 'b', newFingerprint: 'b', branchExists: true, appChanged: false })).toBe('none');
    // A new build is tagged whatever it changes.
    expect(afterMerge({ oldFingerprint: 'b', newFingerprint: 'c', branchExists: true, appChanged: false })).toBe('tag');
  });
});

describe('which merges the phone app needs', () => {
  it('a change to the app, to the core and sync it bundles, or to the dependencies', () => {
    expect(changesTheApp(['apps/mobile/src/screens/reports.tsx'])).toBe(true);
    expect(changesTheApp(['packages/core/src/passage.ts'])).toBe(true);
    expect(changesTheApp(['packages/sync/src/session.ts'])).toBe(true);
    expect(changesTheApp(['apps/mobile/locales/tl.json'])).toBe(true);
    expect(changesTheApp(['package-lock.json'])).toBe(true);
    expect(changesTheApp(['apps/mobile/app.json'])).toBe(true);
  });

  it('not the website, the ops dashboard, the server, tests, scripts or docs (PRs 336, 338 and 340)', () => {
    expect(changesTheApp(['server/youtube.ts', 'apps/mobile/public/youtube/tl.png', 'apps/web/test/youtube.test.ts', 'docs/tutorial-videos.md'])).toBe(false);
    expect(changesTheApp(['apps/admin/src/sources/pipeline.ts', 'apps/admin/src/pageOps.ts', 'docs/admin.md'])).toBe(false);
    expect(changesTheApp(['.env.production'])).toBe(false);
    expect(changesTheApp(['apps/mobile/test/shell.test.ts', 'apps/mobile/src/ui/kit.test.tsx', 'apps/mobile/scripts/export-web.mjs', 'apps/mobile/webBudget.json', 'apps/mobile/README.md'])).toBe(false);
    expect(changesTheApp(['apps/mobile/src/reports/chart.web.tsx', 'apps/mobile/.eas/workflows/deploy-to-testers.yml', 'packages/core/test/reducer.test.ts'])).toBe(false);
    expect(changesTheApp([])).toBe(false);
  });

  it("not the test helpers in packages/sync/src/testing (PR 357), unless the merge also changes the app", () => {
    expect(changesTheApp(['packages/sync/src/testing/fakeServer.ts', 'packages/sync/src/testing/fleet/fleet.ts'])).toBe(false);
    expect(changesTheApp(['packages/sync/src/testing/fakeServer.ts', 'packages/sync/src/session.ts'])).toBe(true);
  });

  it('a catch-up takes every merge after the branch starts that is not a new build and changes the app', () => {
    const merges = [
      { sha: 'a1', files: ['apps/mobile/src/a.ts'] },
      { sha: 'r2', files: ['apps/mobile/app.json'] },
      { sha: 'w3', files: ['apps/admin/src/x.ts'] },
      { sha: 'a4', files: ['packages/core/src/b.ts', 'docs/x.md'] }
    ];
    expect(mergesToCopy(merges, ['r2'])).toEqual(['a1', 'a4']);
  });
});

describe('pushing a copy', () => {
  it('runs no hook, so that a copy that fails a check still gets its pull request, which is what tries it again (PR 357)', () => {
    const script = readFileSync('scripts/release-branches.mjs', 'utf8');
    const pushes = script.split('\n').filter((line) => /'push'.*\bbranch\b/.test(line));
    expect(pushes).toHaveLength(3); // the first push, the push that takes main's machinery, and Claude's commits
    for (const line of pushes) expect(line).toContain("'--no-verify'");
  });
});

describe('when the new build is public', () => {
  const rebuildTime = '2026-10-22T18:30:00Z';

  it('once the store\'s live version is the new build\'s version or newer, on either platform', () => {
    expect(storeVersion(rebuildTime)).toBe('2026.1022.1830');
    expect(newBuildPublic({ rebuildTime, liveVersion: '1.0.0' })).toBe(false);
    expect(newBuildPublic({ rebuildTime, liveVersion: '2026.1022.1830' })).toBe(true);
    expect(newBuildPublic({ rebuildTime, liveVersion: '2026.1101.5' })).toBe(true);
  });

  it('never when the store cannot be read', () => {
    expect(newBuildPublic({ rebuildTime, liveVersion: null })).toBe(false);
  });

  it('compares versions as numbers', () => {
    expect(atLeast('2026.1022.930', '2026.1022.1830')).toBe(false);
    expect(atLeast('2027.105.5', '2026.1231.2359')).toBe(true);
  });
});

describe('the hourly cleanup', () => {
  // #207 (00:39Z) and #208 (later) both made new builds while Android 25 was public.
  const r207 = { sha: 'c207', time: '2026-10-23T00:39:00Z' };
  const r208 = { sha: 'c208', time: '2026-10-23T02:00:00Z' };

  it('keeps the branch while the store still shows the old build', () => {
    expect(afterLive({ rebuilds: [r207, r208], liveVersion: '1.0.0' })).toEqual({ action: 'keep' });
    expect(afterLive({ rebuilds: [r207], liveVersion: null })).toEqual({ action: 'keep' });
  });

  it('never counts 1.0 as one of the new builds', () => {
    expect(atLeast('1.0.0', storeVersion(r207.time))).toBe(false);
  });

  it('deletes the branch and starts no other when the newest new build is live', () => {
    expect(afterLive({ rebuilds: [r207, r208], liveVersion: storeVersion(r208.time) })).toEqual({ action: 'delete' });
    expect(afterLive({ rebuilds: [r207], liveVersion: storeVersion(r207.time) })).toEqual({ action: 'delete' });
  });

  it('starts a branch for the newly public build when a newer one is still in review', () => {
    expect(afterLive({ rebuilds: [r207, r208], liveVersion: storeVersion(r207.time) })).toEqual({ action: 'restart', from: 'c208' });
  });
});

describe('asking a store which version is live', () => {
  it('asks Apple at an address no run asked before, since its lookup is cached for a day (release/ios, 2026-12-22)', async () => {
    // Apple's cache keeps one answer for each address: it gives an address it knows the version of up to a day ago.
    const cache = new Map<string, string>();
    let live = '2026.1216.1926';
    const apple = (async (url: string) => {
      if (!cache.has(url)) cache.set(url, live);
      return Response.json({ results: [{ version: cache.get(url) }] });
    }) as unknown as typeof fetch;
    expect(await liveVersion('ios', { fetcher: apple, now: Date.parse('2026-12-22T21:23:00Z') })).toBe('2026.1216.1926');
    live = '2026.1222.316';
    expect(await liveVersion('ios', { fetcher: apple, now: Date.parse('2026-12-22T22:23:00Z') })).toBe('2026.1222.316');
    for (const url of cache.keys()) {
      expect(new URL(url).searchParams.get('id')).toBe('6812492008');
      expect(new URL(url).searchParams.get('country')).toBe('us');
    }
  });
});

describe('the live version a run goes by', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');

  it('is the newest the store has shown, when it answers with an older one (release/ios, 2026-12-09 and 12-10)', () => {
    // What Apple's lookup answered, hour by hour; each turn back deleted release/ios and started it again.
    const answers = ['2026.1202.1958', '2026.1208.1924', '2026.1202.1958', '2026.1208.1924', '2026.1208.2327', '2026.1202.1958', '2026.1208.2327', '2026.1208.1924', '2026.1208.2327'];
    const seen: string[] = [];
    const went = answers.map((read) => {
      const { live, remember } = liveOf({ read, seen, now });
      if (remember) seen.push(remember);
      return live;
    });
    expect(went).toEqual(['2026.1202.1958', ...Array(3).fill('2026.1208.1924'), ...Array(5).fill('2026.1208.2327')]);
    expect(seen).toEqual(['2026.1202.1958', '2026.1208.1924', '2026.1208.2327']);
  });

  it('is read from the tags in any order, by number', () => {
    expect(liveOf({ read: '2026.923.5', seen: ['2026.1009.5', '2026.923.5', '2026.1008.2327'], now })).toEqual({ live: '2026.1009.5', remember: null });
  });

  it('is none when the store cannot be read, so the branch stays as it is', () => {
    expect(liveOf({ read: null, seen: ['2026.1208.1924'], now })).toEqual({ live: null, remember: null });
  });

  it('is remembered only when it can be a build of ours: not 1.0, and not one from after now', () => {
    expect(liveOf({ read: '1.0.0', seen: [], now })).toEqual({ live: '1.0.0', remember: null });
    expect(liveOf({ read: '2027.101.0', seen: [], now })).toEqual({ live: '2027.101.0', remember: null });
  });

  it('is kept as a tag on the repository, one for each version', () => {
    expect(liveTag('ios', '2026.1208.2327')).toBe('live/ios/2026.1208.2327');
  });
});

describe('a platform with no release branch', () => {
  // iPhone build 45 (2026.1026.1817, PR 250) is on the App Store; PRs 259 and 319 made newer builds.
  const r250 = { sha: 'c250', time: '2026-10-26T18:17:00Z' };
  const r259 = { sha: 'c259', time: '2026-10-28T14:49:00Z' };
  const r319 = { sha: 'c319', time: '2026-11-03T22:51:00Z' };

  it('starts one from just before the first new build that is not public', () => {
    expect(startFrom({ rebuilds: [r250, r259, r319], liveVersion: '2026.1026.1817' })).toBe('c259');
    expect(startFrom({ rebuilds: [r250, r259, r319], liveVersion: storeVersion(r259.time) })).toBe('c319');
  });

  it('starts none when the newest build is public, when the store cannot be read, or for 1.0', () => {
    expect(startFrom({ rebuilds: [r250, r259, r319], liveVersion: storeVersion(r319.time) })).toBeNull();
    expect(startFrom({ rebuilds: [r250, r259], liveVersion: null })).toBeNull();
    expect(startFrom({ rebuilds: [r250, r259], liveVersion: '1.0.0' })).toBeNull();
  });

  it('starts again when it serves another build than the public one', () => {
    // 2026-11-05: release/android began before PR 319 (so it ran PR 322's code), while Play showed build 48, made from PR 285.
    const r285 = { sha: 'c285', time: '2026-10-30T13:19:00Z' };
    const r322 = { sha: 'c322', time: '2026-11-03T22:50:53Z' };
    const r319 = { sha: 'c319', time: '2026-11-03T22:51:00Z' };
    const all = [r250, r259, r285, r322, r319];
    expect(servesAnother({ since: [r319], all, liveVersion: '2026.1030.1319' })).toBe('c322');
    expect(servesAnother({ since: [r322, r319], all, liveVersion: '2026.1030.1319' })).toBeNull();
    // The store cannot be read, or every new build is public: the hourly cleanup's other steps decide.
    expect(servesAnother({ since: [r319], all, liveVersion: null })).toBeNull();
    expect(servesAnother({ since: [r319], all, liveVersion: storeVersion(r319.time) })).toBeNull();
  });

  it('puts back the tags of new builds made while it kept no branch, from scripts/release-rebuilds.json', () => {
    const listed = listedRebuilds(readFileSync('scripts/release-rebuilds.json', 'utf8'));
    expect(listed.ios.length).toBeGreaterThan(0);
    expect(listed.ios.every((s) => /^[0-9a-f]{40}$/.test(s))).toBe(true);
    expect(listedRebuilds('{"ios": ["not a commit"]}')).toEqual({ ios: [], android: [] });
  });
});

describe('which platforms keep release branches', () => {
  it('every platform by default, or only those named in RELEASE_BRANCH_PLATFORMS', () => {
    expect(platformsFrom(undefined)).toEqual(['ios', 'android']);
    expect(platformsFrom('android')).toEqual(['android']);
    expect(platformsFrom('android ios')).toEqual(['ios', 'android']);
  });

  it('a merge that needs a new build only tags the branch for the build that is still public', () => {
    expect(afterMerge({ oldFingerprint: '138329bf', newFingerprint: '9708027b', branchExists: true })).toBe('tag');
  });
});

describe('a copy with a conflict', () => {
  const a = '0123abcd'.padEnd(40, '0');
  const b = '89abcdef'.padEnd(40, '1');

  it('finds the first commit from the copy branch name, of one merge or a catch-up', () => {
    expect(copyBranch('android', a)).toBe('copy/android/0123abcd');
    expect(copyBranch('ios', a, b)).toBe('copy/ios/0123abcd-89abcdef');
    expect(commitOfCopy('copy/android/0123abcd')).toBe('0123abcd');
    expect(commitOfCopy('copy/ios/0123abcd-89abcdef')).toBe('0123abcd');
    expect(commitOfCopy('feature/x')).toBeNull();
  });

  it('reads the commits it copies from its body, oldest first', () => {
    expect(commitsOfCopy(`Copies these 2 merges from main:\n\n- ${a} #259 Fix one\n- ${b} #262 Fix two\n\nCopying …`)).toEqual([a, b]);
    // Copies made before the list named pull requests.
    expect(commitsOfCopy(`- ${a} Merge pull request #259 from x`)).toEqual([a]);
    expect(commitsOfCopy(null)).toEqual([]);
  });

  it('names each merge it copies by its pull request and title, as the ops dashboard reads it', () => {
    expect(mergeName('Merge pull request #317 from genesis-ai-dev/claude/project-thread-nm4lpf\n\nShow maps the study guide points to (LAN-222)\n'))
      .toEqual({ pr: 317, title: 'Show maps the study guide points to', label: '#317 Show maps the study guide points to' });
    // A copy names no Linear issue: Linear's GitHub integration would move it back to In Progress.
    expect(mergeName('Merge pull request #382 from genesis-ai-dev/claude/x\n\nLAN-232: New language starts on Whole Bible\n').label).toBe('#382 New language starts on Whole Bible');
    expect(mergeName('Merge pull request #557 from o/b\n\nTwo iPhones offer Connect (LAN-148, LAN-216)').title).toBe('Two iPhones offer Connect');
    expect(mergeName('Merge pull request #315 from genesis-ai-dev/claude/b')).toEqual({ pr: 315, title: null, label: '#315' });
    expect(mergeName('Fix a typo\n\nMore')).toEqual({ pr: null, title: null, label: 'Fix a typo' });
  });

  it('without Claude, names the files in conflict and the steps for a person to finish it', () => {
    const note = conflictNote('0123abcd', 'release/android', ['apps/mobile/src/a.ts', 'packages/core/src/b.ts']);
    expect(note).toContain('release/android');
    expect(note).toContain('- `apps/mobile/src/a.ts`');
    expect(note).toContain('git cherry-pick -x 0123abcd');
    expect(note).toContain('CLAUDE_CODE_OAUTH_TOKEN');
    expect(conflictNote('0123abcd', 'release/ios', ['a.ts'], ['89abcdef', 'fedcba98'])).toContain('the same for the 2 after it');
  });

  it('leaves Claude only the conflicts in the phone app and its tests; elsewhere the release branch keeps its own version', () => {
    for (const f of ['apps/mobile/src/audio/useClip.ts', 'apps/mobile/src/i18n/en.json', 'apps/mobile/test/workspace.test.ts', 'packages/core/src/reducer.ts',
      'packages/sync/test/push.test.ts', 'e2e/ui/06-recording-silence.spec.ts', 'package-lock.json']) expect(needsHand(f), f).toBe(true);
    // From the dry run of the iPhone catch-up on 2026-11-05: conflicts that need no hand.
    for (const f of ['docs/decisions.md', 'docs/ui-test-suite/README.md', 'scripts/secrets.mjs', 'server/jobRuns.ts', 'apps/web/test/languageRecords.test.ts',
      'e2e/tutorials/make-videos.ts', 'apps/mobile/README.md']) expect(needsHand(f), f).toBe(false);
  });

  it('each copy carries main\'s workflows and script for release branches, as a pull request runs its own branch\'s', () => {
    for (const f of MACHINERY) expect(() => readFileSync(f), f).not.toThrow();
    expect(MACHINERY).toContain('.github/workflows/release-copy-conflict.yml');
    expect(readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8')).toMatch(/^  pull_request:\n    types: \[labeled\]/m);
  });

  it('pushes Claude\'s commits with one credential, so the checkout keeps none of its own', () => {
    // PRs 434 to 444 (2026-11-13): actions/checkout v7 keeps its token in a file that an includeIf entry pulls in, which
    // Claude's action does not remove, so finish-copy's push sent two Authorization headers and GitHub answered 400.
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    const checkout = /\n {6}- uses: actions\/checkout@[^\n]*\n((?: {8}.*\n)+)/.exec(yml)?.[1] ?? '';
    expect(checkout).toMatch(/^ {10}persist-credentials: false$/m);
    expect(readFileSync('scripts/release-branches.mjs', 'utf8')).toMatch(/GIT_CONFIG_KEY_0: 'http\.https:\/\/github\.com\/\.extraheader'/);
  });

  it('Claude signs in with the Claude plan token, or an API key, and the workflow comments instead when there is neither', () => {
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toMatch(/HAS_CLAUDE_KEY: \$\{\{ secrets\.CLAUDE_CODE_OAUTH_TOKEN != '' \|\| secrets\.ANTHROPIC_API_KEY != '' \}\}/);
    expect(yml).toMatch(/claude_code_oauth_token: \$\{\{ secrets\.CLAUDE_CODE_OAUTH_TOKEN \}\}/);
    expect(yml).toMatch(/if: env\.HAS_CLAUDE_KEY != 'true'\n\s+env:[\s\S]*?conflict-note/);
    expect(yml).toMatch(/claude-code-action@[0-9a-f]{40} # v1\.[0-9.]+\n\s+if: env\.HAS_CLAUDE_KEY == 'true'/);
  });

  it('reads the decisions a text cites by path, as the decision log\'s test does, numbered and dated', () => {
    const text = [
      '# (docs/decisions/2026-11-20-copies-let-claude-run-the-tests.md).',
      ' * docs/decisions/2026-11-24-a-merge-closes-the-issues-it-fixes.md: and again',
      '(docs/decisions/2026-11-20-copies-let-claude-run-the-tests.md)',
      'see docs/decisions/0155-while-a-new-build-is-in.md, and decisions.md 155'
    ].join('\n');
    expect(citedDecisions(text)).toEqual([
      'docs/decisions/0155-while-a-new-build-is-in.md',
      'docs/decisions/2026-11-20-copies-let-claude-run-the-tests.md',
      'docs/decisions/2026-11-24-a-merge-closes-the-issues-it-fixes.md'
    ]);
    expect(citedDecisions('decisions.md 155, and no path')).toEqual([]);
  });

  it('every decision the machinery cites is on main, so a copy can take it with the machinery', () => {
    // 26 copies failed unit from 2026-11-18 to 11-22: release-copy-conflict.yml cited a decision release/ios did not have.
    const cited = citedDecisions(MACHINERY.map((f) => readFileSync(f, 'utf8')).join('\n'));
    expect(cited.length).toBeGreaterThan(0);
    for (const f of cited) expect(() => readFileSync(f), f).not.toThrow();
  });

  it('each copy also takes main\'s server-calls check, which reads main\'s server on a release branch', () => {
    // PR 344 (2026-11-05) failed: the release branch's own server-calls check read its old server.
    expect(MACHINERY).toEqual(expect.arrayContaining(['scripts/server-calls.mjs', 'scripts/serverCalls.test.ts']));
  });

  it('takes every file its machinery imports, so main\'s machinery runs on a branch from before any of main\'s changes', () => {
    // PRs 437 and 441 (2026-11-13) failed: main's serverCalls.test.ts imported the store build guard, which a copy does not take,
    // and release/ios's guard, from before carried builds, had no FIELD_PROFILES.
    const local = /(?:from|import\()\s*'(\.{1,2}\/[^']+)'/g;
    for (const file of MACHINERY.filter((f) => /\.(m?js|ts)$/.test(f))) {
      for (const [, spec] of readFileSync(file, 'utf8').matchAll(local)) {
        expect(MACHINERY, `${file} imports ${spec}`).toContain(posix.normalize(posix.join(posix.dirname(file), spec)));
      }
    }
  });

  it('a copy whose checks failed, or that Claude did not finish, gets Claude again up to 3 times, then a person', () => {
    expect(FIX_TRIES).toBe(3);
    expect(nextForCopy({ labels: [], gate: 'FAILURE', tries: 0 })).toBe('try');
    expect(nextForCopy({ labels: [], gate: 'FAILURE', tries: 2 })).toBe('try');
    expect(nextForCopy({ labels: [], gate: 'FAILURE', tries: 3 })).toBe('person');
    // Not finished: the conflict label alone, whatever the checks say.
    expect(nextForCopy({ labels: [CONFLICT_LABEL], gate: 'SUCCESS', tries: 0 })).toBe('try');
    expect(nextForCopy({ labels: [CONFLICT_LABEL], gate: null, tries: 1 })).toBe('try');
    expect(nextForCopy({ labels: [CONFLICT_LABEL], gate: 'FAILURE', tries: 3 })).toBe('person');
    // A conflict with the release branch: another copy merged first.
    expect(nextForCopy({ labels: [], gate: 'SUCCESS', tries: 0, conflicting: true })).toBe('try');
    expect(nextForCopy({ labels: [], gate: null, tries: 3, conflicting: true })).toBe('person');
    // GitHub runs no pull_request workflow on a copy with a conflict, so its label started nothing (PR 347, 2026-11-06).
    expect(nextForCopy({ labels: [CLAUDE_LABEL], gate: null, tries: 1, conflicting: true })).toBe('try');
    expect(nextForCopy({ labels: [CLAUDE_LABEL], gate: null, tries: 3, conflicting: true })).toBe('person');
    expect(nextForCopy({ labels: [CLAUDE_LABEL], gate: null, tries: 1, conflicting: true, sinceTry: 61 })).toBe('try');
    // Within the hour after a try, the Claude that the try started may still run (PR 347, 2026-11-06 03:26 UTC).
    expect(CLAUDE_MINUTES).toBe(60);
    expect(nextForCopy({ labels: [CLAUDE_LABEL], gate: null, tries: 3, conflicting: true, sinceTry: 1 })).toBe('none');
    expect(nextForCopy({ labels: [CLAUDE_LABEL], gate: null, tries: 1, conflicting: true, sinceTry: 59 })).toBe('none');
    expect(nextForCopy({ labels: [PERSON_LABEL], gate: null, tries: 3, conflicting: true })).toBe('none');
    // Claude is on it, or a person is, or nothing failed (yet).
    expect(nextForCopy({ labels: [CLAUDE_LABEL], gate: 'FAILURE', tries: 0 })).toBe('none');
    expect(nextForCopy({ labels: [CLAUDE_LABEL, CONFLICT_LABEL], gate: 'FAILURE', tries: 0 })).toBe('none');
    expect(nextForCopy({ labels: [PERSON_LABEL], gate: 'FAILURE', tries: 3 })).toBe('none');
    expect(nextForCopy({ labels: [], gate: 'SUCCESS', tries: 0 })).toBe('none');
    expect(nextForCopy({ labels: [], gate: null, tries: 0 })).toBe('none');
  });

  it('the hourly run counts its tries, for failed checks or a copy not finished', () => {
    expect(isTry('The checks of this copy failed on f953d263, so Claude tries to fix them (try 1 of 3, decisions.md 155).')).toBe(true);
    expect(isTry('Claude did not finish this copy, so Claude tries again (try 2 of 3, decisions.md 155).')).toBe(true);
    expect(isTry('Claude did not finish this copy: Claude wrote no result. Claude tries again within the hour (decisions.md 155).')).toBe(false);
    expect(isTry('- cd174764 #315 Show maps: copied.')).toBe(false);
    expect(isTry(undefined)).toBe(false);
  });

  it('a copy is finished when Claude gave each listed commit a result, and each one copied is on the branch', () => {
    const a = 'a'.repeat(40);
    const b = 'b'.repeat(40);
    const names = { [a]: '#315 Show maps', [b]: '#270 Wait for the language' };
    const on = new Set([a]);
    const onBranch = (sha: string) => on.has(sha);
    expect(copyResult({
      listed: [a, b], names, onBranch,
      result: { commits: [{ sha: a, result: 'copied', why: 'It fixes the study guide.' }, { sha: b.slice(0, 8), result: 'left out', why: 'Only the new build has it.' }] }
    })).toEqual({
      done: true, copied: 1,
      lines: ['- aaaaaaaa #315 Show maps: copied. It fixes the study guide.', '- bbbbbbbb #270 Wait for the language: left out. Only the new build has it.']
    });
    // Everything left out: finished, and nothing copied, so the copy is closed.
    expect(copyResult({ listed: [b], onBranch, result: { commits: [{ sha: b, result: 'left out' }] } })).toEqual({ done: true, copied: 0, lines: ['- bbbbbbbb: left out.'] });
    // Not finished: no result, Claude says so, a commit with no result, or one said copied that is not on the branch.
    expect(copyResult({ listed: [a], onBranch, result: null })).toEqual({ done: false, why: 'Claude wrote no result' });
    expect(copyResult({ listed: [a], onBranch, result: { unfinished: 'b.tsx has a conflict I could not resolve' } })).toEqual({ done: false, why: 'b.tsx has a conflict I could not resolve' });
    expect(copyResult({ listed: [a, b], onBranch, result: { commits: [{ sha: a, result: 'copied' }] } })).toEqual({ done: false, why: 'bbbbbbbb has no result' });
    expect(copyResult({ listed: [b], onBranch, result: { commits: [{ sha: b, result: 'copied in part' }] } })).toEqual({ done: false, why: 'bbbbbbbb is not on the branch' });
    expect(copyResult({ listed: [a], onBranch, result: { commits: [{ sha: a, result: 'merged' }] } })).toEqual({ done: false, why: 'aaaaaaaa has no result' });
    expect(copyResult({ listed: [], onBranch, result: { commits: [] } })).toEqual({ done: false, why: 'the pull request lists no commits' });
  });

  it('Claude examines every copy and takes out what does not fit the public build, and auto-merge waits for Claude', () => {
    // Caleb, 2026-11-05: Claude examines every copy before it merges.
    expect(CLAUDE_LABEL).toBe('copy-claude');
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toContain('Examine each copied commit against this branch\'s code');
    expect(yml).toContain('Take out each part that does not fit');
    const script = readFileSync('scripts/release-branches.mjs', 'utf8');
    const finish = script.slice(script.indexOf('function finishCopy('), script.indexOf('async function main'));
    expect(finish).toContain("'merge', pr, '--auto', '--squash'");
    expect(finish.indexOf('if (!outcome.done)')).toBeLessThan(finish.indexOf("'--auto'"));
    const copyFn = script.slice(script.indexOf('function copy('), script.indexOf('async function liveVersion'));
    expect(copyFn).toContain("'--label', CLAUDE_LABEL");
    expect(copyFn).not.toContain("'--auto'");
  });

  it('a refused command never holds a copy back, because the release branch takes a copy only when its gate passes', () => {
    // 2026-11-19 to 21: refused commands left checked copies unfinished (#578, #588, #590, #595, #597), while the gate ran the tests on each.
    const ruleset = JSON.parse(readFileSync('.github/rulesets/release.json', 'utf8'));
    expect(ruleset.conditions.ref_name.include).toEqual(['refs/heads/release/*']);
    expect(ruleset.rules.find((r: { type: string }) => r.type === 'required_status_checks').parameters.required_status_checks.map((c: { context: string }) => c.context)).toEqual(['gate']);
    expect(BLOCKED_LABEL).toBe('copy-claude-blocked');
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toContain('--denied "$DENIED"');
    expect(yml).toContain('steps.denied.outputs.count');
    // Only a refused npm, npx or node counts: a refused echo or python3 left #578 and #588 unfinished although Claude checked them.
    const counter = yml.slice(yml.indexOf('- id: denied'), yml.indexOf("- name: Push Claude's commits"));
    const source = String.raw`(^|[;&|(]\s*)(npm|npx|node)\s`;
    expect(counter).toContain(`/${source}/.test(`);
    const re = new RegExp(source);
    for (const c of ['npm ci', 'cd apps/mobile && npx tsc -b', 'node scripts/x.mjs']) expect(re.test(c)).toBe(true);
    for (const c of ["echo '{}' > .release-copy.json", "python3 - <<'E'", 'cd apps/mobile; grep -n BUDGET x']) expect(re.test(c)).toBe(false);
    expect(counter).toContain('count=${blocked.length}');
    // A joined command is refused whole when one part is not allowed: Claude runs each one alone, and may read output (#578, #588).
    expect(yml).toContain('Run each command on its own');
    const allowed = /--allowedTools "([^"]*)"/.exec(yml)?.[1].split(',') ?? [];
    for (const t of ['Bash(npm:*)', 'Bash(cat:*)', 'Bash(head:*)', 'Bash(tail:*)', 'Bash(grep:*)', 'Bash(ls:*)', 'Bash(wc:*)']) expect(allowed).toContain(t);
    const script = readFileSync('scripts/release-branches.mjs', 'utf8');
    const finish = script.slice(script.indexOf('function finishCopy('), script.indexOf('async function main'));
    expect(finish).not.toContain("'--add-label', BLOCKED_LABEL");
    expect(finish).toContain("'--remove-label', BLOCKED_LABEL");
    const deniedLine = finish.slice(finish.indexOf('if (denied > 0)'), finish.indexOf('\n', finish.indexOf('if (denied > 0)')));
    expect(deniedLine).toContain('console.log(');
    expect(deniedLine).not.toContain('outcome');
  });

  it('finds a copied commit on a branch whose messages pass 1 MB', () => {
    // 2026-11-21: release/ios's log of messages passed spawnSync's 1 MB, and every copy's finish failed (#611, #612).
    const dir = mkdtempSync(posix.join(tmpdir(), 'copied-'));
    try {
      const git = (...args: string[]) => {
        const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
        expect(r.status, r.stderr).toBe(0);
      };
      const a = 'a'.repeat(40);
      git('init', '-q');
      git('commit', '-q', '--allow-empty', '-m', `Copy\n\n(cherry picked from commit ${a})`);
      writeFileSync(posix.join(dir, 'long.txt'), 'x'.repeat(1_500_000));
      git('commit', '-q', '--allow-empty', '-F', 'long.txt');
      expect(copiedOn(a, 'HEAD', dir)).toBe(true);
      expect(copiedOn('b'.repeat(40), 'HEAD', dir)).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('Claude reads the failed checks and fixes them, and never skips a test', () => {
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toContain('gh run view <run id> --log-failed');
    expect(yml).toContain('Never skip, disable or weaken a test');
    expect(yml).toMatch(/--allowedTools "[^"]*Bash\(gh run view:\*\)/);
    expect(yml).toContain(`github.event.label.name == '${CLAUDE_LABEL}'`);
  });

  it('the hourly run waits for the new checks of a copy it just freshened, and sends Claude to a copy that conflicts', () => {
    // 2026-11-05 22:25 UTC: PR 344 got a try for the failed checks of the commit before the one just pushed.
    const script = readFileSync('scripts/release-branches.mjs', 'utf8');
    expect(script).toContain('fixFailedCopies(platform, freshenCopies(platform));');
    const fix = script.slice(script.indexOf('function fixFailedCopies('), script.indexOf('function freshenCopies('));
    // Its old commit's checks count for nothing; a conflict still sends Claude; one labelled for Claude already has Claude.
    expect(fix).toContain("fresh.pushed.has(pr.number) ? null");
    expect(fix).toContain('(fresh.labelled.has(pr.number) && !conflicting)) continue;');
    expect(fix).toContain("pr.mergeable === 'CONFLICTING'");
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toContain('--json mergeable` says CONFLICTING');
    expect(yml).toContain('Never rebase, and never force a push.');
  });

  it('Claude commits and writes its result, and the next step pushes, comments and turns on auto-merge', () => {
    // 2026-11-05: two of Claude's runs said "copied", and no push of theirs reached the branch.
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toContain('Do not push, comment, label, close or merge');
    expect(yml).toContain('`.release-copy.json`');
    expect(yml).toContain('echo /.release-copy.json >> .git/info/exclude');
    // Claude reads the pull request and its checks; only the workflow's own copy of the script writes to GitHub.
    const tools = /--allowedTools "([^"]*)"/.exec(yml)?.[1].split(',') ?? [];
    expect(tools.filter((t) => t.startsWith('Bash(gh '))).toEqual(['Bash(gh pr checks:*)', 'Bash(gh pr view:*)', 'Bash(gh pr diff:*)', 'Bash(gh run view:*)', 'Bash(gh run list:*)']);
    expect(yml).toMatch(/cp scripts\/release-branches\.mjs "\$RUNNER_TEMP\/copy\/"/);
    expect(yml).toMatch(/if: always\(\) && steps\.claude\.outcome != 'skipped'\n[\s\S]*?GH_TOKEN: \$\{\{ steps\.token\.outputs\.token \}\}[\s\S]*?node "\$RUNNER_TEMP\/copy\/release-branches\.mjs" finish-copy/);
    expect(yml).toMatch(/^concurrency:\n  group: release-copy-\$\{\{ github\.event\.pull_request\.number \|\| github\.event\.client_payload\.pr \}\}\n  cancel-in-progress: false/m);
  });

  it('the hourly run starts Claude on a copy with a conflict through a repository_dispatch, which runs main\'s workflow', () => {
    // 2026-11-06 00:42 UTC: the label on PR 347 started nothing, as GitHub runs no pull_request workflow on a pull request with a conflict.
    const script = readFileSync('scripts/release-branches.mjs', 'utf8');
    const start = script.slice(script.indexOf('function startClaude('), script.indexOf('function freshenCopies('));
    expect(start).toContain("'--add-label', CLAUDE_LABEL");
    expect(start).toMatch(/if \(!conflicting\) return;\n[\s\S]*?`repos\/\$\{repo\}\/dispatches`[\s\S]*?`event_type=\$\{DISPATCH_EVENT\}`, '-F', `client_payload\[pr\]=\$\{pr\}`/);
    expect(script.slice(script.indexOf('function fixFailedCopies('), script.indexOf('function startClaude('))).toContain('startClaude(pr.number, conflicting);');
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toMatch(new RegExp(`^  repository_dispatch:\\n    types: \\[${DISPATCH_EVENT}\\]`, 'm'));
    expect(yml).toContain("if: (github.event_name == 'repository_dispatch' || (github.event.label.name == 'copy-claude' && startsWith(github.event.pull_request.base.ref, 'release/')))");
    // A dispatch names only a number: the workflow finds the copy and stops unless it is an open copy onto a release branch.
    expect(yml).toMatch(/- id: copy\n[\s\S]*?PR: \$\{\{ github\.event\.pull_request\.number \|\| github\.event\.client_payload\.pr \}\}[\s\S]*?"\$base" != release\/\*[\s\S]*?exit 1/);
    expect(yml.indexOf('- id: copy')).toBeLessThan(yml.indexOf('actions/checkout@'));
    expect(yml).toContain('ref: ${{ steps.copy.outputs.head }}');
    // The hourly run waits for a Claude run as long as the workflow lets one run.
    expect(yml).toContain(`timeout-minutes: ${CLAUDE_MINUTES}\n`);
    expect(script.slice(script.indexOf('function fixFailedCopies('), script.indexOf('function startClaude('))).toContain("'--json', 'number,headRefName,headRefOid,labels,comments,statusCheckRollup,mergeable'");
    // After the step that finds the copy, nothing reads the pull request from the event.
    expect(yml.slice(yml.indexOf('- uses: actions/checkout@'))).not.toContain('github.event.');
  });

  it('Claude\'s action lets the release bot that labels the copy start it', () => {
    // Without it, the first iPhone catch-up (2026-11-05) failed: "Workflow initiated by non-human actor".
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toMatch(/claude-code-action@[0-9a-f]{40} # v1\.[0-9.]+\n[\s\S]*?\n\s+allowed_bots: langquest-release-branches\n/);
  });

  it('Claude may run npm ci and the guardrails on a copy, which the release bot opens from merged code', () => {
    // From v1.0.276 (2026-11-16) the action refused them on every copy, so Claude's tries on #549, #559 and #564 checked nothing.
    const yml = readFileSync('.github/workflows/release-copy-conflict.yml', 'utf8');
    expect(yml).toMatch(/\n\s+restrict_untrusted_prs: "false"\n/);
    // Only the copy workflow: every other Claude job keeps the action's default.
    for (const other of ['user-issues.yml', 'tutorials.yml', 'tutorial-review.yml', 'phone-tests.yml']) {
      expect(readFileSync(`.github/workflows/${other}`, 'utf8')).not.toContain('restrict_untrusted_prs');
    }
  });

  it('the workflow keeps a release branch for both platforms', () => {
    expect(readFileSync('.github/workflows/release-branches.yml', 'utf8')).not.toContain('RELEASE_BRANCH_PLATFORMS: ${{');
  });
});

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cardWordProblems } from './card-words.mjs';
import { approvedVersion, notMerging } from './user-issues-fix.mjs';

/** A "merge it" stays with the issue while Claude changes the fix (docs/decisions/2026-12-31-a-merge-it-stays-with-the-issue.md). */

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
// Without the GIT_* a git hook exports: in a worktree's pre-push hook GIT_DIR names the real repository.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_')));
let root = '';
/** git in the scratch repository, at a fixed time of December 22. */
const git = (args: string[], hour = 12) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.org', ...args], {
  cwd: root, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'],
  env: { ...env, GIT_AUTHOR_DATE: `2026-12-22T${hour}:00:00Z`, GIT_COMMITTER_DATE: `2026-12-22T${hour}:00:00Z` }
});
const save = (file: string, words: string, hour: number, message: string) => {
  writeFileSync(join(root, file), words);
  git(['add', '-A'], hour);
  git(['commit', '-q', '-m', message], hour);
};
const YES = '2026-12-22T14:30:00.080Z';

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'merge-stays-'));
  git(['init', '-q', '-b', 'main']);
  save('app.txt', 'one\ntwo\n', 10, 'main 1');
  // The draft fix, at 13:00; the person says "merge it" at 14:30.
  git(['checkout', '-q', '-b', 'fix']);
  save('app.txt', 'one\nTWO\n', 13, 'the fix');
  git(['checkout', '-q', 'main']);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('the version a person said to merge', () => {
  it('is the fix as its branch had it then, not as Claude changed it later', () => {
    const then = approvedVersion(git, 'fix', YES);
    expect(then).toContain('+TWO');
    // Main changes, and Claude puts the fix on it: the branch's head and main are the new commit's parents.
    save('new.txt', 'on main\n', 15, 'main 2');
    git(['checkout', '-q', 'fix']);
    git(['merge', '-q', '--no-ff', '-m', 'the fix again', 'main'], 16);
    save('app.txt', 'one\nTWO, and more\n', 17, 'the fix changed');
    git(['checkout', '-q', 'main']);
    expect(approvedVersion(git, 'fix', YES)).toBe(then);
    expect(approvedVersion(git, 'fix', '2026-12-22T18:00:00Z')).toContain('+TWO, and more');
    // What main brought in is not part of the fix.
    expect(approvedVersion(git, 'fix', '2026-12-22T18:00:00Z')).not.toContain('new.txt');
  });

  it('is none before there was a fix, and none once that fix is in main', () => {
    expect(approvedVersion(git, 'fix', '2026-12-22T11:00:00Z')).toBeNull();
    git(['merge', '-q', '--no-ff', '-m', 'the pull request', 'fix'], 16);
    expect(approvedVersion(git, 'fix', YES)).toBeNull();
    // A new fix on the same branch later: the "merge it" was for the first one.
    git(['checkout', '-q', 'fix']);
    save('app.txt', 'one\nTWO\nthree\n', 17, 'another fix');
    git(['checkout', '-q', 'main']);
    expect(approvedVersion(git, 'fix', YES)).toBeNull();
  });
});

describe('what the step after Claude hands on', () => {
  /** Runs the step as the workflow does, with what the step before Claude left, and answers its notes.json. */
  const patchStep = ({ verdict = 'approved', mergeSaid = YES as string | null, ids = [] as string[], saysMerge = false, keep = true } = {}) => {
    const dir = join(root, '.user-issues'), out = join(root, '..', `${root.split('/').at(-1)}-out`), notes = join(out, 'before.json');
    mkdirSync(dir, { recursive: true });
    mkdirSync(out, { recursive: true });
    writeFileSync(join(dir, 'fix.json'), JSON.stringify({ summary: 'The same fix on the newest code.', tests: 'app.test.ts', verdict, cause: 'c', proof: 'p' }));
    writeFileSync(notes, JSON.stringify({ ids, draft: null, saysMerge, mergeSaid }));
    if (keep) writeFileSync(`${notes}.approved.patch`, 'the version the person read');
    try {
      execFileSync('node', [new URL('./user-issues.mjs', import.meta.url).pathname, 'fix-patch', '.user-issues'], { cwd: root, env: { ...env, FIX_OUT: out, FIX_NOTES: notes }, encoding: 'utf8', stdio: 'pipe' });
      const got = join(out, 'notes.json');
      return { notes: existsSync(got) ? JSON.parse(readFileSync(got, 'utf8')) : null, kept: existsSync(join(out, 'approved.patch')), verdict: JSON.parse(readFileSync(join(out, 'fix.json'), 'utf8')).verdict };
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  };
  const ID = '0d000000-0000-4000-8000-0000000000aa';

  it('keeps the yes, with the version it was for, when Claude changed the code and says it is the same fix', () => {
    writeFileSync(join(root, 'app.txt'), 'one\nTWO on the newest code\n');
    // In the run that has the "merge it", in a run with none (a new try, a pull request handed back), and with another message.
    for (const run of [{ ids: [ID], saysMerge: true }, {}, { ids: [ID] }]) {
      const got = patchStep(run);
      expect(got.notes, JSON.stringify(run)).toMatchObject({ approved: true, again: true, changed: true });
      expect(got.kept).toBe(true);
      expect(got.verdict).toBe('approved');
    }
  });

  it('drops it when Claude does not say so, when nobody said it, or when that version cannot be read', () => {
    writeFileSync(join(root, 'app.txt'), 'one\nTWO on the newest code\n');
    for (const run of [{ verdict: 'review' }, { mergeSaid: null }, { keep: false }]) {
      const got = patchStep({ ids: [ID], saysMerge: true, ...run });
      expect(got.notes, JSON.stringify(run)).toMatchObject({ approved: false, again: false });
      expect(got.kept).toBe(false);
      expect(got.verdict).toBe('review');
    }
    expect(patchStep({ verdict: 'fix' }).notes).toBeNull();
  });
});

describe('the card and the reviewer', () => {
  it('says why a changed fix does not merge after "merge it"', () => {
    const said = notMerging({ saysMerge: true, approved: false, changed: true });
    expect(said).toMatch(/did not merge.*say "merge it" again/);
    expect(cardWordProblems(said)).toEqual([]);
    expect(notMerging({ saysMerge: true, approved: true, again: true, changed: true })).toBe('');
  });

  it('gives the reviewer both versions, and its rule for them', () => {
    const yml = read('.github/workflows/user-issues.yml');
    const vet = yml.slice(yml.indexOf('\n  vet:\n'), yml.indexOf('\n  open:\n'));
    expect(vet).toContain('cp "$RUNNER_TEMP/team/fix/approved.patch" .user-issues-vet/approved.patch');
    const skill = read('.agents/skills/user-issues/SKILL.md');
    for (const part of ['When a merge it still stands', 'When a developer already said to merge it']) {
      expect(skill, part).toContain(`### ${part}`);
      expect(yml, part).toContain(`"${part}"`);
    }
  });
});

// Whether the commit that Deploy to testers ships already passed guardrails
// on GitHub, so that its `checks` job does not run the typecheck and unit
// tests a second time (decisions.md 164, amended 2026-12-04). The evidence is
// the one a guardrails push run takes to skip its own jobs
// (scripts/ci-tested.mjs): a green `gate` from the GitHub Actions app, in a
// guardrails merge_group or push run of this very commit. Main takes commits
// only through the merge queue (.github/rulesets/main.json), so every merge
// has one before its push reaches EAS.
//
// Anything else, and any error, says no, and the job runs the typecheck and
// tests itself as it did before: the deploy is never checked less than it
// was. GitHub's API is read without a key (the repository is public);
// GITHUB_TOKEN is used when a job has one.
//
//   node scripts/deploy-tested.mjs --sha <full commit id>   exits 0 when tested, 1 when not
import { fileURLToPath } from 'node:url';
import { alreadyTested, githubApi } from './ci-tested.mjs';

/** The repository whose guardrails runs hold the answer. */
export const REPO = 'genesis-ai-dev/langquest-next';

/**
 * `{ tested, why }` for the commit `sha`. Never throws: an answer GitHub
 * cannot give is "not tested".
 */
export async function deployTested(sha, { api = githubApi() } = {}) {
  if (!/^[0-9a-f]{40}$/i.test(sha ?? '')) return { tested: false, why: `"${sha}" is not a full commit id` };
  const short = sha.slice(0, 9);
  try {
    const found = await alreadyTested({ name: 'push', event: {}, repo: REPO, sha, api });
    return found
      ? { tested: true, why: `guardrails passed ${short} on GitHub (${found.url})` }
      : { tested: false, why: `GitHub shows no green gate from a merge queue or push run of ${short}` };
  } catch (err) {
    return { tested: false, why: `GitHub could not be asked about ${short} (${err.message})` };
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [flag, sha] = process.argv.slice(2);
  if (flag !== '--sha') {
    console.error('usage: node scripts/deploy-tested.mjs --sha <full commit id>');
    process.exit(2);
  }
  const { tested, why } = await deployTested(sha);
  console.log(tested ? `${why}, so the typecheck and tests do not run again here.` : `${why}, so the typecheck and tests run here.`);
  process.exit(tested ? 0 : 1);
}

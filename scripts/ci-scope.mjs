// Which guardrails jobs a pull request needs, from the files that it changes
// (decisions.md 150). `checks`, `unit` and `coverage` always run. `server`,
// `web-smoke`, `ui-web`, `android-native` and `ios-native` run when a changed file can
// affect what they test, and the `gate` job passes only when every job that
// the files need has passed.
//
// The files are the pull request's own change: its diff from where it meets
// main. The jobs still test the pull request merged with main, as before.
// In the merge queue, the files are what the queued pull requests change on
// main: the entry's diff from its base, which holds this pull request and
// every one ahead of it.
// A file that no rule below names runs the shared jobs (SHARED: every job
// but `android-native` and `ios-native`, which compile the nearby module's
// Kotlin and Swift, and the http-pings and disguise-launcher modules' Kotlin, and run only for
// those modules and the dependencies they compile against). Any error
// runs every job: this never fails a run. The nightly run and a manual run
// run every job.
// A copy onto a release branch (decisions.md 155) runs only what its update
// to phones can break (RELEASE_JOBS): that branch sends phones JavaScript
// and nothing else. It takes this script from main, whatever its branch has
// (MACHINERY in scripts/release-branches.mjs).
// A merge queue entry whose tree the pull request's own run tested, and a
// push of a commit that the merge queue passed, run none
// (scripts/ci-tested.mjs, decisions.md 164); any other push runs every job.
//
//   node scripts/ci-scope.mjs     in the workflow: reads GITHUB_* and the
//                                 event, writes server=, web-smoke=,
//                                 ui-web=, android-native= and ios-native= (true|false)
//                                 and tested= (the run
//                                 that already passed it, or empty) to
//                                 GITHUB_OUTPUT, and why to the job summary
//   node scripts/ci-scope.mjs <file>...   what those files would run
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { alreadyTested } from './ci-tested.mjs';

/** The jobs that scope can leave out. `checks`, `unit` and `coverage` always run. */
export const JOBS = ['server', 'web-smoke', 'ui-web', 'android-native', 'ios-native'];

/**
 * What shared code, a dependency and a file that no rule names run: every
 * job but `android-native` and `ios-native`, so a change to core or a script
 * compiles no Kotlin or Swift (docs/nearby-sync-plan.md section 7).
 */
export const SHARED = ['server', 'web-smoke', 'ui-web'];

/**
 * The jobs that a copy onto a release branch may run beside `checks`, `unit`
 * and `coverage` (decisions.md 155). All that a release branch ships is the
 * phone app's JavaScript, over the air. Its web app and its server are
 * deployed from main only, so `web-smoke` (with the web size budget) and
 * `server` test nothing that reaches anyone, and a change that needs native
 * code reaches no phone from there.
 */
export const RELEASE_JOBS = ['ui-web'];

const APP = ['web-smoke', 'ui-web'];
const NATIVE = ['android-native', 'ios-native'];

const ROOT = fileURLToPath(new URL('..', import.meta.url));

/**
 * The files under `server/` that the Worker in apps/web imports, itself or
 * through another server file: the browser jobs serve that Worker (its job
 * tick runs the projection pass the UI tests ask for), and Workers Builds
 * deploys it on merge. Read from the relative imports, so a new import needs
 * no rule. The rest of `server/` (the SQL smokes, the Node jobs) is the
 * server job's.
 */
export function workerServerFiles(root = ROOT) {
  const seen = new Set();
  const todo = [];
  const walk = (dir) => {
    for (const name of readdirSync(path.join(root, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(path.join(root, rel)).isDirectory()) walk(rel);
      else if (/\.(ts|tsx|mjs|js)$/.test(name)) todo.push(rel);
    }
  };
  walk('apps/web/worker');
  const resolve = (from, spec) => {
    const base = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
    return [base, `${base}.ts`, `${base}.tsx`, `${base}.mjs`, `${base}.js`, `${base}/index.ts`]
      .find((f) => existsSync(path.join(root, f)) && statSync(path.join(root, f)).isFile());
  };
  while (todo.length) {
    const file = todo.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    for (const [, spec] of readFileSync(path.join(root, file), 'utf8').matchAll(/(?:from|import\()\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
      const found = resolve(file, spec);
      if (found && !seen.has(found)) todo.push(found);
    }
  }
  return [...seen].filter((f) => f.startsWith('server/')).sort();
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The agent team's and the research team's own scripts under `scripts/`
 * (the watch for user issues and its fixes, the research team, card
 * questions, merge issues, the tutorial review, the Claude plan reading) and
 * their unit tests. Only their own workflows run them, and `unit` runs their
 * tests; nothing that `server` or the browser jobs run imports them
 * (scripts/ciScope.test.ts holds that). A script that is not named here,
 * such as the watch's model or the Linear client that the Worker imports,
 * keeps the shared jobs.
 */
export const AGENT_SCRIPTS = [
  'agent-research.mjs',
  'agent-team.mjs',
  'card-questions.mjs',
  'card-words.mjs',
  'card-words.d.mts',
  'claude-plan.mjs',
  'merge-issues.mjs',
  'research-codemap.mjs',
  'research-prompts.mjs',
  'research-run.mjs',
  'research-team.mjs',
  'research-topics.mjs',
  'research-twins.mjs',
  'tutorial-review.mjs',
  'tutorial-review-fix.mjs',
  'user-issues.mjs',
  'user-issues-evidence.mjs',
  'user-issues-fix.mjs',
  'user-issues-linear.mjs',
  'user-issues-logs.mjs',
  'user-issues-text.mjs',
  'agentResearch.test.ts',
  'agentTeam.test.ts',
  'cardQuestions.test.ts',
  'cardWords.test.ts',
  'claudePlan.test.ts',
  'mergeIssues.test.ts',
  'researchRun.test.ts',
  'researchTeam.test.ts',
  'tutorialReview.test.ts',
  'userIssues.test.ts',
].map((name) => `scripts/${name}`);

/**
 * The first rule whose pattern matches a file says which of JOBS it needs.
 * Order matters: the shared code (core, sync, migrations, scripts, CI,
 * dependencies) comes before the rules for documents, so its README runs
 * the shared jobs too. Unit tests anywhere run in `unit`.
 */
export const RULES = [
  // The agent team's and the research team's scripts, and the workflows
  // other than guardrails.yml (the watch, the research, the nightly reviews,
  // the phone tests, the release copies): no shared job runs them, so
  // `checks` and `unit` hold them. guardrails.yml and the actions it uses
  // (.github/actions) keep the shared rule below.
  { pattern: new RegExp(`^(${AGENT_SCRIPTS.map(escape).join('|')})$`), jobs: [] },
  { pattern: /^\.github\/workflows\/(?!guardrails\.yml$)[^/]+\.ya?ml$/, jobs: [] },
  // What every shared job runs on: the shared packages, the database, the
  // dependencies, the CI and its scripts, the library that jobs seed.
  { pattern: /^(packages\/(core|sync)|supabase|library|scripts|\.github|\.githooks)\//, jobs: SHARED },
  // The nearby module's own files also compile its Kotlin (android/) or its
  // Swift (ios/ and its podspec, phase 5), or both for what they share (the
  // contract, the golden vectors), and keep the browser jobs that the app
  // rule below would give them. The app's dependencies and the root lockfile
  // can move expo-modules-core, which the module compiles against (Carl's
  // answer 22), so they run both beside what the dependency rule gives them.
  // All come before that rule, which matches any package.json.
  { pattern: /^apps\/mobile\/modules\/nearby-link\/android\//, jobs: [...APP, 'android-native'] },
  { pattern: /^apps\/mobile\/modules\/nearby-link\/(ios\/|[^/]+\.podspec$)/, jobs: [...APP, 'ios-native'] },
  { pattern: /^apps\/mobile\/modules\/nearby-link\//, jobs: [...APP, 'android-native', 'ios-native'] },
  // The http-pings module is Kotlin alone (Android only, decision
  // 2026-12-02-android-requests-ping-their-connection): every file of it
  // compiles that Kotlin.
  { pattern: /^apps\/mobile\/modules\/http-pings\//, jobs: [...APP, 'android-native'] },
  // So is the disguise-launcher module (Android only, decisions.md 171,
  // amended 2026-12-09), which puts the launcher entries right after an update.
  { pattern: /^apps\/mobile\/modules\/disguise-launcher\//, jobs: [...APP, 'android-native'] },
  { pattern: /^apps\/mobile\/package\.json$|^package-lock\.json$/, jobs: [...SHARED, 'android-native', 'ios-native'] },
  // What the iPhone app's ONNX Runtime pods come from (the microphone
  // module's podspec, its vendor folder and the plugin that puts them in the
  // Podfile, decision 2026-11-21-onnxruntime-pods-from-nuget-and-the-repo)
  // changes what `pod install` takes, so the whole iPhone app compiles again.
  {
    pattern: /^apps\/mobile\/(modules\/microphone-energy\/(vendor\/|[^/]+\.podspec$)|plugins\/withOnnxRuntimePods\.js$)/,
    jobs: [...APP, 'ios-native'],
  },
  // The microphone module's own Kotlin and Swift (the recording pipeline):
  // `android-native` compiles its Kotlin, and `ios-native` builds the iPhone
  // app, which compiles its Swift. Its module config, and the app's own
  // plugins and config, go into both native projects (expo prebuild runs
  // them), so they run both. Before 2026-12-04 none of these
  // compiled anything on a pull request, only in the store build after merge.
  { pattern: /^apps\/mobile\/modules\/microphone-energy\/android\//, jobs: [...APP, 'android-native'] },
  { pattern: /^apps\/mobile\/modules\/microphone-energy\/ios\//, jobs: [...APP, 'ios-native'] },
  {
    pattern: /^apps\/mobile\/(modules\/microphone-energy\/expo-module\.config\.json$|plugins\/|app\.json$|app\.config\.js$)/,
    jobs: [...APP, ...NATIVE],
  },
  { pattern: /(^|\/)(package\.json|package-lock\.json)$|^(vitest\.config\.ts|tsconfig[^/]*\.json)$/, jobs: SHARED },
  // Words for people and agents: the decision log, the plan, the docs, the
  // skills. Their tests (the decision log's format, links) are unit tests.
  { pattern: /^(docs|\.agents|\.claude|\.hermes)\//, jobs: [] },
  { pattern: /\.md$/, jobs: [] },
  // What the Worker imports from `server/` also runs the browser jobs, which
  // serve that Worker; the rest of `server/` (the SQL smokes, the Node jobs)
  // runs only in `server`.
  { pattern: new RegExp(`^(${workerServerFiles().map(escape).join('|')})$`), jobs: ['server', ...APP] },
  { pattern: /^server\//, jobs: ['server'] },
  // The app, its Worker and the browser tests run in the two browser jobs.
  { pattern: /^(apps\/mobile|apps\/web|e2e)\//, jobs: APP },
  // The v2 import's pass test runs against the local database in `server`
  // (npm run test:integration), beside its unit tests.
  { pattern: /^packages\/v2-import\//, jobs: ['server'] },
  // Lint's rules, the invite email Worker and the ops dashboard's Worker are
  // held by `checks` and `unit` alone (lint, typecheck, unit tests): nothing
  // that the other jobs run imports the ops dashboard.
  { pattern: /^(eslint\.config\.mjs|apps\/invite-email\/|apps\/admin\/)/, jobs: [] },
];

/** The jobs that a list of changed files needs, and for each, the first file that needs it. */
export function scopeFor(files) {
  const why = {};
  for (const file of files) {
    const rule = RULES.find((r) => r.pattern.test(file));
    for (const job of rule ? rule.jobs : SHARED) why[job] ??= rule ? file : `${file} (no rule names it)`;
  }
  return Object.fromEntries(JOBS.map((job) => [job, why[job] ?? null]));
}

/** Whether a run is for a pull request onto a release branch: a copy of main's merges for the public build. */
export const ontoRelease = (name, event) => name === 'pull_request' && /^release\//.test(event.pull_request.base.ref);

/** What a copy onto a release branch runs of the jobs its files need. */
export const releaseScope = (scope) => Object.fromEntries(JOBS.map((job) => [job, RELEASE_JOBS.includes(job) ? scope[job] : null]));

function git(cwd, args) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
}

/** The files a pull request changes at `head`, from where it meets `base`. */
export function changedFiles(cwd, base, head) {
  const from = git(cwd, ['merge-base', base, head]).trim();
  return git(cwd, ['diff', '--name-only', '--no-renames', from, head]).split('\n').filter(Boolean);
}

function say(scope, reason, env = process.env, tested = '') {
  const lines = JOBS.map((job) => (scope[job] ? `- ${job} runs: ${scope[job]}` : `- ${job} is not needed`));
  const text = `${reason}\n${lines.join('\n')}`;
  console.log(text);
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, JOBS.map((job) => `${job}=${!!scope[job]}\n`).join('') + `tested=${tested}\n`);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

const everything = (why) => Object.fromEntries(JOBS.map((job) => [job, why]));

/** What a run's changed files are measured between, or null when every job runs. */
export function eventRange(name, event) {
  if (name === 'pull_request') return { what: 'pull request', base: `origin/${event.pull_request.base.ref}`, head: event.pull_request.head.sha };
  if (name === 'merge_group') return { what: 'merge queue entry', base: event.merge_group.base_sha, head: event.merge_group.head_sha };
  return null;
}

const nothing = Object.fromEntries(JOBS.map((job) => [job, null]));

async function main(env = process.env) {
  const args = process.argv.slice(2);
  if (args.length) return say(scopeFor(args), `For ${args.length} file(s):`, {});
  const event = env.GITHUB_EVENT_PATH && JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'));
  const tested = await alreadyTested({ name: env.GITHUB_EVENT_NAME, event, repo: env.GITHUB_REPOSITORY, sha: env.GITHUB_SHA }).catch((err) => {
    console.log(`::warning::Could not tell whether this commit already passed (${err.message.replace(/\s+/g, ' ').trim()}), so it is tested.`);
    return null;
  });
  if (tested) return say(nothing, `No job runs: ${tested.why}, in ${tested.url}.`, env, tested.url);
  const range = eventRange(env.GITHUB_EVENT_NAME, event);
  if (!range) return say(everything(`a ${env.GITHUB_EVENT_NAME ?? 'local'} run`), 'Every job runs.');
  const files = changedFiles(process.cwd(), range.base, range.head);
  // An empty copy is one that waits for Claude to copy what conflicted: its next push brings the files.
  if (ontoRelease(env.GITHUB_EVENT_NAME, event)) return say(releaseScope(scopeFor(files)), `The copy onto ${event.pull_request.base.ref} changes ${files.length} file(s), and ships only the phone app's JavaScript.`, env);
  if (files.length === 0) return say(everything(`the ${range.what} changes no file`), 'Every job runs.');
  say(scopeFor(files), `The ${range.what} changes ${files.length} file(s).`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (err) {
    console.log(`::warning::Could not tell which jobs this pull request needs (${err.message.replace(/\s+/g, ' ').trim()}), so every job runs.`);
    say(everything('which jobs are needed could not be told'), 'Every job runs.');
  }
}

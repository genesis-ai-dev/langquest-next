// Files the nightly guardrails jobs' failures as issues (decisions.md 102),
// so a red night is seen without anyone opening Actions. One issue per
// failing web UI test, one per nightly job that fails on its own, left
// unassigned for triage. As in linear-sync.mjs the state lives in the issues:
// an issue's title names what failed, and its comments say how it went since,
// one comment each time it turns:
//
//   Nightly passed · abc1234 · https://...
//   Nightly failed · abc1234 · https://...
//
// A test that keeps failing adds nothing; one that passes again says so once.
// The reporter closes no test's issue: a fix names it in its commit (LAN-12),
// and linear-sync moves it as it ships. With --close it closes a job's issue
// when the job passes: the tutorial filming's jobs, which no commit fixes
// (docs/decisions/2026-12-22-claude-answers-each-waiting-video-problem.md).
// What fails again after its issue is closed opens a new one, which names the old.
//
//   ui  --status <job.status> --sha <sha> --url <run> [--report <file>]
//                         the web UI suite: an issue per failing test, or one
//                         for the run when it broke as a whole (no report, or
//                         more than MANY tests failing, which is one cause)
//   job --name <job> --status <job.status> --sha <sha> --url <run> [--detail-file <file>]
//                         any other nightly job (fleet, mutation); the file's
//                         text, when there is one, goes on the line and in a
//                         failure's issue (the mutation scores). --close: its
//                         issue closes when it passes. --films <status file>
//                         --kept <outcome of the step that kept them>: a night
//                         of filming (`filmsStatus`)
//
// Add --dry-run to print what would be filed without changing the issues.
// Otherwise it files through the issues door for the jobs (scripts/issues-door.mjs),
// with the job's GitHub OIDC token: the job needs `id-token: write`.
//
// Each suite also leaves one line on its run, an annotation titled
// "Nightly: <suite>" (`nightNotice`): how many passed, or that it broke,
// and the issue of each failure. The ops dashboard's Nightly tests
// part reads those lines from GitHub (apps/admin/src/sources/nightly.ts,
// decisions.md 209). The line is written whether the issues door answered or not.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { issueUrl, issuesDoor } from './issues-door.mjs';

export const PREFIX = 'Nightly: ';
/** More failing tests than this in one run is one cause (the stack down), filed once. */
export const MANY = 15;
export const UI_RUN = 'the nightly web UI suite';
const ARTIFACT = 'ui-web-nightly-results';

const short = (sha) => sha.slice(0, 7);
export const turnComment = (verdict, sha, url) => `Nightly ${verdict} · ${short(sha)} · ${url}`;
export const jobKey = (name) => `the ${name} job`;
/** A job's status (success, failure, cancelled) as words. */
const ended = (status) => (status === 'failure' ? 'failed' : status === 'cancelled' ? 'was cancelled' : `ended ${status}`);

/** How an issue's thing stands from its comments (oldest first). It was opened failing. */
export function lastVerdict(comments) {
  let verdict = 'failed';
  for (const body of comments) {
    const turn = body.match(/^Nightly (failed|passed) · /m);
    if (turn) verdict = turn[1];
  }
  return verdict;
}

const plain = (text) => text.replace(/\x1b\[[0-9;]*m/g, '');
function excerpt(text, lines = 30, chars = 2500) {
  const cut = plain(text).split('\n').slice(0, lines).join('\n');
  return cut.length > chars ? `${cut.slice(0, chars)}…` : cut;
}

/** Each test that ran in a Playwright JSON report: its key, where it is, and how it went. */
export function testsOf(report) {
  const out = [];
  function walk(suite) {
    for (const spec of suite.specs ?? []) {
      for (const t of spec.tests ?? []) {
        const ran = (t.results ?? []).filter((r) => r.status !== 'skipped');
        if (!ran.length) continue;
        // A test marked test.fail that fails is as expected (Playwright's expectedStatus), not a failure.
        const failed = ran.find((r) => r.status !== (t.expectedStatus ?? 'passed'));
        out.push({
          key: `${spec.title}${t.projectName ? ` [${t.projectName}]` : ''}`,
          title: spec.title,
          file: spec.file,
          line: spec.line,
          passed: !failed,
          error: failed ? excerpt(failed.error?.message ?? failed.errors?.[0]?.message ?? failed.status) : null
        });
      }
    }
    for (const child of suite.suites ?? []) walk(child);
  }
  for (const suite of report.suites ?? []) walk(suite);
  return out;
}

const NEXT = 'Fix it and name this issue in the commit, or, if it fails without a product cause, ' +
  'tag the test `@quarantine` and name this issue beside the tag (docs/testing.md).';

function testBody(test, sha, url) {
  const id = test.title.split(' ')[0];
  return [
    `\`e2e/ui/${test.file}:${test.line}\` failed in the nightly run at ${short(sha)}: ${url}`,
    '',
    '```',
    test.error,
    '```',
    '',
    `Screenshots and error context are in the run's \`${ARTIFACT}\` artifact. Here: \`npm run test:ui:web -- e2e/ui/${test.file} -g "${id}"\``,
    '',
    NEXT
  ].join('\n');
}

/**
 * Why a run of the web UI suite broke as a whole, in a sentence, or null when
 * it did not: no report, more than MANY failures (one cause), or a failed
 * job whose tests all passed. `tests` is `testsOf(report)`, or null.
 */
export function uiBroke(tests, status) {
  const failing = tests?.filter((t) => !t.passed).length ?? 0;
  if (!tests) return `The job ${ended(status)} and left no report: the suite did not run to the end.`;
  if (failing > MANY) return `${failing} tests failed, which is one cause rather than ${failing}.`;
  if (status !== 'success' && !failing) return `The job ${ended(status)} with every test that ran passing: a step around the tests broke.`;
  return null;
}

/**
 * What one run of the web UI suite says, as outcomes for `plan`. `report` is
 * the parsed report.json, or null when the suite left none; `status` the
 * job's status (success, failure, cancelled).
 */
export function uiOutcomes(report, status, sha, url) {
  const tests = report ? testsOf(report) : null;
  const failing = tests?.filter((t) => !t.passed) ?? [];
  let broke = uiBroke(tests, status);
  if (broke && failing.length > MANY) {
    broke = [`${broke} The first error:`, '', '```', failing[0].error, '```', '', ...failing.map((t) => `- ${t.key}`)].join('\n');
  }
  const out = [];
  if (broke) out.push({ key: UI_RUN, passed: false, body: `${broke}\n\nRun: ${url}` });
  else if (status === 'success') out.push({ key: UI_RUN, passed: true });
  for (const t of tests ?? []) {
    if (t.passed) out.push({ key: t.key, passed: true });
    else if (failing.length <= MANY) out.push({ key: t.key, passed: false, body: testBody(t, sha, url) });
  }
  return out;
}

/** A nightly job other than the UI suite, by its status. */
export function jobOutcomes(name, status, url, detail = '') {
  const passed = status === 'success';
  const said = detail ? `\n\n${detail}` : '';
  return [{ key: jobKey(name), passed, body: passed ? undefined : `The ${name} job ${ended(status)} in the nightly run: ${url}${said}\n\nIts log says why.` }];
}

/** More videos than this that failed in one language's night is one cause (the stack down), and the job's own. */
export const MANY_FILMS = 10;

/**
 * How a night of filming one language went as a job. nightly.ts fails the job when a video failed or was held, and
 * each such video has a problem of its own on the dashboard: that is no fault of the job. The job failed when it did
 * not get to the end (no status file), did not keep its films, or more than MANY_FILMS videos failed. `night` is the
 * status file it wrote, or null.
 */
export function filmsStatus(status, night, kept) {
  if (status !== 'failure') return status;
  if (!Array.isArray(night?.videos) || kept !== 'success') return status;
  return night.videos.filter((v) => v?.tonight === 'failed').length > MANY_FILMS ? status : 'success';
}

const isOpen = (issue) => !['completed', 'canceled'].includes(issue.stateType);

/**
 * What to tell Linear. `issues` are every issue titled with PREFIX, open or
 * not, each { id, identifier, title, stateType, createdAt, comments }.
 * Returns [{ create: { title, description } } | { comment: { issue, body } } | { close: { issue, body } }]. With
 * `close`, each open issue of what passed closes, with the comment that says so.
 */
export function plan(issues, outcomes, sha, url, { close = false } = {}) {
  const newest = (list) => [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const actions = [];
  for (const o of outcomes) {
    const title = `${PREFIX}${o.key}`;
    const named = issues.filter((i) => i.title === title);
    const open = newest(named.filter(isOpen));
    if (open && o.passed && close) {
      for (const issue of named.filter(isOpen)) actions.push({ close: { issue, body: turnComment('passed', sha, url) } });
    } else if (open) {
      const verdict = o.passed ? 'passed' : 'failed';
      if (lastVerdict(open.comments) !== verdict) actions.push({ comment: { issue: open, body: turnComment(verdict, sha, url) } });
    } else if (!o.passed) {
      const before = newest(named);
      const description = before ? `${o.body}\n\nIt failed before in ${before.identifier}.` : o.body;
      actions.push({ create: { title, description } });
    }
  }
  return actions;
}

/** Carry out a plan, and say what was done. Each issue opened goes in `created`, by its title. */
export async function apply(api, actions, created = new Map()) {
  const out = [];
  for (const a of actions) {
    if (a.create) {
      const id = await api.create(a.create.title, a.create.description);
      created.set(a.create.title, id);
      out.push(`opened ${id}: ${a.create.title}`);
    } else if (a.close) {
      await api.comment(a.close.issue.id, a.close.body);
      await api.close(a.close.issue.id);
      out.push(`${a.close.issue.identifier}: closed`);
    } else {
      await api.comment(a.comment.issue.id, a.comment.body);
      out.push(`${a.comment.issue.identifier}: ${a.comment.body.split(' · ')[0]}`);
    }
  }
  if (!out.length) out.push('nothing new to tell Linear');
  return out;
}

/**
 * The Linear issue of each failing outcome after `apply`: the one it opened
 * (`created`), or the newest open one with that title. In outcome order,
 * each once.
 */
export function issuesOf(issues, outcomes, created = new Map()) {
  const out = [];
  for (const o of outcomes.filter((x) => !x.passed)) {
    const title = `${PREFIX}${o.key}`;
    const id = created.get(title) ?? [...issues].filter((i) => i.title === title && isOpen(i))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.identifier;
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

// --- The line on the run -------------------------------------------------------

/** Each suite's name on its line, by the reporter's command or job name. */
export const SUITES = { ui: 'Web UI suite', 'nightly-fleet': 'Fleet simulation', 'nightly-mutation': 'Mutation tests on core and sync' };

/**
 * The line a nightly suite leaves on its run for the ops dashboard
 * (apps/admin/src/sources/nightly.ts `parseLine` reads it back). Its first
 * line is one of "Broke: <why>", "<passed> of <ran> passed", "Passed" or
 * "Failed"; then, when the suite has more to say than that (the mutation
 * scores), "Detail: <text>"; each line after it is a Linear issue, "<id>" or
 * "<id> <url>". `night` is { ran, passed, ok, broke, detail, issues: [{ id,
 * url }] }: ran and passed are counts, or null for a job that has none; ok
 * says whether a job without counts passed.
 */
export function nightLine(night) {
  const oneLine = (text, max) => text.replace(/\s+/g, ' ').trim().slice(0, max);
  const head = night.broke ? `Broke: ${oneLine(night.broke, 300)}`
    : night.ran !== null && night.ran !== undefined ? `${night.passed} of ${night.ran} passed`
      : night.ok ? 'Passed' : 'Failed';
  const detail = night.detail ? oneLine(night.detail, 600) : '';
  return [head, ...(detail ? [`Detail: ${detail}`] : []), ...(night.issues ?? []).map((i) => (i.url ? `${i.id} ${i.url}` : i.id))].join('\n');
}

/** A workflow command's text, escaped as GitHub reads it (a property also escapes `:` and `,`). */
const escapeData = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) => escapeData(s).replace(/:/g, '%3A').replace(/,/g, '%2C');

/** The line as a notice annotation on the job, titled "Nightly: <suite>". */
export const nightNotice = (suite, night) => `::notice title=${escapeProperty(`${PREFIX}${suite}`)}::${escapeData(nightLine(night))}`;

// --- The issues -------------------------------------------------------------
// In the database since the team's issues left Linear (docs/issues-plan.md), through the door for the jobs.

/** The calls above on the issues door. `door` is issuesDoor()'s answer (or a fake). */
export function issuesApi(door) {
  return {
    /** Every issue titled with PREFIX, open or closed, with its text and comments, oldest comment first. */
    async issues() {
      return (await door.list({ titleStarts: PREFIX, full: true, comments: true, limit: 250 })).map((i) => ({
        id: i.issue, identifier: i.issue, title: i.title, description: i.description ?? '', createdAt: i.createdAt, stateType: i.stateType,
        comments: (i.comments ?? []).map((c) => c.body)
      }));
    },
    async create(title, description) {
      return (await door.create({ title, description })).issue;
    },
    async comment(issueId, body) {
      if (!(await door.comment(issueId, body))) throw new Error(`${issueId}: no such issue`);
    },
    async close(issueId) {
      if (!(await door.update(issueId, { state: 'Live' }))) throw new Error(`${issueId}: no such issue`);
    },
    /** An issue's page on the ops dashboard, for the line on the run. */
    async urlOf(identifier) {
      return issueUrl(identifier);
    }
  };
}

/** Each issue with its address, when Linear gives one; an address that will not come leaves the id alone. */
export async function withUrls(api, ids) {
  return Promise.all(ids.map(async (id) => ({ id, url: api.urlOf ? await api.urlOf(id).catch(() => null) : null })));
}

/** Prints instead of calling Linear, as if no nightly issue were open. */
export function dryApi() {
  let n = 0;
  return {
    issues: async () => [],
    create: async (title, description) => {
      console.log(`[dry-run] open "${title}"\n${description.replace(/^/gm, '  | ')}`);
      return `NEW-${++n}`;
    },
    comment: async (id, body) => console.log('[dry-run] comment on', id, '|', body),
    close: async (id) => console.log('[dry-run] close', id)
  };
}

// --- CLI --------------------------------------------------------------------

export function flags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue;
    const name = argv[i].slice(2);
    out[name] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return out;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const opt = flags(rest);
  const { sha, url } = opt;
  const films = typeof opt.films === 'string' && existsSync(opt.films) ? JSON.parse(readFileSync(opt.films, 'utf8')) : null;
  const status = opt.films ? filmsStatus(opt.status, films, opt.kept) : opt.status;
  if (!['ui', 'job'].includes(command) || !status || !sha || !url || (command === 'job' && !opt.name)) {
    console.error('usage: nightly-report.mjs ui|job [--name <job>] --status <job.status> --sha <sha> --url <run> [--report <file>] [--detail-file <file>] [--films <file> --kept <outcome>] [--close] [--dry-run]');
    process.exit(2);
  }
  let outcomes;
  let night;
  if (command === 'ui') {
    const file = opt.report ?? 'e2e/results/ui/report.json';
    const report = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    const tests = report ? testsOf(report) : null;
    outcomes = uiOutcomes(report, status, sha, url);
    night = { ran: tests?.length ?? null, passed: tests?.filter((t) => t.passed).length ?? null, broke: uiBroke(tests, status) };
  } else {
    const file = opt['detail-file'];
    const detail = typeof file === 'string' && existsSync(file) ? readFileSync(file, 'utf8').trim() : '';
    outcomes = jobOutcomes(opt.name, status, url, detail);
    night = { ran: null, passed: null, ok: status === 'success', broke: ['success', 'failure'].includes(status) ? null : `The job ${ended(status)}.`, detail };
  }
  // The issues first, for their ids; the line on the run is written whatever the issues door says.
  let issues = [];
  let failed = null;
  try {
    const api = opt['dry-run'] ? dryApi() : issuesApi(issuesDoor({ workflow: 'guardrails.yml', as: 'Nightly tests' }));
    const known = await api.issues();
    const created = new Map();
    for (const line of await apply(api, plan(known, outcomes, sha, url, { close: !!opt.close }), created)) console.log(line);
    issues = await withUrls(api, issuesOf(known, outcomes, created));
  } catch (err) {
    failed = err;
  }
  console.log(nightNotice(SUITES[command === 'ui' ? 'ui' : opt.name] ?? opt.name, { ...night, issues }));
  if (failed) throw failed;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

// Files the nightly guardrails jobs' failures in Linear (decisions.md 102),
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
// The reporter never closes an issue: a fix names it in its commit (LAN-12),
// and linear-sync moves it as it ships. A test that fails again after its
// issue is closed opens a new one, which names the old.
//
//   ui  --status <job.status> --sha <sha> --url <run> [--report <file>]
//                         the web UI suite: an issue per failing test, or one
//                         for the run when it broke as a whole (no report, or
//                         more than MANY tests failing, which is one cause)
//   job --name <job> --status <job.status> --sha <sha> --url <run> [--detail-file <file>]
//                         any other nightly job (fleet, mutation); the file's
//                         text, when there is one, goes on the line and in a
//                         failure's issue (the mutation scores)
//
// Add --dry-run to print what would be filed without calling Linear.
// LINEAR_API_KEY is required otherwise; missing, the script fails.
//
// Each suite also leaves one line on its run, an annotation titled
// "Nightly: <suite>" (`nightNotice`): how many passed, or that it broke,
// and the Linear issue of each failure. The ops dashboard's Nightly tests
// part reads those lines from GitHub (apps/admin/src/sources/nightly.ts,
// decisions.md 209). The line is written whether Linear answered or not.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { linearGql, TEAM_KEY } from './linear-client.mjs';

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

const isOpen = (issue) => !['completed', 'canceled'].includes(issue.stateType);

/**
 * What to tell Linear. `issues` are every issue titled with PREFIX, open or
 * not, each { id, identifier, title, stateType, createdAt, comments }.
 * Returns [{ create: { title, description } } | { comment: { issue, body } }].
 */
export function plan(issues, outcomes, sha, url) {
  const newest = (list) => [...list].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const actions = [];
  for (const o of outcomes) {
    const title = `${PREFIX}${o.key}`;
    const named = issues.filter((i) => i.title === title);
    const open = newest(named.filter(isOpen));
    if (open) {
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

// --- Linear -----------------------------------------------------------------

export function linearApi(key, fetchImpl = fetch) {
  const gql = linearGql(key, fetchImpl);
  let teamId;
  return {
    async issues() {
      const data = await gql(
        `query($key: String!, $prefix: String!) { issues(first: 250, filter: {
           team: { key: { eq: $key } }, title: { startsWith: $prefix } }) {
           nodes { id identifier title description createdAt state { type }
             comments(first: 100) { nodes { body createdAt } } } } }`,
        { key: TEAM_KEY, prefix: PREFIX }
      );
      return data.issues.nodes.map((n) => ({
        id: n.id,
        identifier: n.identifier,
        title: n.title,
        description: n.description ?? '',
        createdAt: n.createdAt,
        stateType: n.state.type,
        comments: [...n.comments.nodes].sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((c) => c.body)
      }));
    },
    async create(title, description) {
      teamId ??= (await gql(`query($key: String!) { teams(filter: { key: { eq: $key } }) { nodes { id } } }`, { key: TEAM_KEY }))
        .teams.nodes[0]?.id;
      if (!teamId) throw new Error(`Linear has no team ${TEAM_KEY}`);
      const data = await gql(`mutation($input: IssueCreateInput!) {
        issueCreate(input: $input) { issue { identifier } } }`, { input: { teamId, title, description } });
      return data.issueCreate.issue.identifier;
    },
    async comment(issueId, body) {
      await gql(`mutation($issueId: String!, $body: String!) {
        commentCreate(input: { issueId: $issueId, body: $body }) { success } }`, { issueId, body });
    },
    /** An issue's address in Linear, for the line on the run. */
    async urlOf(identifier) {
      return (await gql(`query($id: String!) { issue(id: $id) { url } }`, { id: identifier })).issue?.url ?? null;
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
    comment: async (id, body) => console.log('[dry-run] comment on', id, '|', body)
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
  const { status, sha, url } = opt;
  if (!['ui', 'job'].includes(command) || !status || !sha || !url || (command === 'job' && !opt.name)) {
    console.error('usage: nightly-report.mjs ui|job [--name <job>] --status <job.status> --sha <sha> --url <run> [--report <file>] [--detail-file <file>] [--dry-run]');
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
  // Linear first, for the issues' ids; the line on the run is written whatever Linear says.
  let issues = [];
  let failed = null;
  try {
    const key = process.env.LINEAR_API_KEY;
    if (!opt['dry-run'] && !key) {
      console.error('::error::Add the LINEAR_API_KEY secret; the nightly failures cannot be filed without it.');
      throw new Error('LINEAR_API_KEY is missing');
    }
    const api = opt['dry-run'] ? dryApi() : linearApi(key);
    const known = await api.issues();
    const created = new Map();
    for (const line of await apply(api, plan(known, outcomes, sha, url), created)) console.log(line);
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

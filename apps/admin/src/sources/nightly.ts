import { WORKFLOW_RECHECK } from '../alertKinds';
import { hoursAgo, many, ok, type Alert, type Section } from '../section';
import { githubApi, type GitHubEnv } from './githubApi';

/**
 * Last night's tests, every suite together (decisions.md 209): the latest
 * scheduled run on main of each nightly workflow, and the line each of its
 * reporting jobs left on it, an annotation titled "Nightly: <suite>"
 * (scripts/nightly-report.mjs `nightNotice`): how many passed, or that the
 * suite broke, and the Linear issue of each failure. Linear holds each
 * failure with its error and screen; this says only how the night went.
 * A failed test is a watch. A suite that broke, a reporting job that failed
 * and left no line, or a nightly that stopped running is a problem.
 */

/**
 * The nightly workflows, the jobs in each that leave a line, and the jobs
 * whose failure those lines say (each phone job's, in the Report's line;
 * the mutation shards', in nightly-mutation's). apps/admin/test/nightly.test.ts
 * holds the names to the workflows.
 */
export const NIGHTLIES = [
  { workflow: 'guardrails.yml', title: 'Guardrails nightly', jobs: ['nightly-ui-web', 'nightly-fleet', 'nightly-mutation'], covers: /^nightly-(ui-web|fleet|mutation)\b/ },
  { workflow: 'phone-tests.yml', title: 'Phone tests', jobs: ['Report'], covers: /^/ }
] as const;

/** Each runs once a day: a latest run older than this means its schedule stopped. */
export const STALE_H = 36;

interface SuiteNight {
  suite: string;
  /** Counts, or null for a suite without them (fleet, mutation) or one that broke. */
  ran: number | null;
  passed: number | null;
  failed: boolean;
  /** Why the suite broke as a whole, or null. */
  broke: string | null;
  /** What the suite says beyond passed or failed (the mutation scores and the files that fell), when it says more. */
  detail?: string;
  issues: { id: string; url: string | null }[];
}

interface NightRun {
  workflow: string;
  title: string;
  run: { number: number; url: string; at: string; sha: string; conclusion: string | null } | null;
  suites: SuiteNight[];
}

export interface Nightly { repo: string; runs: NightRun[] }

interface Runs { workflow_runs: { id: number; head_sha: string; created_at: string; html_url: string; run_number: number; status: string; conclusion: string | null }[] }

/**
 * How many of the newest scheduled runs to read for the latest finished
 * one. GitHub's `status=completed` filter can leave out a finished run for a
 * day or more (LAN-402: the Phone tests' run of Dec 10 was missing from it a
 * day later), so the page asks without it and skips the runs still going.
 */
const NEWEST = 5;
interface Jobs { jobs: { id: number; name: string; conclusion: string | null; status: string }[] }
interface Annotation { title: string | null; message: string }

// An issue's page on this dashboard (scripts/issues-door.mjs issueUrl), or Linear's address on a line written before the switch.
const LINEAR_URL = /^https:\/\/(app\.langquest\.org\/ops-dashboard#g\/issues\/LAN-[0-9]{1,9}|linear\.app\/\S+)$/;

/** One line as nightly-report.mjs `nightLine` writes it, or null when the annotation is not one. */
export function parseLine(title: string | null, message: string): SuiteNight | null {
  const suite = /^Nightly:\s*(.+)$/.exec(title ?? '')?.[1]?.trim();
  if (!suite) return null;
  const [head = '', ...rest] = message.split('\n').map((l) => l.trim());
  const issues = rest.flatMap((l) => {
    const m = /^([A-Z][A-Z0-9]*-\d+)(?:\s+(\S+))?$/.exec(l);
    return m ? [{ id: m[1]!, url: m[2] && LINEAR_URL.test(m[2]) ? m[2] : null }] : [];
  });
  const said = rest.map((l) => /^Detail:\s*(.+)$/.exec(l)?.[1]).find((d) => d !== undefined);
  const detail = said ? { detail: said } : {};
  const broke = /^Broke:\s*(.*)$/.exec(head);
  if (broke) return { suite, ran: null, passed: null, failed: true, broke: broke[1] || 'it broke', ...detail, issues };
  const counts = /^(\d+) of (\d+) passed$/.exec(head);
  if (counts) {
    const passed = Number(counts[1]);
    const ran = Number(counts[2]);
    return { suite, ran, passed, failed: passed < ran, broke: null, ...detail, issues };
  }
  if (head === 'Passed' || head === 'Failed') return { suite, ran: null, passed: null, failed: head === 'Failed', broke: null, ...detail, issues };
  return null;
}

const ENDED: Record<string, string> = { failure: 'failed', cancelled: 'was cancelled', timed_out: 'timed out', skipped: 'did not run' };

/** A reporting job that left no line: as its job ended, and broke when it did not pass. */
function noLine(job: string, conclusion: string | null): SuiteNight {
  const passed = conclusion === 'success';
  const ended = conclusion ? ENDED[conclusion] ?? `ended ${conclusion}` : 'ended without a result';
  return { suite: `${job} job`, ran: null, passed: null, failed: !passed, broke: passed ? null : `the job ${ended} and left no line for this page.`, issues: [] };
}

/**
 * Each suite in words for a person who does not know the tests (docs/card-words.md "Start from the people"), by the name
 * it leaves: what ran, what its failure can mean for people, and whose work nobody knows about when it gave no result.
 */
const SUITE_WORDS: [RegExp, { tests: string; can: string; unknown: string }][] = [
  [/^(Web UI|nightly-ui-web)/, { tests: 'tests of the web app', can: 'Some of the work of translators and admins can fail in the web app.', unknown: 'the newest web app works for translators and admins' }],
  [/^Android/, { tests: 'tests of the app on a simulated Android phone', can: 'Some of the work of translators can fail on Android phones.', unknown: 'the newest app works for translators on Android phones' }],
  [/^iPhone/, { tests: 'tests of the app on a simulated iPhone', can: 'Some of the work of translators can fail on iPhones.', unknown: 'the newest app works for translators on iPhones' }],
  [/^(Fleet|nightly-fleet)/, { tests: 'tests of many phones at once', can: 'The work of translators can arrive late or not at all, because these tests send work from many phones.', unknown: 'the work of many phones still arrives' }],
  [/^(Mutation|nightly-mutation)/, { tests: 'checks of the tests themselves', can: 'A mistake in the code that keeps the work of translators can stay unseen, because the tests miss too many mistakes.', unknown: 'the tests still find mistakes in the code that keeps the work of translators' }]
];
const wordsOf = (suite: string) => SUITE_WORDS.find(([re]) => re.test(suite))?.[1] ??
  { tests: `tests of ${suite}`, can: 'Some of the work of translators can fail.', unknown: 'the newest app works for translators' };

/**
 * A failed suite's line: what happened, then what it can mean for people, each a sentence of its own. Its issues are in
 * the line's `issues`, never in the words: LAN-756's card (2027-01-01) had "(LAN-756)" after its first sentence, and
 * showed it as the whole reason.
 */
function suiteSaid(s: SuiteNight): string {
  const w = wordsOf(s.suite);
  const many = s.broke ? /^(\d+) tests failed\b/.exec(s.broke)?.[1] : undefined;
  if (many) return `Last night, ${many} ${w.tests} failed. ${w.can}`;
  if (s.broke) return `Last night, the ${w.tests} broke: ${s.broke.replace(/^The /, 'the ').replace(/[.]$/, '')}. Nobody knows yet if ${w.unknown}.`;
  return `Last night, ${s.ran !== null && s.passed !== null ? `${s.ran - s.passed} of ${s.ran}` : 'the'} ${w.tests} failed. ${w.can}`;
}

export function nightlyAlerts(n: Nightly, now = Date.now()): Alert[] {
  const out: Alert[] = [];
  for (const r of n.runs) {
    if (!r.run) continue;
    // The line is about the latest scheduled run: the next one checks a fix.
    const recheck = WORKFLOW_RECHECK[r.workflow];
    const age = hoursAgo(r.run.at, now);
    if (age !== null && age > STALE_H) {
      out.push({ level: 'problem', key: 'nightly-stopped', subject: r.workflow, text: `The ${r.title} last ran on its schedule ${Math.round(age)} h ago: the schedule may have stopped.`, link: `https://github.com/${n.repo}/actions/workflows/${r.workflow}`, ...(recheck ? { recheck } : {}) });
    }
    for (const s of r.suites) {
      const link = s.issues.find((i) => i.url)?.url ?? r.run.url;
      const named = { subject: s.suite, ...(s.issues.length ? { issues: s.issues.map((i) => i.id) } : {}), ...(recheck ? { recheck } : {}) };
      if (s.broke) out.push({ level: 'problem', key: 'nightly-broke', ...named, text: suiteSaid(s), link });
      else if (s.failed) {
        // Each failed test is an issue of its own (its Linear issue), so the menu counts each.
        const tests = Math.max(s.ran !== null && s.passed !== null ? s.ran - s.passed : 0, s.issues.length);
        out.push({ level: 'watch', key: 'nightly-failed', ...named, ...many(tests), text: suiteSaid(s), link });
      }
    }
  }
  return out;
}

export async function nightlySection(env: GitHubEnv, fetcher: typeof fetch = fetch, now = Date.now()): Promise<Section<Nightly>> {
  const gh = githubApi(env, fetcher);
  const runs = await Promise.all(NIGHTLIES.map(async (n): Promise<NightRun> => {
    const latest = (await gh<Runs>(`/actions/workflows/${n.workflow}/runs?branch=main&event=schedule&per_page=${NEWEST}`, 'GitHub nightly runs')).workflow_runs
      .find((r) => r.status === 'completed');
    if (!latest) return { workflow: n.workflow, title: n.title, run: null, suites: [] };
    const jobs = (await gh<Jobs>(`/actions/runs/${latest.id}/jobs?filter=latest&per_page=100`, 'GitHub jobs')).jobs;
    const suites = (await Promise.all(n.jobs.map(async (name): Promise<SuiteNight[]> => {
      const job = jobs.find((j) => j.name === name);
      if (!job) return [{ ...noLine(name, null), broke: 'the run has no job of that name.' }];
      const lines = (await gh<Annotation[]>(`/check-runs/${job.id}/annotations`, 'GitHub annotations'))
        .map((a) => parseLine(a.title, a.message)).filter((l): l is SuiteNight => l !== null);
      return lines.length ? lines : [noLine(name, job.conclusion)];
    }))).flat();
    return {
      workflow: n.workflow, title: n.title,
      run: { number: latest.run_number, url: latest.html_url, at: latest.created_at, sha: latest.head_sha.slice(0, 8), conclusion: latest.conclusion },
      suites
    };
  }));
  const data: Nightly = { repo: env.GITHUB_REPO, runs };
  return ok(data, nightlyAlerts(data, now));
}

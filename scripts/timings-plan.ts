/**
 * The plan of the batch run of verse timings (.github/workflows/timings.yml, scripts/timingsPlan.ts):
 * read Bible Brain's Bibles, which recordings FCBH timed and which /download lets our key keep, and queue a
 * job for each untimed recording through the app Worker's /api/timing-jobs (timingJobs.ts), which skips any
 * the queue already has.
 *
 *   npx tsx scripts/timings-plan.ts [--dry] [--only ENGBER,PORBBS] [--limit <jobs>] [--out plan.json]
 *
 * Needs BIBLE_BRAIN_ACCESS_KEY; sending needs the workflow's OIDC token (`--dry` sends nothing). The key is
 * the app's own, so calls are paced at 3 a second and a 429 waits.
 */
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { oidcToken } from './gh.mjs';
import { BIBLE_BRAIN_SOURCES, GATEWAY_SOURCES } from './sources-seed';
import { planJobs, type ListedBible } from './timingsPlan';

export const TIMING_JOBS_URL = 'https://next.langquest.org/api/timing-jobs';
const DBP = 'https://4.dbt.io/api';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let last = 0;

async function dbp(path: string, query: Record<string, string>, key: string): Promise<{ status: number; body: unknown }> {
  const u = new URL(DBP + path);
  for (const [k, v] of Object.entries({ ...query, v: '4', key })) u.searchParams.set(k, v);
  for (let attempt = 0; attempt < 5; attempt++) {
    const wait = last + 334 - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const r = await fetch(u).catch(() => null);
    if (r && r.status !== 429 && r.status < 500) return { status: r.status, body: r.ok ? await r.json() : null };
    await sleep(2000 * 2 ** attempt);
  }
  throw new Error(`Bible Brain ${path}: no answer after 5 tries`);
}

const dataOf = (body: unknown): unknown[] => (Array.isArray(body) ? body : Array.isArray((body as { data?: unknown })?.data) ? (body as { data: unknown[] }).data : []);
const lastPage = (body: unknown) => {
  const p = (body as { meta?: { pagination?: { last_page?: unknown; total_pages?: unknown } } })?.meta?.pagination;
  return Number(p?.last_page ?? p?.total_pages ?? 1) || 1;
};
const idOf = (x: unknown) => (typeof x === 'string' ? x : typeof x === 'object' && x ? (x as { fileset_id?: unknown; id?: unknown }).fileset_id ?? (x as { id?: unknown }).id : undefined);

async function paged(path: string, query: Record<string, string>, key: string): Promise<unknown[]> {
  const out: unknown[] = [];
  for (let page = 1; page <= 500; page++) {
    const r = await dbp(path, { ...query, page: String(page) }, key);
    if (r.status !== 200) throw new Error(`Bible Brain ${path}: HTTP ${r.status}`);
    out.push(...dataOf(r.body));
    if (page >= lastPage(r.body) || dataOf(r.body).length === 0) break;
  }
  return out;
}

async function main(argv: string[]): Promise<void> {
  const key = process.env.BIBLE_BRAIN_ACCESS_KEY;
  if (!key) throw new Error('BIBLE_BRAIN_ACCESS_KEY is not set');
  const arg = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const only = arg('--only')?.split(',').map((s) => s.trim().toUpperCase()).filter(Boolean);
  const limit = Number(arg('--limit') ?? Infinity);

  const stamped = new Set((dataOf((await dbp('/timestamps', {}, key)).body)).map(idOf).filter((x): x is string => typeof x === 'string'));
  console.log(`FCBH has timestamps for ${stamped.size} filesets`);
  let downloadable: Set<string> | null = null;
  try {
    const list = await paged('/download/list', { type: 'audio', limit: '1000' }, key);
    downloadable = new Set(list.map(idOf).filter((x): x is string => typeof x === 'string'));
    console.log(`/download allows ${downloadable.size} audio filesets for our key`);
    // An answer we cannot read leaves none out: each job finds a refusal itself.
    if (downloadable.size === 0) downloadable = null;
  } catch (e) {
    console.log(`::warning::/download/list: ${(e as Error).message}; each job checks /download itself`);
  }
  let bibles = (await paged('/bibles', { limit: '100' }, key)) as ListedBible[];
  if (only) bibles = bibles.filter((b) => only.includes(String(b.abbr).toUpperCase()));
  console.log(`Bible Brain lists ${bibles.length} Bibles`);
  const editions = [...BIBLE_BRAIN_SOURCES, ...GATEWAY_SOURCES].map((s) => ({ bibleId: s.bibleId, slug: s.slug, ...(s.versification ? { versification: s.versification } : {}) }));
  const plan = planJobs(bibles, stamped, downloadable, editions);
  const jobs = plan.jobs.slice(0, limit);
  const summary = `Untimed recordings: ${plan.testaments.NT} New Testament, ${plan.testaments.OT} Old Testament; ${plan.refused.length} more refused by /download; ${jobs.length} jobs to queue`;
  console.log(summary);
  if (arg('--out')) writeFileSync(arg('--out')!, JSON.stringify({ ...plan, jobs }, null, 1));
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`, { flag: 'a' });
  if (argv.includes('--dry')) return;
  let added = 0;
  for (let i = 0; i < jobs.length; i += 500) {
    const token = await oidcToken(TIMING_JOBS_URL, { workflow: 'timings.yml on main' });
    const r = await fetch(`${TIMING_JOBS_URL}?plan=1`, {
      method: 'POST', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ jobs: jobs.slice(i, i + 500) })
    });
    const body = await r.json().catch(() => ({})) as { plan?: number; error?: string };
    if (!r.ok) throw new Error(`/api/timing-jobs: HTTP ${r.status} ${body.error ?? ''}`);
    added += Number(body.plan) || 0;
  }
  const line = `${added} new jobs queued (the queue already had the rest)`;
  console.log(line);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${line}\n`, { flag: 'a' });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}

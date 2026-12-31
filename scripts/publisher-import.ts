// Importers for organizations that host their own material (decisions.md 174,
// docs/publisher-imports.md). LangQuest staff turn one on for an organization,
// pointed at where it keeps its material; the organization's admins then ask
// for imports in the app, the app Worker builds them, and the admins publish.
//
//   npm run publisher-import -- list                       every importer, with its latest run
//   npm run publisher-import -- grant <organization id> fia|aquifer-notes|aquifer-uw|aquifer-ubs|aquifer-bibles|aquifer-dict|ebible [--source BibleAquifer]
//   npm run publisher-import -- revoke <organization id> fia|aquifer-notes|aquifer-uw|aquifer-ubs|aquifer-bibles|aquifer-dict|ebible
//   npm run publisher-import -- request langquest aquifer-notes|aquifer-uw|aquifer-ubs|aquifer-bibles|aquifer-dict|ebible eng,fra|all  ask for a run of LangQuest's own; it publishes itself when ready
//     (ebible's `all` is the first 40 languages eBible.org's list has a Bible for that no run took; the Worker asks for the rest)
//   npm run publisher-import -- step                       build waiting imports to their end now (local only)
//   npm run publisher-import -- check                      look at published imports' sources for what is new, now (local only)
//
// Add --hosted to work on the hosted project (after `npx supabase login` and
// `npx supabase link`); without it, the local database (--workdir <dir> for a
// stack of your own; `step` reads SUPABASE_URL, else the default local one).
// Add --json to print rows as they come. Before granting, check the
// organization is the one the source belongs to: its blue check
// (docs/verified-organizations.md) says its admins speak for its website.
// Nobody administers LangQuest's own organization in the app, so staff ask
// for its runs here (`request`), and the Worker's schedule publishes each
// one, shared for every organization to follow, once it is ready; `list`
// shows how far it has got. Another organization's admins ask in the app.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { AOSN_LANGUAGES } from '../server/aquiferNotes';
import { UW_LANGUAGES } from '../server/aquiferUw';
import { UBS_LANGUAGES } from '../server/aquiferUbs';
import { BIBLE_LANGUAGES } from '../server/aquiferBibles';
import { DICT_LANGUAGES } from '../server/aquiferDict';
import { EBIBLE_AGENT, EBIBLE_CATALOG, ebibleCatalog, ebibleChunk } from '../server/ebibleBibles';
import { ebibleCovered, type EbibleRun } from '../server/ebibleImport';
import { checkImports, publishStaffImports, runImports, type ImportDeps } from '../server/publisherImport';
import { workerBlobs } from '@langquest-next/sync/server';
import { ORG_STREAM } from '@langquest-next/core';
import { HOSTED, quoted, rowsOf } from './global-viewer';
import { isLocalUrl, LOCAL_URL, supabaseKey } from './local-supabase';

export interface Args {
  command: string;
  org: string | undefined;
  importer: string | undefined;
  source: string | undefined;
  languages: string | undefined;
  hosted: boolean;
  json: boolean;
  workdir: string | undefined;
}

export function parseArgs(argv: readonly string[]): Args {
  const rest: string[] = [];
  let workdir: string | undefined, source: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--workdir') workdir = argv[++i];
    else if (a === '--source') source = argv[++i];
    else if (!a.startsWith('--')) rest.push(a);
  }
  return { command: rest[0] ?? 'list', org: rest[1], importer: rest[2], source, languages: rest[3], hosted: argv.includes('--hosted'), json: argv.includes('--json'), workdir };
}

/** The importers there are, where each reads from unless told otherwise, and the languages `all` asks for. */
/** Each importer: its usual source, what it reads, its languages, and whether only LangQuest's own organization takes it (the app has no page for it). */
export const IMPORTERS: Record<string, { source: string; what: string; languages?: readonly string[]; langquestOnly?: boolean }> = {
  fia: { source: 'BibleAquifer', what: 'FIA from Bible Aquifer\'s GitHub repositories (FIATranslationGuide, FIAKeyTerms, FIAImages, FIAMaps)' },
  'aquifer-notes': {
    source: 'BibleAquifer',
    what: 'Aquifer Open Study Notes from Bible Aquifer\'s GitHub repositories (AquiferOpenStudyNotes, its book introductions and summaries, and its profiles of people)',
    languages: Object.keys(AOSN_LANGUAGES)
  },
  'aquifer-uw': {
    source: 'BibleAquifer',
    what: 'unfoldingWord® Translation Notes, Translation Words and Translation Questions from Bible Aquifer\'s GitHub repositories (UWTranslationNotes, UWTranslationWords, UWTranslationQuestions)',
    languages: Object.keys(UW_LANGUAGES),
    langquestOnly: true
  },
  'aquifer-ubs': {
    source: 'BibleAquifer',
    what: 'the United Bible Societies\' Animals, Plants and Trees, and Human-made Things in the Bible, and UBS Images, from Bible Aquifer\'s GitHub repositories (UBSFaunaLexicon, UBSFloraLexicon, UBSRealiaLexicon, UBSImages)',
    languages: Object.keys(UBS_LANGUAGES),
    langquestOnly: true
  },
  'aquifer-bibles': {
    source: 'BibleAquifer',
    what: 'open Bibles from Bible Aquifer\'s GitHub repositories, each a library source with its text and, where it has one, a recording of each chapter (those LangQuest offers already are left out)',
    languages: Object.keys(BIBLE_LANGUAGES),
    langquestOnly: true
  },
  'aquifer-dict': {
    source: 'BibleAquifer',
    what: 'the Aquifer Open Bible Dictionary, the Dictionary of Bible Themes, the Greek, Hebrew and Aramaic lexicons (UBS, Abbott-Smith, Brown-Driver-Briggs) the Video Bible Dictionary (FIA\'s films, with LangQuest\'s small copies for phones) and Biblica\'s Key Terms from Bible Aquifer\'s GitHub repositories (AquiferOpenBibleDictionary, DictionaryBibleThemes, UBSGreekNTDictionary, UBSHebrewDictionary, AbbottSmithGreekLexicon, BDBHebrewLexicon, BDBAramaicLexicon, VideoBibleDictionary, BiblicaStudyNotesKeyTerms), each a dictionary a language (Biblica\'s Key Terms a key-word list)',
    languages: Object.keys(DICT_LANGUAGES),
    langquestOnly: true
  },
  ebible: {
    source: 'ebible.org',
    what: 'every Bible eBible.org lets anyone share (public domain, CC0 or a Creative Commons licence, non-commercial and no-derivatives ones too), each a library source with its text (those LangQuest offers already are left out)',
    langquestOnly: true
  }
};

/**
 * `all` for `ebible`: the first languages eBible.org's list has a Bible for
 * that no run took yet (`covered`), 40 at most; the Worker asks for the rest
 * a run at a time, each once the one before is published.
 */
export async function ebibleAll(covered: ReadonlySet<string>, get: typeof fetch = fetch): Promise<string[]> {
  const res = await get(EBIBLE_CATALOG, { headers: { 'user-agent': EBIBLE_AGENT } });
  if (!res.ok) throw new Error(`eBible.org's list of Bibles did not answer (HTTP ${res.status}).`);
  const next = ebibleChunk(ebibleCatalog(await res.text()), covered);
  if (!next.length) throw new Error('Every language eBible.org has a Bible for is in a run already.');
  return next;
}

/** The languages LangQuest's eBible runs took so far; a run under way or waiting to be published stops a new one. */
function ebibleRunsCovered(args: Args): Set<string> {
  const runs = query<EbibleRun>('select options, requested_at, requested_by, accepted_at, failed_at, withdrawn_at from public.import_runs where org_id = \'langquest\' and importer = \'ebible\' order by requested_at', args);
  const covered = ebibleCovered(runs.map((r) => ({ ...r, options: typeof r.options === 'string' ? JSON.parse(r.options) as EbibleRun['options'] : r.options })));
  if (!covered) throw new Error(REQUEST_REFUSED['running']!);
  return covered;
}

/** "eng,fra" or "all" as the language codes a run asks for. */
export function languagesOf(importer: string, value: string | undefined): string[] {
  if (value === 'all') {
    const all = IMPORTERS[importer]!.languages;
    if (!all) throw new Error(`Name ${importer}'s languages, for example eng,fra.`);
    return [...all];
  }
  const codes = [...new Set((value ?? '').split(',').map((c) => c.trim()).filter(Boolean))];
  if (!codes.length || codes.length > 40 || codes.some((c) => !/^[a-z]{3}$/.test(c))) {
    throw new Error('Name the languages by their three-letter codes, for example eng,fra (or all).');
  }
  return codes;
}

export function importerOf(value: string | undefined): string {
  if (!value || !IMPORTERS[value]) throw new Error(`Name the importer: ${Object.keys(IMPORTERS).join(', ')}.`);
  return value;
}

function query<T>(sql: string, args: Args): T[] {
  const where = args.hosted ? HOSTED : args.workdir ? ['--workdir', args.workdir] : [];
  const r = spawnSync('npx', ['supabase', 'db', 'query', '-o', 'json', sql, ...where], { encoding: 'utf8' });
  if (r.error) throw new Error(`could not run the Supabase CLI: ${r.error.message}`);
  if (r.status !== 0) {
    const out = r.stderr.trim() || r.stdout.trim();
    if (/function public\.org_importer_\w+\(.*\) does not exist/.test(out)) {
      throw new Error(`That database has no publisher imports yet: apply the migrations first (${args.hosted ? 'merge to main' : 'npm run db:reset'}).`);
    }
    throw new Error(out);
  }
  return rowsOf<T>(r.stdout);
}

function operator(): string {
  const r = spawnSync('git', ['config', 'user.name'], { encoding: 'utf8' });
  const name = r.status === 0 ? r.stdout.trim() : '';
  if (!name) throw new Error('Set your name first: git config user.name "Your Name".');
  return name;
}

interface ListRow {
  org_id: string; org_name: string | null; importer: string; source: string; granted_at: string; granted_by: string;
  revoked_at: string | null; revoked_by: string | null; runs: number;
  last_run: { state: string; requestedAt: string; done: number; total: number | null; failure: string | null } | null;
}

function list(args: Args): void {
  const rows = query<ListRow>('select * from public.org_importer_list()', args);
  if (args.json) { console.log(JSON.stringify(rows, null, 2)); return; }
  if (!rows.length) { console.log('No importers.'); return; }
  for (const r of rows) {
    console.log(`\n${r.org_name ?? r.org_id}  (${r.org_id})  ${r.importer} from ${r.source}${r.revoked_at ? `  OFF since ${r.revoked_at} (${r.revoked_by})` : ''}`);
    console.log(`  turned on ${r.granted_at} by ${r.granted_by}; ${r.runs} run${r.runs === 1 ? '' : 's'}`);
    const l = r.last_run;
    if (l) console.log(`  latest: ${l.state}, asked ${l.requestedAt}${l.total ? `, ${l.done} of ${l.total}` : ''}${l.failure ? ` (${l.failure})` : ''}`);
  }
}

/** The local database as the Worker uses it; the hosted one is the Worker's. */
function localWorker(args: Args, what: string) {
  if (args.hosted) throw new Error(`The app Worker ${what} on the hosted project by itself; this is for a local stack.`);
  const url = process.env['SUPABASE_URL'] ?? LOCAL_URL;
  if (!isLocalUrl(url)) throw new Error(`SUPABASE_URL is ${url}; this is for a local stack.`);
  return createClient(url, supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url), { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Build the waiting imports to their end, then publish LangQuest's runs that
 * are ready. A schedule of the Worker stops taking steps once it has read its
 * share of the source (40 MB, `IMPORT_BYTES`; English FIA reads more in its
 * one language) and leaves the rest to the next schedule a minute later. A
 * local stack has no such schedule, so only the time stops this.
 */
export async function buildWaiting(sb: SupabaseClient, deps: ImportDeps): Promise<{ steps: number; errors: number; published: number }> {
  const r = await runImports(sb, deps, 30 * 60_000, Infinity, Infinity);
  return { steps: r.steps, errors: r.errors, published: r.errors ? 0 : await publishStaffImports(sb, deps) };
}

async function step(args: Args): Promise<string> {
  const sb = localWorker(args, 'builds imports every minute');
  // Films' copies go where the Worker keeps them: the local Worker's file store, with the service-role key.
  const url = process.env['SUPABASE_URL'] ?? LOCAL_URL;
  const files = workerBlobs(process.env['API_URL'] ?? 'http://127.0.0.1:8787', supabaseKey('SUPABASE_SERVICE_ROLE_KEY', url));
  const key = (orgId: string, hash: string, format: string) => `${orgId}/${ORG_STREAM}/${hash}.${format}`;
  const r = await buildWaiting(sb, {
    fetch,
    keepFile: async (orgId, hash, bytes, format) => files.put(key(orgId, hash, format), bytes instanceof Uint8Array ? bytes : new Uint8Array(await new Response(bytes.body).arrayBuffer())),
    hasFile: async (orgId, hash, format) => (await files.list(key(orgId, hash, format))).length > 0,
    ...(process.env['VIDEO_COPIES_URL'] ? { videoCopies: process.env['VIDEO_COPIES_URL'] } : {})
  });
  if (r.errors) throw new Error(`${r.steps} step${r.steps === 1 ? '' : 's'}, ${r.errors} failed (the log above says why).`);
  const published = r.published;
  return `${r.steps ? `${r.steps} step${r.steps === 1 ? '' : 's'} built.` : 'No import is waiting.'}${published ? ` ${published} of LangQuest's runs published.` : ''}`;
}

/** What `import_request_staff` answers when it does not start a run, in words. */
const REQUEST_REFUSED: Record<string, string> = {
  not_langquest: 'Staff ask only for LangQuest\'s own organization (langquest); another organization\'s admins ask in the app.',
  say_who: 'Set your name first: git config user.name "Your Name".',
  no_importer: 'That importer is not turned on for langquest: grant it first.',
  bad_options: 'Name the languages by their three-letter codes, for example eng,fra (or all).',
  running: 'A run is already under way; `list` shows how far it has got.'
};

async function request(args: Args): Promise<string> {
  if (!args.org) throw new Error('Give the organization\'s id (langquest).');
  const importer = importerOf(args.importer);
  const languages = importer === 'ebible' && args.languages === 'all' ? await ebibleAll(ebibleRunsCovered(args)) : languagesOf(importer, args.languages);
  const options = JSON.stringify({ languages });
  const [row] = query<{ answer: string | { ok: boolean; reason?: string } }>(
    `select public.import_request_staff(${quoted(args.org, 'an organization id', 200)}, '${importer}', '${options}'::jsonb, ${quoted(operator(), 'your name', 200)}) as answer`, args);
  const answer = typeof row?.answer === 'string' ? JSON.parse(row.answer) as { ok: boolean; reason?: string } : row?.answer;
  if (!answer?.ok) throw new Error(REQUEST_REFUSED[answer?.reason ?? ''] ?? answer?.reason ?? 'No answer.');
  const more = importer === 'ebible' && args.languages === 'all' ? ' The Worker asks for eBible\'s next languages each time a run is published.' : '';
  return `Asked for ${languages.join(', ')}. The app Worker builds it every minute and publishes it when it is ready, shared for every organization to follow; \`list\` shows how far it has got.${more}`;
}

async function check(args: Args): Promise<string> {
  const sb = localWorker(args, 'looks at sources once a day');
  const r = await checkImports(sb, { fetch }, 0);
  if (r.errors) throw new Error(`${r.checked} looked at, ${r.errors} failed (the log above says why).`);
  return r.checked ? `Looked at ${r.checked} source${r.checked === 1 ? '' : 's'}; the app shows what is new.` : 'No published import to look at.';
}

async function run(args: Args): Promise<string | null> {
  switch (args.command) {
    case 'list': list(args); return null;
    case 'grant': {
      if (!args.org) throw new Error('Give the organization\'s id.');
      const importer = importerOf(args.importer);
      if (IMPORTERS[importer]!.langquestOnly && args.org !== 'langquest') throw new Error(`Only LangQuest's own organization takes ${importer}: the app has no page for it.`);
      const source = args.source ?? IMPORTERS[importer]!.source;
      if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(source)) throw new Error('A source is a GitHub owner\'s name (or ebible.org), letters, digits, . _ and - only.');
      const [row] = query<{ answer: string }>(
        `select public.org_importer_grant(${quoted(args.org, 'an organization id', 200)}, '${importer}', '${source}', ${quoted(operator(), 'your name', 200)}) as answer`, args);
      if (row?.answer !== 'granted') throw new Error(row?.answer === 'no_org' ? 'No organization has that id.' : row?.answer ?? 'No answer.');
      const what = IMPORTERS[importer]!.what.replace('Bible Aquifer\'s', `${source}'s`);
      // LangQuest has no admins in the app: staff ask for its runs here.
      if (args.org === 'langquest') return `Turned on for LangQuest, reading ${what}. Ask for a run: npm run publisher-import -- request langquest ${importer} all${args.hosted ? ' --hosted' : ''}`;
      return `Turned on: the organization's admins see "Import" under Setup → Reference Material, reading ${what}.`;
    }
    case 'revoke': {
      if (!args.org) throw new Error('Give the organization\'s id.');
      const importer = importerOf(args.importer);
      const [row] = query<{ answer: string }>(
        `select public.org_importer_revoke(${quoted(args.org, 'an organization id', 200)}, '${importer}', ${quoted(operator(), 'your name', 200)}) as answer`, args);
      if (row?.answer !== 'revoked') throw new Error(row?.answer === 'not_granted' ? 'That organization has no such importer on.' : row?.answer ?? 'No answer.');
      return 'Turned off: imports under way stop; what the organization published stays.';
    }
    case 'request': return request(args);
    case 'step': return step(args);
    case 'check': return check(args);
    default:
      throw new Error('Use: list | grant <organization id> <importer> [--source <owner>] | revoke <organization id> <importer> | request langquest <importer> <eng,fra|all> | step | check  [--hosted] [--json] [--workdir <dir>]');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run(parseArgs(process.argv.slice(2))).then((out) => { if (out) console.log(out); }).catch((e: unknown) => {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  });
}

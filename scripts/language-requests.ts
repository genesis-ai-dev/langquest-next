// Languages someone asked to add to the language list from a search
// (docs/languoids.md, "A missing language"). Each is in the list at once,
// pending, and teams may link to it; LangQuest staff then decide. Staff
// search the list for each name first (the web app's /languages, or the
// app): a language is often there under another name.
//
//   npm run language-requests -- list [waiting|added|found|declined]
//                                 every request: names, where, how many languages link to it, who asked
//   npm run language-requests -- found <request id> <code or languoid id>
//                                 it is in the list already: merged into that one, and the apps link to it
//   npm run language-requests -- add <request id> [--dialect] [--parent <code or languoid id>]
//                                 confirmed as sent, under a family or language when given
//   npm run language-requests -- decline <request id>
//                                 out of the list: the apps unlink it
//
// Add --hosted to work on the hosted project (after `npx supabase login` and
// `npx supabase link`); without it, the local database (--workdir <dir> for a
// stack of your own). Add --json to print rows as they come. The ops
// dashboard's Support section has Add and Decline too.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { quoted, rowsOf } from './global-viewer';
import { requestId } from './org-verification';

export interface Args {
  command: string;
  target: string | undefined;
  /** The languoid it is (found), by code or id. */
  languoid: string | undefined;
  parent: string | undefined;
  dialect: boolean;
  hosted: boolean;
  json: boolean;
  workdir: string | undefined;
}

export function parseArgs(argv: readonly string[]): Args {
  const rest: string[] = [];
  let workdir: string | undefined;
  let parent: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--workdir') workdir = argv[++i];
    else if (a === '--parent') parent = argv[++i];
    else if (!a.startsWith('--')) rest.push(a);
  }
  return {
    command: rest[0] ?? 'list', target: rest[1], languoid: rest[2], parent, dialect: argv.includes('--dialect'),
    hosted: argv.includes('--hosted'), json: argv.includes('--json'), workdir
  };
}

const STATUSES = ['waiting', 'added', 'found', 'declined'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * SQL for the languoid a code or id names: an ISO 639-3 code, a glottocode
 * or a code LangQuest gave, else its UUID.
 */
export function languoidSql(value: string | undefined, what: string): string {
  if (!value) throw new Error(`Give ${what}: its code (ISO 639-3, glottocode, x-…) or its id.`);
  if (UUID.test(value)) return `'${value.toLowerCase()}'::uuid`;
  if (!/^[a-z0-9-]{2,40}$/i.test(value)) throw new Error(`That is not ${what}.`);
  return `(select ls.languoid_id from public.languoid_source ls where ls.active and ls.name in ('iso639-3', 'glottolog', 'langquest')
    and lower(ls.unique_identifier) = '${value.toLowerCase()}' order by (ls.name = 'iso639-3') desc limit 1)`;
}

function query<T>(sql: string, args: Args): T[] {
  const where = args.hosted ? ['--linked'] : ['--local', ...(args.workdir ? ['--workdir', args.workdir] : [])];
  const r = spawnSync('npx', ['supabase', 'db', 'query', ...where, '-o', 'json', sql], { encoding: 'utf8' });
  if (r.error) throw new Error(`could not run the Supabase CLI: ${r.error.message}`);
  if (r.status !== 0) {
    const out = r.stderr.trim() || r.stdout.trim();
    if (/function public\.languoid_request_\w+\(.*\) does not exist/.test(out)) {
      throw new Error(`That database has no language requests yet: apply the migrations first (${args.hosted ? 'merge to main' : 'npm run db:reset'}).`);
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
  id: string; name: string; other_names: string[]; place: string; country: string | null; requested_by: string | null; status: string;
  languoid_id: string | null; languoid_code: string | null; links: number; found_code: string | null; created_at: string; decided_at: string | null; decided_by: string | null;
}

function list(args: Args): void {
  const status = args.target;
  if (status && !STATUSES.includes(status)) throw new Error(`List by one of: ${STATUSES.join(', ')}.`);
  const rows = query<ListRow>(`select * from public.languoid_request_list(${status ? `'${status}'` : 'null'})`, args);
  if (args.json) { console.log(JSON.stringify(rows, null, 2)); return; }
  if (!rows.length) { console.log('No requests.'); return; }
  for (const r of rows) {
    console.log(`\n${r.name}  ${r.status === 'waiting' ? 'PENDING' : r.status.toUpperCase()}${r.languoid_code ? `  ${r.languoid_code}` : ''}`);
    if (r.other_names.length) console.log(`  also called ${r.other_names.join(', ')}`);
    console.log(`  spoken in ${r.place || 'no place given'}${r.country ? ` (${r.country})` : ''}`);
    console.log(`  ${r.links} organization language${r.links === 1 ? '' : 's'} linked to it`);
    console.log(`  asked by ${r.requested_by ?? 'someone with no name'} on ${r.created_at}`);
    if (r.decided_at) console.log(`  ${r.status}${r.found_code ? ` into ${r.found_code}` : ''} ${r.decided_at} by ${r.decided_by}`);
    console.log(`  request ${r.id}`);
  }
}

const REFUSED: Record<string, string> = {
  not_found: 'No request has that id.', not_waiting: 'That request is not waiting for staff.', bad_level: 'A language or a dialect only.',
  no_languoid: 'The language list has no language or dialect with that code or id.', no_parent: 'The language list has nothing with that code or id.'
};

function answer(row: { answer: string } | undefined, ok: string, done: string): string {
  if (row?.answer !== ok) throw new Error(REFUSED[row?.answer ?? ''] ?? row?.answer ?? 'No answer.');
  return done;
}

function run(args: Args): string | null {
  switch (args.command) {
    case 'list': list(args); return null;
    case 'found': {
      const [row] = query<{ answer: string }>(
        `select public.languoid_request_found(${requestId(args.target)}, ${languoidSql(args.languoid, 'the language it is')}, ${quoted(operator(), 'your name', 200)}) as answer`, args);
      return answer(row, 'found', 'Merged into that one: the apps link their languages to it.');
    }
    case 'add': {
      const parent = args.parent ? languoidSql(args.parent, 'the family or language it belongs to') : 'null';
      const [row] = query<{ answer: string }>(
        `select public.languoid_request_add(${requestId(args.target)}, ${quoted(operator(), 'your name', 200)}, ${parent}, '${args.dialect ? 'dialect' : 'language'}') as answer`, args);
      return answer(row, 'added', 'Confirmed: it is no longer pending.');
    }
    case 'decline': {
      const [row] = query<{ answer: string }>(
        `select public.languoid_request_decline(${requestId(args.target)}, ${quoted(operator(), 'your name', 200)}) as answer`, args);
      return answer(row, 'declined', 'Declined: it is out of the list, and the apps unlink it.');
    }
    default:
      throw new Error('Use: list [status] | found <request id> <code or id> | add <request id> [--dialect] [--parent <code or id>] | decline <request id>  [--hosted] [--json] [--workdir <dir>]');
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const out = run(parseArgs(process.argv.slice(2)));
    if (out) console.log(out);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}

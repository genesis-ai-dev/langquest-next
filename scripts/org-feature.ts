// Features staff turn on one organization at a time (docs/nearby-sync-plan.md
// 5.10): `nearby`, sharing work between phones with no internet, the Share
// nearby switch and sharing while LangQuest is open with it
// (docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md); and
// `nearby_join`, letting someone in offline, which works only while `nearby`
// is on too, is not turned on with it, and goes when it is revoked
// (docs/decisions/2026-11-30-joining-offline-is-set-apart-again.md).
// `nearby_open` was a switch of its own until 2026-11-29; the server refuses it
// by name ('one_feature'), and `list` still shows its rows as history.
// Off for everyone by default. A grant reaches an organization's phones the next
// time each reaches the server (get_user_state's orgFeatures, then a
// certificate); a revoke stops new certificates, and phones drop theirs, within
// a day of being online. Each grant and revoke is kept with who did it.
//
//   npm run org-feature -- list                              every grant, live or revoked
//   npm run org-feature -- grant <organization id> nearby
//   npm run org-feature -- grant <organization id> nearby_join
//   npm run org-feature -- revoke <organization id> nearby       nearby_join goes with it
//   npm run org-feature -- revoke <organization id> nearby_join
//
// Add --hosted to work on the hosted project (after `npx supabase login` and
// `npx supabase link`); without it, the local database (--workdir <dir> for a
// stack of your own). Add --json to print rows as they come.
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { HOSTED, quoted, rowsOf } from './global-viewer';

export interface Args {
  command: string;
  org: string | undefined;
  feature: string | undefined;
  hosted: boolean;
  json: boolean;
  workdir: string | undefined;
}

export function parseArgs(argv: readonly string[]): Args {
  const rest: string[] = [];
  let workdir: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--workdir') workdir = argv[++i];
    else if (!a.startsWith('--')) rest.push(a);
  }
  return { command: rest[0] ?? 'list', org: rest[1], feature: rest[2], hosted: argv.includes('--hosted'), json: argv.includes('--json'), workdir };
}

/** The features staff grant. `org_features`' check also names the two that `nearby` took in. */
export const FEATURES: Record<string, string> = {
  nearby: 'Share nearby: phones in the organization share work with no internet, and share while LangQuest is open',
  nearby_join: 'joining offline: a teammate\'s phone lets a new person in, while nearby is on too',
  backup: 'backups: phones save their unsent work to a file, and the web app takes one in (docs/backups.md)'
};

/** The feature that was a switch of its own until 2026-11-29, and what is said instead. */
const FOLDED = new Set(['nearby_open']);
const ONE_FEATURE = 'Sharing while LangQuest is open is part of nearby now, so grant or revoke nearby.';

export function featureOf(value: string | undefined): string {
  if (value && FOLDED.has(value)) throw new Error(ONE_FEATURE);
  if (!value || !Object.hasOwn(FEATURES, value)) throw new Error(`Name the feature: ${Object.keys(FEATURES).join(', ')}.`);
  return value;
}

function query<T>(sql: string, args: Args): T[] {
  const where = args.hosted ? HOSTED : args.workdir ? ['--workdir', args.workdir] : [];
  const r = spawnSync('npx', ['supabase', 'db', 'query', '-o', 'json', sql, ...where], { encoding: 'utf8' });
  if (r.error) throw new Error(`could not run the Supabase CLI: ${r.error.message}`);
  if (r.status !== 0) {
    const out = r.stderr.trim() || r.stdout.trim();
    if (/function public\.org_feature_\w+\(.*\) does not exist/.test(out)) {
      throw new Error(`That database has no organization features yet: apply the migrations first (${args.hosted ? 'merge to main' : 'npm run db:reset'}).`);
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
  org_id: string; org_name: string | null; feature: string; granted_at: string; granted_by: string; revoked_at: string | null; revoked_by: string | null;
}

/** What `list` prints for these rows. */
export function listText(rows: readonly ListRow[]): string {
  if (!rows.length) return 'No organization has a feature on.';
  return rows.map((r) => `${r.org_name ?? r.org_id}  (${r.org_id})  ${r.feature}  ` +
    (r.revoked_at ? `OFF since ${r.revoked_at} (${r.revoked_by}); was turned on ${r.granted_at} by ${r.granted_by}` : `on since ${r.granted_at} (${r.granted_by})`)).join('\n');
}

/** What a grant or revoke answers, in words; throws for a refusal. */
export function answerText(command: 'grant' | 'revoke', feature: string, answer: string | undefined): string {
  if (command === 'grant' && answer === 'granted' && feature === 'backup') {
    return 'Turned on: members\' phones show Backup under Sync and offline the next time they reach the server, and the web app takes their backups in. ' +
      'Where nearby is off too, a backup\'s work goes unsigned, and only its author can deliver it.';
  }
  if (command === 'revoke' && answer === 'revoked' && feature === 'backup') {
    return 'Turned off: phones stop offering Backup the next time they reach the server, and the web app takes no new upload. Files already saved still restore on their owner\'s phone.';
  }
  if (command === 'grant' && answer === 'granted') {
    return feature === 'nearby'
      ? 'Turned on: each member\'s phone gets its certificate the next time it reaches the server, and Share nearby appears for the languages it holds, ' +
        'sharing while LangQuest is open with it. Letting someone in offline stays off until you grant nearby_join too.'
      : 'Turned on: passes to let someone in offline are issued only while nearby is on for this organization too (npm run org-feature -- list).';
  }
  if (command === 'revoke' && answer === 'revoked') {
    return feature === 'nearby'
      ? 'Turned off: phones drop their certificates and Share nearby within a day of reaching the server; sharing while LangQuest is open stops too, and nearby_join goes with it. Work already shared still settles.'
      : 'Turned off: no new passes to let someone in offline; nearby sharing itself stays on.';
  }
  throw new Error(answer === 'no_org' ? 'No organization has that id.'
    : answer === 'one_feature' ? ONE_FEATURE
    : answer === 'not_granted' ? 'That organization does not have that feature on.'
    : answer === 'say_who' ? 'Set your name first: git config user.name "Your Name".'
    : answer ?? 'No answer.');
}

function run(args: Args): string {
  switch (args.command) {
    case 'list': {
      const rows = query<ListRow>('select * from public.org_feature_list()', args);
      return args.json ? JSON.stringify(rows, null, 2) : listText(rows);
    }
    case 'grant':
    case 'revoke': {
      if (!args.org) throw new Error('Give the organization\'s id.');
      const feature = featureOf(args.feature);
      const [row] = query<{ answer: string }>(
        `select public.org_feature_${args.command}(${quoted(args.org, 'an organization id', 200)}, '${feature}', ${quoted(operator(), 'your name', 200)}) as answer`, args);
      return answerText(args.command, feature, row?.answer);
    }
    default:
      throw new Error(`Use: list | grant <organization id> <feature> | revoke <organization id> <feature>  [--hosted] [--json] [--workdir <dir>]; features: ${Object.keys(FEATURES).join(', ')}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(run(parseArgs(process.argv.slice(2))));
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exitCode = 1;
  }
}

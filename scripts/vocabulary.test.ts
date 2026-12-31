import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Below an organization there are only languages, and the sync unit is the
 * stream (decision 63, docs/streams-and-languages.md). The words for the
 * levels that are gone must not come back into the code: a `laneId` or a
 * `partition` in a new file is the old model returning by habit.
 */

const ROOTS = ['packages/core/src', 'packages/sync/src', 'packages/v2-import/src', 'packages/own-content/src', 'apps/mobile/src', 'apps/mobile/App.tsx', 'apps/web/worker', 'server', 'supabase/migrations', 'scripts'];
const SKIP = new Set(['node_modules', 'scripts/vocabulary.test.ts']);

/** "partition", "lane" or "project" as a word or a camelCase part, singular or plural. */
const OLD = /(?<![A-Za-z])(?:[Pp]artition|[Ll]ane|[Pp]roject)s?(?![a-z])|(?<=[a-z0-9_])(?:Partition|Lane|Project)s?(?![a-z])|(?<![A-Za-z])(?:PARTITION|LANE|PROJECT)S?(?![A-Z])/g;

/** Where the word means something else, by file (a path prefix) and what it may say there. */
const ALLOWED: { path: string; words: RegExp; why: string }[] = [
  { path: '', words: /^project$/i, why: "a Supabase or EAS project (a hosted project, `projectId` in app.json's extra, `langquest_project_url`)" },
  { path: 'packages/v2-import/', words: /^projects?$/i, why: "LangQuest v2's own projects and its `project_id` columns" },
  { path: 'server/v2.ts', words: /^projects?$/i, why: "the v2 projects it imports" },
  { path: 'supabase/migrations/20261013000000_v2_import.sql', words: /^projects?$/i, why: 'the v2 projects the import places and reads' },
  { path: 'supabase/migrations/20261024053000_v2_import_move.sql', words: /^projects$/, why: "v2_import.arrivals' column of v2 projects, in v2_welcome restated" },
  { path: 'apps/mobile/src/account/welcomeBack.ts', words: /^projects?$/i, why: "LangQuest v2's projects, which come over as languages (Welcome back)" },
  { path: 'packages/own-content/src/usfm/', words: /^projects?$/i, why: "Paratext's own word for a folder of USFM files (a Paratext project)" },
  { path: 'apps/mobile/src/shell/flow.ts', words: /^projects?$/i, why: "the demo's own words: its dropped project screens, and comments ported with its edges" },
  { path: 'apps/mobile/src/study/chapterText.ts', words: /^lanes?$/i, why: 'Bible text ("the streets and lanes of the city")' },
  { path: 'scripts', words: /^projects?$/i, why: "Supabase and Cloudflare projects in deploy and environment scripts" },
  { path: 'scripts/maestro-ui.mjs', words: /^partition$/, why: "Android's own command that formats a memory card (`sm partition`)" },
  { path: 'scripts/linear-sync', words: /^lanes?$/i, why: 'deploy lanes (iOS, Android), not languages' },
  { path: 'scripts/merge-issues', words: /^lanes?$/i, why: 'deploy lanes (iOS, Android), as linear-sync, not languages' },
  { path: 'scripts/mergeIssues', words: /^lanes?$/i, why: 'deploy lanes (iOS, Android), as linear-sync, not languages' },
  { path: 'supabase/migrations/20261006000001_schedule_projections.sql', words: /^partition$/i, why: 'unscheduling the job by its old name' },
  { path: 'supabase/migrations/20261106120000_snapshot_window_and_copies.sql', words: /^partition$/i, why: 'SQL window clauses (partition by)' },
  { path: 'supabase/migrations/20261104120000_snapshot_purge.sql', words: /^partition$/i, why: 'SQL window clauses (partition by)' },
  { path: 'supabase/migrations/20261117060000_diag_daily.sql', words: /^partition$/i, why: 'SQL window clauses (partition by)' },
  { path: 'supabase/migrations/20261118234300_first_download_wait.sql', words: /^partition$/i, why: 'SQL window clauses (partition by), in diag.daily_compute restated' },
  { path: 'supabase/migrations/20261119192147_sign_in_trouble.sql', words: /^partition$/i, why: 'SQL window clauses (partition by), in diag.daily_compute restated' },
  { path: 'supabase/migrations/20261216230000_timings_batch.sql', words: /^partition$/i, why: 'SQL window clauses (partition by), one sample per language' },
  { path: 'supabase/migrations/20261223000500_tutorial_places.sql', words: /^partition$/i, why: 'SQL window clauses (partition by), the moves of each video' },
  { path: 'supabase/migrations/20261226213700_ops_growth.sql', words: /^partition$/i, why: 'SQL window clauses (partition by), the accounts of one name' },
  { path: 'supabase/migrations/20261229213000_team_emails.sql', words: /^partition$/i, why: 'SQL window clauses (partition by), a few emails of each kind at a time' },
  { path: 'supabase/migrations/20261204110000_job_runs_tell_more.sql', words: /^partition$/i, why: 'SQL window clauses (partition by), in ops.purge_snapshots restated' },
  { path: 'supabase/migrations/20261009000000_languoids.sql', words: /^(partition|projects)$/i, why: 'SQL window clauses (partition by), and the v2 projects whose languages it keeps' },
  { path: 'packages/sync/src/sqliteStore.ts', words: /^lane$/i, why: 'dropping a table older apps made' },
  { path: 'server/delete-account-smoke.sql', words: /^projects$/, why: "v2_import.arrivals' column of v2 projects" },
  { path: 'server/opsGrowthSmoke.sql', words: /^projects$/, why: "v2_import.arrivals' column of v2 projects" },
  { path: 'supabase/migrations/20261117230000_diag_v2_person.sql', words: /^projects?$/i, why: "one account's v2 projects, for support (LAN-250)" },
  { path: 'server/diag-smoke.sql', words: /^projects$/, why: "v2_import.arrivals' column of v2 projects" },
  { path: 'supabase/migrations/20261231051500_known_words.sql', words: /^(partition|lane|project)s?$/i, why: 'the list of ordinary words Claude may read in what a person wrote' },
  { path: 'scripts/known-words-lists.mjs', words: /^lane$/, why: 'a name that is also a word (Lane)' },
  { path: 'supabase/migrations/20261231051700_claude_gets_no_personal_data.sql', words: /^projects$/, why: "v2_import.arrivals' column of v2 projects" }
];

function files(path: string): string[] {
  if (SKIP.has(path) || path.endsWith('/node_modules')) return [];
  const s = statSync(path, { throwIfNoEntry: false });
  if (!s) return [];
  if (s.isFile()) return /\.(ts|tsx|sql|mjs)$/.test(path) ? [path] : [];
  return readdirSync(path).flatMap((name) => files(join(path, name)));
}

describe('vocabulary (decision 63)', () => {
  it('names no partition, lane or project in the code', () => {
    const found: string[] = [];
    for (const file of ROOTS.flatMap(files)) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        for (const m of line.matchAll(OLD)) {
          if (ALLOWED.some((a) => file.startsWith(a.path) && a.words.test(m[0]))) continue;
          found.push(`${file}:${i + 1}: ${line.trim().slice(0, 140)}`);
        }
      });
    }
    expect(found).toEqual([]);
  });
});

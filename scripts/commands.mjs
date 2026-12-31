#!/usr/bin/env node
// Every root npm script, grouped, with one line each. package.json cannot
// hold comments, so the words live here and package.json lists the scripts
// in the same order (scripts/commands.test.ts holds both).
//
//   npm run help             every script, by group
//   npm run help -- deploy   only those whose name or line mentions "deploy"
//
// Most take more arguments after `--`; the file a script runs says which.

/** @type {{ title: string, scripts: Record<string, string> }[]} */
export const GROUPS = [
  {
    title: 'Every day',
    scripts: {
      help: 'this list',
      dev: 'the whole local stack: Supabase, then the web Worker on :8787 until Ctrl-C',
      app: 'Metro for the dev client (apps/mobile)',
      'app:web': 'the app in a browser, on Metro at :8081 (apps/mobile)',
      'web:dev': 'only the web Worker on :8787 (Reports, the API, the job container)',
      'admin:dev': 'the ops dashboard Worker on :8791 (docs/admin.md)',
      'db:start': 'local Supabase, the scheduled jobs and the library',
      'db:stop': 'stop local Supabase',
      'db:reset': 'wipe the local database, migrate and set it up again',
    },
  },
  {
    title: 'Checks and tests',
    scripts: {
      guardrails: 'what CI checks, before a push (-- --web, -- --all)',
      typecheck: 'every TypeScript project',
      lint: 'what may import what (eslint.config.mjs)',
      test: 'unit, property and model tests (vitest)',
      'test:coverage': 'the same, held to the coverage thresholds',
      'test:integration': 'two real users syncing through local Supabase, and the filter that hides names from Claude',
      'test:old-sync': "each store build's sync test against this branch's database, when it changes a migration (-- --always)",
      'db:test': 'migrations on a fresh database, the SQL smokes and SQL-to-core parity',
      'test:web-smoke': 'the release web export in Chromium, Firefox and WebKit',
      'test:ui:web': 'the UI test suite on the web export (Playwright)',
      'test:ui:phone': 'the UI test suite on a simulator or emulator (Maestro)',
      'test:ui:build': 'the release app build the phone flows run on',
      'test:uploads:phone': 'tens of thousands of waiting recordings on an Android emulator, over a slow connection',
      'test:mutation': 'mutation testing over packages/core (Stryker, slow)',
      'test:mutation:sync': 'mutation testing over packages/sync (Stryker, slower: hours)',
      'server-calls': 'every server call that a supported store build makes is still on the server',
    },
  },
  {
    title: 'Ship and deploy',
    scripts: {
      'db:check': 'hosted migrations against this branch (-- --diff for the live schema)',
      'db:apply': 'push migrations to the linked hosted project',
      'web:deploy': 'the app Worker, production (Cloudflare Workers Builds runs it)',
      'email:deploy': 'the invite email Worker, production (Cloudflare Workers Builds runs it)',
      'admin:deploy': 'the ops dashboard Worker, production (Cloudflare Workers Builds runs it)',
      'r2:buckets': 'create the R2 buckets the app Worker binds when missing (-- production)',
      'github:rules': 'the GitHub rulesets in .github/rulesets, .github/actions-permissions.json and .github/labels.json: what would change (-- --apply to apply)',
    },
  },
  {
    title: 'Environments and secrets (docs/environments.md)',
    scripts: {
      'env:doctor': "this machine's env setup, for a new teammate",
      'env:check': 'no plaintext secret or misplaced key in committed env files',
      'env:update': 'change one setting or secret in its file and commit it',
      'env:eas': 'compare or push an EAS environment to its committed file',
      secrets: "apply production's secrets to Cloudflare, Supabase, GitHub and EAS (-- --only eas: EAS alone)",
    },
  },
  {
    title: 'Data and support',
    scripts: {
      diag: 'field diagnostics: a person, a language, an error code, the server jobs',
      'claude-usage': "each agent's Claude tokens, from the notes on its GitHub jobs: report [--since <ISO>] [--out <file>] (docs/agent-team.md)",
      'prod:read': 'one read-only SQL statement on production, through the read gate (docs/production-reads.md)',
      'fix-team': 'a Claude thread watches the fix team on an issue, or sends it a note (docs/agent-team.md)',
      'key-terms:eval': "precision and recall of each key-term matcher on a set of partner clips (eval/key-terms/README.md)",
      moderation: 'open content reports, and acting on them',
      'global-viewer': 'Global Viewers: grant on a call, revoke, reset a lost authenticator, list (docs/global-viewers.md)',
      'org-verification': "organizations' blue checks: list requests, grant, decline, revoke (docs/verified-organizations.md)",
      'language-requests': "languages people asked to add, pending in the list: list, found (merge), add (confirm), decline (docs/languoids.md)",
      'publisher-import': "importers for organizations' own material: list, grant, revoke, step (docs/publisher-imports.md)",
      'local-feature-keys': "the local stack's nearby and backup keys, as lines for apps/mobile/.env.development.local (docs/environments.md)",
      'org-feature': 'features staff turn on per organization, such as nearby sync: list, grant, revoke (docs/nearby-sync-plan.md 5.10)',
      'nearby-keys': "a person's nearby keys: list with each revoked key's cap, revoke for a lost phone, raise a cap (docs/nearby-sync-plan.md section 6)",
      v2: 'the LangQuest v2 import: the board, a sync, a dry run',
      'library:seed': "publish the LangQuest organization's library",
      'library:fia-films': "add FIA's films to the FIA guides published now",
      'library:sizes': 'work out the size of every library document that has none, for a download\'s sizes',
      'library:bsb-audio': "hash each BSB chapter's MP3 for the library seed (library/bsb-audio.json; about 5 GB of downloads)",
      'bibles:survey': "which numbering each of Bible Brain's Bibles uses (needs its key)",
      'sample:org': 'a sample organization the team can join',
      'ui:fixture': "the UI test suite's fixture world, on the local server",
      languoids: 'the languoid explorer, preview and apply',
      'help-audio': "help mode's recorded voice: the lines to record, the upload",
      tutorials: 'film the tutorial videos in every app language (docs/tutorial-videos.md)',
      snapshot: 'one snapshot pass over every language',
      'second-copy:key': 'make the Backblaze key of the second copy of the recordings, and put it on the Worker (docs/environments.md)',
      'second-copy:restore': 'count the recordings Backblaze has and R2 lost; --apply puts them back (docs/blobs.md)',
      reconcile: 'confirm uploaded files in R2 (-- --verify hashes them)',
      'listening:demo': "a local stand-in for LangQuest's partner API (decision 109)",
    },
  },
  {
    title: 'Performance',
    scripts: {
      fleet: 'a fleet of phones on simulated time (docs/fleet-simulation.md)',
      'fleet:room': 'rooms of phones that share nearby, on simulated time (docs/fleet-simulation.md, Rooms)',
      'fleet:radios': 'one of those rooms on real Android radios, three emulators on a Mac (docs/fleet-simulation.md, Real radios)',
      'fleet:baselines': 'every fleet scenario, into docs/fleet-baselines.md',
      'fleet:guard': 'the nightly fleet runs, held to scripts/fleet/expected.json (--update to accept)',
      'bench:core': 'the fold, the views and snapshots in core',
      'bench:kept': 'passage lines of a language kept on disk',
      'bench:server': "the server's SQL against the local database",
      'bench:uploads': 'a phone with thousands of recordings that wait to upload',
      'bench:uploads:server': 'waiting recordings sent to the local server for real, over a slow connection',
    },
  },
  {
    title: 'Build steps (other scripts and the git hooks run these)',
    scripts: {
      postinstall: 'put our changes in patches/ into the packages (npm install runs it)',
      prepare: 'turn on the git hooks in .githooks (npm install runs it)',
      'build:edge': 'bundle what the Edge Functions take from server/ into supabase/functions',
      'build:jobs': "bundle the job runner's jobs into apps/web/jobs/dist",
      'build:explorer': 'bundle the languoid explorer globe into apps/mobile/public',
      'build:map': "bundle the ops dashboard's videos and issues map into apps/admin/src/generated",
      'email:typecheck': 'the invite email Worker, with its generated types',
    },
  },
];

function print(filter) {
  const needle = filter?.toLowerCase();
  const width = Math.max(...GROUPS.flatMap((g) => Object.keys(g.scripts).map((n) => n.length)));
  for (const group of GROUPS) {
    const rows = Object.entries(group.scripts).filter(
      ([name, line]) => !needle || name.includes(needle) || line.toLowerCase().includes(needle),
    );
    if (rows.length === 0) continue;
    console.log(`\n${group.title}`);
    for (const [name, line] of rows) console.log(`  npm run ${name.padEnd(width)}  ${line}`);
  }
  console.log('');
}

if (import.meta.url === `file://${process.argv[1]}`) print(process.argv[2]);

# Production reads for Claude

Kind: reference

Claude's cloud threads, the agent teams in GitHub Actions and a developer's
laptop can run read-only SQL on the production database. The database holds
them to reading, not an instruction to Claude
(`docs/decisions/2026-11-21-claude-reads-production-through-a-gate.md`).

```
cloud thread ── CLAUDE_READ_TOKEN ─┐
laptop ──────── CLAUDE_READ_TOKEN ─┼─► read gate ──► claude_reader ─┐
agent team ──── GitHub OIDC token ─┘   app.langquest.org      agent_reader ─┴─► production database
                                       /ops/api/read
```

## The two logins

Migration `20261121194800_claude_readers.sql` makes them;
`server/claudeReadersSmoke.sql` holds what follows.

| | claude_reader | agent_reader |
|---|---|---|
| Who | cloud threads, a laptop | the agent teams (`user-issues.yml`, `card-questions.yml`, `linear-sync.yml`, `stuck-look.yml` and `app-agents.yml` on main) |
| Reads | `public`, `diag`, `ops`, `v2_import`, the views of `masked`, and the report functions of `diag` that answer ids, counts and times | the same tables and views; no report function of `diag` |
| Never | secrets (sign-in codes, password resets, push tokens, webhook secrets, token hashes, discovery keys; `auth`, `storage`, `vault`), people's work and personal data (both below) | the same |
| Statistics | `masked.slow_statements` (every login's statements, from `pg_stat_statements`) and `masked.connections` (what each connection runs and waits on, and which it is blocked by): no IP address, and no value a statement carries in quotes | the same |
| Writes | nothing: no grant to insert, update, delete or truncate anywhere | nothing |

Both: every transaction is read-only unless the session turns that off, each
statement stops after 15 s, 5 connections at most (the least Hyperdrive keeps for a config), and BYPASSRLS, because
row level security is written for app users and these logins are none. A
table made later is readable by both; a migration that adds a secret or a
personal column revokes it from both, and the smoke test fails on a readable
column whose name looks like one until it does.

Neither login reads people's work: what a translator, reviewer or admin
typed or made in an organization, as the privacy policy's section 4 says (Caleb Koster's choice on 2026-12-16, LAN-427;
`docs/decisions/2026-12-16-claude-reads-no-work-of-people.md`). Closed to
both: `public.events.payload`, `snapshot_units.json`,
`snapshot_units_staged.json`, `snapshot_chunks.piece`, `snapshots.state`,
`passage_lines.json`, `join_requests.message` and `content_reports.details`
(migration `20261217150000_claude_reads_no_work.sql`). The ids, types,
actors, sequence numbers, times and counts of those rows stay readable. A
new table that holds work revokes that column from both logins in its own
migration, and the smoke test fails on a readable column named `payload`,
`json` or `piece`. A change that opens work to either login changes the
privacy policy and `docs/play-store-declarations.md` in the same change.

### No personal data

Claude gets no name, email address, phone number, IP address, picture or voice
note of a person (Caleb Koster's choice on 2026-12-31;
`docs/decisions/2026-12-31-claude-gets-no-personal-data.md`, migration
`20261231051700_claude_gets_no_personal_data.sql`). The columns that hold one,
and those that hold words a person typed, are closed to both logins. So is
each `diag` function that would hand one out (`diag.feedback()`,
`diag.find()`, `diag.ops_orgs()` and others), because a function runs as its
owner. Read these instead:

| To know | Read | Instead of |
|---|---|---|
| what feedback says | `masked.feedback` (`body`, `has_screenshot`, `has_picture`, `has_voice`) | `diag.feedback`, `diag.feedback()` |
| what an email to us says | `masked.contact_emails` (`subject`, `body`, `file_count`) | `ops.contact_emails` |
| what people wrote on the roadmap | `masked.roadmap_notes` | `ops.roadmap_notes` |
| an issue with its text, comments and links | `select masked.issue('LAN-12')` | `ops.issues.description`, `ops.issue_comments` |
| what an admin told the fix team | `masked.user_issue_notes` | `ops.user_issue_notes.text` |
| an organization or a language by its name or id | `select * from masked.find('swahili')`; `masked.org_names`, `masked.org_roles`, `masked.languages` | `diag.find()`, `public.org_names` |
| a library item's name or document | `masked.library_items`, `masked.library_documents` | `public.library_items`, `public.library_documents` |
| what the v2 import said | `masked.v2_log` | `v2_import.log.message` |

A person is their profile id. Staff read all of it as it is on the ops
dashboard: when an answer needs a name, give the id and say so.

### What people write

`[hidden]` in an answer is a word Claude may not read. Never guess it, and do
not write that it was a name: a word spelled wrong, or of a language we have no
words for, is `[hidden]` too. Two filters of the database put it there, and
neither login can call them, so no one can ask them whether a name is on file.

- **A person's words** (feedback, an email, a roadmap note, a comment under a
  video, a quoted line in an issue): `masked.words_out`. It does not look for
  names, since no list knows them all. A word stays only when it is on our
  list of ordinary words (`masked.known_words`); everything else goes. The
  list holds the words that the app's own texts, the tutorials' lines and the
  docs write in small letters, and everyday words by hand
  (`scripts/known-words.mjs`, `scripts/known-words-lists.mjs`): no text of a
  person, and no outside data. A word with a capital stays at the start of a
  sentence, or when it is ours: a Bible book, a button, a screen, a product.
  A name that is also a word goes (Grace, Joy) or goes when it has a capital
  (Hope, Mark). Seven digits or more go, in any script and any style, and so
  do email addresses, links, @names and IP addresses. The sender's own name,
  and in feedback the names of the people in their organizations, go even
  when they are ordinary words.
- **The team's words, and names of things** (the rest of an issue, an
  instruction, an organization's name): `masked.names_out`. It takes out email
  addresses, phone numbers, IP addresses and the names of everyone who has an
  account. What the team types in the chat of the dashboard's map, and what a
  draft of the map is called, go through it too (`public.ops_claude_words`,
  `apps/web/worker/claudeWords.ts`).

What they cannot do:

- A name of someone we do not know that is written just like an ordinary word
  ("hope" in small letters, a name at the start of a sentence, a name in a
  script without capitals) can stay.
- A phone number written like a date, or with words between its digits, can
  stay.
- A name of someone with no account can stay in what the team wrote: an issue's
  title, a comment, an instruction, an organization's name.
- Thai, Burmese and Chinese are written without spaces between words, so
  almost all of such a text is `[hidden]`.
- The assistant for an organization's own content (`docs/own-content.md`) is
  Claude too. It must see how the files are made, so neither filter fits: the
  Worker takes out email addresses, and phone numbers with a country or area
  code, and a name in a file or in the administrator's words stays. The
  privacy policy says so where it speaks of the assistant.

`scripts/wordsOut.integration.test.ts` holds the first filter to this: it puts
made-up names, addresses and numbers of five scripts into made-up texts and
looks for them in what comes out, and it holds sentences of five languages that
must stay readable. When Claude reads too little, add words: change the lists,
run `node scripts/known-words.mjs --sql` and put what it prints in a new
migration. Old rows need no change, since the filter runs at each read.

A migration that adds a column with personal data, or with words a person
types, revokes it from both logins, and adds it to a view of `masked` when
Claude needs it. `server/claudeReadersSmoke.sql` fails on a readable column
whose name looks like one and on a function that is not on its list, and
`server/personalDataSmoke.sql` sends one made-up person's data through every
door.

## The read gate

`POST /ops/api/read` on the admin Worker (`apps/admin/src/read.ts`), reached
as `https://app.langquest.org/ops/api/read` through the app Worker's ops
paths. Body: `{"sql": "select ...", "params": [...]}`. Answer:
`{login, columns, rows, truncated, ms}`, or `{error}` with Postgres's
message.

- **Who**: a bearer token. `CLAUDE_READ_TOKEN` reads as claude_reader; the
  Worker keeps only its SHA-256 (`CLAUDE_READ_TOKEN_SHA256`). A GitHub OIDC
  token for the audience `https://app.langquest.org/ops/api/read`, from a
  workflow in `READ_WORKFLOWS` run from main, reads as agent_reader. A fork,
  a branch or a pull request's run gets a token that names itself, and is
  refused.
- **What**: one statement that starts with `select`, `with`, `explain`,
  `values`, `table` or `show`, and no `set_config`. The extended protocol
  takes one statement only.
- **How**: each statement over its own connection, in a read-only
  transaction with a 15 s limit set before it runs, so it cannot change
  either. At most 1,000 rows come back (`truncated` says so); 60 statements
  a minute for each login.
- **Log**: one line for each statement in the Worker's logs (Cloudflare,
  observability): the login, who (the token, or the workflow and its run),
  the outcome, the rows, the time and the first 500 characters of the SQL.
- **Logins**: each in a Hyperdrive config of its own (`READ_CLAUDE`,
  `READ_AGENT`), as diag_reader's is (decision 160): a Worker cannot open TLS
  to Supabase itself. Without one the gate answers 503.

## Using it

```
npm run prod:read -- "select type, count(*) from public.events group by 1 order by 2 desc"
npm run prod:read -- "select * from diag.records where install_id = \$1 order by at desc limit 20" <install id>
npm run prod:read -- --json "select ..."
```

`scripts/prod-read.mjs` sends `CLAUDE_READ_TOKEN` when it is set, or the
job's OIDC token in GitHub Actions. In a cloud thread whose environment keeps
the token as a network secret, it sends a stand-in that the proxy replaces
with the token, so the thread never holds the token. The agent teams run a copy made before Claude starts,
`/home/runner/work/_temp/watch/prod-read.mjs`, the one command their Claude
may run besides git; Claude cannot change that copy, which reads through the
relay below.

### Where answers go

An answer is production data. It stays in the thread or the job that asked.
Never paste rows into a pull request, a commit, a GitHub issue or comment, a
Linear issue, or anything else that is public or shared. Say what was found
in words: "12 phones on build 61 failed the download", not the rows.

### Reads while Claude runs

`claude-code-action` removes the job's OIDC request variables from Claude's
shell ("so Claude cannot mint new tokens"). So each job of an agent team
starts a relay (`scripts/prod-read-relay.mjs`) in a step before Claude. The
relay keeps the variables in its own process, listens on `127.0.0.1:47615`
only, and takes `POST /read` and `POST /read/logs`, nothing else. For each
one it asks GitHub for a token for the gate's audience only and passes the
read on. Claude's step has `PROD_READ_RELAY`, and its copy of
`prod-read.mjs` sends the read there. Claude gets the gate's answer, never a
token, and the gate still holds every read to agent_reader, read only.

A step stops the relay after Claude, and before any Claude that has the web
(`WebFetch`, `WebSearch`), so that a read cannot reach a web page. The relay
also stops itself after an hour (`RELAY_MINUTES`; the fix job sets 150).
`scripts/prodReadRelay.test.ts` checks both workflows for this
(`docs/decisions/2026-11-24-agent-teams-read-production-while-claude-runs.md`).
One Claude reads while it has the web: the issue manager, which works as
its own Linux user behind a firewall, searches the web and opens only the
sites of a list (`docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md`,
docs/agent-team.md "The manager's machine"). It runs its copy as
`node /srv/agent/tools/prod-read.mjs`.

| Job | Claude that reads |
|---|---|
| `user-issues.yml` watch | Claude looks |
| `user-issues.yml` fix | the issue manager, its workers, and the step that writes its verdict |
| `user-issues.yml` research | the lead and its scouts that look for the same mistake (not the look ahead, which has the web) |
| `card-questions.yml` answer | Claude answers, and Claude decides whether each problem came back (not the Claude with the web) |

### The fix team's reads

A plan can also name reads for the next try: `fix.json` `next.reads`, at
most 6 `select` or `with` statements, or logs as `--logs <source>
name=value ...`. Use it for an answer that is not there yet (more records,
a new build). The watch keeps them with the plan
(`ops.user_issue_plans.reads`). At the next try, the step `fix-context` runs
them through the gate, as agent_reader, before Claude starts, and writes the
answers to `.user-issues/reads.json` (at most 200 rows each). The job log
says only how many answered. The file is outside the change, so it never
goes into a pull request
(`docs/decisions/2026-11-23-the-fix-team-reads-production-before-claude-starts.md`).

## Logs

`POST /ops/api/read/logs` on the same Worker (`apps/admin/src/logs.ts`)
hands out the logs Claude needs to find why something failed. The same
tokens get in, as the same two logins. The Worker reads each log with the
provider token it already holds for the ops dashboard (`docs/admin.md`), so
no provider key goes to a cloud thread or to GitHub.

```
npm run prod:read -- --logs                      lists the sources
npm run prod:read -- --logs worker-builds worker=langquest-next
npm run prod:read -- --logs worker-build-log build=<build id>
npm run prod:read -- --logs worker-logs worker=langquest-next minutes=120 level=error search=E-7K2Q
npm run prod:read -- --logs supabase-logs query=postgres-errors
npm run prod:read -- --logs supabase-logs sql="select timestamp, event_message from logs where source = 'function_logs' order by timestamp desc limit 50"
npm run prod:read -- --logs eas-builds
npm run prod:read -- --logs eas-build-log build=<build id>
npm run prod:read -- --logs github-job-log job=<job id>
```

Both logins get the same lines.

| Source | What | Worker key | What is taken out |
|---|---|---|---|
| `worker-builds`, `worker-build-log` | Workers Builds: the build that deploys each Worker on a merge to main, and its log | `ADMIN_CLOUDFLARE_TOKEN` (Workers CI Read) | nothing: a build prints code and its own output |
| `worker-logs` | a Worker's own log lines (Workers Logs), the last 24 hours at most; with no `worker`, those of all our Workers (`CLOUDFLARE_WORKERS`) and of the server jobs' container, never another project's on the same account | `ADMIN_CLOUDFLARE_LOGS_TOKEN` (Workers role Metadata Read-Only); `ADMIN_CLOUDFLARE_TOKEN` finds the container's id | names of people, emails, IP addresses, phone numbers, tokens, long values and query strings (`redact`) |
| `supabase-logs` | Supabase's logs (Logs Explorer SQL): Postgres, sign-in, edge functions, API, storage; or `query=postgres-errors` and `http-errors` (the ops dashboard's groups) | `ADMIN_SUPABASE_TOKEN` (Logs Read) | the same, and the values of a query: a row the database refused, a parameter, a text in quotes in a statement |
| `eas-builds`, `eas-build-log` | the phone app's EAS builds and a build's log | `ADMIN_EXPO_TOKEN` (robot, Viewer) | nothing |
| `github-job-log` | a GitHub Actions job's log in this repository | `ADMIN_GITHUB_TOKEN` (Actions Read) | nothing: the repository is public |

A review link's code (`/r/<code>`, `/api/v1/links/<code>`) is taken out of
every answer of this path, whatever the source: the code alone
opens a translator's recording, which is people's work (`hideLinkCodes` in
`apps/admin/src/logsShared.ts`). The app's Worker does not write the code
in its own error line either. Cloudflare's own copy of a request's address
can still hold it.

An answer holds the newest 2,000 lines at most. Each read is a line in the
Worker's log, as a statement is. When a provider says that what was asked
is not there or not well formed (400, 404, 410, 422: a run or job id that
does not exist, a job log GitHub no longer keeps), the answer keeps that
status; a refused key, a rate limit or a provider's failure is a 502
(`upstreamStatus` in `apps/admin/src/logsShared.ts`). The app's Worker
counts each 5xx of the ops dashboard as a server error (LAN-327). The rate limit is the read gate's, counted
apart. Log lines are production data too: "Where answers go" below holds.

Every key the Worker reads logs and APIs with is read-only. Workers Logs take a token
of their own with the Workers role Metadata Read-Only, so the dashboard's
token keeps its own few grants.

### Provider APIs

The same path reads the providers' APIs with the keys the Worker holds for
the ops dashboard (`apps/admin/src/logsApis.ts`). Only a GET, or a GraphQL
query and never a mutation. Fields that name or reach a person
(`authorName`, `email`, `avatar_url` and the like), what a person wrote in a
store (a review, a tester's comment and pictures: read those in the store's
console) and emails, IP addresses and phone numbers in any text are taken out
for both logins. App Store
Connect's lists of people (users, testers) are refused. `{app}`,
`{package}` and `{account}` in a path, and `$account` or `$appId` in a
query, are filled in.

```
npm run prod:read -- --logs cloudflare-graphql query="query (\$account: string!) { viewer { accounts(filter: {accountTag: \$account}) { workersInvocationsAdaptive(limit: 50, filter: {datetime_geq: \"2026-11-24T00:00:00Z\"}) { sum { requests errors } dimensions { scriptName status } } } } }"
npm run prod:read -- --logs cloudflare-api path=hyperdrive/configs
npm run prod:read -- --logs github-api path="actions/runs?per_page=20"
npm run prod:read -- --logs github-api path=actions/runs/<run id>/jobs
npm run prod:read -- --logs eas-updates
npm run prod:read -- --logs eas-submissions
npm run prod:read -- --logs eas-graphql query="query (\$appId: String!) { app { byId(appId: \$appId) { name } } }"
npm run prod:read -- --logs play-crashes days=14
npm run prod:read -- --logs play-crashes issue=<id at the end of the group's name>
npm run prod:read -- --logs google-play-api api=publisher path=reviews
npm run prod:read -- --logs app-store-api path="v1/apps/{app}/betaFeedbackCrashSubmissions?sort=-createdDate&limit=20"
npm run prod:read -- --logs app-store-crash-log submission=<id>
npm run prod:read -- --logs app-store-report name="App Crashes" granularity=DAILY
npm run prod:read -- --logs r2-blobs prefix=<org id>/<stream id>/<sha256>
npm run prod:read -- --logs r2-blobs keys='["<org id>/<stream id>/<sha256>.m4a"]'
```

| Source | What | Worker key |
|---|---|---|
| `cloudflare-graphql` | Cloudflare's analytics: Worker requests, errors, CPU and status by Worker, R2 operations and storage, Hyperdrive queries, Durable Objects | `ADMIN_CLOUDFLARE_TOKEN` (Account Analytics Read) |
| `cloudflare-api` | a GET under the account: Workers' settings and versions, Hyperdrive configs, builds | `ADMIN_CLOUDFLARE_TOKEN` (Workers Scripts Read, Workers CI Read) |
| `github-api` | a GET under this repository: Actions runs, jobs and artifacts (their names and sizes, not their files), commits, pull requests | `ADMIN_GITHUB_TOKEN` |
| `eas-graphql`, `eas-updates`, `eas-submissions` | Expo's API: OTA updates on each branch, store submissions and their errors, anything else a query asks | `ADMIN_EXPO_TOKEN` (robot, Viewer) |
| `app-store-api`, `app-store-crash-log` | App Store Connect: versions and review state, builds and their processing, TestFlight crash reports and their crash logs, customer reviews, a build's hang and launch signatures (`v1/builds/<id>/diagnosticSignatures`) | `ADMIN_APP_STORE_KEY` |
| `app-store-report` | an App Store analytics report's newest rows, such as "App Crashes": crashes on people's iPhones by day, app version, device and iOS version (counts, no stack traces) | `ADMIN_APP_STORE_KEY`, after the one report request below |
| `play-crashes`, `google-play-api` | Google Play: crash and ANR groups, one group's reports with stack traces, crash and ANR rates, reviews | `ADMIN_GOOGLE_PLAY_KEY` |
| `r2-blobs` | the BLOBS bucket: a key's size, time and type (a HEAD each), or one page of a prefix's listing, through the app Worker's read-only JobStatus entrypoint; never a file's bytes | none: the `APP_JOBS` binding |

Apple makes the analytics reports only after one ongoing report request,
which only an Admin's key may make. Caleb chose that on 2026-11-24; it is
made once on the Mac:
`npx dotenvx run -f .env.production -fk .env.keys --quiet -- node scripts/app-store-analytics-request.mjs`.
A second run changes nothing. Apple writes the first reports 1 to 2 days
later. Apple gives no stack trace of a crash on a person's phone through its
API (Xcode's Organizer shows them); the phones' own crash records, with
their stacks, are in `diag.records`.

Not here: langquest.org on Vercel, whose tokens cannot be made read-only.

### Outside sources

An agent checks a cause against the source a screen reads, not only against
our code. LAN-381 is why: the agents said Bible Brain had no Swahili Bibles,
from the code alone, and Bible Brain had them. The same path reads these
outside sources, read only, through the app Worker, which holds their keys:

```
npm run prod:read -- --logs bible-brain path=/bibles lang=swh
npm run prod:read -- --logs bible-brain path=/bibles raw=true language_code=swh
npm run prod:read -- --logs bible-brain path=/bibles/<bible id> raw=true
npm run prod:read -- --logs bible-brain path=/text/<fileset>/JHN/3
```

| Source | What | Worker key |
|---|---|---|
| `bible-brain` | Bible Brain. Without `raw`: our own route, as a phone gets it (`/bibles`, `/bibles/<id>`, `/languages`, `/numbered`, `/text/...`, `/timestamps/...`; never audio, whose answers are signed links). With `raw=true`: Bible Brain's own answer before our filters (`/bibles`, `/bibles/<id>`, `/bibles/<id>/book`, `/bibles/filesets/<id>/<book>/<chapter>`, `/languages`, `/countries`). Compare the two to find a filter that drops what the source holds. | none: the app Worker's `BIBLE_BRAIN_ACCESS_KEY`, over the `APP_JOBS` binding (JobStatus `bible`) |

The key never leaves the app Worker: every answer is checked not to carry it
(`apps/web/worker/bible.ts` `bibleRead`). The agent teams have no open web,
since what people wrote is in their context; a new outside source comes here,
as a fixed read.

## Where each key lives

| Key | Where | Who can read it | Rotate |
|---|---|---|---|
| `CLAUDE_READ_TOKEN` | the cloud environment's network secrets on claude.ai, for `app.langquest.org` | the account owner; a Claude thread sends it through the proxy and never sees it | steps below |
| `CLAUDE_READ_TOKEN` | `.env.production`, encrypted | a computer with `.env.keys` | steps below |
| its SHA-256 | admin Worker secret `CLAUDE_READ_TOKEN_SHA256` | nobody: Cloudflare does not show a secret again | `npm run secrets -- production` |
| claude_reader's and agent_reader's passwords | `.env.production`, encrypted, and the Hyperdrive configs | a computer with `.env.keys`; Cloudflare does not show a config's login | steps below |
| the agent teams' OIDC token | nowhere: GitHub makes one for each job, for about 5 minutes | the job | nothing to rotate |

## Setup, and rotating

On the Mac, with the migration on the hosted database:

1. Run `scripts/claude-read-access.sh`. It gives both logins a new
   password, makes a new `CLAUDE_READ_TOKEN`, keeps all three encrypted in
   `.env.production` and commits that file. The token goes to the
   clipboard; nothing is printed.
2. Run `npm run secrets -- production`. It makes or updates the two
   Hyperdrive configs, writes their ids in `apps/admin/wrangler.jsonc`, and
   sets `CLAUDE_READ_TOKEN_SHA256` on the admin Worker.
3. Commit `apps/admin/wrangler.jsonc` and `.env.production`, and merge them.
   The admin Worker deploys with the new bindings.
4. Paste the token in the project's cloud environment on claude.ai
   (Project settings, then the cloud environment, then its gear), in place
   of the old one: under Network secrets for the host `app.langquest.org`,
   as the bearer token of the `Authorization` header. Where the app offers
   no network secrets, add it as the variable `CLAUDE_READ_TOKEN` instead;
   then every thread in the environment can read it. A new thread picks it
   up.

Running the steps again rotates everything. The old token stops when step 2
sets the new SHA-256; the old passwords stop at step 1.

## Stopping it at once

Any one of these stops it:

- Delete the admin Worker secret `CLAUDE_READ_TOKEN_SHA256`
  (`npx wrangler secret delete CLAUDE_READ_TOKEN_SHA256 -c apps/admin/wrangler.jsonc`):
  no token gets in. The agent teams still do.
- `alter role claude_reader nologin; alter role agent_reader nologin;` on the
  hosted database: neither login opens, whatever holds a key.

## What is left

- A key that leaks lets its holder read what its login reads until it is
  rotated or stopped: ids, counts, times and the words that are left of what
  people sent, not names or people's work.
- An agent team's output is public, and a stranger's text could lead it to
  repeat what it read there. What it reads has no personal data but what "What
  they cannot do" above names.
- A flow's name that an organization typed is in
  `public.language_report_inputs.inputs`, and an issue's title in
  `ops.issues.title`: both stay open as they were written, because the agents'
  own counts read those rows.
- A read of the logs can cut a value into pieces that no pattern knows (a
  query that asks for the first half of an email). Nothing stops a query that
  is written to do that.
- Claude on a developer's own computer can do what that developer can: with
  `.env.keys` it could open the dashboard's login. The two logins above are
  what Claude is given; keep to them there too.
- A statement can still be heavy for 15 s. Five connections and 60
  statements a minute bound how much of the database it takes.
- With a direct connection (not through the gate), a session can turn
  read-only off. It still has no grant to write, but Supabase lets every
  role call `pg_net` to send a web request from the database. The logins in
  `.env.production` are there for the Hyperdrive configs; read through the
  gate.

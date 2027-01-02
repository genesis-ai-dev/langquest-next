# The ops dashboard

Kind: reference

`https://app.langquest.org/ops-dashboard` shows staff what is going on
with LangQuest in one page: what phones and browsers report, how the
server's own jobs are doing, and what each service LangQuest runs on says
about its part. Its API is `/ops/api/*` on the same host. It is a Worker of
its own, `langquest-next-admin` (`apps/admin`, decisions.md 160), beside
the app's Worker rather than inside it, so the read tokens it holds never
sit on the Worker that answers the public. It has no address of its own:
the app's Worker hands it those paths through its `OPS` service binding
(`apps/web/worker/ops.ts`), and wrangler's `run_worker_first` keeps the
app's page from ever answering them. On a local Worker started without it,
`/ops-dashboard` says it is not set up.

It reads, with eleven exceptions (decisions.md 162): marking feedback seen,
done or open again, running a server job now, granting or declining an
organization's blue check request (decisions.md 173, docs/verified-organizations.md),
connecting a tutorial channel on YouTube and choosing the videos to put
up there (decisions.md 180, below), leaving a note about a tutorial
video or accepting, editing or rejecting a change Claude suggests for one
(decisions.md 186), saying what became of a reply Claude suggested for a
comment (posted by a person, or none needed), telling Claude what to do with a user issue
(`docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md`), marking an account's quiet installs not an issue, answering an organization that
asked LangQuest to bring in its content (docs/own-content.md), saving or deleting a
draft of the map of the Issues page (docs/stage-map.md), and choosing which addresses of the team get which emails
(below, Emails to the team). For those the page posts
to `/ops/api/actions`; this Worker, which holds no writer's key, passes the
action and the person's own token to the app Worker's `OpsActions`
entrypoint (`APP_ACTIONS` binding), which checks the token itself (a live
session, a Global Viewer on an `aal2` session), acts with the service role,
and writes every attempt to `ops.actions`, refused ones too. The Support
queue section lists the latest. A job already running is left alone.
Suspending or deleting an account, moderation and Global Viewer grants stay
in the command-line scripts, run on a call.

The same Worker answers one path that is not the page: `/ops/api/read`, the
read gate, where Claude's cloud threads and the agent teams run read-only
SQL with a token of their own, not a person's sign-in
(`docs/production-reads.md`).

## Who can open it

Global Viewers (decision 158, `docs/global-viewers.md`), on a session
verified with their authenticator. That is the whole list: adding someone is
`npm run global-viewer -- grant`, on a call, and removing them is `revoke`,
which signs them out everywhere. No secret names who may open the page.

Someone signed in to the web app on this host as a Global Viewer who has
entered their code is let in at once: the page reads the app's session
(read only; renewing it here would spend the app's refresh token). Anyone
else signs in on the page with email and password, then enters the 6-digit
code from their authenticator. That session is kept in the browser
(`localStorage`), so a link or a new tab opens at once, until Sign out, which
signs out every tab, or 7 days without use
([the decision](./decisions/2026-12-31-the-dashboard-keeps-its-sign-in-for-7-days.md)).
On a computer other people use, sign out when done. A password without its
code stays in its own tab. The page has one address:
`next.langquest.org/ops-dashboard` sends its reader to `app.`
(`toDashboardHost` in `apps/web/worker/ops.ts`), since a browser keeps a
sign-in per address. The page
renews the session once, however many of its reads and tabs ask at the same time, and only Supabase Auth's
refusal of the refresh token ends it: a renewal that gets no answer or a
server error keeps the sign-in, and the next load tries again
(`server/dashboardSession.ts`). A Global Viewer with no
authenticator yet is told to set one up in the app (Me, then Global Viewer);
anyone else is told only that the page is for Global Viewers.

Every API call checks the sign-in with Supabase Auth, which also refuses a
session that was signed out elsewhere, then asks the database, as that
person, `get_user_state()`: only `globalViewer: 'on'` (an active grant and an
`aal2` session) gets in. The Worker remembers a good token for a minute and
the Global Viewer answer for 30 seconds, so a revoke shuts the page within
half a minute. Wrong passwords meet Supabase's own limits, because the page signs
in from the browser, and the page's API allows 120 calls a minute per
address.

## What each section reads

"Needs attention" at the top gathers every section's alerts under three
levels (`apps/admin/src/section.ts` `Level`):

- **Act now** (`urgent`): people are blocked or their work is at risk:
  recordings lost, work refused as invalid, a fold that disagrees with
  its snapshot, R2 missing a recording, no recent backup, the site or a
  Supabase service down, an update crashing enough to roll back, a token
  already expired.
- **Fix soon** (`problem`): broken, but nobody loses work while it waits:
  a failed deploy, a job past its time limit, server errors on a route,
  a slow RPC people wait on, a token about to expire, a database past
  90% of its disk.
- **Watch** (`watch`): worth a look; it may be nothing. A part that could
  not be read is here too, and a backups check that failed
  (`backup-unread`): without it, a backup that is missing or old would show
  nowhere (LAN-444). Like any "Could not read" line it gets no Linear issue.

An alert says only what someone could act on. A merge that changes nothing
the web app is built from, notifications for people with no push token
(they stay in the Inbox), RPCs only the server's jobs call, an average over
fewer than 20 calls, the v2 import's backdated events, browsers going
quiet, an account marked not an issue under Silent phones, and an overage
costing under $5 this month raise none; each figure still shows in its section. The same list is JSON at
`/ops/api/attention`, with a count per level. Each section collapses to its
title and status (OK, urgent, problems, to watch, not connected, could not
read): it starts closed when it is fine and open when something needs a
look, and a section someone opens or closes stays that way in their
browser. Expand all and Collapse all are at the top. Hovering over (or
tabbing to) a section's title, a figure, a column or a sub-heading shows
what it means, from `apps/admin/src/pageHelp.ts`.

Every figure says the time it covers, under its label unless the label
already does: `last 24 h`, `last 7 days`, `since 3 Oct` for a count from a
known start (the billing month, the last reset of Postgres' counters, the
first nightly size), `oldest 2 days ago` for a queue, `now` for a state,
`all time` for a total. A count whose start is not known says so.

The nine pages of the menu gather these sections (`apps/admin/src/pageHomes.ts` `HOMES`, "The Overview, the menu"
below). Each section is about one subject (`apps/admin/src/pageOps.ts` `GROUPS`): Look up, User reports, User issues, Research, Work safety, Phones and browsers, Releases,
Server jobs, Database, Web traffic, Storage and cost, People and
organizations, Uploads, Verse timings, Help recordings, Support, Emails to the team, Keys and access, Nightly tests, Agent sessions, Roadmap and Tutorial
videos. What the stores say (Google Play, App Store) is part of Releases, and every
message people sent is part of User reports, not a second list under Support
(`docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md`). A section
gathers the parts below (one source's answer each) under sub-headings, and
each figure is shown in one place only: the database's size with Capacity,
deploy times in Releases' timeline, the live commit in The web app and automatic jobs,
whether a job runs now in the Jobs table, what was made this week in
Integrations. A section's status is its parts' together, and a part that is
not connected says so under its own sub-heading. A test holds every source
the page loads to exactly one section.

| Part | From | Needs |
| --- | --- | --- |
| Server jobs | `diag.jobs()`: projections, push delivery, the v2 import, the app Worker's cron and request counts, webhooks, invite email (`docs/diagnostics.md`). Alerts are the CLI's own (`server/diagSignals.ts` `jobSignals`). | `DIAG_DATABASE_URL` |
| Phones and browsers | `diag.records` and `diag.installs`, every install together but those of our own accounts (`ops.watch_ignored`: the store review account and its robots, Claude's test account; LAN-555): installs heard from, sync outcomes and error codes, errors and crashes with the latest code a person would read out, transfers and their failures, recording, sign-in trouble, each phone's latest state, builds in the field | `DIAG_DATABASE_URL` |
| Database | size, connections, cache hits and deadlocks (`pg_stat_database`), RPC timings (`diag.rpc_stats()`), each counted since its own last reset (`diag.ops_counts_since()`) | `DIAG_DATABASE_URL` |
| v2 import | `diag.v2_import_status()` | `DIAG_DATABASE_URL` |
| Feedback | its open count from `diag.ops_feedback_open()` (migration `20261026120000_ops_feedback_and_since.sql`; `diag_reader` cannot read the table); `diag.feedback()`, `diag.feedback_screenshot()`, `diag.feedback_picture()` and `diag.feedback_voice()`, once the feedback store's migration is on the database; until then the section says so. Screenshots, chosen pictures and voice notes load when asked for, and only as JPEG, WAV or m4a | `DIAG_DATABASE_URL` |
| Look up | an error code (`diag.error`), an email (`diag.lookup_email`: the profile id and its installs, never the address back), a profile id (`diag.person`), an install's last three days (`diag.timeline`), or an organization or language by name (`diag.find`) | `DIAG_DATABASE_URL` |
| Work safety | work the server refused, by reason (`sync` records); what arrived and how late, and events stamped ahead of the clock (the projection pass's sample); the nightly fold canary; languages behind the projection pass, since when each waits and how many passes have ended since (a language waits up to one pass by design; two or more passes that left it behind raise a line, `PASSES_LEFT_BEHIND`), overdue snapshots and the largest languages (`diag.ops_pipeline`); and, as its own part, Nearby sync over the last 7 days (`diag.ops_nearby`): each organization with nearby on (covering sharing while open since 2026-11-29) and whether joining offline is on too (its own grant again since 2026-11-30), and what its phones did, how many times Share nearby ran and how many times it ran while open (each from start to stop, not a sync) and how many of those synced with a teammate, the quiet mode's minutes on the air, paused, scanning and syncing, phones turned away by reason, sessions that did not finish, and teammates' work carried to the server, with three lines: Find failing on `NEARBY_FIND_FAILING_INSTALLS` installs in a day (`nearby-find-failing`), carried work refused as stamped ahead (`nearby-carried-ahead`), and a revoked phone near an organization's team (`nearby-revoked-near`, a person decides, no Linear issue) | `DIAG_DATABASE_URL`, migrations `20261023100000_ops_dashboard.sql`, `20261118051742_projection_passes_since.sql`, `20261124110000_ops_nearby.sql` |
| Emails to the team | `diag.ops_forwarding`: a grid (`pageTeamEmails.ts`) with a row for each address, a column for each kind of email (`server/teamEmails.ts`) and a checkmark where they meet, and the emails of the last 7 days that did not reach every address (a line, `forward-failed`). The app Worker's ten-minute cron sends them (`apps/web/worker/forwardReports.ts`); it asks this Worker for the urgent faults (`lines.ts` `faults`) only while an address wants them ([the decision](./decisions/2026-12-29-each-address-chooses-which-emails-it-gets.md)). An address or a kind opens its history of the last year, read then from `diag.ops_forward_history` (`/ops/api/team-email-history`, [the decision](./decisions/2026-12-30-each-email-to-the-team-is-kept-for-its-history.md)) | `DIAG_DATABASE_URL`, migrations `20261218220000_forward_reports.sql`, `20261229213000_team_emails.sql`, `20261230174500_team_email_history.sql` |
| Uploads | recordings (`v1.RecordingAdded`) and files (`v1.BlobStored`) from every organization and language, from the LangQuest Next app and from LangQuest v2 through the v2 import, counted every 10 minutes into small tables (`diag.ops_uploads_fill`, pg_cron `langquest-ops-uploads`, job `ops_uploads`) and read by `diag.ops_uploads`: the last 7 days against a usual week, 8 weeks of days by the day they arrived or the day they were recorded, how late work arrives, and each language with recordings in 5 weeks; people only as a count. No lines: each language's 8 weeks show as a small line in a grid sorted by Most down or Most up, and the LangQuest Next app and v2 have a chart each (docs/decisions/2026-12-16-uploads-by-source-and-language-trends.md) | `DIAG_DATABASE_URL`, migration `20261211194500_ops_uploads.sql` |
| Builds and stuck phones | each update in the field with its crash-free share (a rollback alert), reducer and protocol versions, browsers by web commit, time to a usable Map, stuck phones, and phones gone quiet by account (`diag.ops_quiet_accounts`): only a phone whose own work still arrived more than a day after its diagnostics stopped, from each device's last event that the Uploads count keeps (`diag.device_work`), so a phone put away, reinstalled or replaced is left out | `DIAG_DATABASE_URL` |
| Release health | merges on `main`, Worker deploys and EAS updates over 14 days against errors phones reported; the commit each host serves; hosted migrations against `main` (`diag.migrations_applied` and the files on GitHub) | `DIAG_DATABASE_URL`; the Cloudflare, Expo and GitHub tokens add to the timeline |
| The line of merges | at the top of the Releases page, read only when that page opens (`/ops/api/timeline`): every pull request merged into `main` in the last 30 days, the commit of each production EAS update and store build, when production phones first ran each bundle and the failures each hour (`diag.ops_release_line`, migration `20261126233000_ops_release_line.sql`), the commit the web app serves, and each Linear issue's title and report time (the app Worker's `issue-info`). No line of its own. See "The line of merges" below | `ADMIN_GITHUB_TOKEN`; `ADMIN_EXPO_TOKEN`, `DIAG_DATABASE_URL` and the app Worker's `LINEAR_API_KEY` add to it |
| Job container | each server job's object, asked through the app Worker's read-only `JobStatus` entrypoint (`APP_JOBS` binding): running or not, since when, its limit | the binding |
| Scheduled database jobs, Database detail, Push and Inbox, Integrations, Support queue, Security and limits | `diag.ops_cron`, `ops_database`, `ops_push`, `ops_integrations`, `ops_support`, `ops_limits`, and job runs (`push_delivery`, `webhook_dispatch`, `account_delete`, `worker_requests` for the rate limits' refusals). The longest query and oldest transaction name their role, client and wait (never the query's text) and leave out background work that always runs: every backend that is not a client's (autovacuum, WAL senders, pg_cron's and pg_net's workers) and Realtime's sessions, listed apart (migration `20261026160000_ops_database_who.sql`). To see its text, "Which query is it" below | `DIAG_DATABASE_URL`, the migration |
| App Worker | requests by route, server errors, rate-limit refusals and time taken, from the request tally | `DIAG_DATABASE_URL` |
| User reports | `diag.ops_user_reports` (migration `20261124061500_user_reports.sql`): each report a person sent from help mode in the last 90 days, a problem or an idea, with its words, screen, whether it has a screenshot, picture or voice note, what the watch for user issues decided about it and its Linear issue's state, words and priority; reports from `ops.watch_ignored` accounts only counted. No line of its own: each open problem is a user issue already. The menu line counts the open problems and says Fix soon while one is open | `DIAG_DATABASE_URL`, the migration |
| User issues | `diag.ops_user_issues`: each Linear issue the watch for user issues filed or commented on and each kind it found already fixed, the last 90 days, open ones first, with its state in Linear, the pull request that fixed it and when, and the last look; each issue's lines in words (`context`, `problem`, `solution`, migration `20261118070000_user_issue_words.sql`; `known`, migration `20261121231500_user_issue_known.sql`); the drawing of each issue whose card still has the words it was drawn from, for the cards of user issues, research items and tutorial videos (`diag.ops_issue_pictures`, migration `20261231054500_issue_pictures.sql`; before it, the cards have no drawing); each issue's instructions from an admin with Claude's answers (`diag.ops_user_issue_notes`, migration `20261118073000_user_issue_notes.sql`; before it, the cards have no box); and each dashboard line's decision (`lines`, migration `20261117213500_ops_lines_linear.sql`) (`docs/diagnostics.md`, migration `20261103204500_user_issues_fixed.sql`). Issues open in Linear are a watch; a look that failed is a problem. `diag.ops_number_faults()` (migration `20261231200000_dashboard_numbers.sql`) counts the same rows a second way: a closed issue the page would show open or the reverse, an open research item its list leaves out, a closed one it calls open. A count above 0 is the line `dashboard-numbers`, which the watch files as an issue for the fix team (`docs/decisions/2026-12-31-the-dashboard-checks-its-own-numbers.md`) | `DIAG_DATABASE_URL`, the migration |
| Tutorial videos | `diag.ops_tutorials`: each app language's YouTube channel and when it was connected, each video's newest version not on YouTube (ready, or chosen and waiting, with the last failure's code), and the count up in each language; never a token (migration `20261028090000_tutorial_videos.sql`). `diag.ops_tutorial_feedback`: Claude's suggestions with what each answers, what came in that it has not looked at or suggested nothing for, and its last look (migration `20261029120000_tutorial_feedback.sql`) | `DIAG_DATABASE_URL`, the migrations; Connect and Publish need `YOUTUBE_CLIENT_ID` and `YOUTUBE_CLIENT_SECRET` on the app's Worker; filing an accepted code change in Linear at once needs `LINEAR_API_KEY` there |
| Map of the videos and the issues (a tab of Issues and of Claude's work, `#stages`) | every stage a tutorial video or an issue goes through, with what waits there now, the last 72 hours as dots along the lines, and the way that one issue went; for the videos also Run now, how much a stage does, and its last 14 days; an admin changes it as a draft, by hand or with Claude (`docs/stage-map.md`). No lines | `DIAG_DATABASE_URL`, migration `20261223180000_stage_map.sql`; `ADMIN_GITHUB_TOKEN` for the pull requests; `OPS_RUN_GITHUB_TOKEN` for Claude in its chat |
| New people and who stays (part of People and organizations) | people by the week they started, apart for those from old LangQuest (v2), who uses the app each week and who still does weeks later, counted every hour into small tables (`diag.ops_growth`, job `ops_growth`); see New people and who stays below | `DIAG_DATABASE_URL`, the migration |
| People and organizations | `diag.ops_people` and `ops_orgs`, counted, never named; an organization opens its own page at `/ops-dashboard/org/<id>` (`diag.ops_org` and its installs' sync errors) | `DIAG_DATABASE_URL`, the migration |
| Storage and backups | Supabase's backups and point-in-time recovery, R2's size (`r2StorageAdaptiveGroups`), files lost on phones, the nightly R2 check | `DIAG_DATABASE_URL`; `ADMIN_SUPABASE_TOKEN` with read access to database backups; `ADMIN_CLOUDFLARE_TOKEN` |
| Expiry dates | each provider token's end date where its provider reports one (Cloudflare, GitHub), Apple's certificates and provisioning profiles, and the dates in `apps/admin/expiry.json` | the tokens; the file needs nothing |
| Capacity and cost | the database's size and growth (the fold canary records sizes nightly) against its disk (the size Supabase says, or `SUPABASE_DB_LIMIT_GB` when the token may not read it), R2's growth, and this month's Workers, Durable Object and R2 usage against the plan's allowance (`apps/admin/src/sources/storage.ts` `ALLOWANCE`) | `DIAG_DATABASE_URL`; `ADMIN_CLOUDFLARE_TOKEN` |
| Filming (Tutorial videos) | GitHub: the run of `.github/workflows/tutorials.yml` on `main` filming now (a run held behind it is counted, not shown), or the latest, and each job of it: Grace's pieces, then each app language waiting its turn (five film at once), filming with the step it is on, done or failed, when it started, how long it took, and its log. No alerts: a failed run is said under The web app and automatic jobs, unless only videos failed or were held | nothing; `ADMIN_GITHUB_TOKEN` avoids GitHub's anonymous limit |
| The web app and automatic jobs (was Code and deploys) | `main` on GitHub, the latest run of each workflow on `main`, and the commit `app.langquest.org/version.json` says it serves. The picture (`pageCode.ts`) names both commits by their pull request titles with one sentence on whether the web app is up to date, and lists each workflow by a plain name with what it does (`JOB_SAID`; a new workflow keeps its GitHub name until it gets one there), worst first; it says that phone updates and store builds are in Where each build and update is. A web app still behind `main` 45 minutes after a merge that changed a file it is built from (its watch paths, `docs/cloudflare.md`) is a problem: the deploy failed (as every Workers Build did from 2026-10-16 to 10-19). A failed run of this repository's own (a push, a schedule or a run by hand) that says what only a person can fix, in an annotation titled "Needs you: …" (Gemini's credit or key for the tutorial videos, `e2e/tutorials/needs-you.mjs`; the Claude token of `tutorial-review.yml` and `user-issues.yml`), is a problem with an Open link to the page that fixes it; the next run that works takes it away. A pull request's runs are never read for it. Each of the repository's active workflows is read on its own (`ownWorkflows`), so one that runs every few minutes cannot push the others out; a failed scheduled run of a nightly test workflow raises nothing here when every job that failed in it is one Nightly tests says (`saidByNightly`), and a failed filming of the tutorial videos raises nothing here when every language got to its end and only videos failed or were held (`saidByFilms`): each has its own card in Tutorial videos. The fix team's phone checks, runs of `phone-tests.yml` on `main` that try an unmerged change, are passed over (`PHONE_CHECK`): the line and the list are about the newest run of main's own code | nothing; `ADMIN_GITHUB_TOKEN` avoids GitHub's anonymous limit (about ten calls a refresh) |
| Nightly tests (its own section) | GitHub: for `guardrails.yml` and `phone-tests.yml` (`apps/admin/src/sources/nightly.ts` `NIGHTLIES`), the latest completed scheduled run on `main`, and the line each reporting job left on it, an annotation titled "Nightly: <suite>" (`scripts/nightly-report.mjs` `nightNotice`, decisions.md 209): the web UI suite, the fleet simulation, the mutation tests and each phone, with how many passed or why it broke, what a suite says beyond that on a `Detail:` line (the mutation tests: each package's score, its change since the last night and its floor, and the files that fell), and the Linear issue of each failure. The detail of a failure is in Linear. A failed test is a watch; a suite that broke, a reporting job that failed and left no line, or a nightly last run more than 36 hours ago is a problem | nothing; `ADMIN_GITHUB_TOKEN` avoids GitHub's anonymous limit |
| Agent sessions (its own section) | `diag.ops_agent_runs()` as diag_reader (migration `20261231041700_agent_runs.sql`): the newest 40 records of the weekly groups of agents that use the app (`app-agents.yml`), each with its situation, what it found with the issue, and each session: who the agent played, its goal, Done, Stopped or Failed, and behind a tap what it did, what it used and a picture (`pageAgentSessions.ts`, [app-agents.md](./app-agents.md) "Each session on the dashboard"). Claude wrote the words; they show as text only. No line of its own: a finding is an issue | `DIAG_DATABASE_URL` |
| Verse timings (its own section) | `diag.ops_timings()` as diag_reader (migration `20261217060000_ops_timings.sql`): the jobs of the batch run of verse timings (`timings.yml`, docs/decisions/2026-12-16-verse-timings-for-every-bible-brain-recording.md) that wait, run, finished and failed; chapters that passed and failed the check; about how many chapters are left (each open job's own count once its aligner starts, else what its books hold); chapters an hour over the last 6 hours and the end date at that pace; chapters each day; the verdicts on the samples of `/timings-review`; and the jobs that failed with why. Jobs that wait with no chapter timed for 3 hours is a problem; 10 or more jobs failed in 24 hours is a watch. Fewer is no line: those recordings go without timings, and the page lists them | nothing |
| Help recordings (its own section) | `diag.ops_help_recordings()` as diag_reader (migration `20261231183000_help_recording_runs.sql`): the newest 26 runs of the weekly job that records the new words of the app's ? help (`help-recordings.yml`, [localization.md](./localization.md) "Help audio"). The last run in one sentence (running now, done, done in part, stopped or failed), how many help lines have a recording, the cost at Gemini's list price and the next run; for each language how many lines had no recording, how many it recorded or had no good sound, and some of the new words with a link that plays them; then the earlier runs (`pageHelpRecordings.ts`). No run for 8 days is a line to watch; a run that failed is a line of the automatic jobs | `DIAG_DATABASE_URL` |
| Cloudflare | each Worker's requests, errors and CPU over the last day (GraphQL Analytics), its latest deploy and its latest Workers Build | `ADMIN_CLOUDFLARE_TOKEN` |
| Supabase | for LangQuest Next (`SUPABASE_PROJECTS`; v2 is left off): project status, each service's health, Edge Functions, and counts from the day's logs (API 5xx, Edge Function 5xx, Postgres errors, Auth 5xx), with the errors grouped: a Postgres error by its SQLSTATE (named), role, client and the RPC a PostgREST call named; a server error by method, the path's first parts (ids hidden) and status. Never a log message, which can quote what someone typed | `ADMIN_SUPABASE_TOKEN` |
| Where each build and update is (Releases) | A diagram: each new store build in the stage it is in now (building on EAS; TestFlight or Play's internal testing; App Review or Play review; approved; what people download), and inside each build the over-the-air updates it takes (published on the production branch for its runtime after it was made), each linked to its pull request with how many of the platform's phones run it (`apps/admin/src/sources/pipeline.ts`, decisions.md 157). Carried builds (Play's alpha track, decisions.md 246) are not store builds and do not show. A pull request shows in each build that has it: from main in the new build, and in the public build as a copy through its release branch, named with its copy pull request, first as "Not on phones yet" (an open pull request onto `release/<platform>`, read from GitHub) and then as the update it sent (decisions.md 155). A copy says when it waits for Claude, who examines every copy before it merges, when its tests failed and Claude is fixing them, and when Claude has not finished it (the hourly run starts Claude again, up to 3 times); a copy whose tests still fail, or that is still not finished, after Claude's 3 tries, or that has been open for 3 hours, is a problem under Needs attention, linked to the copy. EAS says what was built and sent where; App Store Connect says where an iPhone build stands; Play's tracks, read in an edit that is deleted unsent, and Play's public page say where an Android build stands. A build waiting 3 hours with nothing in review is a watch, except while its platform's job of the hourly store step (`review_ios` or `review_android`) last ran under an hour and a half ago and waited for the review ahead or sent a build: EAS keeps what each run did as its job's output, and the next run sends it. A store that cannot be read leaves its lane to what EAS knows, and says so | `ADMIN_EXPO_TOKEN`; `ADMIN_APP_STORE_KEY`, `ADMIN_GOOGLE_PLAY_KEY` and `DIAG_DATABASE_URL` each fill in more |
| Phone app builds and updates (Expo) | EAS builds, store submissions and the newest update on each branch. The picture (`pageExpo.ts`) lists the builds newest first by phone, what the profile is for and version, each with the store send of the same phone and version, then the newest update of each branch by the phones that take it; it says that which build each phone runs is in Where each build and update is | `ADMIN_EXPO_TOKEN` |
| Update adoption | for each channel, platform and runtime the phones run: the newest update EAS published there and how many installs active in the last 7 days run it, an older update, or their build's embedded one. EAS gives each update's id per platform, the id a phone reports in its diagnostics (`Updates.updateId`), so they match exactly; a channel serving two branches (a rollout) takes the newer. Browsers are left out, and a phone with diagnostics off is not counted (`apps/admin/src/sources/adoption.ts`) | `ADMIN_EXPO_TOKEN`; `DIAG_DATABASE_URL` |
| Google Play | Android vitals for the last 7 days Play has (user-perceived crash and ANR rates, 7-day user-weighted as Play Console shows them, against Play's bad-behaviour lines, 1.09% and 0.47%), the top crash and ANR clusters, and the last week's reviews | `ADMIN_GOOGLE_PLAY_KEY` |
| App Store | each recent App Store version and where it stands in review, the latest builds and whether Apple processed them, TestFlight testers' crash reports (device and system only), recent customer reviews | `ADMIN_APP_STORE_KEY` |

A section without its token says "Not connected" and what to add; one whose
service fails says "Could not read" and why. Neither holds up the others.
Provider answers are kept a minute per Worker isolate, or 15 minutes for the
parts whose source changes by the hour or the day (`SLOW_IDS` in `pageOps.ts`:
Expo, the stores, expiry, storage, capacity, adoption, nightly tests, agent
sessions, the Claude plan); Refresh skips that. The Worker runs in us-east-2, beside the
database
(`docs/decisions/2026-12-11-the-ops-dashboard-runs-beside-the-database.md`).

The page reads everything again on Refresh, and every five minutes while its
tab is in front, except those slow parts until their answer is 15 minutes
old. The small reads (the Overview's pictures, the questions, the resolves,
the menu's lines, the claims and replies) come in one call,
`/ops/api/start`; each also has its own address. While Claude owes an answer
on a user issue, the page reads `/ops/api/userissues` each minute, that part
alone. A refresh keeps the page still: each number, chart, status and
line stays on the page until its new answer comes, and then changes in place
(`redraw` in `page.ts`, `refreshCharts` in `pageStart.ts`). Nothing empties
or says "Loading…", so the page does not move under the reader. A box whose
HTML is the same is left alone; a box with new HTML keeps what the person
opened, typed, ticked, focused or scrolled sideways in it, and the pictures
already fetched. A chart that cannot be read again keeps the old one. Only the
first load shows that it loads. `test/refresh.test.ts` holds this.

A long list that a person opens scrolls in its own box, so the page keeps its
length (`pageMore.ts`,
`docs/decisions/2027-01-01-an-opened-list-scrolls-in-its-own-box.md`). A new
list uses `moreBox`, `moreRest` and `moreButton` when its first rows show, and
`openList` when it is all under one tap.

The page moves only when the person scrolls (`pageHold.ts`). The card or row
at the person's reading line is the anchor: after any change to the page (a
new answer, a card that comes, goes or grows, a picture that loads) the page
scrolls by as much as the anchor moved, before the browser paints. A click or
a key lets the page move as the person's action makes it for one second. A
list of cards keeps the order it had on the page: a new card comes first, and
a card the part sorts again keeps its place, until the person opens another
page. A card that leaves the open tab while it is on the screen stays, marked
"Moved to <tab>", until the person chooses a tab. Details and each other part
under a tap stay open in their own card, and a box scrolled sideways stays
where it was, in the list and in a card's window over a timeline.
`test/hold.test.ts` holds this.

The first load shows the page at once: the menu, the title and each box,
with a grey shape that shimmers where its answer will go (`skel` in
`pageLoading.ts`: lines, cards, tiles, a chart), and a turning mark beside
the page's sentence and each "Loading…" status. The page does not wait for
the sign-in check (`/ops/api/me`) before it reads: every call checks the
sign-in itself, and a refused one hides the page and asks for it. A part
whose answer fails shows why with a Try again button, which reads that part
again (with the parts read together: `diag`, `ops`); so do a page's numbers
and its charts. While a page still loads, the Overview's sentence does not
say "Nothing needs you". On the server, one answer's statements run on a few
connections side by side (`DIAG_CONNECTIONS` in `db.ts`): each statement is
four trips to the database, and the 32 of the ops answer, which holds User
issues, queued on one connection for seconds
(`docs/decisions/2026-11-21-ops-dashboard-shows-loading-and-retry.md`).
`test/loading.test.ts` holds this.

### Time to a usable Map

A language's first full download (`open` and `fill` records, decision 147)
is the slowest moment a new person has; Builds and stuck phones shows its
p50 and p95 per day, by language size. Three rules
(migration `20261118234300_first_download_wait.sql`):

- An `open` record is a first download only when the phone had no rows of
  that language (`cold` yes) and the stream is a language
  (`diag.first_download`). A phone writes an `open` record for every open of
  a language or of the organization.
- An `open` record's `ms` runs from the open to the first full sync, so it
  holds the time the phone waited with no connection and the download
  together. The wait is the `offlineMs` of that phone's `sync` records of the
  stream during the open (`diag.open_wait_ms`); the download time is `ms`
  less the wait. The page shows the two apart (columns Waited and Longest
  wait, numbers `first_download_waits` and `first_download_wait_max_ms`),
  and the line "first downloads of a language took over 15 minutes" reads
  the download time only, with counts ("2 of 8"). No record is changed or
  left out.
- "First downloads of a language" counts each first download once, by its
  `open` record. A big language also writes a `fill` record, which gives the
  time to its Map but is not a second download.

## What it never shows

The same rule as diagnostics (decisions.md 39): ids, counts, timings and
codes. No email, username or name from any service: deploy and build
authors, workflow actors, reviewers' names and log lines are left out, and
logs are only counted, because a log line can quote what someone typed.
Store reviews are shown, since they are public already, without the name. Feedback shows a
person's name and email only when they chose to share them. Install and
project ids are shortened on screen.

One exception, which Caleb asked for (2026-11-21,
`docs/decisions/2026-11-21-every-dashboard-tap-shows-its-state.md`): the
record on each card that talks with Claude, and its talk, name the Global
Viewer who tapped, by the display name of their LangQuest account, so each
admin sees what another admin did already. Only Global Viewers see it; it
is never written to GitHub or Linear.

The same holds for a claim on an issue
(`docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md`): the
issue's card says "Claimed by" and the display name of the Global Viewer who
claimed it. The page gets the name and whether the claim is the viewer's own,
never a profile id.

## The line of merges

Under its summary (where each build is, the web app, who has the newest
update, what the stores say), the Releases page shows every change merged
into `main` in the last 30 days, on a line to scale
(docs/decisions/2026-11-26-release-timeline-on-the-releases-page.md).

- **A card for each merge**: its areas by the paths of its files (App,
  UI/UX, Dashboard, Backend, Videos, Agents and jobs, Tests, Docs, each with
  parts; `areaOf` in `apps/admin/src/sources/timeline.ts`), its pull request,
  its title, the first Linear issue it names or what people see, who merged
  it, and where it is. Cards that have no room go into a "+N" that zooms in.
  The deepest zoom gives any three changes in a row room for two cards, so
  every card shows.
- **A dot on the center line**: green when a production phone ran a bundle
  that holds it, blue while it is on its way, a ring when it did not change
  the phone app, a diamond when a store build was made from it.
- **Its own line under the center line**: reported (the earliest issue it
  names, when Linear says, before the merge), work started (its first commit,
  or its pull request when that is earlier), merged, the first iPhone and the
  first Android phone. A bundle holds every merge up to its commit (an
  update's, as Expo says, else 15 minutes before its id's time; a store
  build's version time), and only runs at or after the merge count.
- **Failures each hour** behind it, from `diag.hourly` (and `diag.daily`
  before its 14 days): failures shown to people, errors, failed downloads,
  sign-in trouble, server errors, failed jobs and database timers. "Choose
  failures" picks the kinds. A pointer over a bar shows, in the charts' box,
  its time and each chosen kind it holds, most first (at most 8); a tap on a
  bar opens the detail panel with each kind and the records behind each, as
  a chart's bucket does (`pageReleaseLineErr.ts`, `/ops/api/<part>/detail`).
- **Filters**: areas and their parts, words, who merged it, where it is, how
  it reached phones, its issue, and whether it changes the database.
- **A tap** on a card, a dot or a line lights that change and dims the rest,
  and opens its detail under the line: its line in steps, why it was made,
  what people see, failures in the 24 hours before and after the first phone
  ran it, where it is now (each platform, the web app, the database, store
  review from the Pipeline part), who merged it, and Ask Claude (card
  `page:releases/pr-<number>`). A change shows nothing on hover.

The Worker reads GitHub's search in 5-day windows side by side, keeps what it
read for six hours and then reads only the last day again. Without
`ADMIN_GITHUB_TOKEN` the line says to add it; without Expo or the database
it shows the rest and says what it could not read.

## A tap and its record

Each tap says it works ("Sending…"), then what happened, next to the button
and at the top of the page, which stays in view (`perform` in
`apps/admin/src/pageOpsActions.ts`, `apps/admin/src/pageSends.ts`). A message to
Claude shows on its card at once: sending, sent with the time of the run that
reads it, or not sent with the reason and the words back in the box. A card
that a tap takes off its tab leaves a short card in its place until another
tab is picked. After a tap, the parts it changed are read again with
`?fresh=1` (`reread` in `page.ts`), not from the minute's copy. Each card's
record comes from `diag.ops_card_record('video' | 'issue')`: the taps
(`ops.actions`), Claude's suggestions and changes to a video, and Claude's
answers on a Linear issue, 30 days, newest first.

## Ask Claude on every card and page

Each line's card with no Linear issue has a box, "Ask Claude"
(`apps/admin/src/pageAsk.ts`,
`docs/decisions/2026-11-23-ask-claude-from-every-dashboard-card.md`). A page
and the Overview are asked from one button in the top line, Ask Claude, which
opens a small panel for the page in view (`ASK_HTML`, `askTopCard`,
`drawAskTop`; the Map and Systems ask as the Overview does); the button shows
how many of the page's questions wait for an answer. What Claude reads is
said once, under the pointer on the Ask Claude button. A card
with one Linear issue keeps its box to tell Claude what to do. The question
goes as `card-question` with the card's key (`line:<key>[:<subject>]` or
`page:<section>`), its title and its words as the page shows them, without
the talk and the record. Names, addresses and words we do not know go as
`[hidden]` (`docs/production-reads.md`, "What people write"). `card-questions.yml` starts
at once for it (`docs/dashboard-truth.md`, "What starts an agent"):
Claude reads the code, production and the logs as agent_reader, and public
web pages when the answer needs them (the card-questions skill). The page
reads each card's questions from `/ops/api/questions`
(`diag.ops_card_questions()`) when it loads, after a question, and each
minute while Claude owes an answer. The talk names who asked and when:
waiting, working, answered, or stopped (two runs took it and neither
answered; ask again).

The question can also ask for a change in Linear ("the iPhone one is fixed
now", "drop this one"). Claude names each change in `answers.json`
(`linear`: an issue, and its status, priority, title or a comment); the step
that sends the answers back, the only one with `LINEAR_API_KEY`, makes it
when the card or the question names that issue, and puts what Linear did
first in the answer (`scripts/card-questions.mjs` `linearFor`,
`docs/decisions/2026-11-24-dashboard-claude-changes-linear-from-any-card.md`).
Deploying, Verifying and Outage stay with `linear-sync.mjs`.

## Resolved: a line hidden until its problem comes back

Each Overview row and each line's card has a Mark resolved button
(`apps/admin/src/pageResolve.ts`,
`docs/decisions/2026-11-24-a-resolved-line-comes-back-with-its-problem.md`).
A row's button resolves every line in the row; a card's button resolves its
line. The tap sends `line-resolve` with each line's id (`<key>[:<subject>]`),
its part, its level, its measure (usage-billed: the cost so far), its title
and its words; `ops.line_resolves` keeps them with who and when (migrations
`20261124013000_ops_line_resolves.sql`,
`20261124034500_ops_line_resolve_checks.sql`). The page reads the open
resolves from `/ops/api/resolves` (`diag.ops_line_resolves()`), keeps each
part's answer as it came, and draws it without the resolved lines, so the
Overview, the menu's counts and each page agree.

Claude decides whether a resolved problem came back, from what the line
counts. The workflow `card-questions.yml` (started when a check is due) asks the app
Worker's door for the resolves due a check (`GET /api/card-questions?resolves=1`,
`ops_line_resolves_due()`: open, not found back, last tried more than 3 hours
ago, at most 20), each with the line's words now (`OpsLines.shown()`).
Claude reads the line's source and compares its words at the resolve with
its words now (`.agents/skills/card-questions/SKILL.md`, "Resolved lines"),
and writes `same` or `back` with a reason. The workflow sends the verdicts
back (`ops_line_resolves_checked()`); a run that could not decide sends
`none`, and the resolve waits for the next check. A resolved line shows
again, with the tag "Came back", when:

- Claude found that the problem came back: the line shows Claude's reason;
- its level is higher than when it was resolved (at once, without Claude);
- Claude has not checked it for 27 hours (the workflow is down).

When the line goes from the page, the watch for user issues ends its resolve
within 15 minutes (`OpsLines.present()`, `ops_line_resolves_seen`): only for
a part that answered. The next time the problem comes, the line shows at
once. The Overview's Resolved list starts with the lines resolved by hand:
who resolved each, when, Claude's last reason, and Show again (`line-show`).
The watch for user issues and `/ops/api/attention` still see every line: a
resolve changes only what the page shows. `ops.actions` logs `line_resolved`
and `line_shown` with the first line's id and how many.

## Claude's replies and claims

A bell at the top right counts Claude's replies the admin has not seen, and
opens the list of the latest ones: on each card the admin talked on with
Claude (an instruction on a user issue, a question from a card or a page, an
instruction on a tutorial video), and on each issue the admin claimed. A row
opens its card. Opening the list marks the replies seen, on every device
(`replies_seen` in `ops.actions`). A developer taps Claim on an issue's card
so that no other developer works on it; only that developer can release it.
Both come from `/ops/api/mine` (`diag.ops_mine`), for the person the Worker
checked (`apps/admin/src/pageMine.ts`,
`docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md`).

## Setting it up

Done once, in this order, by someone who can sign in to each service
named. Every command runs from the repository root, with `.env.keys`
present and the Supabase CLI linked to production
(`npx supabase link --project-ref xymxnebdwtbkfxlbylch`). Nothing to do
for the address: langquest.org's wildcard record answers for `admin`
until the first deploy adds the Worker's own record, which takes
precedence. Keep the wildcard; other addresses may rely on it.

### 1. Make the Worker and its database connection

From the admin page's branch (before it merges), run
`npm run secrets -- production`. It compares, lists what it will set
(names only) and asks `Apply to production? [y/N]`; answer `y`. Among the
rest it:

- creates the Worker `langquest-next-admin` with the `ADMIN_*` tokens
  `.env.production` holds (step 5). The Worker has no code yet, so nothing
  answers.
- makes the Hyperdrive config `langquest-next-diag` from
  `DIAG_DATABASE_URL`, diag_reader's read-only login, with caching off and
  at most 10 connections to the database (`HYPERDRIVES` in
  `scripts/secrets.mjs`; the pooler takes 20 for each login), and
  writes its id into `apps/admin/wrangler.jsonc` in place of
  `made-by-npm-run-secrets`. Commit that file on the branch. The id is not
  a secret; the login stays in the Hyperdrive config, which cannot be read
  back.

The Worker reads the database only through that config (the `DIAG`
binding): the Workers runtime cannot finish TLS with Supabase's pooler
itself, so a Worker given the login directly waits until the request
times out (decision 160, amended). Running `npm run secrets -- production`
again after `DIAG_DATABASE_URL` changes updates the same config; there is
nothing to redeploy.

### 2. Connect it to Workers Builds

In the Cloudflare console (the LangQuest account): Workers & Pages >
`langquest-next-admin` > Settings > Build > Connect, then:

- Git repository: `genesis-ai-dev/langquest-next`
- Production branch: `main`; builds for other branches: off
- Root directory: empty (the repository root)
- Build command: empty
- Deploy command: `npm run admin:deploy`
- Build variables and secrets: none
- Build watch paths, include: `apps/admin/*`, `server/diagSignals.ts`,
  `scripts/card-words.mjs`,
  `packages/core/*` (the page checks phones and snapshots against core's
  `REDUCER_VERSION`), `package.json`, `package-lock.json`,
  `scripts/cloudflare-deploy.mjs`

A build of `main` fails until the admin page's pull request merges
(`main` has no `admin:deploy` yet); that is expected.

### 3. Merge the pull request

Workers Builds then deploys both Workers. The app's Worker binds
`langquest-next-admin` (`services` in `apps/web/wrangler.jsonc`), and a
deploy fails while the Worker it binds does not exist, so step 1 must come
first. Until the dashboard's own code is deployed (`npm run admin:deploy`,
or its Workers Build), that Worker is only the placeholder step 1 makes,
and `/ops-dashboard` answers 503 saying it is not deployed. The admin Worker binds back to the app Worker's `JobStatus`
entrypoint (`APP_JOBS`); until the app Worker with that entrypoint is
deployed, the Job container section says it could not ask. Check: `curl -s -o /dev/null -w '%{http_code}\n'
https://app.langquest.org/ops-dashboard` says `200`.

### 4. Let yourself in

You need a Global Viewer account with its authenticator set up
(`docs/global-viewers.md`). Open `https://app.langquest.org/ops-dashboard`
and sign in with it, then enter your code. The database sections fill in;
the others say "Not connected" until step 5.

### 5. Tokens, each optional

Each one fills in one section. Make each read-only, as narrow as the
service allows and with an expiry where it offers one. Store each with
`npm run env:update -- production <NAME>`, which asks for the value
without showing it, and once you have the ones you want, run
`npm run secrets -- production` and Refresh the page.

- **`ADMIN_CLOUDFLARE_TOKEN`** (Cloudflare section). My Profile > API
  Tokens > Create Token > Create Custom Token. It must be a token on your
  user profile, not an account token: the Builds API refuses those.
  Permissions, all Account-level: Account Analytics Read, Workers Scripts
  Read, Workers CI Read. Account Resources: include only the LangQuest
  account. Set an end date.
- **`ADMIN_CLOUDFLARE_LOGS_TOKEN`** (Workers Logs for Claude, through the
  log gate: `docs/production-reads.md`, Logs). My Profile > API Tokens >
  Create Token. Policies: Start from scratch > Start with an Account
  policy, the LangQuest account. Permission: search `Workers`, then
  Developer Platform > Workers, role Metadata Read-Only for all Workers
  (Cloudflare's Workers roles replaced the old Workers Observability
  permissions). Nothing else. Set an end date.
- **`ADMIN_SUPABASE_TOKEN`** (Supabase section, and backups in Storage).
  supabase.com > Account > Access Tokens > Generate new token, as a scoped
  token: the LangQuest Next project only; Read for
  Project Settings, Edge Functions, Logs, Database backups and the disk
  (`infra_disk_config_read`, for Capacity); an expiry.
  Supabase gives no API for a token's end date, so put it in
  `apps/admin/expiry.json` for the Expiry section.
- **`ADMIN_GITHUB_TOKEN`** (The web app and automatic jobs; works without one, but a
  Worker shares GitHub's anonymous limit). github.com > Settings >
  Developer settings > Fine-grained tokens > Generate. Resource owner
  `genesis-ai-dev` (the organization may have to approve it); only the
  `langquest-next` repository; Repository permissions: Actions Read and
  Contents Read; an expiry.
- **`OPS_RUN_GITHUB_TOKEN`** (not read-only, and on the app's Worker, not
  this one: what waits for Claude starts its run at once,
  `apps/web/worker/agentStarts.ts`, and the pull requests are read into the
  database, `docs/dashboard-truth.md`; without it a message from a card waits
  for the schedule, the chat on the map does not answer, and no pull request
  is kept). github.com > Settings > Developer
  settings > Fine-grained tokens > Generate. Resource owner
  `genesis-ai-dev`; only the `langquest-next` repository; Repository
  permissions: Actions Read and write, nothing else; an expiry. Then
  `npm run env:update -- production OPS_RUN_GITHUB_TOKEN` and
  `npm run secrets -- production`.
- **`ADMIN_EXPO_TOKEN`** (App builds and updates). On expo.dev, open the
  account that owns LangQuest Next > Settings > Robot users > Create
  robot, role Viewer (if builds then show "Could not read", give it
  Developer), then create an access token for it.
- **`ADMIN_GOOGLE_PLAY_KEY`** (Google Play).
  1. Google Cloud console, the project linked to Play Console (Play
     Console > Setup > API access names it): APIs & Services > Library,
     enable "Google Play Developer Reporting API" and "Google Play Android
     Developer API".
  2. IAM & Admin > Service accounts > Create service account, for example
     `langquest-admin-page`, with no roles. Open it > Keys > Add key >
     Create new key > JSON; a key file downloads.
  3. Play Console > Users and permissions > Invite new users: the service
     account's email; App permissions: add LangQuest Next with "View app
     information (read-only)". Add "Reply to reviews" only if you want
     reviews on the page (Google's guide asks for it before the API lists
     them; it also lets the key reply). Invite. Google can take up to a
     day to let a new service account in.
  4. The key file is JSON on several lines, so store it as one:
     `jq -c . ~/Downloads/<key file>.json | npm run --silent env:update -- production ADMIN_GOOGLE_PLAY_KEY`,
     then delete the key file.
- **`ADMIN_APP_STORE_KEY`** (App Store).
  1. App Store Connect > Users and Access > Integrations > App Store
     Connect API > Team Keys > Generate API Key (an Admin or the Account
     Holder can). Name it, Access: Developer, the least role that reads
     builds, versions and reviews; no role is read-only.
  2. Download the `.p8` (Apple offers it once) and note its Key ID and the
     Issuer ID shown above the list.
  3. Store the three together:
     `jq -cn --arg i <issuer id> --arg k <key id> --rawfile p ~/Downloads/AuthKey_<key id>.p8 '{issuerId: $i, keyId: $k, privateKey: $p}' | npm run --silent env:update -- production ADMIN_APP_STORE_KEY`,
     then delete the `.p8`.

  A team key needs the Account Holder. Until there is one, the App Store
  key the review step uses (`APP_STORE_REVIEW_KEY`, Caleb's individual key
  since 2026-11-02, `{"keyId", "privateKey"}` with no issuer) works here
  too, signed as the user it belongs to. It carries that user's role, more
  than the page needs, though the page only reads. Copy it without showing
  it: `npx dotenvx get APP_STORE_REVIEW_KEY -f .env.production -fk .env.keys | npm run --silent env:update -- production ADMIN_APP_STORE_KEY`,
  then `npm run secrets -- production`. Certificates and profiles, which
  only the developer team can read, then show as a note under expiries.
  Without any key the iPhone lane shows what EAS sent to TestFlight, and
  the stages after it say they cannot be seen.

A section whose token is refused says "Could not read" with the service's
answer, usually a missing permission.

For sign-in from a single-sign-on account and a second factor on top of the
password, Cloudflare Access can sit in front of `/ops-dashboard*` and
`/ops/api/*`; the page works unchanged behind it.

## The public roadmap

The **Roadmap** page (menu The product) makes and changes the items of the
public page `/roadmap`, answers new suggestions (New item, Add to item,
Hide) and shows what people sent with their emails. `docs/roadmap.md` has
the page, the limits on sends and the data.

## Tutorial videos on YouTube

The how-to videos (`docs/tutorial-videos.md`) go on YouTube, one channel
for each app language (decisions.md 180). The channels were made by hand;
their ids are in `server/youtube.ts`.

- **Connect**, once per channel. Google's page opens: sign in with the
  account that owns the channels and choose that language's channel. Back
  on the dashboard the channel shows as connected, and its home page gets a
  two rows of the other LangQuest channels and one for each of its playlists
  (decision 191; the publish job keeps them up to date). Google sends the person back to
  `/ops/api/youtube/callback`, which must be the OAuth client's redirect
  address. Connect again when a channel's videos fail with a sign-in code
  such as `youtube_invalid_grant`; the dashboard says so under Needs
  attention.
- **Filming** shows where the filming on GitHub is: each language waiting
  its turn, filming (and on which step), done or failed, with a Log link to
  its job. It starts at 20:10 UTC and whenever a change to the videos is
  merged into main.
- **Watch** a video: it opens the file the filming made. New films come in
  as soon as each language's filming puts them in the release, and at five
  past midnight in California (`tutorial_intake` in Server jobs;
  `docs/tutorial-videos.md`, Each night); Run now starts the intake at once.
  A wide film is chosen as it comes in, and the publish job starts as the
  intake ends, so nobody needs to press Publish (decision 192).
- **Publish** puts up the ones ticked: a tall film from before decision 191
  that the intake did not choose, or one to put up again. The publish job
  starts at once, after each intake, and at five past midnight in California
  while chosen videos wait: the job goes on until YouTube refuses for the day
  (100 uploads for all channels together, until Google gives more), and fewer from one new channel (Arabic's stopped at 10), so a
  channel at its own limit waits while the others go on. YouTube counts that
  limit over the last 24 hours, so as soon as an upload of the morning before
  leaves those 24 hours, the run goes back to that channel and tries its
  videos first, even when the order put them all before the run's place in
  the list (Tagalog's, on 2026-12-21). When only full channels are left and their room
  comes within 15 minutes, the run waits for it and puts the channel's videos
  up; otherwise they wait for the next run (LAN-300). English goes first, then French, then the other
  languages in turn (decision 180). A new version of a video already up takes
  its place in the playlist, and the old one is unlisted with a link to the
  new. The job's runs are in Server jobs (`tutorial_publish`). A run that
  stopped only at YouTube's day, for the project or a channel, is `ok`, with
  `out_of_quota` and `channels_full` counted: the rest go up the next day by
  design. It is `partial` only when an upload or a step failed, and a video
  that waits too long shows as stuck under Tutorial videos
  ([when that is](tutorial-videos.md#the-upload-order)).
- **How each channel looks** is the publish job's too: before any video,
  each channel whose description, language or banner differs from what
  `server/youtube.ts` says (`WORDS`, and the banners in
  `apps/mobile/public/youtube`, made by `npx tsx e2e/tutorials/banners.ts`)
  gets them, about 150 of the day's 10,000 units each. The channels table
  shows "on" once it has them. Each run also brings the home page's rows up
  to date (the other channels, then each playlist: `setHome`, decision 191):
  2 units a channel when nothing changed, 50 for each row put or taken
  away. A row someone adds by hand in Studio gives way to these.
  A look YouTube refuses (`brandingValidationError`, Hausa's on 2026-10-29)
  is tried without its language, then without the channel's own settings
  (its keywords, its country); one still refused shows the field YouTube
  named (`youtube_brandingValidationError:brandingSettings.channel.…`).
- **Held comments**: each channel holds comments that may be
  inappropriate for a person to approve or remove (YouTube Studio →
  Settings → Community → Defaults: "Hold potentially inappropriate comments
  for review", with Increase strictness). The publish job counts them each day; the channels
  table shows each channel's count, linked to its comments in Studio, and
  Needs attention says when any wait. Approving and removing stay in Studio.
- **Feedback and suggestions**: each night Claude looks at the new
  comments, the changes merged into main and the notes left here, and
  suggests changes to a video's script, screens or voice, to the app's
  code, or a new video (`docs/tutorial-videos.md`, Feedback). Accept,
  Edit or Reject each; Reject asks why, which Claude reads before
  suggesting the same again. An accepted code change goes to Linear. Add a
  note asks Claude for something at its next look. The replies it suggests
  are for posting in Studio by hand.
- **The picture** (the round one beside the name) is the one thing YouTube
  lets nobody but a person set: in YouTube Studio, on each channel,
  Customization → Branding → Picture → Upload, `apps/mobile/assets/icon.png`.
- **A higher upload limit** is each channel's own: YouTube Studio →
  Settings → Channel → Feature eligibility, a phone under Intermediate
  features, then Access features under Advanced (the owner's video or ID
  check counts for every channel). One phone number verifies at most 2
  channels a year (YouTube Help 171664), so English and French come
  first. It speeds up one language, not the whole set: the project's 100
  uploads a day are the limit once every language has videos waiting.

The OAuth client is a Web application client in the Google Cloud project
that has the YouTube Data API v3 on, with the redirect address above. Store
its id and secret with `npm run env:update -- production YOUTUBE_CLIENT_ID`
and `YOUTUBE_CLIENT_SECRET`, then `npm run secrets -- production`.

## Which query is it

The page names a long query's role and client but never shows its text,
which can hold what someone sent. To see it, open the Supabase SQL Editor
for the project (it runs as the owner) and run:

```sql
select pid, now() - query_start as running_for, usename as role, application_name as client,
       backend_type, wait_event_type, wait_event, left(query, 300) as query
from pg_stat_activity
where datname = current_database() and state = 'active' and pid <> pg_backend_pid()
order by query_start
limit 10;
```

`select pg_cancel_backend(<pid>);` stops a query that is stuck;
`pg_terminate_backend` drops its connection, as a last resort. The slowest
queries over time are in `extensions.pg_stat_statements` (order by
`max_exec_time`) and in the project's Query Performance report.

## Locally

`apps/admin/.dev.vars` (ignored by git) overrides the vars: `SUPABASE_URL`
and `SUPABASE_ANON_KEY` of a local stack, `DIAG_DATABASE_URL` for its
database (the copy below makes it the `DIAG` binding's
`localConnectionString`, so the page reads locally the way it does in
production, through the binding). Sign in with a local account made a Global Viewer with
`npm run global-viewer -- grant <email> --note local` (no `--hosted`), its
authenticator set up in the app. On a local
stack diag_reader has no login; give it one there only
(`alter role diag_reader with login password '…'`) so the page reads with
the same grants as in production. Provider tokens go in the same file
under their production names (`ADMIN_CLOUDFLARE_TOKEN=...`, the two JSON
keys each on one line). Wrangler loads from `.dev.vars` only the secrets a
config requires, and these are optional, so `scripts/admin-dev-config.ts`
writes `apps/admin/.wrangler.dev.jsonc` (ignored by git), a copy that also
requires each `ADMIN_*` the file holds and points `DIAG` at your
database; `npm run admin:dev` runs it first.
Restart after adding a token. Then `npm run admin:dev` serves
`http://localhost:8791/ops-dashboard`. Started beside `npm run web:dev`,
the app's Worker on :8787 finds it through wrangler's local registry, so
`http://localhost:8787/ops-dashboard` works too; without it, the app's
Worker answers 503 there.

Or run both Workers in one `wrangler dev`, which needs no local registry
and leaves another checkout's Worker on :8787 alone (run
`npx tsx scripts/web-dev-vars.ts` and `npx tsx scripts/admin-dev-config.ts`
first; they write the two local config copies):

```bash
cd apps/web && npx wrangler dev -c .wrangler.dev.jsonc -c ../admin/.wrangler.dev.jsonc --port 8797
```

The page is then `http://localhost:8797/ops-dashboard`. No job runs on a
schedule there (no job tick); Run now still starts one in Docker.

## Adding a source

A module in `apps/admin/src/sources` returns a `Section` (`src/section.ts`):
its data, its alerts, `off(setup)` until its token is there. Keep the parts
that decide alerts pure, test them with a fetch that answers by URL
(`apps/admin/test/sources.test.ts`), add a renderer to `RENDER` in `src/pageRender.ts` (or `src/pageOpsRender.ts`), a line for each new
label in `src/pageHelp.ts`, and
add its token to `ADMIN_KEYS` in `scripts/secrets.mjs`.

The page is one document (`src/page.ts`) with one style element and one
script. A file of the page of its own (`src/page*.ts`, with its `_CSS`,
`_LOGIC` and `_SCRIPT`) goes into `src/pageParts.ts`, where its order needs
it: a later rule wins, and a part uses the names the parts before it declare.

Not tried against the real services yet (no keys were at hand): Play's
rates are read as fractions (0.0109 is 1.09%), and the first real answer
should confirm it.

## History: totals by hour and day

Raw records and job runs stay 90 days. For a range past that, and so that a
year opens as fast as a day at any number of phones, a pg_cron job
(`langquest-daily-totals`, every 10 minutes, `diag.daily_fill`, decisions.md
254) counts them into totals: `diag.hourly` (the hour now and the one before,
kept 14 days), `diag.daily` (today and yesterday once an hour, kept for all
time) and `diag.monthly` (each month again from its days, for the range All).
One row is one number of one part for one key (a platform, a job, an
error, a route; `''` is the total) and one day. A number keeps its 30 largest
keys a day and adds the rest up as `_other`. No key is an install, a person, a
name or an email. Each run also fills two days and 24 hours that were never
counted, newest first, so the 90 days of raw records are counted within a few
hours of the migration. `diag.daily_metrics` says how a week or a month adds
each number up: a count is summed, a level (phones that reported, a size, a
p95) shows its busiest day. The numbers and their words are
`apps/admin/src/sources/history.ts` `METRICS`.

`GET /ops/api/<part>?range=24h|14d|90d|1y|all` answers one part's numbers in
buckets of an hour, a day, a day, a week and a month, from the totals only
(`diag.ops_series`): each number's total and its 10 largest keys over the
range, one value a bucket, and `counted`, whether each bucket was counted yet
(null is not counted; 0 is counted with none). `server/dailyTotalsSmoke.sql`
holds what a day holds; `server/dailyTotalsLoad.sql`, run by hand, times it
with 40,000 installs and 3 years of totals.

## The Overview, the menu, a section's charts and the records behind a bar

The menu on the left has nine lines (`HOMES` in `apps/admin/src/pageHomes.ts`,
`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`). Each
line is a page that gathers the sections about one subject:

| Page | Its tabs |
| --- | --- |
| Overview (`#`) | |
| People (`#g/people`) | Who uses it · Recordings (`#g/uploads`) |
| App health (`#g/phones`) | one page: Phones and browsers, then Work safety |
| Releases (`#g/releases`) | Nightly tests are behind its row (`#g/nightly`) |
| Tutorial videos (`#g/tutorials`) | |
| Messages (`#g/userreports`) | App reports · Emails (`#emails`) · Content requests (`#g/support`) · Roadmap (`#g/roadmap`) · Who gets an email (`#g/teamemails`) |
| Issues (`#g/issues`) | List · Timeline (`#g/userissues`) · Map (`#stages`) |
| Claude's work (`#claude`) | Now · Research reports (`#g/research`) · Test agents (`#g/agentsessions`) · Help recordings (`#g/helprecordings`) · Map of the work (`#claude/map`) |
| Systems (`#systems`) | All systems · Map of where problems happen (`#map`) |

Each tab is an address that opened before too, so an old link opens the same
section, now with its page marked in the menu (`homeOf`). A section that no
tab names (one system, the nightly tests) opens under its own title, with the
way back to its page above it. `#g/questions` opens the Overview, and
`#g/questions/<issue>` opens that question there. `#all` still shows every
section on one page; no menu line leads there. `apps/admin/test/shell.test.ts`
holds each section to exactly one page.

The top of each page is one row: the title, Find anything, Ask Claude, the
bell, how much of Claude's plan is used, the time of the last read (a tap
reads again) and the account. The page's sentence is on its own row under it,
and the tabs come next. On a phone the menu is behind one button.

**Issues** (`pageIssueTable.ts`) is one table of every issue: its title, who
found it, who acts next and how long it waits. The filters are the counts: who
acts next, and who found it. Timeline and Map show the same issues in another
way. A row opens the issue at the side. **Claude's work** (`pageNow.ts`) says
what the next run takes, the issues that Claude acts on by who found them (the
same rows, so the two pages agree), the newest research report and the newest
test agents. **Systems** (`pageSystems.ts`) is one table with a row for each
system: its state, what it does now and who acts next; a row opens the
system's own block, and one with a problem goes first.

**Who acts next** has one name and one colour on every page (`WHO` in
`apps/admin/src/wayWords.ts`): You, Claude, Check, Store, Later, Done. No page
says "Needs you", "You decide" or "Waits on staff". When the rule could not be
read, a page says Open ([dashboard-truth.md](./dashboard-truth.md)).

The button beside "LangQuest Next" makes the menu a narrow strip of its
drawings, so the page has more room, and makes it whole again (`MENU_SCRIPT`).
Each drawing keeps its number or its dot at its corner, and a pointer or the
keyboard shows the page's name beside it. The browser remembers the choice
(`lq-ops-menu` in its local storage). A screen of 900 px or less has the menu
behind a button at the top, so it has no such button.

The Overview's line has the menu's one number: how many things wait for a
person (`waitsCount`). The other lines have only a dot, when a line of one of
their sections is at Act now or Fix soon (`homeBroken`). So a thing that
waits is counted one time. A page's own sentence still counts the rows of that
page that wait on a person (`pageActs` in `pageSummary.ts`), from rows that
say what GitHub and the live check know now (`countedIssues`, `researchNow` in
`pageFixes.ts`; `numbers.test.ts` fails when a file reads the raw rows). A
part the dashboard could not read adds nothing to a number. The watch for user
issues still keeps each page's count of lines every 15 minutes
(`ops.nav_counts`, `apps/admin/src/navCounts.ts`) as a record; the page does
not read it.

The page opens on the Overview (`apps/admin/src/pageOverview.ts`
`overviewPlan`, `drawStart`), which says only what to act on, top to bottom:

1. the sentence: how many things wait for you, and how many urgent problems
   Claude repairs (`overviewSaid`);
2. one grey row for the parts the dashboard itself could not read, each reason
   said once, with Read again (`unreadSaid`);
3. **Waits for you** (`pageWaits.ts`): the list at the left, and the one you
   open with its answer at the right. A row is a question or a line that only
   a person can end, as a key to renew. The filters say what kind of answer it
   takes: Choose, Yes or no, Write, Renew, Other. On a phone the thing takes the
   place of the list, and "All that waits" goes back;
4. **Urgent problems**, each with who acts next, beside **Next**: what happens
   without a person, in time order;
5. four numbers of today against their usual range (on a phone, above point 4);
6. These merge without you, Watching and Resolved, folded.

**The questions** of Waits for you (`apps/admin/src/pageQuestions.ts`,
`docs/decisions/2026-12-31-one-list-with-all-the-questions.md`) are the one
list of what waits for a person's answer. Each thing is in the list one time (`yqRead`):

- a user issue or a research item that waits on a person (`issueWay`,
  `researchWay`), also one with no recommended answer or no proof, and one
  whose pull request is no longer open while the issue is;
- an open pull request of the fix team that no card has, and an open one that
  a person wrote for an issue. The second has only the text box and goes last;
- a tutorial video's suggestion that waits for a Yes, and a fix of the app
  that a film asked for. A held film, a comment to answer and a film that
  failed stay on Tutorial videos, because Yes and No do not answer them.

Several issues of one pull request are one question (`yqByPr`): its card says
"Also for:" and names the others. So the list and the menu count answers, and
the filter You of the Issues page counts issues.

What can hurt a team first goes first, then the one that waits longest
(`yqSort`). A question has its title and Open the full issue, which open the full card window; the drawing of the issue, the before and after pictures of the fix, or
a line that says there is no picture yet; one question; why the question
comes to a person (`yqWhy`, from the fix record's reason and paths); how long
it waits; and what each name on it means that a person does not see in the
app (`YQ_NAMES`). The answers are the messages that the full card sends
(`user-issue-note` and the video routes), so nothing new reads them:

| The question | Yes | No |
| --- | --- | --- |
| Do you want this change? (it has proof, and no failed check) | `merge it` | Claude closes the pull request and the issue |
| The same, but the change no longer fits the newest code | Claude writes it again on the newest code, and then it merges | The same |
| The change has no proof, or a check failed | Claude proves or repairs it, and asks again | The same |
| Which one do you want? | One button for each way. The team's pick has a mark | |

Words in the text box go with the button that the person taps. Yes with words
never merges: Claude first does what the words say, shows the result and asks
again. Send alone sends only the words. Each answer waits 5 seconds
with an Undo button, and then goes; an answer that still waits goes at once
when the person leaves the page or hides its tab. The answered card says what
happens now, and it leaves the list on the next visit. An answer the server
refused says so and gives the words back.

**These merge without you** is a folded list at the end of the Overview. A pull request of the
fix team that merges by itself after a time has this line in the first 3
lines of its body:

```
<!-- agent-team: merges after 2027-01-01T05:00:00.000Z -->
```

`mergesAfter` in `server/pulls.ts` reads it (`FixPr.mergesAt`), for an open
pull request only. Such a change is no question. Its card says what changes and
when it merges in the viewer's clock, and has one button, Stop it, which sends
`Stop it. Wait for my yes.` The card is then a question. Each other place that
says who acts next (`issueNext`, `issueWay`, the dots, the card's timeline)
says the same: nothing for a person, the time of the merge, and Stop it.

A Yes is offered only when it can work, so the database knows of each open pull
request whether GitHub can merge it (`docs/dashboard-truth.md`, "Pull requests
in the database").

The map of every part where a problem
can happen (`apps/admin/src/pageSysMap.ts`,
`docs/decisions/2026-11-24-overview-map-of-where-problems-happen.md`) is the
second tab of Systems (`#map`). The errors over 14 days are on App health,
and the merges on Releases, where they already were. `#g/<section>` shows one
section: its summary, then the section's card as All the details
(`apps/admin/src/pageSummary.ts`,
`docs/decisions/2026-11-21-ops-dashboard-summary-and-details.md`). The
summary is one sentence under the title (`pageVerdict`, `verdictOf`), up to
four tiles (`PAGE_TILES`), a grey row for each part that could not be read
(with Try again), its lines that need a person, its choices, the page's own
blocks, its lines on their way and to watch, and the numbers of the last 14
days. Each line is a card folded to its line (`lineList`, `lineCard`,
`foldCard`): its title, where it was found, where it stands and who acts
next; a tap opens the card under it. Only a number out
of its usual range is a row; those in their usual range fold into one line,
and so do those at zero. A day is read against days of its own kind, weekend
days against weekend days (`usualFor`, `healthOf`: the last full day against
the days before it), so the day after a weekend does not show every number
as low. Where a page has number rows from more than one part (Phones and
browsers), each part's name is a small heading above its rows (`healthRows`,
`byPart`), not a label under each row. The steps (Found, In Linear, Fix
written, Merged, Gone) are on a line's card. A
tap on a tile, row or chip opens All the details at that number's chart. All
the details is each part's lines, picture and tables, then a chart for each
number over the range; it opens closed on a page with a summary, except on
User reports, User issues, Research, Support, Tutorial videos and Nightly tests, and keeps
each page's choice (`lq-ops-details` in the browser). User reports and
Tutorial videos show one part at a time behind a tab for each (`GROUPS`
`tabs`, `partTabs` in `page.ts`), and a table of more than 25 rows shows its
first 20 and a button for the rest (`table`, `TABLE_ROWS`). `#all` shows every
section on one page, each line's card in its part.

Some pages add blocks of their own to the summary (`apps/admin/src/pageBlocks.ts`
`PAGE_BLOCKS`, and the first words of their sentence, `PAGE_SAY`), each from
what its parts already answered. Releases: where each store build is, as a
track of stages with each build as a chip that opens its card; the web app
against the newest merge (`codeView`); who has the newest update, a meter for
each store build on the production channel; and what the stores say
(`storeBlocks`): Android crashes and freezes as meters against Google's line
(`CRASH_LINE`, `ANR_LINE`), TestFlight's crashes and the reviews. The line of
every merge sits under this summary. People and organizations: new people
each week, who still uses the app after they start, who uses it each week and how
far new people get (New people and who stays below), then the totals and who waits to join. Phones
and browsers: what people used in the last 7 days, by platform. Work safety:
nearby sync over the last 7 days in plain facts (`nearbyView`), only where an
organization has it on or a phone used it.

The pages whose list is the work keep All the details open, and their
summary says where the work is. User issues, Research and Tutorial videos: a
box for each tab of the list with its count (`tabStrip`); a tap opens the
list at that tab. Tutorial videos also shows each app language as a chip
(paused, in order, or how many videos need a person). Support: what waits on
staff (`supportWaits`: open content reports and whether the oldest is past
the 24-hour promise, blue checks to decide, organizations' content requests to
answer, whose card has the files as a ZIP, the day to give, messages with answers
to tap, and the rules file that makes a request ready to check, and what the content assistant cost each organization today against its limit, which staff set there; what people sent is on User
reports, where done messages fold to one line). Nightly tests: each
nightly as a meter of the suites that passed, and a nightly that did not run
in 36 hours (`nightlyView`, `STALE_H`). Their sentence says only what the
parts read; what waits on a person is said once, by the page's lines.

The pages behind the scenes show their state the same way. Server jobs: each
job in plain words (`JOB_WORDS`; its code name is in its help), worst first:
stopped, failing, failed or did part of the work last time, runs now, in
order. "Send phone notifications" says more than its last run: when the last
notifications did not arrive and none arrived since, it says so
(`pushSendsState`, `sends` of `diag.ops_push()`). Database: connections in use against the most allowed, the size, reads
from memory, the longest query and oldest transaction now (against
`LONG_QUERY_S`, `LONG_XACT_S`) and deadlocks. Web traffic: each Worker's
requests and errors in the last 24 hours. Storage and cost: the database
against the plan (red past it) and this month's Cloudflare use against the
free allowance (amber past it: the rest is paid, not a fault)
(`capacityView`), then the newest backup and the nightly check of
recordings. Keys and access: what expires next, a bar of a year each
(`expiryRows`, red from `PROBLEM_DAYS`, amber from `WARN_DAYS`). pg_cron is
called Database timers on the page.

The Overview sorts its lines by who acts (`lineBucket`): the lines that only a
person can end go to Waits for you; those at Act now or Fix soon are Urgent
problems; Next has only what moves without a person, in time order (what
Claude works on now, the issues the next run takes, Claude's fixes that merge
alone, each merged fix by the time its check should clear it, store reviews;
each row has who acts next), and a line that Claude judged nothing to repair
is under Watching
(`docs/decisions/2026-11-21-on-its-way-says-what-happens-next.md`). The four
numbers of today (people active, phones and browsers, errors, crashes: each
part's own last 24 hours) stand against the usual range of the days before of
the same kind (`usualFor`). Every other number is on its own page.

**How much of the Frontier Claude plan is used** (part `claudeplan`,
`apps/admin/src/sources/claudePlan.ts`,
`docs/decisions/2026-11-21-the-overview-shows-the-frontier-claude-plan.md`).
Keys and access shows the share of this week's Frontier Claude plan used,
the share of the week gone, and when the week starts again (`planOf`). The
Overview says it only when it matters: used more than 10 points ahead of the
week is a chip under Watching that says when the plan runs out at that
speed; 90% used is a row under Urgent problems (`planRow`). It
raises no line, so the watch files nothing for it. The reading comes from
`.github/workflows/claude-plan.yml`, every hour at :07:
`scripts/claude-plan.mjs` asks Claude Code one tiny question (Haiku, no
tools) with `AGENT_TEAM_CLAUDE_TOKEN` in its environment, keeps the plan's
numbers from Claude Code's `rate_limit_event`, and leaves them as an
annotation titled "Claude plan" on the run. The Worker reads the latest
run's annotation with its GitHub token and holds no Claude token. A reading
over 3 hours old says it is late; a reading from before the week started
again, or none, shows no number and says why.

**When the plan is used up** (`apps/admin/src/pageLimit.ts`,
`docs/decisions/2026-12-21-the-dashboard-says-when-claudes-plan-is-used-up.md`).
While a window of the plan is full, Claude Code refuses the hourly question
and names the window and when it starts again; `readingOf` reads that as the
window 100% used, and the reading's `status` is `rejected`. Every page then
shows one line under the top bar (`claudeLimit`, `limitSaid`): the plan is
used up, when it starts again, and that everything sent to Claude is kept.
Every button stays on. What an admin sends (a question, an instruction or a
choice on a user issue, "merge it", an instruction on a video, its Try
again, Fix it, an accepted suggestion) waits in the database, because each
workflow that runs Claude asks the plan first and takes nothing while it is
full (`node scripts/claude-plan.mjs gate`,
`docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md`); the
first run after the plan starts again takes it. The answer to a tap says so:
"Sent and kept. Claude's plan is used up: Claude starts on it after the plan
starts again", with the time (`actionSaid`, `keptUntil`). The line shows only
on a reading under 3 hours old, and it is the agent team's plan: the watch's
own token has its own plan, which only its workflow asks. When a run gives
no reading, its log says what kinds of lines Claude Code printed
(`shapeOf`).

**What each PR and LAN number is about** (`apps/admin/src/pageRefs.ts`,
`docs/decisions/2026-11-21-pr-and-issue-numbers-say-what-they-are-about.md`).
Every "PR 596", "pull request 596" and "LAN-316" in the page's text gets a
dotted line. A mouse over it, a tap on it or the keyboard's focus on it shows
a box: the title without codes, a few plain lines, and the state. A pull
request's words come from `GET /ops/api/prs?n=596,597` (`sources/prs.ts`,
at most 40 numbers): GitHub's title, and from its text a `Plain words:` line,
else the start of its `## What people see` section, else its first paragraph.
The Worker keeps a merged or closed one for the isolate's life and an open
one for 5 minutes. A copy onto a release branch says it is the same change
as the pull request on main, sent as an update to the store app. A Linear
issue's words come from the watch for user issues (title, the issue in its
own words, state) and the pull requests that name it; there is no Linear
key on this Worker. A copy line under Releases starts with the title of the
change people do not have yet.

**Each line's Linear issue and fix** (`apps/admin/src/pageFixes.ts`,
`docs/decisions/2026-11-17-each-ops-line-has-a-linear-issue.md`). Every alert
has a kind from `KINDS` in `apps/admin/src/alertKinds.ts`, which says its
part and when its check runs again. The watch for user issues ties each line
to one Linear issue (its own key, or `ops:<kind>[:<subject>]`, handed over by
the `OpsLines` entrypoint). `GET /ops/api/fixes` (`sources/fixes.ts`) lists
the pull requests open or merged in the last 14 days that are the fix of an
issue, from the database (`docs/dashboard-truth.md`).
Under each line the page shows its issue and one state: no Linear issue yet,
no fix yet, a fix waiting on its merge, a fix merged with the time the line
should clear (merge, 30 minutes to deploy, the check's window, then its next
run, in the viewer's clock), or still there after that check. A line that
names several issues (a nightly suite) lists each issue's own fix, and says
how many of them have one. A card whose
lines all wait after a merged fix goes last, dashed, and the count leaves it
out. **Resolved**, closed by default under the cards, lists the lines tied
to Linear in the last 14 days that the page no longer shows; only a part
that answered can say a line is gone. A new alert needs a kind in `KINDS`
(TypeScript refuses an alert without one) and, for a scheduled workflow, its
cron in `WORKFLOW_RECHECK`.

Jobs and pg_cron also draw a row of squares for each job, one square for
each bucket (`SQUARES` and `runSquares` in `pageStart.ts`), from the same
`runs`, `failed` and `partial` totals as their charts: red when a run
failed, amber when one did part of its work, green when it ran. Their card
reads the last 24 h (`?range=24h`) and leads with the job its alert names.
A tap on a red square asks the detail for `failed`, on an amber one for
`partial`, on any other for `runs`.

The fixed lists draw a square for each item (`apps/admin/src/pageLists.ts`,
plan 5c2): nightly suites, EAS, v2 projects, user issues, feedback,
channels, what came in about the videos and the videos. `listRows` turns
the part's own data into rows of items (state, name, fields, link) with no
new read; the squares lead the part and its card, and a tap opens the
item's fields in the detail panel, with no call to the server. Past 200
items a row draws 100 squares of 1% each (`shareCells`). Storage shows the
nightly R2 check as blob_reconcile's row of the job squares. A new list
needs a case in `listRows`, a line in `LIST_SAID` and a test in
`apps/admin/test/lists.test.ts`; never put a name or an email in its fields.

Some rows draw another shape (`draw` on the row, plan 5c3): `track` (the
store lanes), `line` (What
shipped: errors a day, crashes, and a tick on each day with a change) and
`axis` (Expiry dates: days left, 0 to 120). The same tap, arrow keys and
detail panel work on each. A row with `count: false` is context, and the
head does not count its items.

Meters and shares are rows of the same lists (`apps/admin/src/pageMeters.ts`,
plan 5c4): `draw: 'meter'` is a bar for each item against its `max`, with
a `line` where a store draws one; `draw: 'share'` is one bar split by each
item's `v`. A meter takes its limit from the alert it stands for (the
sources export `CRASH_LINE`, `DB_FULL_SHARE`, `REPORT_DUE_HOURS` and the
slow-RPC rule), and `apps/admin/test/meters.test.ts` checks that each bar
turns red or amber exactly when its alert does. A part whose rows are all
shares sets `sum` in `LIST_SAID`: its head and legend count what it splits.

A line with a limit of its own has a bar that shows it, so no line is only in
the numbers: the longest query and the oldest transaction against
`LONG_QUERY_S` and `LONG_XACT_S`, a Supabase project's server errors against
`SERVER_ERROR_LINE`, and a slow call or a table with many dead rows stays in
its picture past the 8 largest (`withLined`). Each part also says its lines
in words above its picture (`partLines` in `page.ts`), so a section's own
page says what its status counts; the Overview keeps each line's Linear issue
and fix.

A chart over a range draws a number's total, and a number the totals count
only by key (a first download's time, for `open` and for `fill`) leads with
its largest key (`chartSeries` in `pageStart.ts`), so every number in
`METRICS` has a chart. A chart's large number says what it is of (`totalOf`):
a count's is the total of the range ("in 14 days"), a level's is its newest
bucket's ("today"). A key that counted nothing over the range has no button.
A number can name its keys in the page's words (`keys` in `METRICS`): the
kinds of diagnostics record are "Syncs" and "Sign-in steps", not `sync` and
`auth`, and `test/history.test.ts` fails on a kind without a name. A time of
an hour or more reads in hours, then days (`longTime`). The title over a
part's charts ends with the range, and a part title that names its own time
("App Worker routes, last 24 h") gives that up there (`chartTitle`).

Every chart says its values under the pointer (`pageHover.ts`): a line at the
bucket the pointer is over, and a box above the chart with that bucket's day
or hour (UTC) and each value drawn there. A drawer hands its values to
`hvAttr`, which puts them on the svg (`data-hv`), so one script serves the
section charts, the Overview's two charts and small pictures, the rows of
squares (the box only, no line) and What shipped. A mark of a list (a dot, a
square, a bar, a part of a bar) carries its words on itself (`data-tip`) and
shows them in the same box; a mark that fills the box itself (a failure bar
of the Releases page's line) registers with `hvOn`. No chart keeps an svg `<title>`, which the
browser would show as a second, late box. A value that is missing shows as
"–" and a bucket the fill has not reached as "Not counted yet", never as 0.
A finger has no hover: a press shows the line and the box, a slide along the
chart moves them, and a lift takes them away (`touch-action: pan-y`, so a
slide up or down still scrolls the page). A tap does what it did: a section's
chart opens the records behind the bucket. The arrow keys that move over a
chart's buckets show the same box.

In a section, a part's tables (`RENDER`, and the Jobs table with its Run now
buttons) sit in a closed `details.numbers` ("Show the numbers") under its
picture, so the section shows pictures first. A part with no picture and no
history line (`METRIC`) shows its table open. So does a part whose body holds
a queue control (`QUEUE_CONTROLS` in `pageLists.ts`: Grant, Accept, Send to
Claude, Add a note, Connect or Publish, Seen or Done, an issue tab); Not an
issue and Run now may wait behind the tap (`FOLDED_CONTROLS`). `test/meters.test.ts` fails
on a control in neither list. The page remembers which parts are open while
it refreshes.

What a person answers is one card format (`apps/admin/src/pageIssues.ts`,
`issueCard`), on two pages. A card has its pictures when it has them, its
title with Context, Issue and Solution lines, and at the right who acts next,
its steps as dots with the step it waits at in words, the talk (what an admin
said, then where Claude is with it) and the box to tell Claude what to do.

- **App reports** (Messages, `apps/admin/src/pageReports.ts`): the filters
  Open, Ideas, Done and All with their counts, then one row for each report:
  its issue, what the person said, when, from which kind of phone, and who
  acts next. A row opens the report's card in the user issue's card format:
  what the person said and from which screen, its pictures at the left, and
  its issue's Wrong, Known and Next. Open problems lead in the fix team's
  order (the issue's priority, then the one that waits longest). The card has
  the issue's talk and box, so each issue keeps one talk with Claude, and a
  link to the issue
  (`docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md`,
  `docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md`).
- **The problems people hit** (the Timeline of Issues, `#g/userissues`): one
  card for each issue, in groups (Waits for you, Claimed by you, No fix yet,
  Fixed by Claude, Merged, Closed, All).
  Claimed by you holds each issue the admin claimed that is not closed, in
  whatever other tab it is (`claimedWay`); it shows once the claims are read,
  and the page never opens on it by itself. Where an issue is
  and who acts next, the one rule says (`server/issueWay.ts`,
  [dashboard-truth.md](./dashboard-truth.md) "One rule"); the page has a tab, a
  pill and a step for each of its answers (`apps/admin/src/wayWords.ts`), and
  adds the title and the link of the pull request that the rule names. It
  decides one thing on its own: a message that a person sent a moment ago is
  Claude's turn at once. When the rule could not be read, an open issue says
  only Open. Each card starts folded
  (`foldCard`, `docs/decisions/2026-12-01-user-issue-cards-start-folded.md`):
  the Linear number, the title with the line under it (the people, when it
  was first seen and the step in words), the product area (`issueSource`) and
  who acts next, so about 20 issues fit on a screen. The line is one button that opens the card
  under it and folds it again; an opened card stays open through each redraw
  while the page is open, and a link to a card (`focusCard`) opens it. Every
  other list of cards on the dashboard folds the same way and starts folded:
  a page's lines, User reports, each message as it came in, Research, and the
  Tutorial videos lists (a list with no Linear numbers leaves that column
  out). The emails to the contact address each start closed to their
  subject. A card that is shown alone (under a video's square, in a timeline's
  window) is whole. Opened,
  the card is short
  (`docs/decisions/2026-11-21-short-user-issue-cards.md`): under the title,
  the people, when, and the step in words; then three lines, Wrong
  (`problem`, or the kind's keys for an issue filed before the watch kept
  words), Known (`known`, what the records show and what they do not) and
  Next (the pull request, or `solution`); then the buttons, and one Details
  tap that holds the steps, What happened
  (`context`), the keys and What Claude did.
  An open issue's card has the box (`issueTalk`): what an admin sends
  (`user-issue-note`) the watch hands to Claude at its next run, and Claude's
  answer shows under the admin's words, with the pull request it changed
  (`diag.ops_user_issue_notes`, `docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md`).
  While an instruction waits, the card says Claude acts next, and at the top
  of the opened card, under the dots, it shows Claude's run live (`pageLive.ts`): that Claude got
  the words, each stage of the run of `user-issues.yml` with its state and
  time, the step that runs now and a link to the run. The page reads
  `GET /ops/api/run?issue=&since=[&run=]` (`sources/claudeRun.ts`, the
  GitHub API with `ADMIN_GITHUB_TOKEN`) each 10 seconds while a card shows a
  run that has not ended, and reads the talk again when the run ends. It
  never reads an ended run again, even while the card still waits for
  Claude's answer (`liveDue`, LAN-327). Pictures sit at the left
  of the card (`fixPictures`): Before and After with captions, a tap opens
  both full size, a dashed box says why a side is missing, and the diagram
  takes their place when there is no picture
  (`docs/decisions/2026-12-08-a-card-shows-claudes-run-live.md`). Above the
  lines of every card with an issue, also a research item's, a tutorial
  video's and the card in a timeline's window, stands a drawing across the
  card (`issuePicture` in `pageCardPicture.ts`): Today beside With the fix,
  one under the other on a phone (`docs/card-words.md`, "The picture on a
  card"). A closed
  issue keeps the talk and has no box. Opened, every card of an issue (on
  User issues, a page's line, a user report) starts with where the issue is
  now, as a row of dots (`pageTrack.ts`): Found, Fix written, Merge started,
  Checks, Merged, Live, and, while a message waits for Claude's answer, the
  message and Claude's work on it after the last done dot. The dot of what
  happens now pulses, one that waits on a person is amber, one that failed is
  red, and a word at the end says who acts (Nothing for you to do now, Your
  turn, Failed). Under the dot of what happens now stands how long it has
  run. What to do, the card's pill and the timeline say the same: an issue that
  waits on the admin names the action beside its bar ("You: choose a
  way", `issueNext`'s `short`), and the note under the pointer holds the whole
  What to do. The dots come from the pull
  request as GitHub says it (`sources/fixes.ts`: auto-merge, and the checks
  of a pull request whose merge started) and from Claude's run as the page
  reads it; the page draws them again each 2 seconds, and reads the pull
  requests each 2 minutes while a dot waits on GitHub
  (`docs/decisions/2026-12-22-every-issue-card-shows-where-it-is-now.md`).
- **Tutorial videos**: each thing for an admin (`adminCard`, from
  `sources/videos.ts` `AdminItem`) is such a card: a suggestion with Accept,
  Reject and Edit, a held or failing film, a comment, a changed screen. Its
  steps are Found, Claude looks, You answer, Claude does what you say, Merged
  (`videoWay`). An instruction sent from the box shows as the admin's words,
  and under it what Claude reads it as, the steps Claude chose for it, its
  note and its pull request (`videoSteps`).

A list of next steps holds only what is decided
(`docs/decisions/2026-12-26-a-list-of-next-steps-holds-only-claudes-own.md`).
Until Claude chose its steps for a message, the list says that Claude reads
the words. The row of steps on a card (`stepsHtml`) and the dots end at the
step they wait at until a pull request exists.

Every chat with Claude shows one status while a message waits
(`pageWork.ts`, `docs/decisions/2026-12-23-the-map-chat-uses-the-claude-plan.md`):
that it is sent, each step with its clock, what Claude does now, and the
usual time for an answer, the middle of the last 10 that people asked for
(what Claude's nightly look sent does not count). For a question on a card
or a page the steps come from the job of `card-questions.yml`
(`GET /ops/api/run?question=1&card=&since=`, `questionStages`), with Claude's
own steps in the place of the one that answers
(`scripts/card-questions-steps.mjs`); for an instruction on a video, from the
record of its change, which the page reads again each minute while one waits.

`apps/admin/test/issues.test.ts` holds both.

A tap on a bar or a point asks
`GET /ops/api/<part>/detail?metric=&key=&from=&to=&page=` (`diag.ops_detail`,
decisions.md 255): the records behind that number in that bucket, 50 a page,
newest first, for a bucket of at most 32 days. Records and job runs are read
through the number's row in `diag.detail_filters`, the same filter and key
that `daily_compute` counts with; `server/opsDetailSmoke.sql` fails when the
two differ. Cron runs, feedback, content reports and user issues come from
their own tables, without bodies, names, emails or report details. People are
counted, never listed. Past 90 days a bucket says it keeps totals only.
When a number gets a new filter in `daily_compute`, give it the same row in
`diag.detail_filters` in the same migration.

## Phones and builds: counted every 10 minutes

"What phones and browsers report" (`clients`) and "Builds in the field" (`fleet`) read a
week or two of every phone's records, which at tens of thousands of installs
takes longer than the page may wait. So the database counts them every 10
minutes (`diag.ops_cache_fill`, pg_cron `langquest-ops-counts`, job
`ops_counts` in Server jobs; docs/decisions/2026-11-17-ops-phone-counts-every-10-minutes.md), and the page reads the last
count (`diag.ops_cached`), with "Counted at" under each part. A count past 25
minutes old shows as late. The stuck phones are read at once, not counted.
The counts read `diag.install_updates` (each install and update it ran) and
`diag.install_device` (each install's last device record), kept up from the
records since the last count. `server/opsCountsSmoke.sql` keeps the page's old
SQL and fails when the counts answer differently; change both together.

## Recordings: what every organization and language sends

The tab Recordings of People (`#g/uploads`) is for Global Viewers: it shows what every
organization and language uploads, and a language that stops
(docs/decisions/2026-12-11-ops-dashboard-uploads-page.md). It reads
`diag.ops_uploads()`, which reads small tables the database keeps up every 10
minutes (`diag.ops_uploads_fill`, pg_cron `langquest-ops-uploads`, job
`ops_uploads` in Server jobs). Each run reads each stream's new events since
its last run, by sequence number (`diag.upload_cursors`), up to 300,000 events.
The first runs count the whole log; while more than 50,000 events wait, the
page says "Still counting older uploads".

- **Two days for each recording.** The day it arrived is the server's
  (`received_at`). The day it was recorded is the first part of its `hlc` (the
  phone's clock, or LangQuest v2's time for imported work), never after it
  arrived. LangQuest v2 work arrives days late, so the chart's last 7 recorded
  days are shaded "Still arriving", and the language grid counts by the day work arrived.
- **From where.** An id that starts `v2:` came through the v2 import; any other
  came from the LangQuest Next app.
  The Recordings part draws them as two charts, each on its own scale: the
  app's few recordings did not show at the foot of v2's bars. The days they
  were recorded in the app come from `days[].recordedApp`, and each language's
  days from the app from `langs[].appDays` (migration
  `20261216053000_ops_uploads_by_source.sql`).
- **Each language, last 8 weeks** leads the page: a grid of small lines, one
  for each language, by the week its recordings arrived (v2 blue, the app
  orange). Under each line: its last 7 days against its usual week (the 4
  weeks before), "Down 98%". Most down (the default), Most up and Most
  recordings sort the grid; languages under 100 recordings in both come last.
  12 show until Show all. A tap opens the language.
- **The language table** lists each language with recordings in the last 5
  weeks: the last 7 days, its usual week (the 4 weeks before, on average), the
  change, when its last recording arrived, and 8 weeks of bars. A tap opens the
  language: 6 weeks of recorded days, the hour of day (UTC), people as a count,
  and a link to its organization.
- **No lines.** Until 2026-12-16 a language with a usual week of 100 or more
  whose last 7 days fell under half of it, or to none, raised a watch line.
  The grid's Most down shows the same languages first, in less space; the
  list's Change still marks them.
- **What it keeps.** Counts by organization, language, day and hour; people as
  ids for 60 days only, to count them (diag_reader cannot read them). Days are
  UTC.
- **The timeline** (the "Table | Timeline" switch on the language list; it
  opens on Timeline, 1 week on screen): each language is a row of days, each
  day a box with the recordings that arrived that day (or were made, when the
  page shows Recorded on the phone), coloured against the language's usual day.
  A tap opens the language in a window. The days they arrived come from
  `arrivedDays` (56 days, migration `20261215233000_ops_uploads_arrived_days.sql`).
  The Research page (each item from found to its answer) and the Tutorial
  videos page (a Timeline tab: each change asked of a video, from asked to the
  film that has it) have the same timeline (`apps/admin/src/pageLine.ts`,
  docs/decisions/2026-12-15-timelines-on-research-videos-and-uploads.md).
- `server/opsUploadsSmoke.sql` checks the counts, that a second run counts
  nothing twice, and what diag_reader may read.

## New people and who stays

The first four blocks of People and organizations (The product) answer how many
people start with LangQuest Next, how many of them come from old LangQuest (v2),
and how many keep using it (`apps/admin/src/pageGrowth.ts`,
docs/decisions/2026-12-26-new-people-and-retention-by-week.md). They read
`diag.ops_growth()`, which reads two small tables of counts with no id,
`diag.growth_starts` and `diag.growth_weeks`. The database counts them every
hour (`diag.growth_fill`, pg_cron `langquest-ops-growth`, job `ops_growth` in
Server jobs, migration `20261226213700_ops_growth.sql`).

- **New people each week**: the week an account was made, new to LangQuest
  (orange) apart from old LangQuest (blue), and the share of the people whose
  old LangQuest work is here that have signed in.
- **Who still uses the app after they start**: a line for each group, and a
  table with a row for each week people started and a column for each week after.
  The week that is not over has a dashed box and is in no line or total. A line
  stops where fewer than 10 people tell it (`GROWTH_FEW`).
- **Who uses the app each week**: used it the week before too, started this
  week, came back; and under the line, who used it the week before and not this
  one.
- **How far new people get**: account, organization, language opened, first
  recording or change, used again in a later week. Only people with a whole week
  after the one they started in.

What the words mean:

- *Someone* is an account, and accounts with the same name made within 7 days
  are one person (`diag.growth_accounts`): people make a second account when a
  sign-in goes wrong.
- *From old LangQuest* is a person whose v2 profile is linked to the account.
- *Used the app* in a week is a record of them opening the app or a language,
  listening, recording or sending work. An install that turned diagnostics off
  counts only by the work it sends.
- LangQuest's own accounts are left out (`diag.growth_ours`): Global Viewers,
  our email domain, `ops.watch_ignored`, the accounts in `ops.team_accounts`,
  and those whose every organization one of these started. To leave out another
  account, add a row to `ops.team_accounts` in a migration.
- Weeks start on Monday, UTC. Records leave after 90 days, so a week is counted
  again every hour for 11 weeks and then stays as it is.
- `server/opsGrowthSmoke.sql` checks the counts, who is left out, the week that
  stays, and what diag_reader may read.

Store downloads are not here: nothing the dashboard reads has them.

## Not built yet

- iOS crash counts: App Store Connect gives them only as daily analytics
  reports, which have to be requested once and read the next day.
- Telling anyone: the page shows problems to whoever opens it; nothing
  sends them (`OpsWatch`, phase 5d of `docs/ops-dashboard-plan.md`).
- Container time in Capacity and cost: Cloudflare's public analytics do not
  give it; read it in the Cloudflare dashboard.
- Not tried against the real services yet: the R2, usage, backups,
  certificates and token-expiry calls are written from each provider's
  documentation and tested with fakes. The first real answer should
  confirm each field.
- A restore: nobody has restored a backup of the database yet, so the time
  it takes is not known (LAN-444). `docs/database-restore.md` has the steps to
  try one. The page shows only that a backup exists.

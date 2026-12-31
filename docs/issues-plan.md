# Plan: the team's issues move from Linear into the database and the ops dashboard

Kind: plan · Status: in progress: steps 1 to 4 built (the switch on 2026-12-22); step 5 partly · Caleb Koster, with Claude · 2026-12-21

Decision: `docs/decisions/2026-12-21-issues-move-from-linear-into-the-database.md`.

## 1. The goal

Frontier stops paying for Linear. Every issue of the LangQuest Next team (LAN) moves into
the production database, and the ops dashboard becomes the one place where staff and Claude
read, file, assign, comment on and close issues. Nothing that Linear holds is lost: when the
plan ends, Linear and its links are gone, so the database keeps every issue, comment, label,
link, relation, history entry and picture, and every old LAN number keeps its own page.

On 2026-12-21 the team had 578 issues (LAN-1 to LAN-579). The ops tables named 261 of them;
the other 317 lived only in Linear.

Caleb Koster, 2026-12-21: "we do not need to create a full replacement of linear. We just need
a place to store issues with the attributes we're currently making use of in linear to track
issues with the app itself." Only this team's issues move: the other teams of the Linear
workspace moved their own. The same evening: "Let's switch it all over right now", so there is
no test week (step 3): the switch follows the Issues page at once.

## 2. What stays the same

- Issue numbers. LAN-123 stays LAN-123. New issues continue after Linear's last number, so
  commit messages, pull requests, decisions and the ops tables that already name issues keep
  working (`CONTRIBUTING.md`, Commit messages and issues).
- The ops tables that name an issue as 'LAN-123' (`ops.user_issues`, the fix team's tables,
  research items, tutorial suggestions, roadmap items) join `ops.issues.issue`.

## 3. Steps

| Step | What | State |
| --- | --- | --- |
| 1 | The copy: every issue with its comments, labels, links, relations, history and files, into `ops.issues` and its tables, again every half hour | built |
| 2 | The doors that file, change, comment on and read an issue, the door for the jobs on GitHub Actions, and the Issues page on the ops dashboard (read only): every issue, and a page for each LAN number | built |
| 3 | A test week: the page is compared with Linear each day; Linear still decides | skipped (Caleb, 2026-12-21) |
| 4 | The switch day: every writer (the watch, the fix team, merge checks, the tutorial jobs, the dashboard's buttons, GitHub jobs) writes to the database through the doors; New issue, comments, state and assign on the Issues page; nobody writes in Linear from then on | built (2026-12-22, section 6) |
| 5 | Linear's key, its GitHub link and the privacy page's line on Linear are removed; the copy job is removed | the copy job, the code's key and the privacy line removed; Linear's GitHub link and the key in the production file wait for a person |
| 6 | Issue tools for Claude threads in the LangQuest MCP, in place of the Linear connector | |

Beside them, for a fault of the database itself: a check every five minutes from Cloudflare
that emails the team, the fault kept in Cloudflare and filed as an issue when the database is
back, and an hourly copy of the issue list in R2 that the dashboard shows while the database
is down.

## 4. Step 1: the copy

The job `issues-copy` (`server/issuesCopy.ts`, `server/issuesCopyModel.ts`) runs in the job
container every half hour, at :25 and :55 UTC, with the Linear key the app's Worker already
hands the comments job (`LINEAR_API_KEY`). Migration `20261221233000_issues_copy.sql` makes
the tables and the job's doors.

- A run reads the issues and comments Linear changed since the last whole run; the first run
  reads all of them. Each issue comes with its labels, links (Linear's attachments), both
  sides of its relations and its history; a list longer than 20 comes in more calls.
- A query stays under Linear's 10,000 points: a page of 10 issues is about 4,000. A page that
  Linear calls too complex is asked again at half the size. A whole first copy is about 60
  calls of Linear's 2,500 an hour.
- Where the next run starts moves only after a run read every issue and comment, ten minutes
  before the run started. A run cut short leaves it, and the next reads the same again.
- Files on uploads.linear.app that the copied descriptions, comments and links name are read
  with the key and kept whole up to 20 MB (`ops.issue_files`, by their path). A bigger file
  keeps its size and type and is listed; a file Linear lost is marked gone. A file Linear did
  not answer is tried again next run.
- People and bots are kept by display name, never by address.
- The run records an `issues_copy` job run with counts only; the log prints counts, never what
  an issue says.

Checks: `apps/web/test/issuesCopy.test.ts`, `apps/web/test/jobs.test.ts`,
`server/issuesCopySmoke.sql`.

## 5. Step 2: the doors and the Issues page

Migration `20261221235500_issue_doors.sql`:

- `ops.issue_state_names`: Linear's states of the team, in order, with Linear's kind for each.
  An issue is closed when its kind is completed, canceled or duplicate, except Outage, which
  waits for a fix (as `scripts/watch-model.mjs` says).
- Writing, as the service role: `ops_issue_new` gives the next number after the highest there
  is, Linear's included, one at a time; `ops_issue_update` changes the state, title, text,
  priority, assignee, labels or parent and keeps what changed in `ops.issue_events`, by whom;
  `ops_issue_comment_add`, `ops_issue_link_add` and `ops_issue_relate` add a comment, a link
  and a relation, each once. A refusal (no title, a state there is not) is SQLSTATE 22023.
- Reading, as the service role: `ops_issue_get` (one issue whole) and `ops_issue_list` (by
  number, state, open, label, title or change time).
- The dashboard, as diag_reader: `diag.ops_issues()` (every issue without its text),
  `diag.ops_issue(n)` (one issue with its comments, links, relations and history) and
  `diag.ops_issue_file(path)` (a file the copy kept).

The door for the jobs on GitHub Actions (`apps/web/worker/issuesDoor.ts`, `POST /api/issues`)
lets in a run from main of the workflows that file and change issues (`linear-sync.yml`,
`user-issues.yml`, `guardrails.yml`, `card-questions.yml`, `phone-tests.yml`, `tutorials.yml`)
with the OpenID Connect token GitHub gives the job, as at the other doors of GitHub Actions.
Claude works in those jobs, so the door reads with `ops_claude_issue` and `ops_claude_issues`, which
put `[hidden]` for each name, address and number and for each word of a person that we do not know
(docs/production-reads.md, "What people write"), and changes an issue with `ops_claude_issue_update`:
a job sends only the top of the text (`top`, what stands above "What the watch saw"), and the words
below stay as they were written.
Each write is by the workflow's name unless the job names someone. The jobs call it through
`scripts/issues-door.mjs`. Until the switch no job calls it.

The Issues page (`apps/admin/src/pageIssueList.ts`, `apps/admin/src/sources/issues.ts`) lists
every issue, the newest change first, and finds one by its number or by words of its title,
by state or by label. An issue opens at the side with its text, pictures, links, related
issues, comments and history; `#g/issues/LAN-123` opens it from anywhere. A link in the text
to a Linear issue of the team, or to the issue's page, opens its page here. A file the copy kept shows as a picture or
a film only when its first bytes say it is one; any other file only downloads.

Checks: `server/issueDoorsSmoke.sql`, `apps/web/test/issuesDoor.test.ts`,
`scripts/issuesDoor.test.ts`, `apps/admin/test/issueList.test.ts`.

## 6. Step 4: the switch

Every writer moved at once, so the two places never hand out the same number:

- The jobs on GitHub Actions (the watch, the fix team, research, merge checks and proofs, the
  deploy's Deploying and Live, card questions, the nightly web and phone tests) call
  `scripts/issues-door.mjs`, which keeps the calls' old shapes (`scripts/linear-sync.mjs`
  issuesApi, `scripts/user-issues-linear.mjs` watchIssues). Each workflow that calls it has
  `id-token: write`; a sandboxed Claude gets only reads, through `scripts/agent-linear.mjs`
  (`get LAN-12`, `list '<json>'`).
- The store deploys on EAS have no GitHub token. They send `Authorization: Deploy
  <ISSUES_DEPLOY_KEY>`. An outside service holds that key, so the door lets it do only what a
  lane's report needs (`deployReport`): read the state and the release lines of the issues in
  Deploying, add a line on how a lane went to one, and move one to Live or Outage, always as
  Deploys. It gets no title, text or other comment, and no other issue. The key is in the
  production file; `npm run secrets` gives it to the app's Worker and to EAS.
- The dashboard's buttons and the tutorial comments job call the doors from the app's Worker
  (`server/issues.ts`).
- The Issues page files a new issue and changes or comments on one by the person's own name:
  the actions `issue-new`, `issue-change` and `issue-comment`
  (`apps/web/worker/opsActions.ts`), through `public.ops_issue_by_staff`, which takes the
  name from the person's profile and logs each in `ops.actions`. A person sets only Backlog,
  Todo, In Progress, Live, Canceled and Duplicate.
- The address of an issue is its page: `https://app.langquest.org/ops-dashboard#g/issues/LAN-12`.
  The switch's migration (`20261222020000_issues_switch.sql`) rewrites the linear.app
  addresses that the watch, research and tutorial rows kept; any link on the dashboard to
  either address opens the page in the same tab.
- The copy job and its code are removed; its tables and doors stay. `LINEAR_API_KEY` is
  retired: `npm run secrets` still accepts a file that holds it, and places it nowhere.

Left for a person: turn off Linear's GitHub link, remove the key from the production file,
and stop the Linear plan. Checks: `server/issuesSwitchSmoke.sql`,
`apps/web/test/opsActions.test.ts`, `apps/admin/test/issueList.test.ts`.

## 7. Open questions

- Nine LAN issues carry partner labels (Customer Request, BibleProject, Chinese Lg Project)
  that a monthly Frontier support review reads in Linear. That review needs a new place.

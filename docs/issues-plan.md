# Plan: the team's issues move from Linear into the database and the ops dashboard

Kind: plan · Status: in progress: step 1 (the copy) built · Caleb Koster, with Claude · 2026-12-21

Decision: `docs/decisions/2026-12-21-issues-move-from-linear-into-the-database.md`.

## 1. The goal

Frontier stops paying for Linear. Every issue of the LangQuest Next team (LAN) moves into
the production database, and the ops dashboard becomes the one place where staff and Claude
read, file, assign, comment on and close issues. Nothing that Linear holds is lost: when the
plan ends, Linear and its links are gone, so the database keeps every issue, comment, label,
link, relation, history entry and picture, and every old LAN number keeps its own page.

On 2026-12-21 the team had 578 issues (LAN-1 to LAN-579). The ops tables named 261 of them;
the other 317 lived only in Linear.

## 2. What stays the same

- Issue numbers. LAN-123 stays LAN-123. New issues continue after Linear's last number, so
  commit messages, pull requests, decisions and the ops tables that already name issues keep
  working (`CONTRIBUTING.md`, Commit messages and Linear).
- The ops tables that name an issue as 'LAN-123' (`ops.user_issues`, the fix team's tables,
  research items, tutorial suggestions, roadmap items) join `ops.issues.issue`.

## 3. Steps

| Step | What | State |
| --- | --- | --- |
| 1 | The copy: every issue with its comments, labels, links, relations, history and files, into `ops.issues` and its tables, again every half hour | built |
| 2 | The Issues page on the ops dashboard: every issue, New issue, comments, assign, the bell, and a page for each LAN number | next |
| 3 | A test week: the page is compared with Linear each day; Linear still decides | |
| 4 | The switch day: every writer (the watch, the fix team, merge checks, the tutorial jobs, the dashboard's buttons, GitHub jobs) writes to the database through one door; nobody writes in Linear from then on | |
| 5 | Linear's key, its GitHub link and the privacy page's line on Linear are removed; the copy job is removed | |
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

## 5. Open questions

- The Linear workspace has four other teams (LangQuest v2, Aquilla, Codex and Frontier
  Leadership). When Frontier stops paying, their issues go too unless someone saves them.
- Nine LAN issues carry partner labels (Customer Request, BibleProject, Chinese Lg Project)
  that a monthly Frontier support review reads in Linear. That review needs a new place.

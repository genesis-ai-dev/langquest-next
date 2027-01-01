# How the ops dashboard knows what is true

Kind: reference

Caleb Koster, with Claude, 2026-12-31. The parts below are built; each says its state.

What the pages of the ops dashboard say about issues, fixes and pull requests comes from facts that are
kept once, and from one rule that reads them. The reason and the choices are in
[the decision](./decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md). What each page shows is in
[admin.md](./admin.md); the process that the agents follow is in [stage-map.md](./stage-map.md).

## One issues list

State: built.

`ops.issues` says how an issue is: its state, title and priority, and whether it is closed
(`ops.issue_closed()`: Live, Canceled or Duplicate, never Outage) or in the bin. Nothing else says it on its own.

| What | How it stays true |
| --- | --- |
| The watch's kinds (`ops.user_issues`: `issue_state`, `verdict`, `closed_at`, `fixed_by`, `title`) | The trigger `ops.issue_follow` on `ops.issues` writes them in the transaction that changes the issue. A row that is made or written about an issue takes what the list says (`ops.user_issue_as_listed`). |
| The problems of the tutorial videos (`ops.tutorial_suggestions.issue_closed_at`) | The same trigger. A problem that ended (refused, no change needed, gone) stays ended when somebody opens its issue again. |
| What the fix team takes next (`ops_user_issue_order`, `_untried`, `_plans_due`, `ops_research_waiting`) | Asks the view `ops.issues_open`, and takes the priority from the list. It leaves out an issue that a developer has, and one whose fix ships. |

So a close on a card, by an agent or by a merge is on every page at the next read, and a job never sends
a state. `fixed_by` is the newest merge into main that is for the issue (`branch`, `title` or `fixes`,
below) since it was last opened again.

No code calls `ops_user_issue_states()` or `ops_user_issue_priorities_done()` any more, and
`ops.user_issue_priorities` is not read. They stay, with their data, until a person says that they can go.

Tests: `server/oneIssueListSmoke.sql`, `server/userIssuesSmoke.sql`.

## One rule

State: built. Each page, the map and the counts ask it.

`issueWay()` in `server/issueWay.ts` says where an issue is: its stage on the approved flow (`scripts/flow.json`),
who acts next (`claude`, `person`, `itself` when nobody has to, `done`), and why. The first of these that is true
is the answer:

1. It is closed.
2. Claude has an instruction with no answer yet: a person's (`told`), or one of Claude's own look at the
   tutorial films (`working` when a run has it, else `queued`).
3. A pull request that is its fix is open. That one says it: Claude writes it again, it merges by itself, Claude
   repairs it, or a person reads it.
4. Its fix merged and is not live yet, or the deploy failed.
5. It is about a tutorial video, not about the app.
6. An agent has it: a run now, a planned try, or a place in the agents' own order (`ops_user_issue_order`).
7. Nobody takes it, so a person decides. What happened last says what they are asked.

| What | Where |
| --- | --- |
| The rule, pure, with the count of answers that a person owes (`answersOf`) | `server/issueWay.ts` |
| The facts, all of one moment: numbers and codes, no text and no person | `diag.ops_issue_facts()` |
| The words of each answer on each page | `apps/admin/src/wayWords.ts` |
| Who asks it | `sources/ops.ts` for the pages, `sources/stageMap.ts` for the map, `sources/videos.ts` for a fix in the app that a video needs |

Each answer has one of six names for who acts next (`WHO` in `wayWords.ts`: You, Claude, Check, Store, Later,
Done), with one colour, the same on every page
([the decision](./decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md)).

A page never works out on its own who acts next. It adds one thing: a message that a person sent a moment ago
is `told` at once, before the next read (`toldNow`). When the facts cannot be read, a page says Open, and
never guesses. An answer is never stored, and the facts and the pull requests are read again for each page
that asks: the only copies are the Tutorial videos page's, which reads files on GitHub and is kept for a minute.

**To change it.** A new answer is a new word of `Why`; the pages do not compile before `wayWords.ts` has its
words. When the approved flow changes a stage, change the rule with it.

Tests: `apps/admin/test/issueWay.test.ts` (the rule), `apps/admin/test/numbers.test.ts` (each page and each count say
the same of one issue), and the pages' own tests, which ask the real rule (`apps/admin/test/ruled.ts`).

## Pull requests in the database

State: built. The pages read it (`apps/admin/src/sources/fixes.ts`), and none asks GitHub for the pull requests.

| What | Where |
| --- | --- |
| One row for each pull request, as GitHub says it is | `ops.pull_requests` |
| The issues that it is for, and what says so | `ops.issue_pulls` |
| When GitHub was last read whole, and when it last sent a message | `ops.github_reads` |
| What the pages read | `diag.ops_pull_requests(days)` |
| The code that reads GitHub | `server/pulls.ts` |
| The door for GitHub's messages, and the timer | `apps/web/worker/pulls.ts` |

Two ways lead to a read:

1. **GitHub's webhook** (`POST /api/github-events`). A pull request changed: that one is read again. Main
   got a commit: all are read again, since each open one can conflict now. The workflow `guardrails` ended:
   its pull request is read again, for its checks.
2. **The Worker's cron of each minute.** It asks `ops_pulls_due()`, which says yes once a minute while GitHub
   sends no messages, and once in five minutes while it does. So the dashboard is right without the webhook,
   a minute late at the most, and a lost message does no lasting harm.

A read of all asks GitHub for the open pull requests and for those that ended since the last read: three
calls when nothing changed. It asks for a conflict only when the pull request or main moved, and for the
checks only when the merge started. An older answer never writes over a newer one (`read_at`).

`ops_pulls_keep()` answers what changed: opened, reopened, ready, merged, closed, a conflict that came or
went, the merge started, the checks failed or passed. Each change is said once.

**An issue's pull request.** `how` says what ties the two:

| `how` | What says so | Is it the issue's fix? |
| --- | --- | --- |
| `branch` | the branch `user-issue/lan-12` | yes |
| `title` | LAN-12 in the title | yes |
| `fixes` | "Fixes LAN-12 and LAN-13" in the text (also fix, finish, close, resolve) | yes |
| `part` | "Part of LAN-12" in the text | no, the issue needs more |
| `named` | LAN-12 elsewhere in the text | no, only a mention |

A pull request whose base is not main (a copy onto a release branch) is no issue's fix.

A merge moves the issues by the same rule: `scripts/linear-sync.mjs` reads the merged pull request with
`linksOf` (`server/pulls.ts`), beside the issues that its commits name. Before, only a commit could move one,
and an issue that only the text of its pull request named stayed open (LAN-537, LAN-746).

**In the merge queue** GitHub says that a pull request's auto-merge is off, though it merges some minutes
later. So the read asks GitHub for its events, and `auto_merge` stays true until the queue lets it go.

**The webhook** is set by hand once, by an administrator of the repository
(https://github.com/genesis-ai-dev/langquest-next/settings/hooks): the address
`https://app.langquest.org/api/github-events`, the content type `application/json`, no secret (the decision
says why), and the events Pushes, Pull requests and Workflow runs. The door answers 403 to an address that
is not GitHub's (`hooks` in https://api.github.com/meta) and to a message about another repository.

**When it stops.** The reads leave the job run `github_pulls` when something changed or failed, and at least
each five minutes. When they stop, the dashboard's server jobs say so, as for every job.
Its counts: `read` pull requests kept, `changed` changes, `unread` answers that GitHub did not give.

Tests: `apps/web/test/pulls.test.ts`, `server/pullRequestsSmoke.sql`, `apps/admin/test/fixes.test.ts`.

## What starts an agent

State: built.

The agents run as workflows on GitHub. A change starts the one that has the next step, so nothing waits for
a clock, and a machine starts only when there is work.

```mermaid
flowchart LR
  C["A person, a phone, GitHub<br/>or an agent changes something"] --> D[("The database<br/>ops.agent_work()")]
  W["The app's Worker,<br/>each minute"] -->|"What waits?"| D
  D -->|"new since the last start"| N["Start now"]
  D -->|"takes its turn"| Q["Start at the quarter<br/>of an hour"]
  N --> G["The workflow on GitHub"]
  Q --> G
  T["A tap on the dashboard"] --> G
```

`ops.agent_work()` says what waits, and since when:

| Workflow | Starts at once for | Starts at the quarter for |
| --- | --- | --- |
| `user-issues.yml` | a person's message (`message`), a report or an email (`report`, `email`), a failure of a new kind (`failure`), a failed check of the team's own pull request (`repair`), a planned try whose time came (`issue`) | a problem that the watch's look found (`look`), an issue in the order, a video's problem for the team (`film`), a conflict |
| `tutorial-review.yml`, its changes | an accepted change (`change`), a pull request of one that merged, closed or was checked (`open`), a fix of the app that merged (`film`) | what still waits of these |
| `card-questions.yml` | a question (`question`), a resolved line whose check is due (`line`) | what still waits of these |
| `card-pictures.yml` | nothing | a card with no picture for its words (`card`) |

`public.ops_agents_take()` hands over each workflow once and keeps the start in `ops.agent_starts` (30 days),
with what waited and what GitHub answered. It leaves two minutes between two starts of a workflow, and five
after GitHub refused one. GitHub runs one of each workflow at a time, and lets one wait.

**The watch's look.** At each quarter the Worker itself looks at the problems of the phones, the server jobs
and the dashboard's lines, which was the first step of `user-issues.yml`. Only what that look finds starts a
machine. Its job run is `user_issue_watch`, as before.

**The slow clock.** Each workflow keeps a schedule of its own, for the day that the Worker does not start
them: `user-issues.yml`, `card-questions.yml` and the changes of `tutorial-review.yml` each hour,
`card-pictures.yml` each six hours. A run that finds nothing ends in seconds.

**When it stops.** The job run `agent_starts` comes at each quarter at least, with its counts `look`,
`started` and `refused`. When it is late or GitHub refuses, the dashboard's server jobs say so.

What nothing can tell earlier keeps its clock: the mailbox (`contact-emails.yml`), the reading of the Claude
plan, the tokens of the sessions, and the jobs of each night.

Tests: `apps/web/test/agentStarts.test.ts`, `server/agentStartsSmoke.sql`.

## The comparison with GitHub each night

State: built.

The reads of the day look only at what is new, so a row that one of them kept wrong would stay wrong. From
09:30 UTC the app's Worker compares everything once (`server/pullsCompare.ts`, `compareTick` in
`apps/web/worker/pulls.ts`):

1. It reads each pull request that changed on GitHub in the last 14 days, and each open one.
2. It compares each with its row: its state, its merge time, whether it is a draft, and its issues. What
   changed in the last 15 minutes is left to the reads of the day.
3. It corrects each wrong row, and keeps the difference in `ops.github_differences` until the next night.
4. The database compares the issues with their pull requests (`ops.issue_pull_differences()`).

| `what` | What does not agree |
| --- | --- |
| `pull-missing` | GitHub has a pull request that the records do not have |
| `pull-state`, `pull-draft` | open, merged, closed or a draft here, and another on GitHub |
| `pull-issues` | the issues that it is for |
| `merged-not-moved` | an issue's fix merged 6 hours ago or more, and the issue's state is still from before |
| `moved-not-merged` | an issue is Verifying or Deploying, and none of its fixes merged |
| `closed-with-fix` | a pull request is open, and all its issues closed a day ago or more |

`diag.ops_github_differences()` gives them to the dashboard, which shows a line for each (`github-difference`, at
most 5), and the watch files an issue for each line. A line about an issue is there only while the two still
disagree: it leaves when the issue or the pull request moves, not with the next night. The job run is `github_compare`, with its counts
`read`, `corrected` and `differences`.

**The order against the rule.** On each read the dashboard also compares the order that the agents take
(`ops_user_issue_order`) with the one rule: an issue in it for which the rule says that a person, or nobody,
does the next thing is a wrong fact (`orderAgainstRule`, in the line `dashboard-numbers`).

Tests: `apps/web/test/pullsCompare.test.ts`, `server/githubCompareSmoke.sql`, `apps/admin/test/numbers.test.ts`.

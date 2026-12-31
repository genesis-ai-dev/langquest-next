# How the ops dashboard knows what is true

Kind: reference

Caleb Koster, with Claude, 2026-12-31. Two parts are built; each part below says its state.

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
| What the fix team takes next (`ops_user_issue_order`, `_untried`, `_plans_due`, `ops_research_waiting`) | Asks the view `ops.issues_open`, and takes the priority from the list. |

So a close on a card, by an agent or by a merge is on every page at the next read, and a job never sends
a state. `fixed_by` is the newest merge into main that is for the issue (`branch`, `title` or `fixes`,
below) since it was last opened again.

No code calls `ops_user_issue_states()` or `ops_user_issue_priorities_done()` any more, and
`ops.user_issue_priorities` is not read. They stay, with their data, until a person says that they can go.

Tests: `server/oneIssueListSmoke.sql`, `server/userIssuesSmoke.sql`.

## Pull requests in the database

State: the tables, the reader and the door are built. The pages still read GitHub on their own until the
next change.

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

**The webhook** is set by hand once, by an administrator of the repository
(https://github.com/genesis-ai-dev/langquest-next/settings/hooks): the address
`https://app.langquest.org/api/github-events`, the content type `application/json`, no secret (the decision
says why), and the events Pushes, Pull requests and Workflow runs. The door answers 403 to an address that
is not GitHub's (`hooks` in https://api.github.com/meta) and to a message about another repository.

**When it stops.** The reads leave the job run `github_pulls` when something changed or failed, and at least
each five minutes. When they stop, the dashboard's server jobs say so, as for every job.
Its counts: `read` pull requests kept, `changed` changes, `unread` answers that GitHub did not give.

Tests: `apps/web/test/pulls.test.ts`, `server/pullRequestsSmoke.sql`.

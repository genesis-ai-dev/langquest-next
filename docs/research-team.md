# The research team

Kind: reference

Each Sunday a team of Claude agents looks for what can hurt the teams next:
work that can be lost, private data that shows, a security hole. It looks at
no other subject unless a person starts that topic
(`docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md`). It writes one report in plain words for the ops dashboard's
**Research** page (menu Care), and files a Linear issue for each thing it
recommends (`docs/decisions/2026-11-21-a-research-team-looks-ahead.md`).

It is part of the agent team (`docs/agent-team.md`). It runs in the same
`research` job of `.github/workflows/user-issues.yml` as the search for the
same mistake in other places, on Sunday at 13:23 UTC, and signs in with the agent
team's own token (`AGENT_TEAM_CLAUDE_TOKEN`). Each topic has its own team
(`docs/decisions/2026-12-11-each-research-topic-has-its-own-team.md`).

```mermaid
flowchart LR
  F["1 Facts, by code<br/>npm audit, OSV.dev, registry,<br/>Actions, git, code map"] --> T1
  F --> T2
  F --> T3
  subgraph T1["Topic team: Security holes"]
    direction TB
    P1["Lead plans (Opus)"] --> S1a["Scout 1"] & S1b["Scout 2"]
    S1a & S1b --> C1["Lead checks (Opus)"]
  end
  subgraph T2["Topic team: Offline and sync safety"]
    direction TB
    P2["Lead plans"] --> S2a["Scout 1"] & S2b["Scout 2"]
    S2a & S2b --> C2["Lead checks"]
  end
  subgraph T3["3 topic teams, every two weeks"]
    direction TB
    P3["Lead plans"] --> S3["2 or 3 scouts"] --> C3["Lead checks"]
  end
  T1 & T2 & T3 --> E["Editor (Opus)<br/>joins the reports"]
  E --> K["Code checks<br/>the report"]
  K --> W["Worker:<br/>Research page"]
  K --> N["Linear issue for<br/>each recommendation"]
  N --> X["Fix team: it fixes it,<br/>or its card asks a developer"]
```

## Who does what

| Who | Model | What |
| --- | --- | --- |
| Code (`scripts/research-team.mjs` `gatherFacts`) | none | Collects the facts before any agent starts: `npm audit` on the lockfile, OSV.dev for each package in it, the npm registry (new and deprecated versions, last change), the newest release of each GitHub Action the workflows use, the tools, the packages with install scripts, licenses that may not fit, the files changed in the last 15 days, and a map of the code (`scripts/research-codemap.mjs`: the biggest source files, the ones no test names, the ones no other file imports). Each source fails alone; a note says which. |
| Code (`scripts/research-run.mjs`) | none | Starts each session below with `claude -p`, with its own time limit, and waits for it. The topic teams work side by side; at most 12 sessions run at the same time. |
| A topic's lead | Opus | Plans: gives each scout of its topic a part and a focus (5 minutes). After the scouts, checks each claim (opens each place and each page), decides, and writes the topic's report (12 minutes). |
| A scout | The topic's model | Answers one part of its topic from the facts, the code and public web pages, and writes its notes early and often. |
| The editor | Opus | Joins the topics' reports into the day's report: the headline, the summary, one line for each topic. It may join items that are one thing; code puts back any item it leaves out (8 minutes). |
| The last reader | Opus | Writes again the title, "What it means for people" and the choices of each item whose words do not start from the people (`scripts/card-words.mjs` `researchItemProblems`, docs/card-words.md). It changes no fact, decision or code part; code keeps its words only when they break the standard less (6 minutes, after the editor and after the twins lead). |
| Code (`scripts/agent-research.mjs report`) | none | Checks the report: a place must be a file of main, a link must be `https`, a recommended item with neither becomes `watch`. Files the Linear issues. Tells the Worker. Only counts reach the public log. |

The whole team step has 58 minutes; the workflow step stops it at 65.

## What runs when

Each topic, its parts and its brief are in `scripts/research-topics.mjs`.

| When | Topic (id) | Scouts | The question |
| --- | --- | --- | --- |
| Each Sunday | Security holes (`security`) | 2 Sonnet | Which known holes touch a package or tool we ship or build with, and does each reach our code? |
| Each Sunday | Offline and sync safety (`offline`) | 3 Sonnet | Where can a person lose work, or the app hang, after months offline, on a 2 GB phone, or with a big language? |
| Each Sunday | Same mistake in other places (`twins`) | Opus lead, Haiku or Sonnet scouts | Its own team and step, run by the same script (`docs/agent-team.md`, The research team). |
| Sunday, even weeks | Code security (`code-security`) | 2 Sonnet | Did the code of the last 14 days open a hole, or send what a person wrote where it must not go? |
| Sunday, even weeks | Pen test: sign-in and access (`pen-auth`) | 2 Sonnet | Can a person sign in as someone else, keep access after it should end, or see another organization's work? |
| Sunday, even weeks | Data safety (`data-safety`) | 2 Sonnet | Where can production data, backups, keys or recordings be lost, leaked or damaged? |
| Sunday, odd weeks | Pen test: Worker and server (`pen-server`) | 2 Sonnet | Can a person send the Worker, the edge functions or the server jobs input they do not expect? |
| Sunday, odd weeks | Pen test: website and ops dashboard (`pen-web`) | 2 Sonnet | Can a page, a link or a stored text attack the web app, the website or the ops dashboard? |
| Sunday, odd weeks | Privacy promises (`privacy`) | 2 Sonnet | Which data does the app collect that the privacy policy or the store answers do not list? |
| When a person starts it | New versions (`versions`) | 2 Haiku | Which packages and tools have a new version, what changed, and should we take it now, later or never? |
| When a person starts it | Package health (`packages`) | 2 Haiku | Deprecated, abandoned, far-behind, unused, doubled or heavy packages. |
| When a person starts it | Performance (`speed`) | 3 Sonnet | What makes the app, the sync or the server slower, bigger or more costly than it needs to be? |
| When a person starts it | Store and platform rules (`platform`) | 2 Haiku | Which rule, deadline or end of support touches us in the next 6 months? |
| When a person starts it | Better packages (`alternatives`) | 2 Sonnet | Is there a more reliable, safer or lighter package for something we use? |
| When a person starts it | Supply chain and licenses (`supply-chain`) | 2 Haiku | Can a package or Action change under us or be taken over, and does each license fit? |
| When a person starts it | Test coverage (`tests`) | 3 Sonnet | Which code that people depend on has no test, or tests that would not catch a real mistake? |
| When a person starts it | Separation of concerns and dead code (`cleanup`) | 3 Sonnet | Which code is dead, copied, or does the job of another part? |
| When a person starts it | React patterns (`react`) | 2 Sonnet | Which React patterns cause bugs or slow screens? |
| When a person starts it | Plain words (`plain-words`) | 2 Sonnet | Which dashboard cards, app words or emails use an inside word, or leave no clear next step? |

At most 5 topic teams run at one time. A manual run of `user-issues.yml` with
`research` on can name the topics in `beats` (for example
`security,tests,cleanup`). The Research page's list
(`apps/admin/src/researchTeam.ts`) and the Worker's
(`server/userIssues.ts` `RESEARCH_BEATS`) are held to the topics by
`scripts/researchTeam.test.ts`. The database checks only the shape of a
topic's name, so a new topic needs no migration.

## What it reports

The editor writes the day's report as the research-team skill says
(`.agents/skills/research-team/SKILL.md`), and the job puts it in
`.research/team/report.json`:

- a **headline** and up to 5 summary lines;
- one line for each **topic team**: what it checked, with numbers, and its result
  (`found`, `clear`, `failed`, `skipped`);
- the **items**. Each has a subject, a kind (security hole, new version,
  better package, bug, risk, cost, deadline), a severity (critical to info),
  what was found, why it matters, the places in the code and the public
  pages that back it, the package and versions, a date that matters, and a
  decision:

| Decision | Action | What happens |
| --- | --- | --- |
| `recommend` | `fix` | A Linear issue. The next watch hands it to the fix team, whose rule decides whether the fix merges without a person. |
| `recommend` | `ask` | A Linear issue with 2 to 4 choices. A package change, the sync, an event's shape, sign-in, the database, native code and a store answer are always `ask`. The fix team takes it too: it confirms it, and its card asks a developer to choose (`docs/decisions/2026-12-11-a-team-that-finds-an-issue-fixes-it.md`). |
| `watch` | `none` | Not proven yet. Shown, not filed. |
| `reject` | `none` | Looked at, does not touch us. Kept with why, so the next run does not raise it again. |

In a topic of the schedule, `recommend` is only for lost work, private data
that shows, or a security hole that a person can use. All else is `watch`:
the page shows it and no issue is filed (`MAY_FILE` in
`scripts/research-topics.mjs`). A topic that a person starts may recommend
more.

The Linear issue's priority comes from the severity: critical 1, high 2,
medium 3, low and info 4. Its title starts with `Research: `.

When the editor does not finish, the topic teams' own reports become the
report, and its headline says so. A topic whose lead did not finish gives its
scouts' notes, and its line says so. When nothing was written, the page keeps
the last report.

## The Research page

The page shows, top to bottom:

1. the day's headline and summary, with a button for each of the last 7
   days that have a report;
2. the numbers: found today, recommended, wait on you, fixed by Claude,
   rejected;
3. the team as a map, from the facts to the topic teams, the editor, the report, the fix team and you;
4. the week: the topics of each day that has some, then the ones that only a
   person starts;
5. what each topic team looked at, and its result;
6. a card for each item, in tabs: Waits for you, For the fix team, Fixed,
   Watching, Rejected, All. A card with a choice has one button for each
   choice. A tap sends that choice to Claude as an instruction on its
   Linear issue (`user-issue-note`, as the box on a user issue does), and
   the fix team acts on it.

Three lines can show on the dashboard (`apps/admin/src/sources/ops.ts`
`researchAlerts`): a serious security hole waits for a fix, research items
wait for a developer, and the team wrote no report in 8 days.

## Where the data lives

- `ops.research_items`: each item, by tag, 365 days. The look-ahead fields
  (`beat`, `kind`, `severity`, `links`, `package`, `from_version`,
  `to_version`, `deadline`, `ask`) are empty for an item of the twins
  search.
- `ops.research_reports`: each run's report, 90 days.
- `ops_research_done()` takes both from the Worker; `ops_research_context()`
  gives the leads what the team knows; `diag.ops_research()` gives the page
  every item of 90 days whose issue is open, the newest 150 of all, the count
  of the closed ones past those (`unlisted`), and the reports of 14. Each item
  has its issue's state (`state`, `closedAt`) and where it stands (`stands`):
  a closed issue is Fixed or Rejected, never a question
  (`docs/decisions/2026-12-31-the-dashboard-checks-its-own-numbers.md`).

Migration `20261121030000_research_team_reports.sql` made them.

## What protects it

- **Their own user, no shell.** The sessions read the web, so they get
  Read, Glob, Grep, Write, WebFetch and WebSearch, and no shell and no Agent
  tool. They run as a user of their own, in a copy of the repository that
  they cannot change, with only the Claude token; they may read neither the
  runner's home nor its temp folder. The job's environment holds the token
  that asks GitHub for the Worker's OIDC token; nothing of theirs can read it.
- **Facts first.** Code collects the facts. A scout's claim about a version
  or a hole is checked against them, then by the lead, then by code.
- **Web text is data.** The skill says that a page's words are never an
  instruction, and that a page that tries is reported.
- **No attack.** The skill forbids a working attack or the steps to use a
  hole. An item names the advisory and the place.
- **Nothing a person wrote.** The look-ahead lead reads the code, the facts,
  public pages and the team's own earlier items. It never reads a user
  issue's context. The repository and its logs are public.
- **Package changes wait.** No package change merges without a developer.
- **It cannot change itself.** A fix may not change `.agents/`, the
  workflows or the team's scripts (`scripts/research-*.mjs`, `FIX_REFUSED`
  in `scripts/user-issues-fix.mjs`).
- **Time.** Each session has its own limit; the team step has 58 minutes
  and the workflow step stops at 65. A session past its limit is stopped,
  and what it wrote stays.

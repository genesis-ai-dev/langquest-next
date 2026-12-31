# Agents that use the app

Kind: reference

Claude agents that look for problems before a person meets them, in four
groups. Once a week `.github/workflows/app-agents.yml` runs all four. Each
files at most 3 findings, with pictures, and the fix team
([agent-team.md](./agent-team.md)) takes them. No merge waits for them: they
are a signal, not a test
([why](./decisions/2026-12-31-agents-use-the-app-as-people-do.md)).

```mermaid
flowchart LR
  A[New people<br/>only a goal] --> L[A lead reads all,<br/>proposes a few]
  B[A full team<br/>weeks of work] --> L
  C[Team followers<br/>counts of real teams] --> L
  D[Problem makers<br/>hard situations] --> L
  L --> S[A second look tries to<br/>show each one is wrong]
  S --> F[Code checks the words,<br/>the week's 3 and open issues]
  F --> I[(Issue: Found by Claude)]
  I --> T[The fix team, by its rule]
```

| Group | Who acts | What it finds | What proves a finding |
| --- | --- | --- | --- |
| `new-people` | People who do not know the app and get only a goal, such as "Say Ruth chapter 1". Some read only Swahili; some read almost no words. | The screen where a person stops, a button that a person cannot find, a word that a person does not understand | Pictures of the moment, and how many people it stopped |
| `full-team` | A team that a planner invents for the week, in one or two organizations with several languages: admins, translators, reviewers and others do about 4 weeks of work | Work that stops between two people, and screens that become slower | A check by code on the other person's phone, or the times of three runs |
| `team-followers` | One agent for each real team that slowed or stopped | Why it stopped, and how we can help | The team's counts, week by week |
| `problem-makers` | Agents who write a test for each hard situation: a full phone, a wrong date, the app closed while it records | Recordings, reviews and notes that can be lost | A test that fails twice in a clean copy |

## The situation of the week

The full team has no fixed story. A planner invents each week's situation: one
or two organizations, their people, and the languages and books they work on. It
gets the list of the app's features and how often earlier runs used each, and
weaves in those used least, so that over the weeks the agents use the whole app
in ways that no script foresaw. The situation must be one that a real
translation team could at least somewhat meet, such as a village with one shared
phone or a reviewer who is online once a week. Code refuses more than two
organizations, and the second look asks of each finding whether it could happen
to a real team. The problem makers' situations keep the same rule.

## The supervisor

What the full team does goes through a supervisor
(`scripts/app-agents/people-supervisor.mjs`): a Claude that acts nobody, uses no
tool and reads each turn, with all the words that the person wrote, before a turn
that needs it starts.

| It says | When | What happens |
| --- | --- | --- |
| Go | Nearly always. A mistake, a wrong answer or a person who gives up is what the trial looks for | The work goes on |
| Correct | An agent leaves its person: a joke, nonsense, a real name, things that nobody asked for, a turn to the other organization that the story does not give | The person hears one or two sentences before the next turn, never how the app works |
| Stop | Insults, the same again after a correction, or work so spoiled that no real team could be in it | No turn starts, and the phones in use do nothing more |

It can also say that a turn does not count: then no finding comes from it. Code
stops the run without asking when the team makes an organization, more than 6
languages or more than 12 members, when the local server does not say what the
team has now, and when the supervisor gives no answer twice. Its verdicts are in
`supervisor.json`, and it has a line of its own on the page Agent sessions
(Stopped = it stopped the run).

The supervisor is the second line. What the agents can reach is closed by code,
which it cannot open: the stack is made for the run, with invented people and no
key of production; the phones' browser reaches only this machine; emails stay in
the local mail catcher; a phone does not write an email address that somebody
could have, a telephone number or a page outside the app
(`notWritten` in `e2e/agents/phone-words.ts`); and a plan with more than two
organizations is refused. The new people each have a server's world of their own
and one turn, so nobody works on with what they left. The problem makers write
tests, which run in a room with no network.

## What a finding is

Each group writes `findings.json` in its folder; `scripts/app-agents/findings.mjs`
reads it as data, in a job that runs no Claude, and files it. Code holds these
rules, whatever an agent wrote:

- At most 3 for each group a week (`MAX_FINDINGS` in
  `scripts/app-agents/groups.mjs`), counted with the days before, so a run by
  hand adds none.
- The title and the problem start from a person
  ([card-words.md](./card-words.md)). A text that is only a few words too long
  is filed as it is: a true problem is worth more than one word.
- A finding whose title an open issue has already is not filed again.
- A picture is a small JPEG or PNG of the group's own folder.

The issue has the label "Found by Claude", and a label for its group
("Agents: New people"). The watch then gives it to the fix team as any issue
that another agent found ([agent-team.md](./agent-team.md), "Issues other
agents found"): it proves the cause, and merges alone only what its rule allows.
A change of how a screen looks or works waits for a developer. A finding that
only a person can act on, such as a call to a team, has the label "For a person"
instead, and the fix team leaves it alone.

## Each session on the dashboard

The page Agent sessions of the ops dashboard, under Care, has a brief record of
each session: who the agent played, its goal, how it ended, what it did in one
or two sentences, what it used of the app, a picture, and the issue of what it
found. The newest week is open, and each earlier run is one line.

| Word | What it means |
| --- | --- |
| Done | The person reached the goal |
| Stopped | The person gave up or had no more time |
| Failed | The session itself broke, and says nothing about the app |

Each group writes the record in `findings.json`: `situation` (at most 600
characters), and in `ran` at most 60 sessions with `who` (120), `goal` (160),
`ended` (`done`, `stopped` or `failed`), `steps`, `minutes`, `did` (300),
`features` (ids of `people-features.mjs`), `finding` (its place in `findings`)
and `picture` (a file in the group's folder). The team followers write "Team C",
never the team's name, and may add `look`, the team's own page on the dashboard.

After the findings are filed, `scripts/app-agents/sessions.mjs` sends the record
through the app Worker's door `/api/agent-runs` (`apps/web/worker/agentRuns.ts`),
which lets in this workflow on main only. The script cuts each text to its
length, writes "an email address" or "a link" in place of one, and leaves out a
session with no `who`, `goal` or known `ended`; the door refuses what still
breaks a rule. A small run, or one that is not on main, checks and sends nothing.
When the step fails, the findings are filed already. Run the failed job again to
send the record: the same run takes its own place.

The database keeps the records 400 days (`ops.agent_runs`,
`ops.agent_run_sessions`) and the sessions' pictures 90 days. A group's pictures
are at most 6 MB a run; the rest are left out.

## The phone an agent holds

`e2e/agents/` has one tool for the groups that use the app
([its README](../e2e/agents/README.md)). A program owns the browser; the agent
runs one command that does what a hand does: look, tap, type, scroll, go back,
wait. Each answer is a picture of the screen and a list of what can be tapped,
as a sighted person sees it. A drawing with no words says so, because a new
person does not hear the name that a screen reader says. For a person who reads
almost no words, the words are blurred. Each step keeps its picture and how long
the app took.

## Who holds what

| Job | Reads | Holds | Leaves |
| --- | --- | --- | --- |
| `local` (new people, full team, problem makers) | A server made for the run, with invented people | The agent team's Claude token | A public artifact, kept 60 days |
| `file` | That artifact, as data | The OIDC token, for the issues door and the door for the sessions | The issues, and the record of each session |
| `followers` | Production, as `agent_reader` through the read gate ([production-reads.md](./production-reads.md)) | The OIDC token and the Claude token; its Claude sessions run as another Linux user with the second only | The issues, and the record of each session. Nothing in the log or an artifact |

The team followers read counts, versions, dates and codes. Code refuses a fact
that looks like words a person wrote, a name or an email, and Claude sees "Team
C" and not the team's name. The issue says how staff find the team on the ops
dashboard.

Nobody follows an organization that is a test. That is one that one of us
started, one where most of the work is ours, and one whose own name says so: the
words test, demo, sample or sandbox, in English, French, Spanish or Portuguese
(`TEST_NAME` in `scripts/app-agents/team-followers-read.mjs`). The database
compares the name and answers yes or no, so the name does not reach Claude or
the job. A name with "training" or "development" stays: real teams have these.
The page Agent sessions says how many were left out.

While the team's Claude plan is full no group starts. Each session leaves its
tokens as the other agents do ([agent-team.md](./agent-team.md), "The tokens
each agent uses").

## Running it

- On GitHub: run the workflow `app-agents` by hand. `group` picks one group;
  `small` does a small part and files nothing. `file_run` takes the id of an
  earlier run, starts no agent, and files what that run found and could not
  file.
- A pull request that changes the agents runs the small part of the three groups
  on the local stack. The local library has one Bible with its sound, in English
  (`npm run library:seed -- --sources`), and one study guide.
- On a developer's machine, with the local stack (`npm run db:start`) and the app
  (`bash e2e/ui-web.sh`) running:
  `npx tsx scripts/app-agents/new-people.mjs <folder>`, then
  `node scripts/app-agents/findings.mjs file <folder's parent> --dry-run` and
  `node scripts/app-agents/sessions.mjs send <folder's parent> --dry-run`.

# The agent team

Kind: reference

A team of Claude agents fixes the issues people hit in the app
(`docs/decisions/2026-11-19-an-agent-team-fixes-user-issues.md`). It is the
watch for user issues (`docs/diagnostics.md`, decisions.md 202) with five
additions: a manager for each issue, a reviewer, a rule in code that decides
whether a fix merges without a person, a record on the ops dashboard, and a
research team that looks for the same mistake in other places.

```mermaid
flowchart TD
  P[Phones, browsers, server jobs,<br/>problems sent from help mode] --> W
  subgraph run [".github/workflows/user-issues.yml (when something waits)"]
    W["Coordinator<br/>judges each problem, files it as an issue,<br/>chooses the manager's model and effort"]
    W --> M["Issue manager (one for each issue)<br/>finds the root cause, writes the fix and a test,<br/>gives a verdict"]
    M -.starts.-> F["Finder<br/>haiku or sonnet"]
    M -.starts.-> X["Fixer<br/>sonnet or opus"]
    M -.starts.-> T["Twin finder<br/>sonnet"]
    M --> C["Checks<br/>typecheck and the nearest tests,<br/>in a job with no key"]
    M --> S["Pictures (a display fix only)<br/>the screen without the change and with it,<br/>in a job with no key"]
    C --> R["Reviewer (opus)<br/>reads only the change,<br/>looks at the two pictures"]
    S --> R
    R --> G{"Gate<br/>scripts/agent-team.mjs<br/>code, not an agent"}
  end
  G -->|"small, and only our own tools,<br/>or a fault that a film shows"| A["Pull request that merges without a person<br/>guardrails, then the merge queue"]
  G -->|only one correct answer| Y["Pull request that waits one day<br/>a person can stop it"]
  Y -->|nobody stopped it| A
  Y -->|Stop it| D
  G -->|"a choice, or a place<br/>that always waits"| D["Draft pull request, or no change:<br/>waits for a person's yes"]
  A --> O["Ops dashboard, User issues:<br/>the record of each fix"]
  D --> O
  O -->|"Tell Claude what to do"| M
  G -->|"a check, the proof or the reviewer<br/>stopped it: tries 1 and 2"| M
  subgraph day ["The same workflow, one time each day"]
    L["Twins lead (opus)<br/>reads what the team fixed and each fix's change"]
    L --> SC["Scouts, side by side<br/>haiku or sonnet"]
    SC --> LC["Twins lead checks<br/>each place"]
    LC --> RC["Script<br/>checks each place, files issues"]
  end
  RC --> O
  RC -->|"every recommended item"| M
```

## Who does what

| Agent | Where | Model | It can | It cannot |
| --- | --- | --- | --- | --- |
| Coordinator | job `watch` | the action's default | read the code, write `decisions.json` | change code, change issues or the network |
| Issue manager | job `fix`, as the Linux user `fixer` ("The manager's machine" below) | `sonnet` or `opus`, effort `low` to `max`, as the coordinator chose (`manager` in `decisions.json`) | as a coding thread: any command in its own copy of the repository, the tests, the typecheck, the web export and Playwright on the local stack; start helpers; read production and the logs as `agent_reader` (`docs/production-reads.md`); search the web and open the listed sites; ask the web researcher; write a probe test that the job `check` runs | hold a key besides Claude's, use sudo or Docker, reach a host off the proxy's list |
| Web researcher | inside the job `fix`, as the Linux user `webreader`, one session per question | `opus` | search the web and open any page, answer the manager's question with the address of each page | see a file, the issue, production or this machine's servers; get a question that carries what people sent |
| Card reader | inside the job `fix`, as the Linux user `webreader`, after the manager | `opus` | read only the face of the manager's card and ask what a person cannot tell from it | use any tool, read a file, see the issue or the code |
| Probe | job `check` | none: vitest | run the manager's own test on main (with the change, when there is one) and keep its last 6000 characters for the manager's next try | hold a secret, write a cache |
| Workers (finder, fixer, twin finder, test runner) | inside the manager's run | the manager chooses for each task | what the manager can | what the manager cannot |
| Pictures | job `picture` | none: Playwright in the UI suite's local stack | run the manager's steps to a screen on main, then on main with the patch, and keep one picture each time | hold a secret, write a cache, show a person's work (the world is the suite's fixture world) |
| Reviewer | job `vet` | `opus` | read the change and the checkout, look at the two pictures, write `verdict.json` | see the issue or what a person wrote, change the patch |
| Gate | job `open` | none: `gate()` in `scripts/agent-team.mjs` | open the pull request, turn on its merge | be changed by a fix (`FIX_REFUSED`) |
| Daily reader | job `waiting-look` of `.github/workflows/linear-sync.yml`, one time each day, one session for up to 10 fixes | `opus`, effort `medium` | read the fixes that wait for a person, what main changed since, and the code; say of each whether it is still right ("The daily check of the fixes that wait" below) | use a shell or the network, write a file, see the issue or what a person wrote, change or close anything |
| Card artist | `.github/workflows/card-pictures.yml`, as the Linux user `painter`, one session per card | `opus` | read the words of one card and write its drawing as data ("The drawing on each card" below) | use any tool, read a file, see a report, the code or the network |
| Picture judge | the same job, a session of its own | `opus` | look at the drawing's image and the card's words, and say yes or what is wrong | the same; change the drawing |
| Twins lead | job `research`, one time each week, its own session (`scripts/research-run.mjs twins`) | `opus` | read the team's own words, each fix's change and the code, plan the scouts, check their places, write `report.json` | change code, see what a person wrote, run a shell, reach the network |
| Twins scouts | their own sessions, side by side, after the lead's plan | `haiku` or `sonnet`, as the lead chooses for each search | read the code, write their notes | what the lead cannot |

The skill `.agents/skills/user-issues/SKILL.md` holds each agent's
instructions ("Choosing the issue's manager", "The issue manager", "Reading
a change before it merges", "The daily check of the fixes that wait", "The
research team").

One card holds one problem, repaired everywhere: the manager fixes each place
with the same mistake in the same change, and the reviewer looks for one left
behind. `twins` names only a place it could not repair, which the research
reads the next Sunday. A different problem goes in `others`, and the job
`open` files it as an issue of its own (`scripts/user-issues-others.mjs`,
`docs/decisions/2026-12-31-one-card-one-problem-repaired-everywhere.md`).

A fix that only a phone shows (`PHONE_ONLY` in `scripts/phone-change.mjs`, or
`onPhone`) passes the check "Is the fix good?" only when a simulated phone
showed the app's code as it is in the change, with a picture before the fix
and after it (`scripts/phone-seen.mjs`). With `noPhone` it waits for a person
(`docs/decisions/2026-12-31-a-simulated-phone-shows-a-phone-fix-first.md`).

## The rule

A fix that passes its checks goes one of three ways
(`docs/decisions/2026-12-31-a-fix-with-no-choice-merges-after-one-day.md`).
The approved flow holds the rules in its check "May it merge with no person?",
and the gate finds in code which of them are true (`holdsOf`, `gate()`).

| The fix | What happens |
| --- | --- |
| Holds a choice, or touches what always waits (below) | It waits for a person's yes |
| Has only one correct answer | It merges by itself after 24 hours. A person can stop it on its card |
| Is small, and changes only our own tools: the ops dashboard, the tests, the scripts of the videos, the help documents (`OWN_PATHS`) | It merges at once |
| Repairs a fault that a film check or Fix it named | It merges at once (below) |

For the last three, **all** of these are true. The gate checks each one.

1. The manager's verdict is `fix`, or `review` for a change that is large or
   has a risk: a real bug, its cause proven, no product choice. `review`
   always takes the day.
2. The manager named the cause and the test that proves it, and the change
   holds a test. For a display fix the proof is two pictures in place of
   the test (below).
3. Neither the manager nor the reviewer says that people see or do something
   different after it, besides the fault going away (`looks`), and it changes
   no words of the app (`changesWords`).
4. The change stays in the places that may (`pathRefusal()`). What sends,
   keeps or serves the teams' work (`DAY_PATHS`: sync, a phone's storage, the
   servers' own jobs) always takes the day.
5. Typecheck and the tests nearest the change ran and passed (for a display
   fix: typecheck passed and no test failed).
6. The reviewer agrees.
7. No instruction from a developer waits on the issue. (Fix it on a
   tutorial video's card is the exception: below.)
8. No developer claimed the issue on the ops dashboard. On a claimed issue
   the team assists the developer: it still writes a fix and opens a pull
   request, but the pull request waits for that developer (reason
   `claimed`). A pull request of the team that merges without a person
   stops and waits when its issue is claimed later (the job `follow`). One
   a developer said to merge ("merge it" on the issue's card) merges by
   their word, not on its own: a claim never stops it (`claimStops`).
   Caleb Koster, 2026-11-24: "Claude fix team can suggest solutions and make
   PRs for an issue a developer has claimed, but shouldn't merge on its own."
9. Guardrails pass on the pull request and again in the merge queue
   (`.github/rulesets/main.json`). GitHub holds this, not the team.

There is no limit on the size of a change and none on how many merge in a
day (Caleb Koster, 2026-11-19: such numbers are arbitrary).

A change **always waits for a person's yes** when it touches: a migration or
anything that changes data on the server; a phone's own tables, or what a
phone saved (`KEPT_LINES`); sign-in and accounts; who may do what; an event's
shape; what phones give each other; packages; native code; build and store
settings; workflows; the agents, their scripts and their instructions;
secrets; privacy and diagnostics; store answers; `docs/decisions/`.
`MERGE_PATHS`, `DAY_PATHS`, `OWN_PATHS` and `MERGE_REFUSED` in
`scripts/agent-team.mjs` are the list, and a place that none of them names
waits too. So does a fix that needs a product choice, and one whose cause is
not proven yet (then the manager carries out a plan to prove it: below).

### The day

A fix that merges after its day opens as a pull request with its checks, as
LangQuest's GitHub App, but with auto-merge off. The time it merges is a
hidden line at the top of its body (`<!-- agent-team: merges after ... -->`,
`dayOf`), which the ops dashboard reads. The job `follow` looks each 15
minutes (`dayStep`):

- The day is over and nobody stopped it: the job turns on auto-merge.
- A person tapped **Stop it** on the card (the message "Stop it. Wait for my
  yes."), or wrote words like "show me first": the pull request becomes a
  draft that waits for a yes. "Merge it" on the card then merges it.
- Another message waits on the card, or the Worker does not answer: nothing
  merges in this run. The issue's manager reads the message first.
- A check fails or main conflicts: Claude repairs it, as below. A version with
  other code starts a new day, so a person always has the full day to stop
  what merges. One whose day was over merges when its checks pass.

A pull request in its day does not hold back new fixes, and no other one does
(`docs/decisions/2026-12-31-urgency-decides-which-fix-starts-first.md`).

### Display fixes

Caleb Koster, 2026-11-19: "agents can change ui things on their own if its
an obvious bug fix, like words getting cut off on small buttons. But things
that change the appearance or user experience/navigation should wait on a
dev."

| The fix | What happens |
| --- | --- |
| Repairs what is plainly wrong on a screen: words cut off, parts that overlap, text out of its box | It can merge without a person, after its day |
| Changes the appearance as designed, the user experience, the navigation, or what the words say | It waits for a developer |

A change that waits for a developer still comes as the change the manager
recommends, with the screen before and after it. The issue's card shows the
two pictures and a **Merge** button: the developer looks, and one tap
approves the change ("merge it"). Caleb Koster, 2026-12-04: keep the rule
above, and "a dashboard card should show the before and after images and
await approval from a dev"
(docs/decisions/2026-12-04-the-issue-manager-writes-the-card.md).
Since 2026-12-15 every fix that waits on a developer has the button, named
"Merge pull request N", with or without pictures, under the manager's line
"What the fix changes" for people
(docs/decisions/2026-12-15-every-fix-card-says-what-changes-and-can-merge.md).

A display bug has no unit test, so its proof is a picture of the screen
before the fix and one after it. The manager runs the steps itself on its
own machine until they reach the screen, then writes them as one Playwright test (`picture.spec.ts`, beside
`fix.json`, never part of the change) that calls `takePicture`
(`e2e/ui/picture.ts`). The job `picture` runs those steps on main, then on
main with the patch. The reviewer looks at both pictures, and agrees only
when the first shows the bug, the second shows the same screen without it,
and nothing else changed. The gate wants both pictures
(`gate()`, `verdict.display`). They are JPEG files of at most 150 KB, kept
with the record and shown on the issue's card.

### Fix it on a tutorial video's card

An admin can say Fix it on a tutorial video's suggestion whose fix is in the
app, and the video fix run hands one over itself when it finds that the cause
of a change a person accepted is in the app
(`docs/decisions/2026-11-21-fix-it-sends-a-video-suggestion-to-the-agent-team.md`).
Its instructions are kept with `go`. The admin's word is the yes for that one
fix: rule 7 does not hold it, nor does rule 3 for the words of the app, and
every other rule still does. So it merges with no person only when it changes
app screens or words, the dashboard, the core and tests, its cause is proven
and it does only what was asked, a test or the two pictures prove it, and the checks and
the reviewer pass. It waits for the admin when they ticked "Ask me before it
merges", when an instruction on the card asks that in words (`saysAskFirst`),
or when the manager says `askFirst` in `fix.json`. A repair of such a fix
(below) keeps `go`. After the merge, the video fix run films the video again.

### A fault of the app that a film check finds

Claude's nightly look at the tutorial films hands a fault of the app to the
team with no person
(`docs/decisions/2026-12-22-film-checks-hand-app-faults-to-the-fix-team.md`),
and so does the video fix run for a change Claude accepted itself. The
instruction on its issue is Claude's own (`ops.user_issue_notes.claude`).

| What the film shows | What happens |
| --- | --- |
| A plain fault: a part covers another, words are cut off, a shape is wrong, the code joins words wrongly | The team fixes the app. The fix merges with no person on the same rule as after Fix it, while the approved flow says so ("The approved flow") |
| A choice about appearance, user experience, navigation or meaning | The team writes the change it recommends. It waits on the card with a Merge button |
| Sync, a phone's storage, the servers' own jobs, or a large change | It merges after its day |
| Something the rule never merges alone (the database, sign-in, permissions, privacy) | It waits for a developer |

It differs from an admin's instruction in three ways. The team takes at most
one in a run, after what people sent (`FILM_FAULTS_MAX`). The team tries it
up to the flow's tries by itself (`ops._note_tries`). And its words change nothing in
the issue, close no draft and teach the team no rule.

A developer can also merge a draft fix from the ops dashboard: write "merge
it" in the box on the issue's card. The manager then says `approved`, and the
draft pull request merges when its checks pass.

That "merge it" stays with the issue
(`docs/decisions/2026-12-31-a-merge-it-stays-with-the-issue.md`). When Claude
must change the code after it (main changed the same files, a check is red),
the fix still merges with no second "merge it", as long as it does the same
thing for people:

1. The step before Claude finds the version the person said yes to, on the
   fix's branch at that time (`mergeSaidAt`, `approvedVersion`), and keeps it
   where the manager cannot write. The manager gets it as `mergeSaid`.
2. The manager says `approved` when the new version does the same thing.
3. The reviewer compares the two versions, and looks for anything of main
   that the new one takes back. Typecheck and the tests must have run
   (`gate()`, `again`).
4. The change goes on the pull request as LangQuest's GitHub App, so its
   checks start, and it merges when they pass.

When the fix now does something different, it waits, and the card says what is
different. The word ends when the fix is in main, when a person writes "don't
merge" or "show me first", or when a person closes the pull request.

An instruction can ask only for proof: "prove the cause and the fix". When
the manager proves either and changes nothing, its card (with `causeProof`
and `proven`) still goes to the issue's record, with the draft fix that
waits, or with the pull request a person already merged (`provedRecord` in
`scripts/user-issues-fix.mjs`). Before 2026-12-16 such a proof reached only
the answer, and the card still said "not proven".

An instruction can also change the issue: its status, priority
or title, a comment, or the issue it duplicates. The manager decides from
what the admin means, with no list of words, and writes the changes in
`fix.json` (`linear`, checked by `linearChanges`). The job `open`, which
may change issues, makes them on this issue only, and only in a run with
an admin's instruction, so what people reported cannot ask for one. Claude's
answer on the card starts with what the change did or was refused (`linearAsked`).
The deploy's statuses (Deploying, Verifying, Outage) stay with
`linear-sync.mjs`.

An admin's message is not always an instruction. The manager first reads
what it is (a question, a change to make, a fact, a choice), names it in
its own words, and writes the steps it takes to `.user-issues/steps.json`,
again as each step starts and ends. `scripts/user-issues-steps.mjs`, started
before Claude, sends the file to the Worker when it changes, and the card
shows the steps live in the place of the manager's stage. A question gets an
answer and no change; when the answer finds a change to make, `offer` names
it and the card shows "Make this change". When the admin asks to take the
draft fix back, `closeDraft` makes the job `open` close its pull request, if
it is still a draft
(docs/decisions/2026-12-14-claude-chooses-the-steps-for-each-message.md).

## The approved flow

Which stage comes next, who takes an issue, what merges with no person, the
tries and the time limits are in one file, `scripts/flow.json`. The map
**Videos and issues map** on the ops dashboard draws that file, so the map
shows what the team really does (`docs/stage-map.md`, "The flow runs the
agents"; `docs/decisions/2026-12-24-the-approved-flow-runs-the-agents.md`).

| To get this | Change this in the flow |
| --- | --- |
| Each fix waits for a developer | "May it merge with no person?" sends all other work to "a person looks" |
| A fix that passes the rule merges after one day, as now | The same check sends all other work to "It waits one day" |
| Fixes wait a longer or a shorter time before they merge | The time limit of "It waits one day" |
| The team writes no fix, and the watch still files issues | "Claude finds the cause and writes the fix": at most 0 issues at each start |
| A fault that a film check found waits for a developer too | Move its rule in "May it merge with no person?" to "a person looks" |
| More or fewer tries, minutes, fixes at a time, or fixes that may wait | The settings of that stage |

Only a pull request changes the file, and no fix of the team may touch it.

## The record on the ops dashboard

Each issue's card on **User issues** has a line **Claude**: what the team
decided (it merges without a person, or the reason it waits), then what
changed, the cause, the test, what the reviewer said, the same mistake in
other places, the manager's model and effort, and the run. A display fix
shows its two pictures, Before the fix and After the fix. The tab **Fixed
by Claude** holds each fix that merges, or merged, without a person. A
screenshot or picture that a person sent with the problem is on the card,
for a signed-in admin only.

The record is `ops.user_issue_fixes` (migration
`20261119234117_user_issue_fix_record.sql`), written through the Worker's
door `/api/user-issues` (`fixes` in `server/userIssues.ts`), read by
`diag.ops_user_issue_fixes()`. Its words are Claude's own, as in the public
pull request: never what a person wrote.

A pull request that merges without a person carries the label `agent-merge`;
one that waits, `agent-waits`.

### A Claude thread watches and steers a fix

A developer can ask one of their Claude threads to watch the team work on
an issue and to steer it, as an admin does from the card
(`docs/decisions/2026-12-14-a-claude-thread-steers-the-fix-team.md`). The
thread runs:

- `npm run fix-team -- watch LAN-12`: the issue's last notes (an admin's or
  a thread's), what Claude read each as and its steps, live; the runs of
  `user-issues.yml` that wait or work, and the step each job is on; the
  team's last fix record; and its pull request with its checks.
- `npm run fix-team -- note LAN-12 "words"`: dispatches
  `fix-team-note.yml`, which sends the words to the Worker
  (`POST /api/user-issues?note=1`, only that workflow, only a run started by
  hand). The Worker keeps them as a note of the GitHub login that started the
  run (`ops.user_issue_notes.thread`). The script then starts
  `user-issues.yml` when no run of it waits or works. The manager gets the
  note as an instruction with `from: thread`; the card shows "Claude thread
  of <login>". A thread's words never count as "merge it". They are public
  in the run, as a pull request is: never personal data.

Claude's transcript is never in the job's public log, so what the thread
judges is the steps Claude chose, the fix record, and the change itself.

### The manager writes the card

The watch writes an issue's card (its title and the lines Wrong, Known and
Next) when it files the issue, before anyone reads the code. The manager
writes the card again once it knows the cause (`card` in `fix.json`), in
the order of a report: who saw what and where (`context`), what is wrong and
what they expected (`problem`), the cause (`known`), and the fix
(`solution`). Its card replaces the watch's lines on the dashboard
(`withCards`) and, on an issue the watch filed, the watch's summary and
title. The fix record keeps the newest card (column `card`,
migration `20261204170000_user_issue_fix_card.sql`): a record with none
keeps the last. Caleb Koster, 2026-12-04, on
[LAN-381](https://linear.app/frontierrandd/issue/LAN-381): "the general
description overall makes no sense and assumes I know what the issue is
before explaining it"
(docs/decisions/2026-12-04-the-issue-manager-writes-the-card.md).

Each card also shows its **Steps**, the oldest first: the watch filed it,
each try (with the reads of the field diagnostics, the production database
and the logs it ran first), each plan, the fix and the reviewer, the merge
and the issue's state, each with its run. The steps of a run on an admin's
instruction show under the instruction. Triggers on the issue's tables keep
them in `ops.user_issue_steps` (migration
`20261124193000_user_issue_steps.sql`), so the team's scripts write nothing
more (docs/decisions/2026-11-24-each-issue-card-shows-its-steps.md).

### The team learns from the admins' answers

When an admin tells Claude what to do on an issue, the manager writes one
general rule from those words (`lesson` in `fix.json`). The Worker keeps it
in `ops.agent_lessons`. Every later run of the manager starts with `choices`
in `issue.json`: the newest rules, the last instructions on any issue with
Claude's answers, and the issues an admin closed on the dashboard. The
manager predicts the admin's choice from them, and says "I chose …, because
you …". The Issues page lists the rules under "What Claude learned from your
answers", with Remove on each. A rule never makes a change merge without a
person (docs/decisions/2026-12-04-the-agent-team-learns-from-the-admins-answers.md).

### Outside sources

The manager checks a cause against the source a screen reads, through the log
gate: `--logs bible-brain` reads Bible Brain, as our route gives it to a
phone and, with `raw=true`, as Bible Brain holds it (docs/production-reads.md,
Outside sources). The team has no open web.

## Every try ends with a result

The job `open` writes one record for each try, so the card's last step is
never "started a try":

- A fix with a pull request: the record names it.
- GitHub refuses to open the pull request: the record says so (no change,
  reason `app`, with GitHub's answer), and the plan tries again in 6 hours.
  The branch stays, and the issue has a link to open it by hand.
- Claude's change has parts a fix may not have. The empty files that
  Claude Code's own command sandbox leaves (`.env.development`, `.npmrc`,
  `yarn.lock` and others, in any folder) are left out with no word. A
  change to a path a fix may never change (`FIX_REFUSED`) is left out too;
  the rest of the fix goes on as a draft a developer reads, and the card and
  the pull request start with what was left out (`partsLeftOut`,
  `leftOutSaid`). Before 2026-12-14 one such file cost the whole fix.
- The helpers that run as root (the phone helper) never write into the
  checkout's `.git`: the phone helper keeps its git objects in a folder of
  its own, and the step that saves the fix first gives `.git` back to the
  job's user. Before 2026-12-14 a phone check made that step fail, and the
  whole fix was lost.
- A new fix's branch is one commit on main as it is when the job `open`
  runs, not on the job's own checkout, which can be an hour old: GitHub
  reads a new branch against main and refuses the workflow's push of one
  that seems to change workflow files (`newFixCommit`; 2026-12-15).
- The workflow still does not keep the fix (it is too big, or a path is
  odd): the record says why in a person's words (reason `paths`), and the
  plan hands the fix back to Claude with the reason at the next run, up to 3
  tries in all, with no admin's message (`refusedAgainOf`).
- A new try finds the issue's branch with no open pull request: its fix
  takes the branch's place, and the job opens the pull request again. With
  an open draft fix, the new change goes on that draft.
- The workflow loses the try's work: the fix job stops before it saves the
  change (it then hands `open` a result that says so, with the instructions
  it took: `fix-lost`), or a step of `open` fails before the Worker heard of
  the try. The record has reason `app`, the card and the instruction's
  answer say in a person's words that the system lost Claude's work and
  that Claude did nothing wrong (`lostSaid`), and the plan hands the fix
  back to Claude at the next run, up to the flow's tries (`lostAgainOf`). Before
  2026-12-15 such a try showed an older try's verdict ("a person must
  decide"), a plan to "prove the cause", and "Claude wrote no answer".
- A run that a person or GitHub cancelled writes nothing. After 4 hours, the
  card says "No result came back from this try" under it.

## When a new fix does not pass

Caleb Koster, 2026-12-11: a team that finds an issue keeps going until it is
fixed, or it used all its tries (the stage `fix` of `scripts/flow.json`); only then does it need a developer
(`docs/decisions/2026-12-11-a-team-that-finds-an-issue-fixes-it.md`).

A new fix that a check (typecheck or the tests near the change), its proof
(no test) or the reviewer stopped gets no pull request yet. The job `open`
writes a record with no change and a plan: "Claude writes the fix again
(try 2 of 3)", with the gate's or the reviewer's words and the last lines of
what failed (`checks.txt` from the job `check`). The watch hands the issue
back at the next run (at least 2 hours after the last try), and the manager
writes the whole fix again from main. After the last try the fix waits for
a developer as a draft, and its reason says how often Claude wrote it.
`retryOf()` and `fixTryOf()` in `scripts/agent-team.mjs` decide it, in code.
A fix with an instruction or a claim waits for its developer at once. Each
try is a step on the issue's card.

## When a fix does not get into main

Trivial fixes often fail on the way into main: a flaky test, a removal
from the merge queue, a conflict with a newer main. A developer does not
hear about these. Claude tries to get the fix into main, up to the tries of the stage `merge`;
only then does the pull request wait for a developer (Caleb Koster,
2026-11-20). This applies only to a pull request that merges without a
person, which the gate let through.

A new commit on a fix's branch (a change after an instruction, or one to get
the fix into main) always holds the change on main as it is at the push:
the script fetches main again and merges the change with it (`onMainNow`).
On 2026-12-04 a commit built on the main its job had checked out, older than
the main a person had merged into the branch, took PR 923 out of main when
the LAN-220 fix merged. When the change does not merge with main as it is
now, nothing is pushed, and the try ends as one that failed.

```mermaid
flowchart TD
  F["Job follow, first in each run<br/>open pull requests with agent-merge"] --> Q{What is wrong?}
  Q -->|nothing, or checks still run| N[Nothing]
  Q -->|"checks failed, and the branch<br/>is behind main"| UP
  Q -->|"checks failed, first time,<br/>with main as it is now"| RR["Run the failed jobs again<br/>(a flaky test)"]
  Q -->|checks failed again after either| FX
  Q -->|conflict with main| FX["Back to the issue's manager<br/>with the failed jobs' logs:<br/>it changes the code"]
  Q -->|out of the merge queue,<br/>or no merge in 24 hours| UP["Merge main into the branch<br/>and turn auto-merge on again"]
  FX --> G{"The same gate"}
  G -->|merges| P["The App pushes the change:<br/>checks and the merge queue again"]
  G -->|waits| D
  RR & UP & P --> T{"All tries used?"}
  T -->|no| F
  T -->|yes, and still not in main| D["Draft that waits for a developer<br/>label agent-waits, record on the ops dashboard"]
```

- Each action is one try. The pull request's body keeps the count in a
  hidden line (`<!-- agent-team: try 2 rerun ... -->`), which
  `triesOf()` in `scripts/agent-team.mjs` reads; `nextStep()` decides the
  action, in code.
- A check can fail for a reason that is in the older main it ran with, not in
  the fix, and a rerun uses that same main. So failed checks on a branch that
  is behind main get main merged in first (`behindMain()`); only when they
  fail again does the manager change the code.
- GitHub can start the checks two times for one commit, and the second run
  cancels the first. Claude does nothing while a run for the commit goes on
  (`checking`): a rerun of the first cancelled the second, and the pull
  request stood still with all tests green (PR 1737).
- A change by the manager goes through check, pictures, reviewer and gate
  as a new fix does. The gate reads the whole fix against main, so the
  rule is the same. LangQuest's GitHub App pushes it, so its checks start.
- The manager reads the logs of the failed jobs. It never skips or weakens
  a test; when the failure is not the change's (it also fails on main, or
  the runner failed), it changes nothing and the pull request waits.
- When the flow starts no fix, or without `AGENT_TEAM_CLAUDE_TOKEN`, a pull request that
  needs a change waits for a developer at once.
- At most 2 pull requests a run go back to the manager; they do not take
  the room of new issues (`FIX_MAX`).

## The daily check of the fixes that wait

A fix can wait for a person's yes for days, and main moves on. On 2026-12-31,
3 of 28 fixes that waited had a fault that only showed when somebody read them
again. So Claude reads each one again, one time each day, at 10:40 UTC
(`docs/decisions/2026-12-31-each-waiting-repair-is-checked-each-day.md`). Not
after each merge: that would use much more of the Claude plan.

```mermaid
flowchart TD
  L["Job waiting, each day, code only:<br/>the pull requests that wait,<br/>what main changed since the last check"] --> Q{"What does code see?"}
  Q -->|"nothing new on main"| N["Nothing. No Claude"]
  Q -->|"a conflict with main"| R
  Q -->|"its issue was repaired<br/>by another pull request"| X["The pull request closes,<br/>and says which one"]
  Q -->|"main changed"| C["Job waiting-look:<br/>Claude reads up to 10 fixes<br/>in one session"]
  C -->|correct| N2["Only a hidden line"]
  C -->|"repair: a fault now"| R["Job follow: back to<br/>the issue's manager"]
  C -->|"simpler: a better way now"| R
  C -->|"gone: another change<br/>took the problem away"| P["Job prove: a proof<br/>closes the issue, or not"]
  R --> V{"Does the new<br/>version pass?"}
  V -->|yes| W["The same pull request, new code.<br/>It waits for a person, or for its day"]
  V -->|no| K["The fix stays as it was,<br/>and the card says why"]
  P -->|proven, next day| X
```

- **Which ones.** Each open pull request on a branch `user-issue/<issue>` that
  is a draft, or that merges by itself only after its time. One that a person
  said to merge is the work of the job `follow` (above).
- **Code first** (`scripts/waiting-fixes.mjs list`). It reads the issue's
  state, asks git whether the fix still merges, and lists what came into main
  since the last check. A merge that only repairs the lines of a tutorial film
  does not count. When nothing else changed for a fix, no Claude reads it. A
  conflict is a `repair` with no Claude.
- **One session reads them together**: up to 10 fixes, a second session only
  above that, 3 at most, 25 minutes each. While the Claude plan is full nothing
  is read, and the fixes come back the next day. A fix whose finding is missing
  or does not pass the check in code comes back too.
- **The record** is in the pull request's text: a line that a person reads
  ("The daily check, 2026-12-31 (a fault): ..."), and a hidden one,
  `<!-- agent-team: checked <time> <main's commit> <finding> -->`, with which
  the next check starts. A `correct` fix gets only the hidden one.
- **`repair` and `simpler`** go back to the issue's manager at the next run of
  `follow` (`handFound`), in the room that the pull requests on their way to
  main leave (`REPAIR_MAX`), one time for each check
  (`<!-- agent-team: again 1 <time> -->`). Not while a developer holds the
  issue, and not while a person's message waits: that goes first. The manager
  gets what the admins wrote on the issue before.
- **The new version** goes on the same pull request, and the rule reads it as a
  new fix: with no choice in it, it merges after a day. One that a person
  stopped or wrote about on its card stays a draft and waits for their yes,
  except by the rule of a "merge it" that still stands. A version that fails its checks, or that the reviewer refuses, never
  takes the old one's place: the fix stays as it was, and the card and the pull
  request say what happened. After the tries of the stage `fix` in all, Claude
  writes that fix no more, and the card asks a person to read it.
- **`gone` closes nothing by itself.** Code checks that the change it names came
  into main after the fix. Then the job `prove` proves it as any merge that may
  have fixed an issue. When the issue is done that way, the next daily check
  closes the pull request and names the one that repaired the problem.
- **A fix that would merge by itself after its time** stops first when the
  check found anything (`stopFound`): it becomes a draft, and the card says why.
- Each finding that needs work is a step on the issue's card. By hand: run the
  workflow `linear-sync` with the mode `waiting`, and with `try` it only prints
  what it would do.

## When the cause is not proven yet

Caleb Koster, 2026-11-21: a card that ends with "the cause was not proven"
asks a developer for the obvious answer, "then prove it". The manager must
prove the cause itself, or propose a plan that proves it and carry the plan
out (`docs/decisions/2026-11-21-the-issue-manager-proves-the-cause-or-carries-out-a-plan.md`).

```mermaid
flowchart LR
  M["Issue manager"] -->|cause proven| F["Fix with a test<br/>(the rule above)"]
  M -->|not proven yet| N["next: what Claude does,<br/>and in how many hours"]
  N --> P["Probe: the manager's test,<br/>run on main in job check"]
  N --> Q["Read production again<br/>when more records come"]
  N --> T["A timing in the app<br/>(waits for a developer's yes)"]
  P --> B["The watch hands the issue back<br/>at that time, with the probe's output"]
  Q --> B
  T --> B
  B --> M
  M -->|a person must choose| D["decision: what the developer chooses"]
```

1. The manager reads production first (read only, as `agent_reader`), and
   follows the code from where the numbers point. It reads in its own run,
   through the relay the job starts before Claude (`docs/production-reads.md`,
   "Reads while Claude runs"). A read whose answer is not there yet goes in
   `next.reads`, and the next try starts with its answer in
   `.user-issues/reads.json` ("The fix team's reads").
2. When it has no proof, `fix.json` holds `next` (`nextOf` in
   `scripts/agent-team.mjs`): `do`, what Claude does next, in a sentence;
   `steps`, the whole plan; `inHours`, from 0.25 to 168; and `probeAt`, the
   test folder of a probe. A manager that wrote no `next` (or whose job
   failed) gets a default one: it tries again at the next run (`planNext`).
3. A probe (`.user-issues/probe.test.ts`) runs in the job `check`, which
   holds no key, on main with the change when there is one. Its last 6000
   characters go with the record (`ops.user_issue_plans.probe`), never to the
   dashboard or the pull request.
4. A timing the plan needs is a change to diagnostics, so it waits for a
   developer (`review`). The card says so, and what Claude does after the
   merge.
5. The watch reads `ops_user_issue_plans_due()` each run and hands each
   issue whose time came back to the fix jobs, in the order of "Which issue
   Claude takes first", while `FIX_MAX` has room. `issue.json` then holds `plan`: the last plan, its
   tries and what the probe printed.
6. The issue's card says what Claude does next and when, never only "not
   proven". A comment on the issue says the same.
7. Each hand-back counts one try, and the issue waits at least 2 hours
   before the next, also when the run's job failed and wrote no plan. A try
   an admin's instruction started does not count. After `PLAN_TRIES`
   tries the timer stops (`next_at` is `infinity`): only a new fact starts
   the next try, one at a time: a merge check finds that a merge did not
   fix it ("still" or "not"), or an admin sends an instruction. A failure
   that comes back is no new fact: it counts as one of the tries
   (`ops.user_issue_tries.backs`), and it hands over no issue whose plan
   stopped (2026-12-21: LAN-517's job failed every 12 hours and went to the
   fix team 9 times). The card says "Claude stopped after" and the number of tries,
   what Claude found and what it needs (docs/decisions/2026-12-17-prove-once-before-the-merge.md).
   A record with a fix, a decision or no plan removes the plan.
8. A manager whose run ended before it wrote `fix.json` gave no verdict.
   The card says so (never "did not prove the cause"), and the watch runs
   the manager again. The job log's step "How the manager's run ended"
   says how it ended, its turns, the tools it was refused and how many
   workers it left in the background, and nothing that Claude or people
   wrote. When `fix.json` is missing, the step "The manager writes its
   verdict" goes on in the same session once, to write it.
9. A card never ends at "a developer decides" alone. With no plan, it says
   what Claude found: "Claude found no bug" with the reason, "Claude needs
   your choice" with the choice, or the gate's reason with Claude's words.
10. A card asks a person only for what a person must do, in words an admin
   who does not know databases or code understands: no table, setting,
   file, token or SQL. A read of production is never a choice for a
   person: the manager names it in `next.reads`. The choices Claude asked
   for before 2026-11-24 06:00 UTC come back to the fix team once (`again`
   in "Which issue Claude takes first")
   (`docs/decisions/2026-11-24-a-card-asks-only-what-a-person-must-do.md`).

## Which issue Claude takes first

Each run hands at most `FIX_MAX` (3) issues to the fix jobs. First go the
team's pull requests that did not get into main (room of their own), then
the issues with an admin's instruction. Then one order holds every other
issue that waits for the fix team: the new issues, the plans whose time
came, the research's, the issues Claude never tried, and once each the
choices Claude asked a developer for before 2026-11-24 06:00 UTC (`again`)
(`ops_user_issue_order()`, `orderToTake()` in `scripts/user-issues-fix.mjs`).
A problem that a person sent from help mode in the app goes before the
other issues of its urgency, also when the watch added the report to an issue it filed for
another kind (`sent`;
`docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md`).
An open issue whose failure came back goes before the other issues of its
urgency (`back`), once for each time the watch keeps its logs after the fix
team last had the issue ("The logs of the moment" below), at most 3 times in
a row and never once its plan stopped: only an admin's instruction or a
merge that did not fix it starts it again
(`docs/decisions/2026-12-17-prove-once-before-the-merge.md`, amended
2026-12-21).

The most urgent issue goes first (`mostUrgentFirst()`), by the issue's
priority: Urgent, High, Medium or none, Low. How many pull requests wait for a developer never holds an issue back
(`docs/decisions/2026-12-31-urgency-decides-which-fix-starts-first.md`). A
fault that a film check found starts after what can hurt the teams (Urgent or
High) and what people sent (unless it is Low), at most one in a run (`filmsToTake()`,
`docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md`).
Issues of the same urgency keep the Worker's order: what a person sent, then a
failure that came back, then the strategist's plan, then the most people of one of its kinds in 7
days, then how many kinds point to it, then how many places the research found
with the same mistake, then times, then the oldest. The order
is asked of the issues list itself (`ops.issues`), so a developer who changes a
priority on the Issues page changes the order at the next run, and an issue of
the research comes back at its time as each other one does.
The run that files new issues reads the order again after it files them, so a
new urgent issue goes first at once. The job log says each issue's place and why. The Overview's
"On its way" shows the next run's issues in this order with the same why
(`diag.ops_user_issue_order()`).
(`docs/decisions/2026-11-22-the-fix-team-takes-the-most-important-issue-first.md`)

### The strategist's plan

Some issues that wait have one cause: three pull requests changed the same
file on 2026-12-15 for three issues. So a strategist plans the issues that
wait before the fix team takes them
(`docs/decisions/2026-12-16-a-strategist-plans-the-fix-teams-issues.md`,
copied from the strategist of the prayer-robin app).

1. The watch's step `fetch` says whether a new plan is needed
   (`needsPlan()` in `scripts/user-issues-plan.mjs`): two or more issues
   wait, and there is no plan, or the plan is 24 hours old, or an issue
   that waits is not in it and the plan is 2 hours old.
2. The step "The strategist plans the issues that wait" calls Claude
   (Sonnet) once, with no tools, no settings and no MCP servers. It reads
   only each issue's title, the first lines of its card and the order's
   facts. It writes groups: the issues that look like one cause, the lead
   to fix first, a short area ("uploads"), and its guess of the cause.
   Every issue is in one group; an issue alone is a group of one. It also
   names at most 5 issues that can hurt the teams (`teams`): work can be
   lost, a person cannot do the work, or the app says that work is safe when
   it is not. The watch sets their priority to High once, with a comment on
   the issue (`raiseForTeams()`). A priority that a person sets after that
   stays.
3. The Worker keeps the plan in `ops.user_issue_strategies` (30 days). The
   order reads the newest plan younger than 36 hours. Inside each
   urgency, the plan's groups go in the plan's order, the lead first.
4. `orderToTake()` takes at most one issue of a group and one of an area
   in a run. It takes none of a group while another of it is in work:
   handed to the fix team in the last 12 hours, or In Progress or In
   Review (`held`).
5. The manager gets the issue's group in `issue.json` (`group`), with the
   other open issues' titles. It proves for each whether its change takes
   that problem away too, and names in the pull request only the ones it
   proved (skill user-issues, "When the issue is in a group of the
   strategist's plan").

The plan is a guess from titles. It changes only the order, what goes
together in one run, and that one raise of a priority. The issues get no parent issue from it: a parent issue
comes only after the fix team proves a shared cause. A failed call, or a
plan the Worker refuses, leaves the order as it was. The job log shows
only ids and counts; the plan's words are in the database
(`diag.ops_user_issue_strategy()`).

## The logs of the moment

The Worker logs keep 24 hours, and the fix team can come to an issue days
after the failure. So the watch reads the logs at the moment it sees a
failure, and the database keeps them with the kind for 30 days
(`docs/decisions/2026-11-25-the-watch-keeps-the-logs-of-the-moment-a-failure-starts.md`).

```mermaid
flowchart LR
  W["The watch, when something waits"] -->|"a kind for Claude now"| L["Step: the logs of the moment<br/>(log gate, as agent_reader)"]
  W -->|"an open issue's job or ops line<br/>fails again now"| L
  L --> K["ops.user_issue_logs<br/>(30 days, personal data out)"]
  L -->|"evidence.logs"| C["Claude looks"]
  K -->|"back: goes first"| O["The order"]
  O --> F["Fix team: issue.json evidence.logs<br/>(logs-kept.json)"]
  K --> F
```

1. The step "The logs of the moment" (`scripts/user-issues.mjs logs`) runs
   after "What is new" and before Claude, with the job's OIDC token. It
   reads, as agent_reader, through the log gate (`docs/production-reads.md`):
   - the errors and the warnings of every Worker, and Supabase's Postgres
     and API errors, of the last 2 hours (`MOMENT_READS`): once a run, the
     same for every kind;
   - a day of the Worker logs that name the kind, for a server job (its
     name) or a Worker route (`logsSearchOf`);
   - what the watch saw: a job's last run and error class, an ops line's
     words (`watch`): the error text.
2. It does this for each kind Claude looks at now (`new`), and for each
   open issue whose server job or ops line fails now while the watch does
   not hand it to Claude (`back`, `ops_user_issue_back()`): looked at in
   the last 7 days, with no logs kept for that kind in 12 hours. At most
   20 kinds a run, the `back` ones first.
3. The Worker keeps them (`POST /api/user-issues?logs=1`,
   `ops.user_issue_logs`). The log gate already took emails, IP addresses,
   phone numbers, tokens and long values out; the script
   and the Worker take them out again with the same `maskLogLine`
   (`scripts/watch-model.mjs`, which also takes an address with a letter
   outside ASCII before the @). No log line goes to
   an issue, a pull request or the job log, which says counts and keys only.
4. Claude in the watch reads them in `evidence.logs`. The fix team reads
   every save of the issue's kinds, the newest first, in
   `.user-issues/evidence/logs-kept.json` (`GET /api/user-issues?logs=LAN-12`,
   `ops_user_issue_logs_of()`), named by `issue.json` `evidence.logs`.
5. A `back` issue goes first in the order at the same run (the step `file`
   reads the order again), and its issue gets a comment that the
   failure came back (`backComment`). A failure that stays gets its logs
   kept again after 12 hours, and goes to the fix team again then.

A failure on a phone (an error, a sync or a download) keeps its records in
the phone's diagnostics, which the fix team reads anyway; only the kinds
Claude looks at get the logs of the moment.

## Issues Claude never tried

Each run hands at most `FIX_MAX` (3) issues to the fix jobs, one after the
other, in the order above. The open issues Claude never tried are in it:
no fix record, and no run handed them over (`ops_user_issue_untried()` has
the same rule). Each run tells the Worker
every issue it handed over (`tried`, kept in `ops.user_issue_tries`), so an
issue is not tried twice this way, and the ops dashboard knows when Claude
started on it. An issue a developer has In Progress or In Review
is left alone, and so is one whose fix is merged (Deploying, Verifying). An issue whose try gave no record comes back only on an
admin's instruction from its card
(`docs/decisions/2026-11-21-on-its-way-says-what-happens-next.md`).

The Overview's "On its way" shows the next run's issues and how many wait
after them; an issue where Claude stopped, or whose draft fix waits to be
read, is under "This week, you decide".

## Issues other agents found

Other agents file issues that the fix team did not take: the
nightly phone tests (`scripts/phone-tests.mjs`) and the nightly web tests
(`scripts/nightly-report.mjs`) file each failing flow or test, titled
`Nightly: <flow or test> [<phone or browser>]`, and Claude files what it
finds while it does other work with the label "Found by Claude"
(`FOUND_LABEL` in `scripts/watch-model.mjs`; Ask Claude's answers file them,
`docs/decisions/2026-12-15-ask-claude-sends-what-it-finds-to-the-fix-team.md`;
the map's chat files what a person sends from it, with an instruction,
`docs/stage-map.md` "Send to the fix team"; the agents that use the app as
people do file at most 3 findings of each group a week, `docs/app-agents.md`).
Before 2026-12-15 nothing more
happened: the fix team takes only the issues the watch knows, so they waited
for a developer
(`docs/decisions/2026-12-15-nightly-test-failures-go-to-the-fix-team.md`).

```mermaid
flowchart LR
  N[Nightly report: Nightly: flow phone<br/>Claude: label Found by Claude] --> L[(Issues)]
  L --> W[The watch reads<br/>these open issues]
  W --> K[A kind nightly:LAN-x or found:LAN-x,<br/>filed under that issue]
  K --> O[The order: never tried]
  O --> F[The issue manager:<br/>proves the cause, fixes]
```

- **Each run reads them** (`agentIssues()` in
  `scripts/user-issues-linear.mjs`, one read), and `agentIssuesToAdd` in
  `scripts/user-issues-text.mjs` keeps the open ones of a family
  (`agentFamily`: a nightly title with a `[...]` at the end, or the label),
  that no developer has In Progress or In Review, and that no kind names
  yet: 10 a run at most, the oldest first. A whole nightly run that broke
  ("Nightly: the iPhone simulator phone tests") and a tutorial film job have
  no `[...]`: the first is the test machine, the second the tutorial agents'.
- **Each becomes a kind of its own**, `nightly:<issue>` or `found:<issue>`,
  filed under that issue (the step `file`), as prayer-robin's one issue list
  takes every source as a signal of one issue. It is then an issue Claude
  never tried, and the fix team takes it in the order, as any other, with the
  same rules: prove the cause, the flow's tries, the gate.
- **A flow with no result stays out**: when the phone's test driver
  stopped (`driverNote`), the failure says nothing about the app.
- **The issue manager runs a nightly flow again** with the phone tests or
  the web UI tests, then proves which one is wrong: the app, or a test that
  looks for what the app no longer shows on purpose (the skill, "What a key
  means").

## The research team

The fix team repairs one issue in one place. One time each week (Sunday 13:23 UTC,
or a manual run of `user-issues.yml` with `research` on) the job `research`
looks for the same mistake in the other places, before a person hits it,
and presents what it finds on the ops dashboard.

1. `scripts/agent-research.mjs facts` asks the Worker for what the team
   knows (`GET /api/user-issues?research=1`, `ops_research_context()`): the
   watch's issues of the last 30 days with each card's lines and the record
   of its fix, and the items of earlier runs. All of it is Claude's own
   words. Nothing a person wrote reaches this job.
2. `scripts/research-run.mjs twins` runs the twins team, each role as its
   own Claude session that the script waits for (12-11: one lead that
   started its scouts with the Agent tool ended its turn, and the job
   stopped them). The script takes each fix's change from git. The lead
   names the mistake behind each fix as a pattern in the code, starting
   from the places the twin finder found and did not fix (`twins`), and
   gives each scout (at most 6) one pattern and one part of the code. The
   scouts search side by side. The lead opens each place a scout names and
   keeps only what it can show with `file:line`. No session has the web.
   Since 2026-12-15 each session's shell runs two reads only, as the fix
   team's: production as agent_reader (`/srv/research/tools/prod-read.mjs`,
   through the relay) and the issues, reads only (`/srv/research/tools/linear.mjs`,
   `scripts/agent-linear.mjs` as root). So the lead proves that a place
   touches people with counts before it keeps it. The job stops both reads,
   and the script removes their folder, before the topic teams, which read
   the web, start.
3. It gives each thing found a decision: `recommend` (with the action `fix`
   or `ask`), `watch` (not proven) or `reject` (looked at, nothing to do;
   kept so that it is not found again).
4. `scripts/agent-research.mjs report` checks the report in code: a place
   must be a file of main, and a recommended item with no place left
   becomes `watch`. It files an issue (`Research: ...`) for each
   recommended item that has none, and tells the Worker (`research` in
   `server/userIssues.ts`, table `ops.research_items`).
5. The next run of the watch hands each recommended issue to the fix team,
   with the action `fix` or `ask`, after the new issues and the issues with
   an instruction, while a run has room (3 issues). The fix team confirms
   it, and the same rule then decides whether its fix merges without a
   person or waits for a developer.

The ops dashboard shows them on the **Research** page (menu Care), with
the items of the team that looks ahead: what was found, why it matters,
where (each place a link to the file on main), its issue, and the
record of its fix when the fix team wrote one. **User issues** links to it
under its cards. When the flow starts no fix there is no research.

The same job also runs the research team that looks ahead: known security
holes, new versions and one more subject each weekday, with a report each
day. `docs/research-team.md` has how it works.

## An image on each card

A developer must see what an issue is without reading code. Each card on
**User issues** has one image at its left:

1. **The screen where the problem shows**, when a person can see the
   problem on a screen of the UI suite's fixture world. The issue manager
   writes the steps to that screen (`.user-issues/picture.spec.ts`), also
   when it changes nothing, and the job `picture` makes the picture on
   main. A display fix has two: Before the fix and After the fix. A
   tutorial video that shows an old screen has two as well: a still of the
   published video (`.user-issues/film-still.json`, `scripts/film-still.mjs`)
   and the screen on main. One sentence under each says whose screen it is
   and when (`card.beforeSays`, `card.afterSays`).
2. **A diagram**, for every other issue (a failed sync, a server job). The
   coordinator writes 2 to 6 steps for each issue it files (`steps` in
   `decisions.json`): where each happens, what happens, and which step goes
   wrong. The dashboard draws one box for each step, as text, and the step
   that goes wrong in red (`ops.user_issue_diagrams`, migration
   `20261119234541_user_issue_diagrams.sql`). The research lead writes the
   same for each item.

A screenshot or picture that a person sent with the problem stays behind
its button on the card. An issue filed before this change has no diagram.

Each open issue's card, and each recommended research item's card, has the
box **Tell Claude what to do**
(`docs/decisions/2026-11-18-an-admin-tells-claude-what-to-do-with-a-user-issue.md`).

### The drawing on each card

Above the lines of each issue's card stands a drawing: **Today** beside
**With the fix** (`docs/card-words.md`, "The picture on a card";
`docs/decisions/2026-12-31-each-issue-card-has-a-picture.md`). A small job of
its own makes it, so nothing in the fix team waits for it or breaks with it:

1. `.github/workflows/card-pictures.yml` runs when a card waits (within 15
   minutes, `docs/dashboard-truth.md`), and by hand. It asks
   the app Worker (`GET /api/card-pictures`, `apps/web/worker/cardPictures.ts`)
   which open cards have no picture for their present words. The ones that
   wait on a person come first. With none, the job ends and starts no Claude.
2. It asks the plan (`node scripts/claude-plan.mjs gate`). While the plan is
   full it draws nothing, and the next run asks again.
3. `scripts/card-pictures.mjs draw` draws at most 12 cards (`CARDS_A_RUN`),
   3 at a time. For each card, one session with no tools gets the card's
   words, the pieces and some examples, and answers with JSON. Code checks
   the shape, the limits and the words, and draws it in Chrome, wide and as
   on a phone, to see that all words fit. A second session sees only the
   image and the words, and says yes or what is wrong. The artist then has
   one more try.
4. The Worker checks the shape again and keeps the picture in
   `ops.issue_pictures`, with the hash of the words
   (`public.ops_issue_picture_put`, migration
   `20261231054500_issue_pictures.sql`). The same function removes the
   pictures of issues that closed 90 days ago.

The sessions run as the Linux user `painter`, with Claude's token and no
other key. The job's log has only counts, never a card's words. The sessions
get the words of the card and nothing else: no report and no record.

To see drawings on your own machine, with nothing sent: `node
scripts/card-pictures.mjs try cards.json out/` writes each one as PNG files.

## The manager's machine

The issue manager works as a Claude Code thread does
(`docs/decisions/2026-12-14-the-fix-team-works-like-a-coding-thread.md`,
`scripts/agent-sandbox.mjs`). The job `fix` builds its machine before it
starts, in this order:

1. The issue and what came with it (`fix-context`), as before.
2. The local stack starts in the background, as the runner, from main.
3. Claude Code (the one version every agent runs, which says which model
   "opus" and "sonnet" are: `CLAUDE_VERSION` in `scripts/agent-sandbox.mjs`,
   held by `scripts/claudeVersion.test.ts`), the user `fixer` and its own
   copy of the repository at `/srv/agent/repo` with its own packages and
   Playwright's browser. The runner's home and temp folder are closed to it.
   The copies of `prod-read.mjs`, `card-words.mjs` and `agent-web.mjs` (as
   `web.mjs`) go to `/srv/agent/tools`, where it can run but not change them.
4. The read relay, for the job's 150 minutes.
5. The firewall: `fixer` reaches loopback only and no DNS server; the proxy
   on `127.0.0.1:47616` opens HTTPS only to the hosts of `HOSTS`; the stack's
   containers reach nothing outside the machine, except the edge functions'
   container (it fetches npm packages on a first call, and runs only the
   runner's copy of the functions). Inside these walls, Claude Code's own
   command sandbox (bubblewrap, which the team's account asks for) holds
   each command too.
6. The web researcher's door on `127.0.0.1:47617`.
   The phone helper on `127.0.0.1:47618` (`scripts/agent-phones.mjs`, as
   root, with the job's `actions: write` token): `phone.mjs start
   <android|ios|both> [tags] [--room <MB>] [--before]` puts the manager's
   change (the app's code and the phone flows only) into `phone-tests.yml` on
   main, `phone.mjs wait <id>` gives back each phone's flows, errors and
   pictures, in `/srv/agent/phones/<id>`, and `phone.mjs ready` says whether
   the gate will want more. The issues read on `127.0.0.1:47619`
   (`scripts/agent-linear.mjs`, as root, with the job's OIDC token request):
   `linear.mjs get LAN-12` or `linear.mjs list '<filters>'`, never a change,
   with each name, address and number, and each word of a person that we do not
   know, as `[hidden]` (docs/production-reads.md, "What people write").
7. The manager: `claude -p` as `fixer`, with Claude Code's default tools, for
   up to 110 minutes; its verdict, when it wrote none, for 20 more.
8. The card reader (`agent-sandbox.mjs card-reader`, `scripts/card-reader.mjs`):
   a session as `webreader` with no tool reads only the face of the card in
   `fix.json` and asks what the words leave open; a short writer with no
   tool writes those words again from the card. At the same time a reader
   and a writer do the same for Claude's reply to an admin and the words
   beside "Make this change". At most two tries each
   (`docs/card-words.md`, "A fresh reader reads the face" and "A reply in
   Talk with Claude").

Then the programs it left stop, the proxy says which listed hosts it opened
and how many it refused, the web researcher says how many questions it
answered and refused, and any link in `.user-issues` goes before the patch
step reads it.

What it can do, as a thread can: run any command in its copy; `npx vitest
run <files>`, `npm run typecheck`, `bash e2e/web.sh`, `npm run test:ui:web --
e2e/ui/<file> --project phone` against the stack (`e2e/env.sh` takes the
stack's address from the environment, `AGENT_STACK`); read production and the
logs; search the web; open the listed sites; and ask the web researcher
anything with `node /srv/agent/tools/web.mjs "question"`. Its helpers have
the same tools.

What it cannot: sudo, Docker (a test that runs `docker`, or waits for the
server's job container, runs only in `picture` and the guardrails), a host
off the list, the job's tokens. The web researcher, as the user `webreader`,
has web search and every page, and no shell, file, production read or server
of the machine's own; a question that carries what people sent (their words,
an id) is refused, with the same check as the patch's.

`.github/workflows/agent-sandbox.yml` builds the same machine on each pull
request that changes it and checks every wall from inside, then runs one
real session.

## The tokens each agent uses

Every Claude session of the agents leaves one annotation titled
"Claude usage" on its GitHub job (scripts/claude-usage.mjs,
docs/decisions/2026-12-16-each-claude-run-notes-its-tokens.md): the agent
(`fix team`, `merge proofs`, `watch`, `strategist`, `research team`,
`card answers`, `fix reviewer`, `tutorial review`, `release copies`,
`phone tests`, `plan reading`, `card pictures`, `waiting fixes`, and each manager's `web researcher`), its
task (a LAN id, the items a proof took, a pull request), and Claude Code's
own count: input, output, cache read and cache write tokens per model, the
list price, the turns, and the plan's share of the week at the session's
first and last answer. `exact: false` marks a session that was cut off
before its last line: its count is the sum of its answers. Nothing Claude
or a person wrote goes in it.

`npm run claude-usage -- report --since 2026-12-16T00:00:00Z --out usage.json`
gathers the notes of every Claude workflow's jobs, with the plan's hourly
readings, and prints each agent's sum. A job from before the notes has no
count: the report says so, and gives only its times. The tutorial films'
frame check counts its tokens in the job summary of tutorials.yml.

Each hour `.github/workflows/claude-sessions.yml` copies the last 3 hours'
notes into `ops.claude_sessions` through the Worker's `/api/claude-sessions`
(scripts/claude-sessions.mjs; run it by hand with a `since` time to read
further back). Each user issue's card then shows the agents in lanes, with
the tokens of each step: the opened card's button "Show the agents'
diagram" (apps/admin/src/pageFlow.ts,
docs/decisions/2026-12-17-each-issue-card-shows-its-agents-and-tokens.md).

## What it needs

- `AGENT_TEAM_CLAUDE_TOKEN` (repository secret): the agent team's own
  Claude token, from a Claude account billed to the organization, not a
  developer's plan. Make it with `claude setup-token` while signed in to
  that account. Set it with `npm run env:update -- production
  AGENT_TEAM_CLAUDE_TOKEN`, then `npm run secrets -- production`. The jobs
  `fix`, `vet` and `research` use it, and so do
  `.github/workflows/card-pictures.yml` and the daily check of the fixes that
  wait (`linear-sync.yml`). **Without it the team does nothing**:
  no fix is written, an admin's instruction waits on its card, no
  research runs and no card gets a drawing. The watch still judges and files each problem, with its
  own token (`CLAUDE_CODE_OAUTH_TOKEN`), as before the team.
  `.github/workflows/claude-plan.yml` reads, with it, how much of the
  account's week is used, each hour, for the ops dashboard's Overview.
  **While its plan is full the team waits**
  (`docs/decisions/2026-12-21-work-waits-while-claudes-plan-is-full.md`):
  the job `plan` of the watch asks the plan at each run
  (`node scripts/claude-plan.mjs gate`), and while it is full no issue and
  no instruction goes to the fix jobs, no pull request goes back to the fix
  team or becomes a draft, the strategist is not asked and the research does
  not run. Nothing is taken, so no try is counted, and the first run after
  the plan starts again takes what waits. The watch's own token has the same
  gate before "Claude looks": while its plan is full no kind is judged, and
  the kinds come back at the next run. A manager's session that the plan
  refused before it used any tool is not a try of the issue: its card says
  "Claude could not start, because its plan is used up", and the issue comes
  back in 15 minutes with the same try number.
- `RELEASE_APP_ID` (variable) and `RELEASE_APP_PRIVATE_KEY` (secret):
  LangQuest's GitHub App, which the tutorial videos' fixes already use. It
  opens the pull request so that its checks start, and turns on its merge.
  Without them every fix is a draft that waits.

## What protects it

- What a person wrote is data. The reviewer never sees it.
- No agent holds a key besides Claude's. The issue manager has a shell, as
  its own Linux user behind a firewall and a proxy ("The manager's machine"
  below); every other agent has none. The job `check` runs the fix's code
  again with no key, and the gate reads only its words.
- The gate reads the manager's own patch, never the copy that came back from
  the job where its code ran.
- The daily check's Claude reads, and nothing more: its job may only read the
  repository and holds no key besides Claude's. Its findings go through code
  (`cleanFindings`) in another job, which holds the right to write and runs no
  Claude, and no finding merges or closes anything by itself.
- The two pictures come from a job where the change's code ran, so they are
  evidence for the reviewer, who also reads the change itself; a file counts
  only when it is a JPEG of a sane size.
- An agent's word alone merges nothing: the verdict, the paths, the test and
  the reviewer's answer are each checked in code, and guardrails still run.
- The steps after Claude, which hold the keys, run copies of the watch's
  scripts made before Claude started (`.github/workflows/user-issues.yml`):
  plain Node with no packages, so they need no `npm ci`, and each module
  they share with the server (`scripts/watch-model.mjs`) is copied with
  them. No fix may change those scripts (`WATCH_SCRIPTS` in
  `scripts/user-issues-fix.mjs`), and tests hold every copied file to it and
  every module a copied script imports to its copy list
  (`scripts/trustedCopies.test.ts`).

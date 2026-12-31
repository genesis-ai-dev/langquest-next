# Agents use the app as people do, once a week, and send what they find to the fix team

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: a test proves a path that a developer thought of. In about half of the
reports that people wrote since October, a person could not find something or
did not understand a word, and no test failed. Of the new people who came in
that time, fewer than half recorded or changed anything. Decision 102 set aside
journeys that a model drives, and said that a problem of finding things would
bring them back as a signal, never as a gate. Caleb asked for four groups of
agents (docs/app-agents.md): new people who get only a goal, a full team that
works together for weeks, one agent for each real team that reads what the team
did, and agents that invent hard situations.

Decided:

- **Once a week, and never a gate.** `app-agents.yml` runs each Saturday. No
  merge waits for it, and a person that an agent plays can fail without a red
  check: that is what it is for.
- **At most 3 findings of each group a week, each with a second look.** Our
  agents opened 367 issues in the 30 days before this, so finding is not what we
  lack. A fresh session tries to show that each finding is wrong, and code
  refuses one whose words do not start from a person, that an open issue has
  already, or that is the group's fourth of the week.
- **They go to the fix team by the way that exists**: an issue with the label
  "Found by Claude" (docs/agent-team.md, "Issues other agents found"). The fix
  team proves the cause and merges alone only what its rule allows. A finding
  that only a person can act on, such as a call to a team, has the label "For a
  person" instead.
- **An agent sees what a person sees.** It gets a picture of the screen and what
  can be tapped, never the page's code, an address or a name that only a screen
  reader hears. Its shell runs one program, which does what a hand does.
- **A new situation each week, creative but possible.** Caleb Koster: the
  teams "should think of creative ways of using all the features of the app,
  while staying within the confines of one or two organizations, but they can
  make several projects. The given situation within those orgs should only ever
  be within the bounds of at least somewhat possible for what a real-world team
  might do." So a planner invents the week's team from the list of the app's
  features, those that earlier runs used least first; code holds it to two
  organizations; and the second look drops a finding that no real team could
  meet. "Several projects" are several languages: there is nothing else below an
  organization (decision 63).
- **A supervisor reads each turn of the full team before the work goes on.**
  Caleb Koster: "there should be a supervisor agent making sure things aren't
  getting out of hand. Activities should go through it I think. In case they
  start sharing garbage content with other organizations or whatnot." Real
  organizations are out of reach by code (the next point), so the supervisor
  watches what code cannot judge: nonsense, insults, things that nobody asked
  for. It lets the work go on, says a word to a person, or stops the run, and
  with no answer from it nothing more starts. It does not correct a mistake with
  the app: that is what the agents look for. It reads turns and not each touch,
  because a look at each touch would cost more than the agents themselves, and
  what a turn leaves stays in a server that the run throws away.
- **Invented people on a server made for the run.** No agent has an account in
  production. The group that follows real teams reads counts, versions and
  dates, sees a letter in place of the team's name, runs no shell and no web,
  and leaves nothing in the public log or an artifact.
- **Each session has a brief record on the ops dashboard.** Caleb Koster:
  "There should be a brief record of each session that agents run through in the
  dashboard somewhere appropriate." The page Agent sessions, under Care, says
  who each agent played, its goal, how it ended, what it did and the issue of
  what it found (docs/app-agents.md, "Each session on the dashboard"). It has a
  page of its own, because the Issues page shows only what was found, and a
  session that found nothing also says something. Nothing on it waits on a
  person, so its menu line has no number.
- **Phones do not start to report which screen a person saw.** That would show
  us where real people stop, but it changes what we tell the stores and the
  people about the data we collect.

Rejected: a run each night. The app changes each day, but where a new person
stops does not, and the fix team already has more findings than it can take.
Rejected: accounts for these agents in production, where a mistake reaches
real teams.

Reverse if: in 8 weeks fewer than one in three findings leads to a merged fix or
a decision of a developer, or real people stop at places where the agents did
not.

Amended (2026-12-31, Caleb Koster): the group that follows real teams skips an
organization whose own name says that it is a test. The first run asked our staff
to write to the admin of "a real team" that never recorded (LAN-724), and the
team was a partner's test organization. Six of 36 organizations with people were
tests by name.

Amended (2026-12-31, Caleb Koster): the sessions are the tab Test agents of Claude's work, with no
menu line of their own
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`).

# The fix team's Claude works like a coding thread, as a Linux user of its own

Date: 2026-12-14 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-14 Caleb asked whether the ops dashboard's agents could
solve and test LAN-385 (the phone deletes old rows in small background steps)
as well as a Claude Code thread. They could not. The issue manager in
`.github/workflows/user-issues.yml` had Read, Edit and Write, `git log`, the
production reads and nothing else: no shell, so it ran no test and no
typecheck (the job `check` ran them after it stopped); no web; 40 minutes; and
helpers with the same tools. A fix to sync code it could read but not prove.
Caleb: "I want the dashboard agents to be as capable, or more capable, of
resolving difficult issues than claude code threads here", and "Ideally
dashboard agents should also be able to do free research and access a wide
variety of web pages to resolve issues".

The manager had no shell on purpose: what people wrote reaches it, and the
runner holds the job's tokens. So the shell comes with walls, not without
them (`scripts/agent-sandbox.mjs`, docs/agent-team.md "The manager's
machine"):

- **Its own user and copy.** The manager runs the `claude` CLI (not
  `claude-code-action`) as the Linux user `fixer`, in its own copy of the
  repository with its own packages and browser. It has no sudo, no Docker,
  and cannot read the runner's home or temp folder (the tokens, the copies
  made before Claude) or another user's process. Its Claude token comes in on
  a pipe, and Claude Code takes Anthropic's credentials out of every command
  it runs.
- **A full shell inside.** It runs the tests, the typecheck, the web export
  and Playwright on the local stack, which starts before it as the runner,
  and repeats until they pass. Its helpers (the Agent tool) have the same
  tools. The job `check` still runs the typecheck and tests on its own, and
  the gate is unchanged.
- **Its network is this machine and one proxy.** The firewall lets `fixer`
  reach loopback only and refuses every DNS query; the proxy opens HTTPS only
  to a list of hosts (Claude's API and documentation sites such as Expo,
  React Native, Supabase, GitHub and npm). The local stack's containers reach
  nothing outside the machine once it has started, except the edge functions'
  container: it fetches its npm packages on a function's first call, and it
  runs only the runner's copy of the functions, which the manager cannot
  change.
- **Claude Code's own command sandbox, inside those walls.** The team's
  Claude account asks for it, so each command the manager runs also starts
  in bubblewrap (the setup installs bubblewrap and socat). A session that
  cannot start it runs no command at all.
- **Web search, and the web researcher for any page.** Caleb chose
  (2026-12-14, on a card) that the manager may search the web and open the
  listed sites while it reads production. For any other page it asks the web
  researcher: a second Claude, as the user `webreader`, with web search and
  every page but no shell, no file of the manager's, no production read and
  no server of this machine's. It gets only the question, and only when the
  question carries none of what people sent (the patch step's `leaks()`
  check).
- **A coding thread's time.** The job has 150 minutes (the manager 110), the
  read relay lives as long, and up to three issues of a run go side by side.
- **Links stop at the patch step.** The user's programs stop before the patch
  is taken, and any link in `.user-issues` is removed, so the steps that hold
  the keys never read a runner file through it.

This amends `docs/decisions/2026-11-24-agent-teams-read-production-while-claude-runs.md`
("It stops before the web"): the relay now runs beside the manager's web
search and listed sites, behind the firewall. It amends
`docs/decisions/2026-11-19-an-agent-team-fixes-user-issues.md` (the manager
had "no key and no shell"): it still has no key. A phone emulator is not
part of this: a coding thread has none either, and the nightly phone tests
keep theirs.

What is left: Docker stays the runner's, so a test that runs `docker` or
waits for the server's job container (the projection pass) does not run for
the manager; `picture` and the guardrails run those. A database of the local
stack can still look up a name through Docker's own resolver.

Reverse if: the proxy's counts or a run show the manager or the web
researcher sending what people wrote, or a token, anywhere; or the runs with
a shell do not get more fixes proven and into main than before, for the
Claude account's use.

Amended (2026-12-14, Caleb Koster): "Online agents should be able to run
android and iphone simulators. Make it so." The sentence above was wrong: a
coding thread does use phones, by starting `phone-tests.yml` on GitHub (an
Android emulator and an iPhone simulator) or through the Mac's phone-check
thread. The manager now does the same through a phone helper
(`scripts/agent-phones.mjs`), as root beside it, which holds the fix job's
GitHub token (`actions: write`, which the manager never sees). It takes the
manager's change as a diff of its copy, refuses any file outside the app's
code and the phone flows (`apps/mobile/src`, `packages/<name>/src`,
`apps/mobile/test/maestro`; no link, no program) and anything of what people
sent, and starts `phone-tests.yml` on main with the change as an input. Main's
copy of `scripts/phone-change.mjs` checks the change again in each phone job
and applies it before the install; such a run signs in to nothing, files
nothing and tells the dashboard nothing. The manager gets each phone's flows,
each failure's error and picture, and every picture. The job has 210 minutes
(the manager 170), since a check takes 40 to 70. He also asked for every read
a cloud thread has: the manager now reads Linear too, read only
(`scripts/agent-linear.mjs`, as root with the Linear key: queries, never a
mutation; emails, IP addresses and phone numbers taken out). Production stays
agent_reader's: every table but personal data, his choice of 2026-11-24.

# A merge check proves the fix before it closes an item, and looks at every open item of the dashboard

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-15 Caleb wrote: "Whenever a pr is merged in, an agentic
team should go through existing issues on the dashboard (user issues,
research, etc) to see if any of them may have been resolved as a byproduct
of the fix. I.e., I don't want to keep going to issues on other pages and
asking claude 'is this still an issue?'" And then: "going through all
existing issues in the dashboard that are waiting to be addressed and
trigger them to be rechecked". The check after each merge of
`docs/decisions/2026-11-24-a-merge-closes-the-issues-it-fixes.md` read only
the open Linear issues, called an issue fixed from a reading of the diff
(Sonnet, no tests, no production reads), and said nothing on the cards. In
the runs of 2026-12-15 it found no fix in any merge; the research items and
the tutorial suggestions with no Linear issue were never looked at.

- **Two steps: a first look, then a proof.** After each merge, the first
  look (job `affected` of `.github/workflows/linear-sync.yml`, the
  merge-issues skill) reads the change and every open item: the open Linear
  issues (user issues, the dashboard's lines, nightly tests, what research
  and Ask Claude filed) and the research items and tutorial suggestions with
  no Linear issue (`ops_merge_items()`). It says which the merge **may** fix.
  Each may-fix becomes a check that waits for its proof (`ops.merge_checks`,
  migration `20261216003000_ops_merge_checks.sql`). The job `prove` gives
  each check to a Claude that works as a coding thread does
  (`scripts/agent-sandbox.mjs`: the tests, the local stack, production reads
  as agent_reader, the Linear read), and only real evidence proves a fix:
  records after the merge shipped, a test that fails before it and passes
  after, or a reproduction. Reading the code never proves a fix
  (`scripts/merge-checks.mjs` `cleanProofs`).
- **A fix not proven yet says when it is checked again.** A check that
  waits names what is missing and a time; the hourly run takes it then.
  After three waits it ends as "not proven", and a developer must look (the
  team's rule of three tries, 2026-12-11).
- **Only a proven fix closes an issue in Linear**, as a named one moves
  (Deploying with its lanes, or Live once it shipped). The first wait, the
  last try and a proven fix are each a comment on the issue, once.
- **Each card says what the check found** in the line "After the merge"
  (`apps/admin/src/pageMergeChecks.ts`): on the User issues card, on a
  line's card on any page, on a research item and on a tutorial suggestion.
  "Proven" shows only beside the proof itself: what Claude ran or read, with
  its numbers.
- **A developer can ask for a check of every open item, or of some, with
  no merge** (`workflow_dispatch` mode `recheck-all` or `recheck-items`):
  is the problem still there now? A problem proven gone with a pull request
  Claude found on main closes as fixed; with none, the card and the issue
  say it is gone, and a person closes it, as
  `docs/decisions/2026-11-26-the-live-check-decides-and-linear-follows.md`
  says. The proof jobs take at most 18 checks an hour, three side by side.
- `linear-sync.yml` joins `READ_WORKFLOWS` (`apps/admin/src/read.ts`): its
  proof reads production as agent_reader, as the fix team does. It talks to
  the database only through the app Worker's `/api/merge-checks`, by its
  OIDC token (`apps/web/worker/mergeChecks.ts`).

Reverse if: the proofs cost more of the agent team's Claude plan than the
admins' questions they save, or most checks end "not proven" because the
records come too slowly: then prove only the items a person or the watch
marks as urgent, and let the live check of the dashboard's lines close the
rest.

Amended (2026-12-16, Caleb Koster): the first recheck of all 250 waiting items started three proof jobs at
once. They filled the Frontier Claude plan's five hours in minutes, and the fix team could not work for three
hours. The proofs now use only the room the plan has to spare: before it starts proof jobs, the hourly run
reads the plan (as `claude-plan.yml` does) and starts none when the five hours are 40% used or the week 60%,
or when there is no reading; one job from 15%; three only below that. A session that did no work (the plan
refused it) counts no try: its checks wait for the next job. After-merge checks still go before rechecks.

Amended (2026-12-17, Caleb Koster): a fix is proven once, before its merge,
by the fix job (`2026-12-17-prove-once-before-the-merge.md`). When the merged
pull request is the fix team's own fix of the item, with its proof, the
merge check confirms it with production records, or with the fix's test
that ran on main, and does not prove it again. A recheck of an item whose fix
pull request is still open is held for a day, with no try counted. A merge
check that finds a merge did not fix an item ("still" or "not") gives a plan
that stopped after 3 tries one more try.

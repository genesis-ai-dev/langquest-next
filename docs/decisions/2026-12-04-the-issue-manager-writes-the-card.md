# The issue manager writes a user issue's card once it knows the cause

Date: 2026-12-04 · By: Caleb Koster · Status: accepted

Reason: [LAN-381](https://linear.app/frontierrandd/issue/LAN-381) came from a
real team. Its card on the ops dashboard said "it" for both the Swahili Bible
and the team, began with the watch's guess, and tied failed downloads and
another issue to the report with no proof. Caleb Koster could not tell what
the problem was. The card had one cause: the watch writes the card when it
files the issue, before anyone reads the code, and the issue manager, which
finds the cause, never wrote the card again. Its words went only to "What
Claude did". Caleb's own Prayer Robin dashboard explains its issues well
because the fixer writes the card after it knows the cause.

So the issue manager writes `card` in `fix.json` (a title and the four lines,
in the order of a report: who saw what and where, what is wrong, the cause,
the fix). The Worker checks it (`server/userIssues.ts` `IssueCard`), the fix
record keeps it (`ops.user_issue_fixes.card`, migration
`20261204170000_user_issue_fix_card.sql`), and the dashboard shows it in place
of the watch's lines (`withCards` in `apps/admin/src/sources/ops.ts`). In
Linear, `fixOpen` puts the card in place of the watch's summary, and the
manager's title in place of the watch's title, on an issue the watch filed.
An issue a person filed keeps the person's words. With the card, three rules
go to the agent team (`.agents/skills/user-issues/SKILL.md`):

1. A card line never says "it" or "they" for the thing that acts.
   `scripts/card-words.mjs` flags each such sentence, and the manager runs it
   on `fix.json`.
2. A record goes on the card as part of the problem only when the same
   install, time and screen show the link. Otherwise the card leaves it out.
3. A `decision` about a screen comes with the change the manager
   recommends, as a draft pull request, with pictures before and after.
   Caleb Koster kept the rule of 2026-11-19 (a change to how a screen looks
   or works waits on a developer), and asked that the card "show the before
   and after images and await approval from a dev". The issue's card shows
   the two pictures and a Merge button, which sends "merge it"
   (`mergeButton` in `apps/admin/src/pageIssues.ts`).

Reverse if: the watch's first card proves as clear as the manager's (then the
second write costs a run for nothing), or admins want to see the watch's
first words beside the manager's.

Amended (2026-12-15, Caleb Koster): the Merge button is on every card whose
fix waits on a developer, with pictures or without them, and the card says
what the fix changes for people above it
(`docs/decisions/2026-12-15-every-fix-card-says-what-changes-and-can-merge.md`).

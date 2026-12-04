# The agent team learns from the admins' answers, and checks a cause against its outside source

Date: 2026-12-04 · By: Caleb Koster · Status: accepted

Reason: on [LAN-381](https://linear.app/frontierrandd/issue/LAN-381) the
agent team said, from the code alone, that Bible Brain had no Swahili Bibles.
Bible Brain had them; the cause was a filter of ours. A cloud thread found it
in minutes, because it read Bible Brain. Caleb Koster asked that the agents be
as effective as that thread, and named two things his Prayer Robin agents do
that ours did not (2026-12-04, "Yes, build those 2"):

1. **Learn from his answers, so they predict his choices.** Until now an
   instruction from the ops dashboard ("Tell Claude what to do") served only
   its own issue. Now the issue manager writes one general rule from each
   instruction it answers (`lesson` in `fix.json`, at most 300 characters).
   The Worker checks it (`server/userIssues.ts` `LESSON_MAX`) and keeps it
   (`ops.agent_lessons`, migration `20261204180000_agent_lessons.sql`; the
   same rule once, the newest 500). Every later run of the manager starts
   with `choices` in `issue.json`: the newest 40 rules, the newest 12
   instructions on any issue with Claude's answers, and the newest 12 issues
   an admin closed on the dashboard with what the team had said
   (`ops_agent_choices`, `scripts/user-issues.mjs` `choicesOf`). The skill
   tells the manager to predict the admin's choice from them and to say so
   ("I chose …, because you …"). The Issues page lists the rules under "What
   Claude learned from your answers", and an admin removes a wrong one
   (`agent-lesson-remove`). A rule never widens what the team may do: the
   gate and the rules of the skill still decide, and no rule makes a change
   merge without a person.
2. **Read outside sources to check a cause.** The log gate has a new source,
   `bible-brain` (`apps/admin/src/logsApis.ts`): our own Bible route as a
   phone gets it, or Bible Brain's own answer before our filters (`raw`).
   The app Worker holds the key and answers over the existing `APP_JOBS`
   binding (`JobStatus.bible`, `apps/web/worker/bible.ts` `bibleRead`); the
   key never leaves it. The agent teams get no open web: what people wrote
   is in their context, and a fetch could carry it out. A new outside source
   is added the same way, as a fixed read.

Also from LAN-220 (2026-12-04): the claimer said "merge it", Claude's answer
said the draft fix merges when its checks pass, and nothing merged, because a
claimed issue never merges by itself
(`docs/decisions/2026-11-24-claim-issues-and-see-claudes-replies.md`). The
script now drops a sentence of Claude's answer that says the fix merges when
it does not, and adds why (`notMerging`).

Considered: giving the manager WebFetch (refused for the reason above);
learning rules from every fix a developer merged (the admins' words say more
than a merge does, and a merge has no reason attached).

Reverse if: the rules lead the manager to choices the admins undo more often
than they keep (then stop handing `choices` on, and keep the list for
reading), or Bible Brain's terms forbid reads that no phone asked for.

# Every card with a fix of Claude's says what the fix changes for people, whether it is proven, and can merge it

Date: 2026-12-15 · By: Caleb Koster · Status: accepted

Reason: on 2026-12-15 Caleb read the card of
[LAN-295](https://linear.app/frontierrandd/issue/LAN-295) on the ops
dashboard. Its Next line said only "PR 1152 waits on its merge" and the pull
request's title. He had to ask Claude in the card what pull request 1152 was
for. He wrote: "The issue cards on the dashboard should explain in plain
english what the proposed fix is, and a merge pr button if a pr has been
made to resolve the issue that requires a dev to review it."

The issue manager already wrote a line for the fix (`card.solution` in
`fix.json`), but the card hid it once a pull request was open, and the
managers wrote it as a step for a developer ("Count a stop at a YouTube
limit as a full run"), often with who merges it. The Merge button
(2026-12-04, `docs/decisions/2026-12-04-the-issue-manager-writes-the-card.md`)
showed only for a screen change with its two pictures.

- **The fix line is "What the fix changes" for people.** A card with a fix
  of Claude's shows `card.solution` first on its Next line, on User issues,
  on Research and on an Overview line's card (`fixWords` in
  `apps/admin/src/pageIssues.ts`). The pull request's own title shows only
  when the manager wrote no line. The line starts from the people (the role,
  and what that person sees after the merge) and never says who merges it:
  the card says that beside it. The `user-issues` skill says so, and
  `scripts/card-words.mjs` `fixWordsProblems` checks it for a `fix.json`
  with a change, which the manager already runs before it finishes.
- **The card says whether Claude proved the fix, and how.** Caleb Koster,
  2026-12-15, on [LAN-378](https://linear.app/frontierrandd/issue/LAN-378):
  "The card on LAN-378 says claude started a try to prove the cause and fix
  it, then it just says claude wrote the fix. No where does it say that it
  proved the cause and its fix successfully. This should be standard in all
  cards." A card with a fix has a "Fix · proven" or "Fix · not proven" line
  beside "Cause · proven" (`fixProof`): the manager's new card line
  `proven` (how it knows the fix works, in plain words), else the pictures
  before and after, else the manager's proof (a test that fails without the
  fix and passes with it). A fix the gate held for a failed check or for no
  test is "not proven", and a reviewer's doubt shows under it. On Steps, a
  fix with a cause reads "proved the cause and wrote the fix", and its line
  says how the fix is proven (migration `20261215223000_fix_step_proof.sql`
  adds that to each new fix step). `card-words.mjs` asks the manager for
  `proven` on every change.
- **Every fix that waits on a developer has "Merge pull request N".** The
  button sends "merge it", the instruction the team already reads as a
  developer's yes: the team makes the draft ready and turns on auto-merge,
  so GitHub merges it when its checks pass (`scripts/user-issues.mjs`). No
  new path to merge: the same gate, the same checks, and only a Global
  Viewer with an authenticator can send it, as any dashboard action. No
  button while a check fails (the gate holds such a fix whatever the word)
  or while a message to Claude on the issue waits for its answer.
- **The open fixes got their line once.** Migration
  `20261215221500_fix_words_for_people.sql` writes the line again for the 52
  fix records with a pull request, words only, and only while a row holds
  the same pull request and the same old line.

Reverse if: the one-tap merge lets fixes in that a developer would have
stopped after reading the change (then the button opens the pull request,
and the merge stays on GitHub), or the people check refuses good fix lines
(then widen `PEOPLE` and `DAILY`, or check the line less).

Amended (2026-12-15, Caleb Koster): the fix step's "proved the cause" came
from any cause, also one that began "Not proven yet" (LAN-322). It now needs
the manager's proof of the cause, and a fix of a cause that is not proven is
"Fix · not proven":
`docs/decisions/2026-12-15-a-cause-is-proven-only-with-its-proof.md`.

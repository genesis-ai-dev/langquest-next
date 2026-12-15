# Every card with a fix of Claude's says what the fix changes for people, and can merge it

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

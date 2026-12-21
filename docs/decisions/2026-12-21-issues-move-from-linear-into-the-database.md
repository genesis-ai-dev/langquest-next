# The team's issues move from Linear into the production database, shown on the ops dashboard, with their LAN numbers

Date: 2026-12-21 · By: Caleb Koster · Status: accepted

Reason: Frontier stops paying for Linear, because its price is too high for
what the team uses it for. The issues must then live somewhere the team
keeps. The production database already holds what the ops dashboard shows
beside each issue (the watch's cards, the fix team's tries and fixes,
research items, tutorial suggestions, the roadmap), keyed by the issue's LAN
number, and the dashboard already shows them to staff behind its sign-in.
So the issues join them in the `ops` schema, and the dashboard gets an Issues
page (`docs/issues-plan.md`). Nothing Linear holds is lost: Linear and its
links go away, not into a read-only archive, so the copy keeps every comment,
label, link, relation, history entry and picture, and every LAN number keeps
its page. Numbers stay: new issues continue after Linear's last, so commit
messages, decisions and the ops tables keep their meaning.

GitHub Issues was weighed. This repository is public, and issues hold what
people wrote; a new private repository would be safe but would be a second
place beside the dashboard, and its numbers would start again. A second
Supabase project was weighed for when the database itself fails: it survives
a fault of ours but not one of Supabase, and splits issues from the cards
they join. A check from Cloudflare that emails the team, and an hourly copy of
the issue list outside the database, cover that instead (the plan, section 3).

Until the switch day (step 4) Linear still decides an issue's state, and a job
copies it every half hour; on that day every writer moves to the database at
once, through one door, and nobody writes in Linear again, so the two never
hand out the same number. That day this decision supersedes those that make
Linear the issue hub: 53, `2026-11-17-each-ops-line-has-a-linear-issue`,
`2026-11-24-dashboard-claude-changes-linear-from-any-card`,
`2026-11-26-the-live-check-decides-and-linear-follows` and
`2026-12-02-one-linear-key-from-the-production-file`.

Reverse if: the team takes up another tracker it pays for, or the database
cannot hold the issues' files (the copy keeps each up to 20 MB).

Amended (2026-12-21, Caleb Koster): there is no test week. Caleb: "Let's
switch it all over right now." The switch follows the Issues page at once.
Only the issues of this team move, with only the attributes the team uses:
"we do not need to create a full replacement of linear". The jobs on GitHub
Actions reach the issues through one door of the app's Worker,
`/api/issues`, with GitHub's OpenID Connect token for each workflow that
files issues, so GitHub holds no key to production (the plan, section 5).

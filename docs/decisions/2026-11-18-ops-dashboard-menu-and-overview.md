# The ops dashboard has a menu of sections on the left and opens on an Overview of rows, numbers and a map

Date: 2026-11-18 · By: Caleb Koster · Status: partly superseded by 2026-12-31-nine-pages-and-one-name-for-who-acts-next

Reason: Caleb asked that the ops dashboard take the layout of the owner
console in his prayer-robin repository (`web/admin` there), because that page
lays out what an admin needs to give feedback and direction. He saw three
samples (thread "Redesign ops dashboard like prayer-robin") and said yes on
2026-11-18. This keeps decisions.md 254 (the page opens on what needs a
person, every number stays reachable, a tapped mark opens its records) and
changes how the first page and the frame look. Decided:
- **A menu on the left, on every page** (`apps/admin/src/pageShell.ts`). One
  line for each section in three groups (The product, Care, Behind the
  scenes), then All sections. A line shows how many of its section's lines
  need a person (Act now and Fix soon, less those whose fix merged and waits
  for its check) and a dot for its most urgent level. On a phone the menu is
  one row that scrolls. The top line has the page's title, Look up and
  Refresh. The menu replaces the first page's OK lines: a section with no
  alert has no dot.
- **Nightly tests is a section of its own**, out of Releases, so the menu
  says how last night went.
- **The Overview** (`apps/admin/src/pageOverview.ts`) has, in order: Needs
  attention, one row for each part's alerts of one kind with its level, its
  Linear issue and fix (docs/decisions/2026-11-17-each-ops-line-has-a-linear-issue.md),
  its "Next:" line and a link to its section, then rows for what Claude works
  on and what waits on a store; At a glance, eight numbers; How it fits
  together, a map of what people use, what it runs on and the services, each
  box with a dot for the state of its parts; two charts of errors over 14
  days; and the newest merged pull requests with their titles
  (`mergedPull` in `sources/releases.ts`).
- **Every number and dot says only what a part answered.** A box or a tile
  whose part has not answered, is not connected or could not be read says
  that. A store's box (Android app, iPhone app) takes its state from that
  store's own builds.
- **Not taken from prayer-robin**: its pages about money, the website, flows,
  research and setting combinations (LangQuest has no such data); its fonts
  from another host (this page loads nothing from another host); names and
  emails (people stay counted, never named); and its own issue list (Linear
  stays the list).

Amended (2026-11-18, Caleb Koster): what a person answers is one card
format, as prayer-robin's issue cards (`apps/admin/src/pageIssues.ts`). Caleb
asked that the questions about the tutorial videos have the same format of
prompting and response as the user issues. A card has its pictures, its title
with Context, Issue and Solution lines, who acts next, its steps as dots, the
talk (what an admin said, then where Claude is with it) and the box to tell
Claude what to do. The User issues page has tabs with counts and one card for
each issue; each thing for an admin on the Tutorial videos page is the same
card. A card shows a step only when a record says it happened: an issue's
steps come from its Linear state and the pull requests that name it, a video
question's from its suggestion, instruction and fix. A user issue's card has
no box yet, because nothing reads an answer written there; its card links the
pull request and the Linear issue.

Reverse if: the menu's counts and the rows disagree often enough to confuse
(then one of them goes), or the team stops using the map (then it gives its
place to the sections' own pictures).

Amended (2026-11-21, Caleb Koster): the Overview groups its lines by who
acts (Needs you; This week, you decide; On its way; Watching), leads with
four numbers of today against their usual range, and keeps its eight numbers
behind "More numbers". Four menu names are plainer: Work safety, Web traffic,
Storage and cost, Keys and access. A section's own page leads with a summary
above All the details
(`docs/decisions/2026-11-21-ops-dashboard-summary-and-details.md`).

Amended (2026-11-30, Caleb Koster): a menu line's number is now every line
its page lists (Needs you, On its way and Watching, a part not read as one),
not only those that need a person, so each dot has its number and the menu
and the page agree; User reports still counts its open problems. Beside it,
a small line shows the count on each of the 7 days before today and now, so
an admin sees whether it goes up or down. No history of the counts existed:
the watch for user issues (every 15 minutes) stores each page's count as the
day's value in `ops.nav_counts` (migration
`20261130031000_ops_nav_counts.sql`, 60 days kept). The Worker counts as the
page does, without resolved lines (`apps/admin/src/navCounts.ts`, kept equal
to the page's rules by `apps/admin/test/navCounts.test.ts`). The line shows
only while the count is above zero.

Amended (2026-12-02, Caleb Koster): a menu line's number counts issues, not
lines. One line can name many issues ("20 user issues open in Linear"), and
the menu showed it as 1 while the page listed 20. A line now carries `count`
when it names several issues an admin looks at one by one (open user issues,
failed nightly tests, suggestions, videos, comments, requests, reports,
reviews, webhooks, v2 projects, research items; `apps/admin/src/section.ts`
Alert `count`). A line about the size of one problem (installs, events,
times, languages behind) still counts 1. The menu, the page's Needs you, On
its way and Watching numbers and its sentence, and the count the watch keeps
in `ops.nav_counts` all add the same `lineCount`. The small line leaves out
days before 2026-12-02, because they kept lines, so it draws no rise that
did not happen.

Amended (2026-12-21, Carl Sauder): a menu line's number is again
the rows of its page that wait on a person (Needs you and You decide), each
line as one row, and the small line of the last 7 days is gone: the count of
issues named inside a line made numbers such as 611 that were not work to
do, and they did not agree with the Overview. The menu is shorter: the pages
behind the scenes are one line, Systems; App stores is part of Releases; All
sections has no line. The Overview keeps the sentence, four numbers and the
rows by who acts ("This week, you decide" is now "You decide"); the map is
its own page, and the eight numbers, the two charts and the merged pull
requests are only on their own pages (`docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md`).

Amended (2026-12-24, Caleb Koster): an admin can make the menu a narrow strip
of its drawings and make it whole again, with the button beside "LangQuest
Next". Caleb asked for a menu that collapses and expands. The strip keeps
each page's number or dot, so the state of every page stays on every page,
and the page's name shows beside a drawing under the pointer. The browser
remembers the choice. A phone keeps its row at the top.

Amended (2026-12-31, Caleb Koster): the menu has nine lines, and the Overview opens on what
waits for a person, with its answer beside the list
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`). `docs/decisions/2026-11-24-overview-map-of-where-problems-happen.md` already
replaced its map.

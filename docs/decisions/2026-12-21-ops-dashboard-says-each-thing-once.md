# The ops dashboard says each thing once, and a page's number is the rows that wait on a person

Date: 2026-12-21 · By: Carl Sauder · Status: partly superseded by 2026-12-31-nine-pages-and-one-name-for-who-acts-next

Reason: Carl looked at every page of the ops dashboard and found it "too
complex and verbose to easily see what is going on in each area and be able
to quickly determine what things I should take action on". A review of every
page that day showed why. The menu's numbers were not things to do: Nightly
tests showed 611 and Research 141, the numbers named inside one line, while
the Overview's sentence said 66 choices and the pages listed other counts.
The Overview was about 20 screens long, and 26 of its rows were user issues
that all said Claude's run had ended before it wrote a verdict. The same
facts were listed on several pages (what people sent on Support and on User
reports, with two different counts; the stores on App stores, Releases and
the Overview; the database's size four times; the Claude plan twice), and
the same words were on every card. The day after a weekend, most numbers
showed amber "lower than usual". Decided:
- **One number for what waits on a person** (`apps/admin/src/pageSummary.ts`
  `pageActs`). A line is one row, whatever number its words name. A page's
  number is its rows in Needs you and You decide; a page whose work is a list
  (User issues, Research, Tutorial videos) counts what its own list holds
  under "waits on you" in place of the lines that only count that list. The
  menu, the page's sentence, the Systems page and the Overview all read this
  one function. The menu draws no line of the last 7 days: with a number that
  is not a count of work, its rise and fall said nothing to act on. The watch
  still stores each page's count of lines (`apps/admin/src/navCounts.ts`) as
  a record.
- **The Overview says only what to act on** (`pageOverview.ts`): the
  sentence, four numbers, what the dashboard could not read as one grey row,
  Needs you, You decide, On its way, Watching. A list page is one row of You
  decide. The map is its own page, Map; the charts of errors, the merges and
  the other numbers stay on the pages that already had them. The Frontier
  Claude plan shows on the Overview only when it runs ahead of the week; its
  numbers are under Keys and access.
- **A fault of the dashboard is not a problem of the product.** A part it
  could not read is a grey row with Read again, turns a dot amber and adds
  nothing to a number. An issue whose run ended before its verdict is a run
  to try again, with one button for all of them, not a choice for a person.
- **Each fact has one home.** What the stores say is part of Releases (no App
  stores page); every message people sent is part of User reports (not under
  Support); the database's size is on Database. The pages behind the scenes
  are one menu line, Systems, with a row for each. All sections has no menu
  line.
- **Words are said once.** A row does not repeat its page's name or draw the
  five steps; the card has them. A page is asked about from one Ask Claude
  button in the top line, not from a box at the end of every page. A card's
  tag is where it stands in the same four words as the Overview (Act now or
  Fix soon, You decide, On its way, Watching).
- **Only a number that is off is a row.** Numbers in their usual range fold
  into one line. A day is read against days of its own kind, weekend days
  against weekend days (`usualFor`).
- **A long page shows one list at a time.** User reports and Tutorial videos
  show their parts behind tabs, a long table its first 20 rows, and done
  messages fold.
- **Every list of items starts folded**, as User issues does
  (`pageIssues.ts` `foldCard`): a page's lines, User reports, each message,
  Research and the Tutorial videos lists show one line for each item, and a
  tap opens its card. Carl: lists "should start collapsed to make dashboard
  sections smaller when opened". A card shown alone stays whole.

This changes choices in these decisions, each amended in its file:
`2026-11-18-ops-dashboard-menu-and-overview`,
`2026-11-21-ops-dashboard-summary-and-details`,
`2026-11-21-the-overview-shows-the-frontier-claude-plan`,
`2026-11-23-ask-claude-from-every-dashboard-card`,
`2026-11-24-overview-map-of-where-problems-happen`,
`2026-11-24-user-reports-have-their-own-page-and-go-first`,
`2026-11-26-release-timeline-on-the-releases-page` and
`2026-12-01-user-issue-cards-start-folded`. How the page works now
is in `docs/admin.md`.

Reverse if: admins miss a number or a picture the Overview no longer shows
and open its page for it every day (put that one back, not all of them); a
page's number hides work because a line that names many items needs each
acted on apart (then give that page a list of its own, as User issues has);
or reading weekend days apart leaves too few days to give a range on a
number that matters.

Amended (2026-12-31, Caleb Koster): the menu has nine lines, and only the
Overview has a number: how many things wait for a person. A page's own sentence still counts its rows by
the one rule of this decision
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`).

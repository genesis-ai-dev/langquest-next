# The ops dashboard has nine pages, one list of issues, and one name for who acts next

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster asked for an audit of the whole dashboard interface, "how we can better organize,
consolidate, and display the information there", and "Show everything visually, before and after". The audit
found, on 2026-12-31:

- 27 pages and 20 menu lines. The numbers of the menu added to 70, because one issue counted on two lines.
- 132 open issues on six pages. 31 of them waited for a person, and the Issues page said "Nothing needs you".
- The same questions two times on the Overview, and a page of questions 20 screens long.
- Seven names for "you must act" and five for "Claude must act".
- A page's top took up to 291 px, because its sentence was in a narrow column.

Caleb saw a picture before and after for each of 12 changes, and answered: "It looks amazing. Once the
foundational rework is done, please do all of this."

This partly supersedes `docs/decisions/2026-12-21-ops-dashboard-says-each-thing-once.md` (the menu's lines and
their numbers), `docs/decisions/2026-11-18-ops-dashboard-menu-and-overview.md` (the same, and the rows of the
Overview), `docs/decisions/2026-12-31-one-list-with-all-the-questions.md` (the page Your questions),
`docs/decisions/2026-11-24-user-reports-have-their-own-page-and-go-first.md` and
`docs/decisions/2026-12-11-ops-dashboard-uploads-page.md` (a menu line for each), and
`docs/decisions/2026-12-26-one-map-for-the-videos-and-the-issues.md` (the map's own menu line). How it works is
in `docs/admin.md`, "The Overview, the menu".

Chosen:

- **A page is a subject, and its views are tabs** (`apps/admin/src/pageHomes.ts`): Overview, People, App health,
  Releases, Tutorial videos, Messages, Issues, Claude's work, Systems. Each section is in exactly one page. A new
  section goes in one of the nine; it does not get a menu line.
- **Every old address still opens.** Links to a section are in emails, issues and pull requests.
- **The questions are on the Overview**, the list at the left and the answer beside it. This keeps the one list
  and its answers, and removes the page that a person had to open to use it.
- **One Issues page**: a table, the timeline and the map draw the same issues. Who found an issue is a filter,
  not a page.
- **Six names for who acts next, each with one colour**: You, Claude, Check, Store, Later, Done
  (`apps/admin/src/wayWords.ts`). The one rule of
  `docs/decisions/2026-12-31-one-list-and-one-rule-for-the-dashboard.md` chooses the name.
- **The menu has one number**, on the Overview: how many things wait for a person. The other lines have a dot
  when something is broken. So nothing counts two times.
- **The look, the charts and the cards do not change.** Caleb's rule is to keep the screens that he did not ask
  to change.

Considered: keep the 27 pages and only correct the names and the numbers. Rejected: a person then still looks at
six pages to know the state of the issues. Considered: a page for each role. Rejected: the same few people do
all the roles. Considered: remove Timeline and Map. Rejected: Caleb asked for each, and they answer other
questions than the table.
Reverse if: people use Find anything or an old link to reach a section because they cannot find it in the menu,
or a tab becomes the page that most visits want first.

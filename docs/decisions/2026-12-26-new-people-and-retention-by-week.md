# The ops dashboard shows new people and who stays by the week they started, as counts with no id

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: Caleb asked to see how many people start with LangQuest Next, how many
of them come from old LangQuest (v2), and how many keep using it. The People
and organizations page had only totals. Other products show this as new people
each week, a cohort table (a row for each start week, a column for each week
after), a weekly chart of who came, stayed, came back and stopped, and the
first steps of a new person. Decided:
- **It leads People and organizations.** Four blocks come before the ones that
  were there (`apps/admin/src/pageGrowth.ts`). New to LangQuest and from old
  LangQuest are apart in each. Nothing there was removed.
- **Weeks, not days.** Teams work in sessions some days apart and phones are
  offline for days, so a daily count would show people as gone who are not.
- **Counts are kept, people are not.** The records of what a phone did leave
  after 90 days, and a retention table needs longer. `diag.growth_fill` counts
  the last 11 weeks again every hour into `diag.growth_starts` and
  `diag.growth_weeks` (numbers by week, no id), and older weeks stay as they
  were. The other choice, a row for each person and week, would keep a history
  of each person past the 90 days we promise.
- **Accounts with one name made within 7 days are one person.** On one
  training day, 24 accounts had 11 names. Two people with the same name who
  start in the same week count as one; that is rarer.
- **LangQuest's own accounts are left out** (`diag.growth_ours`,
  `ops.team_accounts`), and the page says how many. This includes an account
  whose every organization one of ours started, because those are demos and
  tests. A real team whose only organization we made for them would be left out
  too, until somebody there joins or makes another.
- **Use is something a person did**: opened the app or a language, listened,
  recorded or sent work. A sync that sent nothing is not use.
Store downloads are not shown: no source the dashboard reads has them.
Reverse if: we start organizations for real teams as a habit (then leave out
only listed accounts), or a question needs one person's history (then that
needs its own privacy decision).

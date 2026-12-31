# The dashboard checks its own numbers, and a closed thing never waits on a person

Date: 2026-12-31 · By: Caleb Koster · Status: accepted

Reason: Caleb Koster asked if the ops dashboard is accurate. An audit found 6 rows that were not
true. Research said that 24 items wait on a person, and 10 of them were closed. It listed 150 of 606
findings, and 31 open ones were not on the page. An issue whose fix merged 14 days before stood as
"merges soon". User issues gave three different counts of closed issues. Five issues of one pull
request counted as five answers. "Send phone notifications" said "In order", and the last 114
notifications did not arrive. Caleb then said: "Yes, correct these 6 rows and ensure they don't come
up again".

The causes were alike. A page read a record of what Claude once decided, and not the state of the
issue now. Or two places counted the same thing from different rows.

Chosen:

- **The state of the issue decides first.** A closed issue is fixed or dropped, whatever the fix
  record says. An open issue whose pull request merged or closed, and that no run has, waits on a
  person, and its card asks if Claude must try again.
- **Every open thing is on its page.** A limit on a list can leave out only closed things, and the
  page says how many it left out.
- **One place makes the rows, and all counts read them** (`countedIssues`, `researchNow`). A test
  fails when another file reads the raw rows.
- **The menu counts answers.** Issues of one pull request need one answer, so they count once. The
  tab still counts issues.
- **"In order" needs proof.** A job whose sends all failed says so until one arrives.
- **The database counts again, a second way, on each read** (`diag.ops_number_faults()`). A
  difference is a line on the dashboard, and the watch files it as an issue for the fix team. So a
  wrong number is found by the dashboard and not by a person.

Considered: only correct the six rows. Rejected: each was correct when it was written, and later
changes made it wrong with no failed test. Considered: a nightly agent that reads each page.
Rejected for now: these faults are rules that a query can state, which costs no tokens and runs on
each read.
Reverse if: the check reports differences that are not faults, or a read of User issues becomes slow
because of it.

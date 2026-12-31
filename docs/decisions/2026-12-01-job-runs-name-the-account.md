# A server job run that acts for one account names its profile id, and diag.jobs leaves out the accounts the watch ignores

Date: 2026-12-01 · By: Caleb Koster · Status: accepted

Reason: nine refused reset emails (LAN-354) were Google Play's pre-launch
robot, signed in as the store review account. A job run held only numbers,
a code and at most an organization and a language, so the watch for user
issues and its agents read the runs as "one person cannot reset their
password" and asked a developer to choose a message for a person who did
not exist. The phones' records already carry the account that delivered
them, and the watch leaves out the accounts in `ops.watch_ignored`. Now
`diag.job_runs.profile_id` holds the account of the reset, invite and code
emails (`password-reset`, `send-invite`, `verify-org-email`), through a new
`p_profile` on `diag_job_ingest`, and `diag.jobs`, which the watch and the
ops dashboard read, counts runs, failures and the failing streak without
those accounts' runs (`supabase/migrations/20261201190000_job_runs_name_the_account.sql`).
Their runs stay in `diag.job_runs` for whoever reads them. The profile id is
pseudonymous, as the records' `delivered_by` is: it goes with the run after
90 days and is cleared when the account is deleted (a trigger on
`deleted_profile_ids`). Recording only a flag "an ignored account" was the
other choice; Caleb chose the id, so an agent can go from a failed run to
the account's installs at once.

Reverse if: a job run's account turns out to identify people in a way the
privacy policy does not cover, or the watch must count the review
account's failures again.

Amended (2026-12-19, Caleb Koster): the ops dashboard's Phones and browsers
part leaves out the same accounts' phones (LAN-555). Its tables and lines
(`diag.ops_clients`), the `clients` totals of its charts with the lost files
and recordings (`diag.daily_compute`), and the records behind a tapped point
(`diag.detail_filters`) read no record whose `delivered_by` is in
`ops.watch_ignored`, and no install whose last account is
(`supabase/migrations/20261219150000_ops_phones_leave_out_our_accounts.sql`).
In the week to 2026-12-19 the store review account's robots sent all 9
sign-in trouble records, so the Overview's two sign-in lines named no
person. The fleet's numbers (which updates phones run, first downloads) and
`diag.daily_compute`'s job totals still count them; those are the next
places to follow if a robot's run shows there.

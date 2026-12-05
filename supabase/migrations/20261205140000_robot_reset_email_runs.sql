-- The nine refused reset emails of Nov 30 and Dec 1 were Google Play's
-- pre-launch robot, signed in as the store review account (LAN-354). They
-- came before job runs named their account
-- (20261201190000_job_runs_name_the_account.sql), so diag.jobs still counts
-- them: the reset email shows as failing 9 times running, and only a good
-- reset email would end the streak. The functions now send the robot no
-- email and record no run for it
-- (docs/decisions/2026-12-01-no-email-for-the-store-review-account.md), so
-- no good run comes from the robot either.
--
-- Each of the nine came within ten minutes of the store review account's
-- own phone records, each time from a new install of that account that
-- lived about ten minutes, as the robot's installs do; the other phones
-- sent records in every hour, failures or not. Every one was
-- refused as E_RECIPIENT_SUPPRESSED (one blocked mailbox), and no reset
-- email failed before or after them. The runs here
-- get the store review account's id (ops.watch_ignored, and
-- STORE_REVIEW_PROFILES in supabase/functions/_shared/storeReview.ts), so
-- diag.jobs leaves them out, as it leaves out that account's later runs.
-- The runs stay in diag.job_runs.
--
-- Only those nine match: a fresh or local database has none, and a run
-- that already names an account keeps it.
update diag.job_runs
   set profile_id = '94cf11b1-a942-4d53-9c7b-f2054cbb9285'
 where job = 'password_reset_email'
   and outcome = 'error'
   and error_class = 'E_RECIPIENT_SUPPRESSED'
   and profile_id is null
   and started_at >= timestamptz '2026-11-30 18:00:00+00'
   and started_at < timestamptz '2026-12-01 10:00:00+00';

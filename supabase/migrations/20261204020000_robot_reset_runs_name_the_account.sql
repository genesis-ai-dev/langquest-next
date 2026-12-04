-- The nine refused reset emails of LAN-354 were Google Play's pre-launch
-- robot, signed in as the store review account
-- (docs/decisions/2026-12-01-no-email-for-the-store-review-account.md). They
-- ran before 20261201190000_job_runs_name_the_account.sql gave a run its
-- account, so diag.jobs still counts them (a run with no profile id always
-- counts): password_reset_email shows a failing streak of 9 on the ops
-- dashboard, and the watch for user issues keeps handing LAN-354 back. The
-- job runs only when someone asks for a link, so only a person's good send
-- would end that streak, and the robot's own requests now send nothing and
-- record no run (supabase/functions/password-reset/index.ts).
--
-- Each of the nine came 8 to 17 minutes after a new install of an account in
-- ops.watch_ignored was first seen, from 2026-11-30 18:27 to 2026-12-01 09:41
-- UTC, and no other run in that time was refused. This gives those runs the
-- store review account's profile id (the one in
-- supabase/functions/_shared/storeReview.ts and ops.watch_ignored), as a run
-- records it since 2026-12-01; diag.jobs then leaves them out. The runs stay
-- in diag.job_runs.
--
-- A database without those runs (local, a branch) changes nothing.

update diag.job_runs
set profile_id = '94cf11b1-a942-4d53-9c7b-f2054cbb9285'
where job = 'password_reset_email'
  and outcome = 'error'
  and error_class = 'E_RECIPIENT_SUPPRESSED'
  and profile_id is null
  and started_at >= timestamptz '2026-11-30 18:00:00+00'
  and started_at < timestamptz '2026-12-01 10:00:00+00';

-- The nine refused reset emails of LAN-354 name the store review account
-- (docs/decisions/2026-12-01-job-runs-name-the-account.md).
--
-- 20261201190000_job_runs_name_the_account.sql made diag.jobs count a job's
-- failing streak without the runs of the accounts in ops.watch_ignored, so
-- that Google Play's pre-launch robot, signed in as the store review account,
-- no longer reads as a person who cannot reset a password. But the nine runs
-- that led to it came before diag.job_runs had profile_id: they hold none,
-- so diag.jobs still counts them. And since PR 803
-- (docs/decisions/2026-12-01-no-email-for-the-store-review-account.md) the
-- robot's reset sends no email and leaves no run, so no good run comes to end
-- the streak: password_reset_email stays "failed its last 9 runs" on the ops
-- dashboard, and the watch for user issues keeps LAN-354 open, or opens it
-- again an hour after it closes.
--
-- The runs are the robot's: each was refused with E_RECIPIENT_SUPPRESSED
-- between the review mailbox's bounce on 2026-11-30 and PR 803, the only
-- phone that recorded a reset problem then was the review account's, and no
-- reset was refused after PR 803 while the robot went on using the app.
-- Only rows with no account change, so a second run changes nothing; a
-- database without these rows (local, a branch) changes nothing either.

update diag.job_runs
set profile_id = '94cf11b1-a942-4d53-9c7b-f2054cbb9285'
where job = 'password_reset_email'
  and outcome = 'error'
  and error_class = 'E_RECIPIENT_SUPPRESSED'
  and profile_id is null
  and started_at >= timestamptz '2026-11-30 18:00:00+00'
  and started_at < timestamptz '2026-12-01 10:00:00+00';

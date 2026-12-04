-- The nine refused reset emails of 2026-11-30 and 2026-12-01 were Google
-- Play's pre-launch robot, signed in as the store review account (LAN-354,
-- docs/decisions/2026-12-01-no-email-for-the-store-review-account.md). They
-- were recorded before a job run could name its account
-- (20261201190000_job_runs_name_the_account.sql), so diag.jobs still counts
-- them: password_reset_email shows as failing its last 9 runs, and keeps
-- showing until a reset email goes out. Reset emails are asked for only when
-- someone needs one, so that can take days, and the watch for user issues
-- hands the failing job back (and would open LAN-354 again after its close).
--
-- Each of these runs came while the robot's phones were active on the review
-- account, the only phone that recorded a refused reset link then was one of
-- them, and since the server sends that account no email the robot has run on
-- every Android build and no reset email has failed. So these runs get the
-- review account, as a run recorded today would, and diag.jobs leaves them out.
-- Only where ops.watch_ignored lists the account (production): elsewhere this
-- changes nothing.

update diag.job_runs r
   set profile_id = '94cf11b1-a942-4d53-9c7b-f2054cbb9285'
 where r.job = 'password_reset_email'
   and r.outcome = 'error'
   and r.error_class = 'E_RECIPIENT_SUPPRESSED'
   and r.profile_id is null
   and r.started_at >= timestamptz '2026-11-30 18:00:00+00'
   and r.started_at < timestamptz '2026-12-01 19:00:00+00'
   and exists (select 1 from ops.watch_ignored w where w.profile_id = '94cf11b1-a942-4d53-9c7b-f2054cbb9285');

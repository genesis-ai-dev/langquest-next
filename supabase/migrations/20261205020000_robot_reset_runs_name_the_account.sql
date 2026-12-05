-- The nine refused reset emails of 2026-11-30 and 2026-12-01 were Google
-- Play's pre-launch robot, signed in as the store review account (LAN-354,
-- docs/decisions/2026-12-01-no-email-for-the-store-review-account.md). They
-- were recorded before a job run could name its account
-- (20261201190000_job_runs_name_the_account.sql), so diag.jobs still counts
-- them: password_reset_email shows as failing its last 9 runs, and keeps
-- showing until a reset email goes out. Reset emails are sent only when
-- someone needs one, so that can take days, and the watch for user issues
-- hands the failing job back again and again (and would open LAN-354 again
-- after its close).
--
-- The last reset email sent before them (2026-11-30 09:37 UTC) came minutes
-- after the robot's phones of build 78 left, and bounced; each refusal after
-- it came while the robot tested builds 79 to 86, and the only phone that
-- recorded a refused reset link then was one of the robot's. Since the server
-- sends that account no email (PR 803), no reset email has been refused. So
-- these runs get the review account, as a run recorded today would, and
-- diag.jobs leaves them out. Only where ops.watch_ignored lists the account
-- (production): elsewhere this changes nothing.

update diag.job_runs r
   set profile_id = '94cf11b1-a942-4d53-9c7b-f2054cbb9285'
 where r.job = 'password_reset_email'
   and r.outcome = 'error'
   and r.error_class = 'E_RECIPIENT_SUPPRESSED'
   and r.profile_id is null
   and r.started_at >= timestamptz '2026-11-30 18:00:00+00'
   and r.started_at < timestamptz '2026-12-01 19:00:00+00'
   and exists (select 1 from ops.watch_ignored w where w.profile_id = '94cf11b1-a942-4d53-9c7b-f2054cbb9285');

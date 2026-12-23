-- The job that copied the Linear issues ended with the switch on 2026-12-22 (docs/issues-plan.md step 5), and its
-- code is gone, but its schedule stayed. So diag.jobs() called it stopped, and the dashboard and the watch for user
-- issues reported it (LAN-580). With no schedule it is never late, as `projection_large` before it
-- (20261019110000_projection_pass_in_container.sql). The row stays for the job's old runs, which name it.
update diag.job_schedule
  set every = null, runs_on = 'retired 2026-12-22: the issues are kept in the database, not in Linear (docs/issues-plan.md)'
  where job = 'issues_copy';

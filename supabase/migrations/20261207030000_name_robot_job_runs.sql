-- The email job runs from before runs named their account (LAN-354): give
-- each the account the watch ignores whose short-lived phone was open then.
--
-- Since 20261201190000_job_runs_name_the_account.sql a reset, invite or code
-- email run names its account, and diag.jobs leaves out the runs of the
-- accounts in ops.watch_ignored. The runs before it hold no account. Nine
-- refused reset emails (Nov 30 to Dec 1) and one refused invite (Nov 30)
-- were Google Play's pre-launch robot, signed in as the store review
-- account: a new emulator install of that account, one per Android build,
-- was open within minutes of each. Since 82d624b5 the robot gets no email,
-- so no good run came after them, and diag.jobs still counts a failing
-- streak of nine reset emails that no person had. The watch hands LAN-354
-- back every 12 hours for it.
--
-- A run is named when a short-lived install of exactly one ignored account
-- was open (first_seen to last_seen, 10 minutes either side) when the run
-- started, as docs/diagnostics.md "Who hit it" matches them by hand.
-- Short-lived (at most an hour) is the robot's mark: it opens a new install
-- for about 10 minutes per build. A browser or a reviewer's phone of an
-- ignored account stays open for days and would catch a person's runs. A
-- run in no such window, or in the windows of two ignored accounts, keeps
-- no account and still counts. The runs stay in diag.job_runs.

create or replace function diag.name_ignored_job_runs(p_job text, p_before timestamptz)
returns bigint
language sql
set search_path = diag, pg_catalog
as $$
  with matched as (
    select r.id, min(i.profile_id) as profile_id
    from diag.job_runs r
    join diag.installs i
      on r.started_at between i.first_seen - interval '10 minutes' and i.last_seen + interval '10 minutes'
     and i.last_seen - i.first_seen <= interval '1 hour'
    join ops.watch_ignored w on w.profile_id = i.profile_id
    where r.job = p_job
      and r.profile_id is null
      and r.started_at < p_before
    group by r.id
    having count(distinct i.profile_id) = 1
  ), named as (
    update diag.job_runs r set profile_id = m.profile_id
    from matched m
    where r.id = m.id
    returning r.id
  )
  select count(*) from named
$$;
revoke all on function diag.name_ignored_job_runs(text, timestamptz) from public;

-- Once, for the email runs from before 20261201190000 (deployed Dec 1).
select diag.name_ignored_job_runs(j, timestamptz '2026-12-02 00:00:00+00')
from unnest(array['password_reset_email', 'invite_email', 'verification_email']) as j;

-- The refused email runs from before runs named their account (LAN-354) take
-- the account of the robot that asked for them.
--
-- Since 20261201190000_job_runs_name_the_account.sql a reset, invite or code
-- email run names its account, and diag.jobs leaves out the runs of the
-- accounts in ops.watch_ignored. The runs before it hold no account. Nine
-- refused reset emails (Nov 30 to Dec 1) and one refused invite (Nov 30) came
-- while Google Play's pre-launch robot was signed in as the store review
-- account: a new short-lived install of that account, one for each Android
-- build, was open within minutes of each. Since 82d624b5 that account gets no
-- email and leaves no run, so no good run came after them: diag.jobs still
-- counts a failing streak of nine reset emails that no person had, the ops
-- dashboard shows the job failing, and the watch hands LAN-354 back every 12
-- hours.
--
-- A refused email run with no account, started before p_before, takes the
-- account of the one ignored account whose short-lived install (at most an
-- hour: the robot opens a new one for about 10 minutes per build) was open
-- within 10 minutes of it, as docs/diagnostics.md "Who hit it" matches them
-- by hand. Only the email jobs, whose runs act for one account, are named: a
-- scheduled job's run belongs to no account. A long-lived install (a browser,
-- a reviewer's phone) names nothing, since it would catch people's runs. A run
-- in no such window, or in the windows of two ignored accounts, keeps no
-- account and still counts. Good runs keep no account: they do not hold up a
-- streak. The runs stay in diag.job_runs.

create or replace function diag.name_ignored_job_runs(p_before timestamptz)
returns bigint
language sql
set search_path = ''
as $$
  with matched as (
    select r.id, min(i.profile_id) as profile_id
    from diag.job_runs r
    join diag.installs i
      on i.profile_id in (select w.profile_id from ops.watch_ignored w)
     and i.last_seen - i.first_seen <= interval '1 hour'
     and r.started_at between i.first_seen - interval '10 minutes' and i.last_seen + interval '10 minutes'
    where r.profile_id is null
      and r.outcome = 'error'
      and r.job in ('password_reset_email', 'invite_email', 'verification_email')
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
revoke all on function diag.name_ignored_job_runs(timestamptz) from public;

-- Once, for the runs written before the email functions named their account
-- (deployed Dec 1, 2026).
select diag.name_ignored_job_runs('2026-12-02T00:00:00Z');

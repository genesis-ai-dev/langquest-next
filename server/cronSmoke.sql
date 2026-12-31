-- The scheduled jobs (decision 42): push delivery, which calls the Edge
-- Function push-delivery, created by the schedule migration where the Vault
-- secrets exist. The projection pass is never on pg_cron: it runs in the
-- app's Worker's job container, on a local stack too (decisions.md 141,
-- 148). A reset
-- leaves neither, so scripts/db-test.mjs sets the secrets and runs the
-- migration before this file; it cleans up after itself. The Inbox purge
-- (decision 122), the purge of cron's own run history, of comments copied
-- from YouTube over 30 days old (186, amended) and of snapshots (204), and
-- the ops dashboard's daily totals (254), its phone counts (257) and its
-- upload counts (2026-12-11) and its counts of new people (2026-12-26), and the
-- purge of what people sent on the public roadmap and of the copies of emails to
-- contact@langquest.org after a year, and of the v2
-- import's log after 60 days, need no secret:
-- their migrations schedule them, so a reset keeps them and so does the
-- clean-up here. Push delivery calls the function only when
-- push_work_waiting() says something is waiting.
\set ON_ERROR_STOP on

do $$ declare j record; begin
  for j in select * from (values
    ('langquest-push-delivery', '* * * * *', '/functions/v1/push-delivery'),
    ('langquest-purge-cron-history', '41 3 * * *', 'delete from cron.job_run_details'),
    ('langquest-purge-notifications', '17 3 * * *', 'delete from public.notifications'),
    ('langquest-purge-snapshots', '7-59/10 * * * *', 'ops.purge_snapshots()'),
    ('langquest-purge-tutorial-comments', '29 * * * *', 'ops.tutorial_comments_expire()'),
    ('langquest-daily-totals', '4-59/10 * * * *', 'diag.daily_fill()'),
    ('langquest-ops-counts', '2-59/10 * * * *', 'diag.ops_cache_fill()'),
    ('langquest-ops-uploads', '6-59/10 * * * *', 'diag.ops_uploads_fill()'),
    ('langquest-ops-growth', '21 * * * *', 'diag.growth_fill()'),
    ('langquest-purge-roadmap', '53 3 * * *', 'ops.roadmap_expire()'),
    ('langquest-purge-contact-emails', '57 3 * * *', 'ops.contact_emails_expire()'),
    ('langquest-purge-v2-import', '5 4 * * *', 'delete from v2_import.passes')
  ) as t(name, schedule, fragment) loop
    if (select count(*) from cron.job where jobname = j.name) <> 1 then raise exception 'expected exactly one cron job %', j.name; end if;
    if (select schedule from cron.job where jobname = j.name) <> j.schedule then raise exception 'cron job % has schedule %', j.name, (select schedule from cron.job where jobname = j.name); end if;
    if (select command from cron.job where jobname = j.name) not like '%' || j.fragment || '%' then raise exception 'cron job % does not call %', j.name, j.fragment; end if;
    if j.name = 'langquest-push-delivery' and (select command from cron.job where jobname = j.name) not like '%push_work_waiting()%' then raise exception 'push delivery is called when nothing is waiting'; end if;
    if not (select active from cron.job where jobname = j.name) then raise exception 'cron job % is inactive', j.name; end if;
  end loop;
  if exists (select 1 from cron.job where jobname = 'langquest-stream-projections') then raise exception 'the projection pass is scheduled on pg_cron; it runs in the job container'; end if;
  if (select count(*) from cron.job where jobname like 'langquest-%') <> 12 then raise exception 'unexpected langquest cron jobs: %', (select string_agg(jobname, ', ') from cron.job where jobname like 'langquest-%'); end if;
end $$;

-- Leave the database as a reset does.
select cron.unschedule(jobid) from cron.job where jobname in ('langquest-stream-projections', 'langquest-push-delivery');
delete from vault.secrets where name in ('langquest_project_url', 'langquest_push_delivery_secret');

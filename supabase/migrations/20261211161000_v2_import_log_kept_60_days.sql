-- The v2 import's log: an index for how it is read, and an end to it
-- (docs/v2-import.md section 6).
--
-- `diag.v2_import_status` counts the log lines of each project's latest
-- transfer, and nothing served `pass_id`, so each load of the ops dashboard
-- read the whole log once per project, hundreds of times. The same index
-- serves deleting a transfer, whose lines go with it.
--
-- Every transfer and every line had been kept since the first, at least four
-- lines for each project read. Once a day, what is over 60 days old goes,
-- but for each project's latest transfer and its latest good one, with their
-- lines: what the board and Support read of a project that came over long
-- ago (v2_import_plan, v2_import_status).
create index if not exists log_pass_idx on v2_import.log (pass_id);

do $$
begin
  perform cron.unschedule(j.jobid) from cron.job j where j.jobname = 'langquest-purge-v2-import';
  perform cron.schedule('langquest-purge-v2-import', '5 4 * * *', $job$
    with latest as (
      select distinct on (project_id) id from v2_import.passes order by project_id, started_at desc
    ), good as (
      select distinct on (project_id) id from v2_import.passes
      where finished_at is not null and error is null order by project_id, started_at desc
    )
    delete from v2_import.passes p
    where p.started_at < now() - interval '60 days'
      and p.id not in (select id from latest) and p.id not in (select id from good);
    delete from v2_import.log where pass_id is null and at < now() - interval '60 days';
  $job$);
end $$;

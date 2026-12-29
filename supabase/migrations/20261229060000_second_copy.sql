-- The second copy of the recordings at Backblaze (docs/blobs.md, The second
-- copy; server/secondCopy.ts): its runs are recorded, and diag.jobs says when
-- they stop. Until the key is applied the job never runs, and a job that
-- never ran is not stale.
insert into diag.job_schedule (job, every, slack, runs_on) values
  ('second_copy', interval '6 hours', interval '2 hours', 'Cloudflare container behind the app Worker (job tick)')
on conflict (job) do update set every = excluded.every, slack = excluded.slack, runs_on = excluded.runs_on;

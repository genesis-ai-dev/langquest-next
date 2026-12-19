-- Reopen the verse timing jobs that one aligner ended while Bible Brain refused its machine (LAN-517).
-- On 2026-12-19, from 00:15 to 00:46 UTC, Bible Brain answered HTTP 403 to every Bible's own page
-- (/bibles/{id}) for one aligner of the batch run, while the other aligners went on. That aligner
-- ended each job it claimed with the 403 as its error, one about every 3 s, until no job waited:
-- 606 jobs of 340 recordings. The queue never takes the same recording and books twice
-- (timing_jobs_add_batch), so no plan would queue them again. scripts/timings/runner.py now leaves
-- such a job claimed for another run instead of ending it.
--
-- A reopened job waits again; its claim gives the chapters it saved before, so the runner goes on
-- from there. A job published with part of its chapters is published again when it ends.
update public.timing_jobs
   set finished_at = null, error = null, claimed_by = null, claimed_at = null, published_at = null
 where finished_at is not null
   and error like 'DownloadForbidden: Bible Brain GET /bibles/% -> HTTP 403';

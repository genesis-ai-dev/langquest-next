-- Puts back in the queue the verse-timing jobs that one aligner ended wrongly (Caleb's yes, 2026-12-21).
--
-- On 2026-12-19 00:15-00:47 UTC, Bible Brain refused every request from one GitHub runner
-- (run 50409618432, slot 16). The runner took each waiting job, got a 403 for the Bible's own page,
-- and ended the job as refused: 606 jobs in 30 minutes. The Bibles were never refused; the other 15
-- runners read the same Bibles. scripts/timings/runner.py now gives a job back and stops when Bible Brain
-- refuses the machine. The chapters these jobs saved before stay: a claim hands them to the runner,
-- which does not time them again.
update public.timing_jobs
   set finished_at = null, error = null, claimed_by = null, claimed_at = null,
       note = 'back in the queue 2026-12-21: one runner was refused by Bible Brain on 2026-12-19'
 where finished_at >= '2026-12-19 00:15:00+00' and finished_at < '2026-12-19 00:50:00+00'
   and claimed_by = 'github 50409618432/1 16'
   and error like 'DownloadForbidden: Bible Brain GET /bibles/% -> HTTP 403';

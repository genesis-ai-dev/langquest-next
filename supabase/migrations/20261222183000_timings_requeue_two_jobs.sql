-- Puts back in the queue two verse-timing jobs that ended for a passing error (LAN-517; Caleb's yes, 2026-12-22).
--
-- BSSWBTN2DA: Bible Brain's file server answered 503 for one chapter (REV 13) on 2026-12-18.
-- MPXPNGN2DA: the app Worker refused a good token for a moment on 2026-12-22, while it read GitHub's keys
-- (apps/web/worker/githubOidc.ts, fixed with this). The chapters both saved stay and are not timed again.
-- The other four ended for what Bible Brain has or lacks: they stay ended, and those chapters have no timings.
update public.timing_jobs
   set finished_at = null, error = null, claimed_by = null, claimed_at = null,
       note = 'back in the queue 2026-12-22: ended for a passing error'
 where (id = '78b0241e-f449-4a17-bc8f-283e640fe9e3' and error = '1 chapters failed: REV 13: media download -> HTTP 503')
    or (id = '873c7b88-15c1-4ec8-8330-d2383829d7a1' and error like 'RuntimeError: /api/timing-jobs?progress: HTTP 401%');

# Verse timings for every Bible Brain recording FCBH has none for are made by fia-align in GitHub Actions and served through the Worker's timestamps route

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: of Bible Brain's 1,476 Bibles with text and audio, 577 had no verse
timings from FCBH: 203 Old Testament and 555 New Testament recordings, about
25,000 hours (count of 2026-12-15). Without timings a reader's audio plays
whole chapters and no verse highlights. Decision 62 has fia-align make the
timings Bible Brain lacks, but nothing ran it: no host, and the timing job
queue had never had a row. Caleb chose (2026-12-16) GitHub Actions over his
Mac or Cloudflare: Cloudflare's containers have no GPU and Workers AI cannot
run MMS_FA, and this repository is public, so its 4-CPU runners are free;
MMS_FA ran at 6.8 times real time on such a machine, so about 20 runners at
once take about 8 days. So:
- `.github/workflows/timings.yml` plans and aligns. The plan (weekly, and by
  hand) lists every Bible's recordings the app would play (`chooseFilesets`,
  bible.ts) that FCBH has no timestamps for and that `/download` lets our key
  keep, and queues one job for each New Testament and four for each Old
  (book groups of about 250 chapters, under a runner's six hours). The
  aligners claim jobs, save each chapter's `timing@1` as it is made, and let
  go of a job near their time limit, so the next run goes on from there.
- GitHub holds no production key: the runs reach the queue only through the
  Worker's `/api/timing-jobs` (timingJobs.ts), which lets in that workflow on
  main by its OIDC token, as the tutorial and merge-check doors do (141, 186).
  The aligner holds the Bible Brain key, as the numbering survey does, and is
  paced so the app's shared key stays far under FCBH's limit.
- fia-align's aligning code moves into this repository (`tools/fia-align`,
  Caleb, 2026-12-16), so the run needs no access to the private
  genesis-ai-dev/fia; only the aligning code came, not fia's verse editor,
  survey or database worker. It is now public, as this repository is; the
  MMS_FA weights it downloads stay CC BY-NC 4.0.
- A person's request (`request_timings`) is taken before the batch's jobs.
- Most of these Bibles are not library items, so decision 62's publisher
  cannot reach them. The Worker's `/api/bible/timestamps` answers our passing
  chapters in FCBH's shape when FCBH has none, and a Bible's `timestamps` says
  a recording is timed once all its jobs ended; phones keep that answer as they
  keep FCBH's, and ask again a week after a chapter had none. A job for one of
  LangQuest's own editions (`langquest.source.*`) also publishes into that
  item, as decision 62 does for an organization's request.
- Audio is deleted after each chapter and only the timings are kept (the
  Bible Brain licence, `docs/reference-material.md`).
- A person checks the run by ear (Caleb, 2026-12-16): the app Worker's
  `/timings-review` page shows one sample chapter for each language
  (`timing_samples`), plays it from Bible Brain's own link as a phone streams
  it, lights up each verse at our timing, and keeps a Global Viewer's verdict
  (good, close or off) in `timing_reviews` through `/api/timing-review`. It
  signs in with the ops dashboard's sign-in in the same tab.
Reverse if: FCBH objects to our timings (then the route stops answering ours),
the batch starves the repository's other checks of runners (then fewer
aligners at once), or a host with a GPU becomes cheaper than free runners.

Amended (2026-12-22, Caleb Koster): a job that ends with an error is accepted.
Timings are nice to have, and most such errors are Bible Brain's (a chapter it
lacks, audio that does not match its text), so nobody can act on them. The ops
dashboard's line `timings-jobs-failed`, and so the issue it files, comes only
when 10 or more jobs fail in 24 hours: that is a fault of the run, as on
2026-12-19 (606 in half an hour). Before, one failed job kept LAN-517 open for
good. The Verse timings page still lists each one.

Amended (2026-12-22, Caleb Koster): 8 aligners at once, not 16. On the evening
of 2026-12-22 the reason above came true: with the tutorial films, the 16 held
most of the about 60 machines GitHub lends, and a pull request took about 13
minutes in the merge queue, up to 20, where it usually takes 7. The run ends
about twice as late for what is left. A chapter already timed stays saved, and
the next aligner goes on from there.

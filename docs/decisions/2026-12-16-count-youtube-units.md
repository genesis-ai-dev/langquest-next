# The YouTube jobs count the units they spend, and the Tutorial videos page shows YouTube's days

Date: 2026-12-16 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-16 for "a visual reference for how many videos
we're allowed to upload to youtube, and how many were uploaded, and which
ones", to be sure the project makes the most of what Google allows, because
people in the field wait for the videos. Google lets the project make 100
uploads a day (videos.insert, a bucket of its own since 2026-06-01) and spend
10,000 units on every other call (developers.google.com/youtube/v3/determine_quota_cost,
read 2026-12-16). In December the publish job's runs ended with
`youtube_quotaExceeded` in a step after an upload: the units ran out, not the
uploads, and well before the price list says they should. By that list a new
version costs about 150 units (its playlist place 100, the old version
unlisted 51), so 10,000 units should carry about 60; the rest of the day's
units go to something the job did not count. Google shows the day's use only
in the Cloud console, which no job or thread can read.

The choices:

1. **Each YouTube job counts its calls by Google's price list.**
   `server/youtubeUnits.ts` wraps the fetcher of the publish and comments jobs:
   a call YouTube answered counts its whole price, a refused one counts 1. The
   job run keeps `units`, `units_<part>` (home pages, playlists, videos,
   channel looks, comments) and `uploads_started`. It is the price list, not
   Google's meter, but it shows where the units go. No new kind of YouTube
   call is made (Google is reviewing the project's quota request).
2. **A sixth tab on the Tutorial videos page, YouTube use.** Tiles say what
   Google allows each day, what went up in the last 7 days, how many uploads
   replaced a version less than 7 days old, and what waits now in each
   language. Then one bar for each of YouTube's days (midnight to midnight in
   California), its parts by language, striped where an upload replaced a
   version less than 7 days old, with a mark when the units ran out or a
   channel was full, under a dashed line at Google's 100 uploads. A tap on a
   bar lists that day's videos and what each replaced. A table holds the same.
   The page still opens on Waits on you
   (docs/decisions/2026-11-19-the-tutorial-videos-page-opens-on-what-waits-on-you.md).
   Read from `diag.ops_tutorial_films()` and the new `diag.ops_youtube_runs()`
   (migration `20261216013000_ops_youtube_runs.sql`); the drawing is
   `apps/admin/src/pageYouTubeUse.ts`, the data `apps/admin/src/sources/youtubeUse.ts`.

The tab also shows how many uploads replace a version that went up days
before while other languages wait: the upload order stays as decision 180
says until Caleb chooses otherwise.

Reverse if: Google gives the project a far larger day and the units no longer
stop the uploads, or the counts and Google's console disagree by more than a
tenth (then the price list is wrong, and the tab must say Google's numbers).

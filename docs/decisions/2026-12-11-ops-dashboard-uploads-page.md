# The ops dashboard's Uploads page counts recordings by the day they arrived, from small tables the database keeps up every 10 minutes by sequence number

Date: 2026-12-11 · By: Caleb Koster · Status: partly superseded by 2026-12-31-nine-pages-and-one-name-for-who-acts-next

Reason: Caleb asked that Global Viewers see what goes on across every
organization and language, and unexpected drops in uploads, as the old
LangQuest stats window in Miro showed for LangQuest v2. The log holds about
2.8 million events and has no index on `received_at` (decision 161: an index
there would lock the log while it builds), so a read of a week of every
organization's recordings at once is past the page's 15 s limit. Decided:
- **Counted every 10 minutes, by sequence number.** `diag.ops_uploads_fill()`
  (migration `20261211194500_ops_uploads.sql`, pg_cron
  `langquest-ops-uploads`, job `ops_uploads`) reads each stream's events after
  its last counted sequence number (`diag.upload_cursors`), through the log's
  primary order, up to 300,000 events a run, and adds them to small tables by
  organization, language and day. The page reads `diag.ops_uploads()`. The
  first runs count the whole log in about 2 hours; the page says so while
  more than 50,000 events wait.
- **Lines count by the day work arrived.** LangQuest v2 work comes in through
  the import days after it was recorded (on 2026-12-11 the median was 4.7
  days; 36% came after 7 days). A count by the day work was recorded always
  looks like a drop for its last week. So the chart shows both days, with the
  last 7 recorded days shaded "Still arriving", and the lines use the day it
  arrived.
- **A drop is a person's question.** A language with a usual week of 100 or
  more that sends under half of it, or nothing, raises a watch line
  (`uploads-language-dropped`, `uploads-language-quiet`) for a person to ask
  the organization. No Linear issue: a team that stops is not a bug.
- **People are counted, never named.** People's ids are kept 60 days to count
  them, and diag_reader cannot read them; organizations and languages are by
  name, as elsewhere on the dashboard (decision 161).
Reverse if: a run passes 60 s, or the page must be fresher than 10 minutes
(then count recordings as they arrive, in the trigger that stores them).

Amended (2026-12-14, the developer who claimed LAN-315): the same count also
keeps each device's last event, of any type and not from the v2 import, in
`diag.device_work` (a device id and a time, never a person; rows leave after
60 days), so Silent phones can tell a phone that still works from one put
away without a read of the log (decision 162, amended 2026-12-14).

Amended (2026-12-16, Caleb Koster): the drop lines are no longer raised. A
grid of small line charts, one for each language and sorted by Most down or
Most up, shows the same languages first, and the LangQuest Next app and v2
have a chart each (docs/decisions/2026-12-16-uploads-by-source-and-language-trends.md).

Amended (2026-12-31, Caleb Koster): the page is the tab Recordings of the page People. What it counts
did not change
(`docs/decisions/2026-12-31-nine-pages-and-one-name-for-who-acts-next.md`).

# The sync cloud in the header alone says what waits to upload: no upload bar over the screens

Date: 2026-12-03 · By: Caleb Koster · Status: accepted

Reason: on an Android phone, a translator recorded on the Record page and a
green "All uploaded" bar stayed at the top. It could not be closed, and it
went only when Caleb left the screen and came back. That was decision 166 as
amended on 2026-11-12: the bar sat above the screens, so as it went every
screen moved up by its height, and a tap aimed a moment before landed on
whatever moved under it. So "All uploaded" stayed until the next screen. On
the recorder, a person stays on one screen for a long time, so the bar stayed
with it. Caleb asked why, and said long-term upload status belongs in the
cloud icon. The cloud in every header (`SyncIndicator`) already says the
same as the bar did: its number is the work waiting to upload, by passage
(docs/decisions/2026-12-01-sync-counts-work-by-passage.md), its ring turns
while work goes up, its dot and glyph say live, offline or refused, and a tap
opens Sync and offline. Caleb chose (2026-12-03) to remove the upload bar:

- **No bar over the screens.** `UploadBar` (sync/uploads.tsx) and its hold on
  "All uploaded" and on its height (`useBarMoves`, `DoneMark`, `HeightHold`)
  are gone. Nothing above a screen comes or goes with uploads, so no screen
  moves under a tap, when work starts to wait or when the last of it went.
- **The cloud says it.** Its number, ring and dot are unchanged. Sync and
  offline's Uploads fold and Me's Sync and offline line keep their words
  ("3 passages waiting to upload"), and the Sync screen still says "All
  uploaded" when nothing waits, since a person opened it to ask.
- **"Work without internet"** points at the cloud's number, not the bar, and
  the trailer frames the header with the cloud.

Considered: the bar only while work waits, with no "All uploaded" (the bar
then goes as the last upload ends, and the screen moves up under the finger,
the fault the 2026-11-12 amendment fixed); keeping the bar as it was.

Supersedes decision 166's upload bar (its download buttons, the Sync screen
by passage and the record of what went up stand) and the bar's height hold
in docs/decisions/2026-12-01-sync-counts-work-by-passage.md.

Reverse if: people in the field do not see that work waits on the phone
(field reports, or support finding work that waited unnoticed for days);
then the cloud's number grows or takes a colour of its own, before a bar
comes back.

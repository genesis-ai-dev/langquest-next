# Any published version can be sent to a check, and the check hears that version

Date: 2026-12-02 · By: Caleb Koster · Status: accepted

Reason: Caleb asked on 2026-12-02 for a common way of working: record
several versions of a passage, listen and compare them, then send the one
the team likes to review. Until now a request named the passage, not a
version (decision 83, "Open"), so only the latest version had an Ask button
and every check heard the latest. Sending Version 1 after Version 2 meant
publishing Version 1's parts again as Version 3. He chose, of two proposals,
an "Ask for review" button on every published version (keeping its trash),
over picking among drafts at Done. The app picks the check this version
needs next, and any other check may be picked instead.

What was chosen:
- A new event, `v2.RequestMade`: v1's fields plus `takeId`, the version the
  check is to hear. It shares v1's merge shape (grow-only by `requestId`),
  privilege, entity key and voice note field (migration
  `20261202230000_request_about_a_version.sql`). An older build skips it, so
  it never shows the request on the wrong version; it shows no request
  instead, until it updates. Asking about the version that is the latest
  still writes v1, which every build reads the same way, so Done and the
  record's ask page are unchanged (core `commands.ask`).
- A v2 request is answered by a check of its kind on that version or a newer
  one (the team moved past it), and is no longer open once that version is
  deleted (core `derivePassage`).
- Core `versionChecks` says, for one version, which checks it passed (as
  `approvedVersion` counts them), which are asked, which wait behind a
  checkpoint it has not cleared, and the first one to do: the pick. So
  Version 1 can be at the community check while Version 2 is at the peer
  check. A check behind an uncleared checkpoint is shown and not picked
  (decision 29).
- Screens: the Versions page has "Ask for review" on each version its
  author (or a lead who hands out work) may send on (ADR-029), beside Edit
  and the trash. It opens "Ask for review" (`passage/askVersion.tsx`): the
  version to hear, then every check with its people. The review screen
  plays the version the request names; the record's check row and History
  say "Version N" for such a request; the API's requests carry `versionN`
  and `takeId`.

Not chosen: drafts listed at Done to pick from (no data change, but no way
to send a version already published); giving v1.RequestMade an optional
`takeId` (an older build would read it as about the latest version and
check the wrong audio).

Reverse if: teams keep asking about older versions and expect the request to
follow the newest version instead; or older builds in the field miss v2
requests for long enough that people are not told of work.

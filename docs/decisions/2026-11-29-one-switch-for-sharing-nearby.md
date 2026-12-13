# Phones share nearby by one switch, off until turned on, only while offline, under one organization feature

Date: 2026-11-29 · By: Carl Sauder · Status: partly superseded by 2026-11-30-joining-offline-is-set-apart-again

Reason: supersedes 232 in part and
docs/decisions/2026-11-23-share-while-langquest-is-open.md in part, and
amends 220, 231 and 240. There were two ways to share with teammates:
Share nearby, a screen both people opened, and a quiet mode while LangQuest
was open, behind its own feature `nearby_open` and a switch that counted as
on. Carl wanted one mode, controlled by an on/off switch that is easy to
find and to turn on and off, with radio timing that saves the battery yet
catches most teammates, above all at a meetup where it is turned on only
for the meeting (2026-11-29). He chose:

- **One organization feature.** `nearby` turns all of it on or off: sharing,
  letting someone in offline, and the switch. `nearby_join` and
  `nearby_open` are retired. The server refuses them by name, grants and
  revokes `nearby_join` together with `nearby` for builds that still read
  it, and revoked every `nearby_open`, so an older build never starts
  sharing quietly by itself
  (`supabase/migrations/20261129100000_one_nearby_feature.sql`). Staff can
  no longer turn joining offline off alone; revoking `nearby` stops it.
- **One switch, off until turned on.** The Share nearby switch is off on a
  phone until someone turns it on, except on a phone let in offline, which
  starts on (`openSwitchOf`, `keepGrant`). A phone where someone had pressed
  the old switch on keeps it on. On, it shares whenever LangQuest is in
  front with the screen on and the phone has no internet, and never in the
  background.
- **Only offline.** Online nothing runs, so a switch left on costs no
  battery and needs no warning. A room already running goes on for a
  minute after the phone comes online, and a session under way finishes
  (`offlineForSharing`), so one bar of signal at a meetup cuts nothing.
  Carl accepted that a teammate with internet then carries no work to one
  without.
- **Where it is.** On Work while offline, under the card Work leads with,
  and on Sync and offline always, online too, so it can be turned on before
  leaving (`NearbyWorkCard`, `NearbySwitchRow`). Carl chose this over a
  button at the top of every screen. Its line says what it does now, and
  with a permission missing it says why and offers Allow there, so a phone
  no longer has to open Share nearby to be allowed.
- **Share nearby stays, behind the switch.** It shows the switch, who is
  nearby, what came across, Connect and A new person. With the switch on
  and the phone offline its radios run while it is open, as before: the
  screen awake, Connect, the hotspot, no limit on files. Off, it says how to
  turn it on; online, that it waits for no internet.
- **Meetup, steady and sleep.** For ten minutes after the room starts (the
  switch turned on, LangQuest back in front, the phone gone offline) and
  after hearing a teammate not heard for half an hour, it scans all the
  time. Then it keeps the timing it had at "Up to date" (six seconds a
  minute, the radios off one minute in four), and after half an hour with
  nobody heard, six seconds every three minutes (`NEARBY_OPEN_CADENCE`,
  `NearbyCadence` in `packages/sync/src/nearbyRoom.ts`). All starting
  guesses, to be tuned from the diagnostics' minutes on the air and
  scanning.
- **Kept as they were.** The 14-day window for quiet sessions, with Connect
  on Share nearby as the way to meet a teammate outside it; the 100 MB
  limit on quiet sessions; no tap, no hotspot and no prompt from the quiet
  room. A phone with a cover has no switch and shares only from Share
  nearby after a press each time (231).

What was built is docs/nearby-sync-plan.md 15.15.

Reverse if: teams leave the switch off and stop sharing (a switch on by
default for some organizations or roles would be the next step), teammates
with internet are often the only ones holding what others need, the timing
misses teammates at meetups or drains batteries in the field, or staff need
to turn joining offline off alone.

Amended (2026-11-30, Carl Sauder): its first point is superseded in part.
Letting someone in offline is a feature of its own again, `nearby_join`,
needing `nearby` too, not granted with it and revoked with it
(docs/decisions/2026-11-30-joining-offline-is-set-apart-again.md).

Amended (2026-11-30, Carl Sauder): coming back to LangQuest begins no
meetup. Some people flip in and out of the app all day, and each return
began ten minutes of scanning all the time, a battery cost they could not
see the reason for. The radio timing now carries on from where the last run
left it, by the clock, while the switch stays on and the phone offline
(`timingCarriesOn`, `NearbyCadenceState`): LangQuest back in front, the
screen unlocked, a screen giving the radios back or a rest ending. Turning
the switch on, the phone going offline, and hearing a teammate not heard for
half an hour still begin a meetup; closing LangQuest or restarting the phone
starts afresh.

Amended (2026-11-30, Carl Sauder): the switch is in every header now, as a
button that opens a sheet with the switch and a row to Share nearby, beside
the sync status, which is in every header too; Work has no Share nearby card,
and Sync and offline has a Share nearby row and a Give LangQuest to a new
person row in place of the switch row
(docs/decisions/2026-11-30-share-nearby-in-every-header.md).

Amended (2026-12-04, Carl Sauder): Share nearby's page on a phone with no
cover keeps the switch's meetup, steady and sleep timing and no longer stops
after five minutes "Up to date"; it keeps the screen awake through the meetup
and while it shares, then lets it sleep. The switch's room keeps the screen on
while it shares, up to ten minutes a session, asks for files with no limit on
power, and lets two iPhones use Apple's direct Wi-Fi once such a link has come
up on the phone (docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md).

Amended (2026-12-04, Carl Sauder): the switch is named Automatically, and
Share nearby has a second switch beside it, Meeting: full speed (the screen
on, looking all the time, Connect, the hotspot, an iPhone joining an
Android's Wi-Fi, no limit on files) until ten minutes after the last
transfer, with Automatically on or off. Share nearby's page no longer runs
its own room on a phone with no cover; it shows the one room the two switches
run (docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md).

Amended (2026-12-08, Carl Sauder): one switch again, named Share nearby, in
place of Automatically and Meeting; turning it on asks an iPhone's Local
Network question too. Full speed is a share started from a card on Share
nearby, which ends by itself, and the switch's room offers taps and makes a
hotspot for a partner that tapped
(docs/decisions/2026-12-08-share-nearby-is-one-switch.md).

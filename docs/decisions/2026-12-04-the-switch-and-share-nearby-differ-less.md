# The Share nearby switch and Share nearby's page share alike where it costs no prompt, and say where they still differ

Date: 2026-12-04 · By: Carl Sauder · Status: partly superseded by 2026-12-04-a-meeting-switch-and-share-nearby-a-view

Reason: amends docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md,
docs/decisions/2026-11-23-share-while-langquest-is-open.md,
docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md and
docs/decisions/2026-11-30-share-nearby-in-every-header.md. With the one switch,
phones share in two ways: by themselves on any screen while LangQuest is open
(the switch's room), and on Share nearby's page. Carl saw that they behaved
differently with nothing telling a person how, and that the page did less than
the switch once it was up to date: it stopped after five minutes until Look
again, where the switch kept finding. An audit that day listed every difference.
Carl asked to remove the four that cost no prompt and little battery, to make
the words say what is still different, and to fix two statements found untrue
(2026-12-04). He chose:

- **Share nearby keeps the switch's timing.** On a phone with no cover its room
  has the switch's meetup, steady and sleep timing (`NEARBY_OPEN_CADENCE`) and
  no idle stop, where it stopped after five minutes "Up to date". It keeps its
  taps, its hotspot, an iPhone joining an Android's Wi-Fi, and no limit on
  files. It keeps the screen awake through the meetup and while it shares
  (`screenKeptAwake`), then lets the screen sleep, and the screen going off
  stops it as it stops the switch's room, so a phone left on the page in a
  pocket goes off the air after the phone's own screen timeout, the bound the
  idle stop stood for. A phone that wears a cover keeps its limits (decision 231).
- **The switch keeps the screen on while it shares,** up to ten minutes a
  session (`NEARBY_OPEN_AWAKE_MS`, `openKeptAwake`), so a screen timing out does
  not cut a session. Waiting costs nothing more: the screen is never kept on
  while nothing moves.
- **No 100 MB limit on power.** A session of the switch's asks for files with no
  limit while the phone is charging (`openFileBytesOf`, `nearbyPluggedNow`), as on
  Share nearby, since the limit was there for the battery. It serves what it is
  asked as before, on power or not.
- **Two iPhones use Apple's direct Wi-Fi under the switch** once such a link has
  come up on the phone before (`nearbyAwdl`, `radiosFor`'s `quiet`). iOS asks its
  Local Network question once, and only a yes lets a link come up, so the switch
  still asks nothing. Until then, and always between an iPhone and an Android,
  whose join shows a system prompt each time, recordings wait for Share nearby
  as before. The Bonjour type goes on the air only while such a link comes up,
  as an Android's `DIRECT-` name already does under the switch.
- **The words say what still differs.** The switch's help names which recordings
  wait for Share nearby (between an iPhone and an Android phone, between two
  iPhones until each has shared recordings there once, between Android phones
  whose Wi-Fi Direct does not connect), and that the screen stays on while it
  shares; Share nearby's line says its phones can join each other's Wi-Fi; the
  limit's line says it holds only off the charger.
- **Two untrue statements fixed.** Share nearby's page, which on a phone with no
  cover asks for a permission only once the switch is on, said the permission
  was used only while that page was open; it now uses the switch's words
  (`permissionWordsOf`), and a phone with a cover keeps the page's. The privacy
  policy said only Android shares, only while Share nearby is open, and named a
  "Hold teammates' recordings" switch removed on 2026-11-30; it now says what
  runs and when, and what the phone keeps.

Still different, on purpose: the hotspot and an iPhone joining an Android's
Wi-Fi only on the page (a system dialog each time, and the hotspot's server
listens on every network), taps only on the page, and the 14-day window renewed
only by a meeting on the page (a taken phone must not keep itself in, 15.8).

What was built is docs/nearby-sync-plan.md 15.22.

Reverse if: the diagnostics' battery per hour on the page rises past the
switch's by more than its screen, sessions still end when screens time out
(then a longer `NEARBY_OPEN_AWAKE_MS`), phones on power fill or heat with
files, or iPhones under the switch find Apple's Wi-Fi asks again or fails
where the page's does not.

Amended (2026-12-04, Carl Sauder): on a phone with no cover, Share nearby's
page runs no room of its own, so its first point no longer holds: opening the
page changes nothing, and the full-speed room (the screen on, looking all the
time, taps, the hotspot, an iPhone joining an Android's Wi-Fi, no limit on
files, the 14-day window renewed) is a meeting, turned on with its own switch
and off ten minutes after the last transfer. What is "still different, on
purpose" is now the difference between Automatically and a meeting
(docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md).

Amended (2026-12-08, Carl Sauder): what was still different on purpose is a
tapped share's now, not a meeting's: the hotspot and an iPhone joining an
Android's Wi-Fi for a teammate a person tapped for, and the 14-day window
renewed by that tap; the switch offers taps. The switch keeps the screen on
while it shares or a card waits, never below a fifth of the battery, and its
limit on files is set by the battery, not only by the charger; Local Network
is asked when the switch is turned on
(docs/decisions/2026-12-08-share-nearby-is-one-switch.md).

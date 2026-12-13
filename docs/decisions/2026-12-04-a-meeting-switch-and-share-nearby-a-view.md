# Share nearby has two switches, Automatically and Meeting, the header's button opens it, and opening it changes nothing

Date: 2026-12-04 · By: Carl Sauder · Status: superseded by 2026-12-08-share-nearby-is-one-switch

Reason: supersedes in part
docs/decisions/2026-11-30-share-nearby-in-every-header.md (the button's sheet)
and docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md (the
page's own room and its timing), and amends
docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md and
docs/decisions/2026-11-23-share-while-langquest-is-open.md. Even after the two
ways of sharing differed less, opening Share nearby's page put the phone in
another mode: it took the radios, kept the screen on and offered Connect and
the hotspot, and leaving the page took them away. Carl found that odd, since
people open the page for other reasons too (who is nearby, what came across)
and nothing said a screen changed how the phone shares (2026-12-04). He chose
to make full speed a switch of its own, to rename the existing switch, which
really is sharing by itself, to have the header's button open the page with
both switches on it, and to end a meeting ten minutes after the last
transfer. He liked none of the names offered and had no better one, so the
words are "Automatically" and "Meeting", avoiding "in the background", which
the switch never does. The page says why there are two: sharing fast uses the
battery, so Automatically is for every day and saves it, and a meeting is for
when people get together and shares everything (Carl found the first words did
not say why). He chose:

- **Two switches, on Share nearby's page.** **Automatically** is the switch
  of 2026-11-29 renamed: off until turned on, it shares by itself on any
  screen while LangQuest is open, in front and offline, with no prompt.
  **Meeting** is full speed for a while: the screen stays on, it looks for
  teammates all the time, Connect reaches a phone that has not found this one,
  Android phones can make and join a hotspot, an iPhone can join an Android's
  Wi-Fi, and files have no limit. A meeting works with Automatically off. A
  meeting with Automatically on renews the 14-day window for each teammate it
  meets, as opening Share nearby together did; with Automatically off the
  phone keeps no such days, since it never shares by itself.
- **A meeting turns itself off** ten minutes after the last session that
  moved anything, or ten minutes after it was turned on if nothing moved, and
  never during a session (`NEARBY_MEETING_MS`, `meetingModel.ts`). Locking the
  phone or sending LangQuest to the back stops the radios, as for every room;
  the ten minutes go on. It lives in memory only: closing LangQuest, a cover
  or another person signing in ends it. Like Automatically, it shares only
  offline, and only where the organization has `nearby`.
- **The header's button opens Share nearby**, with no sheet, from every
  screen. During a meeting it has a small badge with the Meeting switch's
  people on the disc's bottom-left edge, and its spoken name says so. Carl
  first saw a ring round the disc and chose the badge: the ring made the
  button unlike the sync status, the bell and the ? beside it, while the
  header already marks states with badges and dots on a disc of one size.
  Where this phone cannot share the open language, the page says why, in its
  own words; a phone that holds the organization's certificate but no key for
  the language says it is not ready to share yet.
- **Opening the page changes nothing.** On a phone with no cover there is one
  sharing room for the open language, run by Automatically or a meeting
  (`useNearbyWhileOpen.native.ts`); the page shows what it sees and its Connect
  reaches it (`sharingRunNow.ts`). Opening the page starts no radio and leaving
  it stops none. What came across stays on the page until another language or
  person. The two switches have no icon, which only narrowed
  their words (Carl), and Experimental sits beside the heading above them, as
  it sat beside the sheet's title.
- **A phone with a cover is unchanged** (decision 231): no switch, no meeting,
  and the page's own room after a press each time.

What was built is docs/nearby-sync-plan.md 15.23.

Reverse if: people turn on a meeting and forget it often enough that the
screen kept on drains batteries (a shorter `NEARBY_MEETING_MS`), teams stop
meeting once Share nearby no longer starts by opening it (the 14-day window
then lapses, which the teammates' lines say), people cannot tell the two
switches apart, or a team needs the hotspot or Connect where nobody thought
to turn a meeting on.

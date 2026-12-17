# An iPhone calls an Android to it with its name, and a save from a teammate's phone starts the full-speed share where this phone's tap brings it

Date: 2026-12-16 · By: Carl Sauder · Status: accepted

Reason: in Carl's test of 2026-12-16 an iPhone (iOS 27.3) and an Android 16
KB1004S met with the switch on. Share nearby showed a "Share recordings" card
for the Android. After "Download from U U's phone" the sheet knew no sizes for
study guides or notes and dictionaries, and the phones later showed a
Bluetooth pairing request. The two phones' records said why. The Android had
connected twice over Bluetooth: both sessions ended done with no files moved,
and the iPhone's tap was what would bring up Wi-Fi (`tap` `here`). Bluetooth
moves no files, and the sizes come only with them. Then the full-speed share
from the card ran for three and a half minutes with no session, and the
iPhone's two attempts to connect failed. The save's ask made the iPhone connect
at once (decision 2026-11-30-save-from-a-teammates-phone-on-the-map), and that
link dropped after 12 seconds. Both are the pairing that
`docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md`
moved away from. An Android connects to an iPhone heard by name only when the
iPhone has something new, and this Android, up to date with it, had nothing
new. So the iPhone waited 90 seconds (`waitForAndroidMs`) or a tap, and
connected itself. Carl chose to have the Android connect whenever the iPhone
wants it to, and then to have the save start the full-speed share:

- **The call** (`NearbyRoom`'s `onAir` and `calls`). An iPhone that wants an
  Android to connect now puts a mark on the summary its name carries. It
  wants this when it is asked to save from that Android (`ask`), or is
  sharing at full speed for it (`callFor`, the share's teammates). The mark
  is new each time the call begins. The Android takes the summary for new
  and connects at once. It does so once: what it heard before a session is
  stale after that session. The room still chooses with its own summary.
  Only an Android heard by its scan response is called. Two iPhones and two
  Androids meet as before.
- **The ask waits for the call.** Asked to save from a teammate it calls, an
  iPhone no longer connects at once (`PartnerInRange.called`). It waits
  `waitForAndroidMs`, then connects itself, as for any Android. That covers
  an Android that cannot read its name.
- **The save starts the share.** A save waits, and is not partial, when a
  session with its teammate left its files waiting for a faster link
  (`NearbySave.tap`). Those files were never asked of that phone. Where this
  phone's tap brings the link, the save starts the full-speed share with
  that teammate, once, as the "Share recordings" card would (`saveShareDue`,
  `shareWhenDue`). It does so at the tap, if a session already said so (the
  cards' `waiting`). The Download tap counts as the person's tap that
  decision 2026-12-08-share-nearby-is-one-switch asks before an Android
  hosts a hotspot. It also lets an iPhone that said no to joining Wi-Fi be
  asked again (`forgetDeclined`). The share records its card as
  `recordings`, so the field records need no new word. Where the teammate's
  tap is needed (an Android saving from an iPhone), the sheet asks for it:
  "These files need a faster connection. Ask Sam to tap Share recordings on
  their phone, and keep both phones close."

What was built is docs/nearby-sync-plan.md 15.26. It is JavaScript only, so a
carried build or an update brings it. Nothing here was run on phones.

What it costs: while it calls, the iPhone's summary reads as new to every
Android in range that it echoes. Such an Android with nothing to swap makes one
short Bluetooth session, once a call. Before the full-speed share, the sheet
still cannot know the sizes. Over Bluetooth only, the first session with the
teammate says the save needs the share, so a save whose files waited starts
it a session later than a tap on the card would. A share that brings no link
(the person says no to joining Wi-Fi, or the hotspot fails) leaves the save
waiting. Stop, and then the download again, starts another.

Reverse if: an iPhone's call draws Androids it does not want often enough to
slow the one it wants, or Androids still do not come once called (then the
iPhone should not connect at all, and the save should say so).

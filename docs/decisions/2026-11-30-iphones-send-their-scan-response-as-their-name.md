# iPhones send their scan response as their Bluetooth name, an Android connects to an iPhone, and two iPhones meet without a tap

Date: 2026-11-30 · By: Carl Sauder · Status: accepted

Reason: supersedes in part decision 256, whose own "Reverse if" foresaw it:
an iPhone that can send Find whole lets the taps go. Testing an iPhone
(iOS 27.0.1) with an Android 16 KB1004S (BigdroidOS 4.0.5) on 2026-11-30,
every link the iPhone opened to the Android failed: right after it connected,
iOS's own Bluetooth sent a request the Android's stack never answered
(`ais_request_cback: Unknown/unexpected LE AIS ATT request: 0x06`, "Unable to
send GATT server response", `CID: 0`), pairing began, the pairing failed on
the Android, and the link died ("The connection dropped before the end";
a half-paired iPhone then failed every link at once, `ltk_request_reply: key
size=0`). The iPhone's own way of finding our service was not the cause: an
iPhone build that asked for every service failed the same way. A prototype in
which the Android connected to the iPhone instead linked with no pairing and
exchanged three changes each way. An Android could not connect to an iPhone,
though, without giving up the echo that keeps a played-back advert from
drawing a connection (256), since an iPhone's advert carried nothing but its
salt. An app on an iPhone can put only service UUIDs and a local name on the
air, so the name carries it. The feature is still in test, so no phone on
older code needs the old way to keep working (Carl, 2026-11-30). He chose:

- **The name carries the whole scan response**, not only an echo: the same
  16 bytes an Android sends as its second UUID (`r` and the masked tag,
  summary and echo), as 22 base64url characters (`FindCodec.nameOf`, Kotlin
  and Swift). A new one goes on the air with each new `r`: the iPhone's
  advert goes off and on again under the same salt (`BleFind.swift`'s
  `update`). Phones read a name that decodes to a version 4 UUID as the
  response (`FindMatcher.hear`), so an iPhone is known by tag, summary and
  echo as an Android is (`SeenPhone.viaName`): "Up to date" is exact, a phone
  meets an iPhone only when one has something new, and an iPhone heard again
  after half an hour begins a meetup, as an Android does.
- **An Android connects to an iPhone it hears by name**, at once, once the
  name's echo names its salt. An iPhone leaves an Android to connect, and
  connects itself only after `waitToConnectMs` (an Android that could not
  read its name). Two iPhones heard by name, and two Androids, go by tag
  (`NearbyRoom`'s `connectsFirstTo`, `choosePartner`). So two iPhones meet
  with no tap, on Share nearby and while LangQuest is open.
- **A name that does not come whole** (cut short, or a phone that scans
  passively) leaves the iPhone heard by its advert alone, as 256 had it: an
  Android echoes it and leaves it to connect, and two iPhones get "A teammate
  may be nearby" and the tap.

What it costs: an iPhone's Bluetooth name, while Share nearby runs, is 22
random-looking characters that change every few seconds; it reads as nothing
without the organization's key, as an Android's scan response does, and
someone near may see such a name in a Bluetooth list. The iPhone's advert goes
off for a moment each time its name changes. It is native code on both
platforms, so it needs store builds and a carried build (246). The Wi-Fi step
after an Android opens the link (the iPhone joining the Android's group) was
not seen in the prototype, whose iPhone copy could not hold the hotspot
capability; a real-phone test checks it before release.

What was built is docs/nearby-sync-plan.md 15.18.

Reverse if: iOS does not put the name on the air whole or often enough (then
the iPhone falls back to its advert alone, and the taps come back), Androids
cannot read it reliably, or the KB1004S's stack is fixed and an iPhone
connecting is fine again (then the plain tag rule could hold for every pair).

Amended (2026-12-11, Carl Sauder): an iPhone waits longer for an Android than
two phones that go by tag wait for each other: `waitForAndroidMs`, 90 seconds,
not the 20 of `waitToConnectMs`. The audit of 2026-12-11
(docs/nearby-sync-plan.md 15.25) found that an iPhone cannot tell an Android
that could not read its name from one in a session with someone else, or one
listening in bursts with LangQuest open, so after 20 seconds it often
connected to an Android that was about to connect to it, which is the pairing
this decision moved away from. Asked whether the iPhone should still connect
at all, Carl chose to keep that and wait longer first. 90 seconds is longer
than the minute between such an Android's bursts; it was picked in that
session and not measured on phones, and it is a setting in JavaScript. The
time a phone began to wait is also forgotten once a session with that
teammate ends: before, an iPhone that had waited once for an Android connected
to it with no wait at every later meeting. What it costs: an iPhone whose name
does not come whole, and any pair where one phone's build is from before this
decision, meet 90 seconds after they hear each other, not 20. A tap still
connects after the shorter wait. Reverse if: Androids that cannot read a name
are common enough that people wait (then a shorter wait), or iPhones still
open links to Androids that read names (then a longer one, or none).

Amended (2026-12-16, Carl Sauder): an iPhone that wants an Android to connect now marks the summary its name carries, with a mark new each time. That is when it is asked to save from the Android, or sharing at full speed for it. An Android connects at once to an iPhone whose summary is new to it, so one up to date with the iPhone, which before had nothing new to connect for, now comes. The iPhone's own connection, after `waitForAndroidMs`, stays as the fallback (docs/decisions/2026-12-16-an-iphone-calls-an-android-and-a-save-starts-the-fast-share.md). In Carl's test of 2026-12-16, the iPhone's Share recordings and its save each ended with the iPhone connecting itself and the pairing request.

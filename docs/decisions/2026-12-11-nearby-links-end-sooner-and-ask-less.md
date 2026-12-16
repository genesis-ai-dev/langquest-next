# A nearby link ends half a minute after its phone goes, and an iPhone's no to a network is remembered

Date: 2026-12-11 · By: Carl Sauder · Status: accepted

Reason: Carl asked for an audit of Share nearby between two iPhones and between
an iPhone and an Android (performance, security, function), and then for
everything it found to be fixed. The audit read the code; nothing in it was run
on a phone. What it found, and what was built, is docs/nearby-sync-plan.md
15.25. These are the choices in it that could have gone another way.

- **A Wi-Fi link whose other phone gives no sign of life for 30 seconds is
  gone** (`deadAfterMs`, from JavaScript). A teammate who walked off mid-file
  held the session for the file's ten minutes, since nothing below JavaScript
  noticed. Both phones now set keepalive's own times, and an iPhone also drops
  a link whose sent bytes go unacknowledged that long. An Android that is
  sending does not get the matching limit (`TCP_USER_TIMEOUT`): on some
  kernels it ends a healthy link whose reader is only slow, and a phone busy
  folding events is slow. For that one case the stall clock stays the limit.
- **A person's Cancel on "wants to join Wi-Fi network" is `NO_PERMISSION`, and
  the iPhone asks nothing more for ten minutes** or until they tap a card. One
  Cancel was followed by the question for the group on any band, then the
  hotspot, then the next session's. No new native code was added for it: a new
  code needs the diagnostics allowlist changed in the database, and
  `NO_PERMISSION` beside the link kind says the same thing.
- **The Local Network check looks over Apple's direct Wi-Fi too.** A phone in
  the field is on no Wi-Fi network, and with nowhere to browse the answer
  stayed not known, which keeps two iPhones off direct Wi-Fi under the switch.
  The other fix considered, letting an iPhone that was asked and not refused
  try direct Wi-Fi anyway, could bring iOS's question up in the middle of
  something else, which the one switch was built to avoid. The check's service
  is now named as a link's is; `lq-` in it marked the app to anyone browsing.
- **Leaving during a join is looked at again once the join ends.** The audit
  proposed no longer excusing the background during a join on an iPhone, on
  the reading that iOS's questions leave the app `inactive`. That reading is
  not confirmed on a phone, and were it wrong every join would stop itself. So
  the excuse stays, and the app reads its state again two seconds after the
  join has ended.
- **Connections that have not opened are limited in the room, in JavaScript**
  (eight), not in the native module: it is a matter of what to trust, which is
  the room's, and an app update can change it.
- **An iPhone waits 90 seconds for an Android before it connects itself**
  (`waitForAndroidMs`), not the 20 two phones going by tag wait. The iPhone
  cannot tell an Android that could not read its name from one that was busy,
  and the audit left the choice to Carl, who kept the iPhone's connecting and
  chose a longer wait first. It is recorded as an amendment to
  docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md.

Reverse if: links between healthy phones end `LINK_DROPPED` more often on the
store build after 2026-12-11 than before (then a longer `deadAfterMs`, or 0, in
an app update); people who cancelled the Wi-Fi question by mistake wait ten
minutes for recordings (then a shorter `joinDeclinedMs`); the Local Network
check still answers not known in the field (then the other fix, with a line
before the question); or a real phone shows that a join's question does send
the app to the background and back within the two seconds (then nothing
changes), or after them (then a longer `joinSettleMs`).

# Share nearby packs its messages over Bluetooth, asks for three files at a time, and lets a refused batch wait

Date: 2026-12-11 · By: Carl Sauder · Status: accepted

Reason: the performance audit of that day found four places where Share nearby
took longer than its radios did (its items 19 to 22).

Over Bluetooth, at a reported 20 to 70 KB a second, messages went as plain
JSON. Two phones that both say `packed` in Hello now send the long ones packed
(`packages/sync/src/nearbyPack.ts`), at half the size or less. It is ordinary
DEFLATE, so a later build may pack with the phone's own zlib, and its 500 or so
lines are ours, where a package (fflate) would have done: what it reads could
come from a stranger, so the one thing that matters most in it, that nothing
comes out larger than it said or keeps the phone busy, is ours to hold and
test, and it is held to Node's zlib both ways. It is JavaScript and not native
so that it goes out in an app update. Over Wi-Fi it would cost more time than
it saves, and a message that carries a key is never packed, since how small a
sealed message packs says something of what is in it.

A phone asked for one recording, waited for it, checked and kept it, worked out
everything it still wanted, then asked for the next. It now asks for three at a
time, which every build in the field already answers, and works that out once a
second. A session's byte limit can so be passed by three files, not one.

A batch the relay refuses whole went up again at every sync. It now waits a
minute, then 5, 15 and 60, and Sync now sends it at once: what would let it
through is seldom this phone's to change.

On Bluetooth itself, the connecting phone waits for an acknowledgement of every
512 bytes. The next store build can do without (`pipeAckBytes`), and ships with
that off: a phone that drops one such write loses the whole session, no test
here can show that none does, and an app update can turn it on once two real
phones have. What that build does at once is ask for the shorter connection
interval (`pipeLowLatency`), which loses nothing if refused.

Reverse if: field diagnostics show sessions between phones that pack ending as
malformed, or old phones slow while they pack (then only messages short enough
for one block, or the phone's own zlib); files refused for want of room rise
(then back to one at a time); or work waits at a carrier whose refusal had
already lifted (then shorter waits).

Amended (2026-12-11, Carl Sauder): writing without an acknowledgement ships on
(`pipeAckBytes` 16 KB), not off. Share nearby is still only tested, by the
organizations LangQuest staff turned it on for, so a session lost to a dropped
write costs a tester a second try, and the test is what will show whether any
phone drops one. Also reverse if: sessions over Bluetooth between phones on the
store build after 2026-12-11 end in `TAG_FAILED` or `LINK_DROPPED` more than
before; 0 in an app update does it.

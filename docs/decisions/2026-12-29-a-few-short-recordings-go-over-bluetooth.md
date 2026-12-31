# A few short recordings go over Bluetooth, so an iPhone's owner is not asked to join a network for them

Date: 2026-12-29 · By: Carl Sauder · Status: accepted

Reason: recordings never went over Bluetooth (decisions.md 224): it is too slow
for an hour of audio, so they waited for a Wi-Fi link. Between an iPhone and an
Android that link costs a question. iOS asks the iPhone's owner to join the
Android's network, each time. In Carl's test of that day, with two Androids and
an iPhone, one recording of 132 KB took 57 seconds to reach the first Android
and 80 to reach the second, with that question to answer each time. A usual
recording is about 75 KB, and nine in ten are under 165 KB (88 recordings since
1 November), which Bluetooth carries in 5 to 15 seconds at the speed real phones
moved text.

So two phones that are connected over Bluetooth, and whose next step would ask
an iPhone's owner to join a network or that can make no Wi-Fi link, first say
which recordings each wants and how large each one is. When all of them
together, both ways, are at most 300 KB, about 19 seconds of sound, they go over
Bluetooth and nobody is asked anything. Otherwise Wi-Fi carries everything, as
before. In simulated rooms of three to five phones where each made one
recording, the questions a room went from 2 to 4 down to none, and the longest
wait got shorter, also with Bluetooth at 7 KB a second, the slowest real phones
showed. A limit of 600 KB did little more there, and a slow connection would then
hold two phones for a minute and a half.

- **Only recordings.** Guides, their pictures and audio, and documents still
  wait for Wi-Fi. When a phone wants any of those too, Wi-Fi brings all of it,
  so that the owner is asked once.
- **Two Androids, and two iPhones, use Wi-Fi as before.** They make that link
  with no question, and it is quicker. Bluetooth takes over only where it does
  not come up.
- **Both phones must say `short-files`**, and both work with the same limit. A
  build that changes `shortFilesBytes` needs another name for the ability, or
  one phone would wait for recordings the other is bringing over Wi-Fi.
- **A recording on its way lets other messages through.** An Android that was
  called hands its radio a whole recording at once, and a goodbye then waited
  behind it. So the receiving phone says how much it has, and the sender stays
  at most 8 KB ahead. This is in the phones' own code, so it comes with a store
  build. Phones on older builds share as before.

How it works is in docs/nearby-sync-plan.md 15.34, and what was measured in
docs/nearby-stability-plan.md, section 5. No two real phones have moved a
recording over Bluetooth yet, and no iPhone's radio was tried.

Narrows 224, whose "failing both, events still move over Bluetooth while audio
waits" no longer holds for a few short recordings.

Reverse if: real phones take longer over Bluetooth than joining a network does,
or sessions that moved recordings over Bluetooth drop clearly more often than
those that moved text alone.

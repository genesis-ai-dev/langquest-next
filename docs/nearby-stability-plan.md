# Share nearby with three or more phones

Kind: plan · Status: in progress

Share nearby was built and tested pair by pair. A team is more than a pair.
This plan says what "good enough to use" means for three phones and more,
how each claim is tested without waiting for a team to meet, and what gets
fixed in which order. How Share nearby works is in
[nearby-sync-plan.md](./nearby-sync-plan.md) (5.11 for teams).

## 1. What the test of 2026-12-24 showed

Two Android phones and one iPhone, no internet, each lacking what the others
held: 4.5 GB in 3,200 files to move in all. Read from the phones' own
diagnostics (`npm run diag -- room-test`, section 3).

| | |
| --- | --- |
| Everything arrived | yes, on all three |
| From the first session to the last thing that came | 49 minutes |
| Longest a phone went with nothing arriving | 40 minutes (the iPhone, 11 of them giving files), 12 (an Android) |
| Times a phone was told "busy" | 60 |
| Times a person stopped and started sharing while waiting | 9 |
| Seconds a file, on the Androids | 0.59 and 0.83 |
| Seconds a file, on the iPhone, from the same Android | 0.18 |

Nothing was lost and nothing broke for good. It was slow, and two of the
three people at any moment saw nothing happen and were not told why. That is
what "not stable" looks like from the outside, and it gets worse with each
phone added, because only one pair of any three can share at a time.

The iPhone's 40 minutes had two parts. It gave files for 11 of them, and for
another 11 it sat in a session with the phone that held all 719 files it
lacked, and took none: a phone listed what it wanted once, as the files
began, and most likely its owner asked for more after that.

## 2. What good enough means

Held for 3, 5 and 8 phones, Android and iPhone mixed, over many simulated
runs (section 3), and read off every real test (section 3, the scorecard):

1. **It finishes.** Every phone ends with everything it wants, with no one
   doing more than opening LangQuest and tapping what a card asks. In every run.
2. **Nobody waits long in the dark.** No phone that still lacks something
   goes more than 5 minutes with nothing arriving while someone in range
   could give it something.
3. **It says what is happening.** A phone that waits says who is sharing and
   that its turn comes by itself.
4. **A person's day is quick.** A day's recordings and text reach a team of
   five within 5 minutes.
5. **A cut costs little.** A link that drops, or a person who leaves and comes
   back, loses at most the file under way.

## 3. How it is tested

Four instruments, from cheap and often to real and rare. Each number in one
comes from the one below it, so the simulator is only trusted as far as it
matches real phones.

**1. The room simulator** (`npm run fleet:room`,
[fleet-simulation.md](./fleet-simulation.md), Rooms). The app's own
`NearbyRoom`, `NearbySession`, room facts, cards and switch rules run on
every phone, on simulated time. Only three things are models, each set from
field records where there are any: the radios, the phones and the people.
Built. It replays the test above in 44 minutes (the middle of 12 rooms;
44 to 55 as the app was), where the real one took 49.

**2. The scorecard** (`npm run diag -- room-test <org> <from> <to>`): the
same measures, worked out from a real test's diagnostics. Built. A phone waits
only while a phone nearby may have had something for it: time after two phones
finished level is left out, unless what came later had reached the giver from a
third phone the waiting one was not level with. Until 2026-12-29 all time
between two arrivals counted, and the test of that day read as two phones over
the 5 minutes that in truth had everything until a teammate recorded again.

**3. Several emulators with the app's real radio code**
(`npm run fleet:radios`, [fleet-simulation.md](./fleet-simulation.md), Real
radios). The simulator's rooms, with the module's own Kotlin on three Android
emulators in place of the modelled radios, over Bluetooth, Wi-Fi Direct and a
hotspot, with phones cut off midway. They cannot be iPhones, and show nothing
of range, other radios nearby or real speed. Built. What it found is section 5.

**4. Real phones**, for what only they show: how fast each phone takes files,
how often iOS's join fails, two pairs on the air at once.

## 4. What was fixed

Each was tried in the simulator with and without, and kept because it moved
a measure of section 2. How each works is in
[nearby-sync-plan.md](./nearby-sync-plan.md), 15.33.

| Fix | Aimed at |
| --- | --- |
| Turns: a pair stops after 3 minutes of files when a third phone waits | 2 |
| A phone in a session listens now and then, so one that comes later can say it waits | 2 |
| An iPhone that waits counts as waiting, though it leaves an Android to connect to it | 2 |
| A phone told busy calls again within the time the pair steps aside | 2 |
| A phone that only gives files stays between its team's turns, and does not stop as idle | 1 |
| A phone that waits is told so, and not "Up to date" | 3 |
| A phone asks again in the same session for what it has come to want | 2 |
| A file that goes nowhere ends its session in one to two and a half minutes, not ten | 2, 5 |
| Each file costs an Android less (not measured on a phone yet) | the whole length |

The middle room of 12 (8 for eight phones), before and after, in minutes.
The slowest room in ten is in brackets:

| Room | Longest wait, before | After | All whole, before | After |
| --- | --- | --- | --- | --- |
| The test of 2026-12-24 | 12.7 (22.7) | 6.0 (8.1) | 44 (53) | 44 (45) |
| A whole book, 3 phones | 18.6 (22.9) | 4.4 (8.9) | 24 (25) | 25 (26) |
| A whole book, 5 phones | 17.5 (28.9) | 6.1 (9.8) | 38 (38) | 35 (36) |
| A whole book, 8 phones | 18.5 (34.5) | 6.7 (11.8) | 50 (56) | 43 (53) |
| Half a book, 4 phones, one walks off | 3.1 (12.6) | 3.1 (4.8) | 12 (22) | 12 (13) |

"Longest wait" is over every phone in those rooms: time with nothing arriving
while someone in range had something for it, giving files to others included. A
day's work reaches five phones in 3.7 minutes (4.3) and eight in 5.8 (6.1),
about as before.

Against section 2: every simulated room finished (1), and a day is quick for
five (4). A phone that still lacked something read "Up to date" for under a
minute in the middle room, and for up to three in the slowest in ten (3).
**The 5 minutes of (2) are held for a day's work and not for a whole book**: with
five phones, 58% of the phones still waited longer than that once, against 82%
before. One pair shares at a time, so no rule about turns gets there.

## 5. What real Android radios showed

Three emulators, 2026-12-24. Times come from the Mac they ran on: read them as
order and proportion, not as what a phone takes.

**Do turns work?** Yes. Two phones took a book of 60 files from a third, in
turns of 20 seconds: everyone had everything after 2.0 minutes, and in 1.8 to
2.3 in six simulated rooms of the same kind. The pair came back after stepping
aside, the phone that waited got in each time, and none of 13 connections
failed. With the fixes below: 1.9 minutes, none of 9. With the time a pair
steps aside cut from 25 seconds to 8, one phone took three turns in a row, so
the 25 stay.

**A phone vanishes in the middle of a session.** How long the other was held,
answering "busy" to the third:

| | Held for |
| --- | --- |
| Wi-Fi Direct, between two files | 64 and 73 seconds |
| Hotspot, in the middle of an 8 MB file, as it was | over 90 seconds when the run was ended; by the rule, 460 |
| The same, with the limit changed | 144 seconds |
| Bluetooth, in the middle of a document | 3 seconds; 1 when only LangQuest was closed |

Android tells a phone that is sending nothing of the other's end, so a limit
decides. It allowed for a file at 20 KB/s. It is 100 KB/s now, still 17 times
slower than the slowest phone in section 1, so a file of 8 MB holds a phone
for about two and a half minutes and one of 1.4 MB for about one and a half.
LangQuest closed, not vanished, is noticed at once on every link tried, except
over Bluetooth on the phone that was called while the other only waits for its
work (2026-12-29: nothing heard in 10 seconds). The phone
that waited got in within about ten seconds each time.

**A connection opened again right after its close.** A real fault. Android
keeps a connection for about a second after a pipe closes, and a phone that
connected again within it was let in while the other was never told: 31 of 32
times when only the connecting phone had closed. It then waited 8 seconds for
an answer. Fixed on both platforms: none of 60 on Android after. The iPhone's
code had the same step; its fix is tested as a rule, not on a phone.

**A second fault, found on the way: an Android that is connected to sent 20
bytes at a time over Bluetooth**, whatever size the two had agreed, because
the size was agreed before the pipe that should have kept it was there. It
sent at 27 KB/s where the connecting phone sent at 46; fixed, 47. On real
phones each packet waits for its turn on the air, so the difference may be far
larger. Text and events go this way until Wi-Fi is up, and all of them do when
it does not come up; files never do.

Both faults are in the phones' own code, so **they need a store build**. The
limit is not, and goes out with an app update.

**Left as it is:** over Bluetooth the third phone, which waited, lost 45 seconds
more. It called the phone that had just gone, and a call that nobody answers
is tried three times, 15 seconds each. In 60 simulated rooms one try in place
of three changed nothing that can be told from chance, and it could cost a
phone at the edge of range its connection.

**One phone records or stops sharing in the middle of a Bluetooth session**
(2026-12-29, two emulators, Android 15 and 16). In Carl's test of that day the
other phone waited a minute before it shared again. The recording phone turned
its radio off before its goodbye had gone, and when it was the one that had
been called, that ended the connection with the other told nothing:

| The phone that was called | The other phone, only waiting for its work |
| --- | --- |
| Records or stops, as it was | Heard nothing in the 10 seconds watched, 4 of 4 |
| The same, the radio off once the connection has closed | Knew within 0.6 seconds, 8 of 8 |
| Plays a clip, as it was | The session broke, 2 of 2 |
| The same, the radio off once the session is over | The session finished, 2 of 2 |

This is in the shared code, so it goes out with an app update. The recording
itself could also turn every radio off: Android was asked for the microphone
each time, and takes the app off the screen for a moment to answer even once it
is allowed (Android 15 did here, the newest 16 did not). It is asked only while
it is not.

**LangQuest leaves the screen in the middle of a Bluetooth session** (the same
day and emulators). The native code turns the radios off by itself then, before
the shared code hears of it, and it took the connection's service down first:

| The phone that was called | The other phone, only waiting for its work |
| --- | --- |
| Leaves LangQuest, as it was | Heard nothing in the 10 seconds watched, 4 of 4 |
| The same, the goodbye said before the radios stop | Knew within 0.6 seconds, 6 of 6 |

Asking Android to end the connection does nothing on the phone that was called:
Android 16 leaves that to the phone that called. So the goodbye is what tells the
other phone, and it has to get out. The first version missed one in four with the
computer busy: the goodbye stood behind every message waiting to be sent and gave
up after half a second. Now it goes next, after the message being sent; with six
of 64 KB waiting the other phone knew after 1.3 seconds, where before it heard
nothing. The phone stops advertising and looking at once, as before, and its
connections stay about a second longer, two at the most. A search for phones started in that
second was switched off with the rest (2 of 2 without the guard); it now waits
for the stop to end (2 of 2). This is in the phones' own code, so **it needs a
store build**. No iPhone was tried: the simulator has no Bluetooth.

**The other phone's last word is lost** (2026-12-29, two emulators). In that
day's test one phone called another that was sharing with the third. The answer,
`busy`, and the end of the connection came before the shared code had asked for
the next message, and the phones' own code forgot the connection with the answer
still in it. The phone took it for a broken connection, which it waits longer to
try again. It happened in 1 of about 66 such answers since 23 December. With the
answer and the end sent together and the read made after both:

| The phone that called | What it reads |
| --- | --- |
| As it was | A broken connection, 4 of 4 |
| An ended connection kept until the shared code closes it | `busy`, 6 of 6 |

The iPhone's code did the same, and has the same change and test; no iPhone's
radio was tried. This is in the phones' own code, so **it needs a store build**.

**Recordings over Bluetooth** (the same day and two emulators; the app's own
rooms, one phone saying it is an iPhone). Recordings of 130 and 75 KB crossed,
one each way at the same time, whole, in 3 seconds, and no network was joined. The emulators
move about 50 KB a second; real phones moved text at 7 to 17, so expect 10 to 30
seconds there. The first version had a fault: the phone that was called handed
its radio the whole recording at once, and all it said after that waited:

| A recording on its way, 165 KB unless it says | As first written | With the sender held to 8 KB ahead |
| --- | --- | --- |
| A message the same way, from the phone that called | 2.2 seconds | 0.1 |
| The same, from the phone that was called | 2.8 seconds | 0.1 |
| The phone that was called leaves: the other knows after | 5.9 seconds (290 KB) | 0.2 |
| The phone that called leaves: the other knows after | 0.8 seconds (290 KB) | 0.1 |
| Speed | 48 to 50 KB a second | the same |

Simulated rooms, 40 of each, a recording of 75 KB from every phone (medians):

| Room | Bluetooth, KB a second | iPhone questions a room | Longest wait of a phone, min |
| --- | --- | --- | --- |
| 3 phones, 1 iPhone | 16 | 2, now 0 | 1.0, now 0.4 |
| The same | 7 | 2, now 0 | 1.0, now 0.5 |
| 5 phones, 2 iPhones | 16 | 4, now 0 | 0.9, now 0.5 |
| The same | 7 | 4, now 0 | 0.9, now 0.8 |

A day's 30 recordings each, and a whole book, came out exactly as before: they
are over the limit. No real phone has moved a recording over Bluetooth yet.

The simulator was wrong in one thing: it let a short message through behind a
stuck file, where the radios hold it back. Corrected. With that and the new
limit the room where one walks off takes as long as in section 4, and the
longest wait in the slowest room in ten is 4.5 minutes, not 4.8.

## 6. What is still open

- **One phone serving several at once.** The only thing that would make a
  whole book much quicker for five phones and more. Large.
- **How long a file takes on an Android.** If it cost half of what it did, a
  book would reach five phones in about 24 minutes, not 35. The next real test
  says what section 4's change brought.
- **An iPhone's owner is asked to join a network more often**: 9 times in
  the replay, against 4. iOS asks for each new network. A few short recordings
  no longer need one (section 5).
- **A store build with section 5's Bluetooth fixes and recordings over
  Bluetooth.** Whether text goes
  faster between real phones is then read from their diagnostics.
- **LangQuest is killed in the middle of a Bluetooth session**: a crash, or
  Android ending it for memory. It cannot say goodbye, and the phone that called
  hears nothing (7 of 7 on emulators) and waits out its stall, a minute. Closing it
  from Android's app switcher takes it off the screen first, so it should say
  goodbye; that was not tried. The phone that called could notice by itself:
  Android told it that the other's services had changed (`onServiceChanged`,
  Android 12 and later), 2 of 2, no more than 2 seconds after the app was killed.
  LangQuest does not listen for that yet. A phone that changes its advert says the
  same, so the listener would have to look whether the service is still there.
  Needs a store build.
- **More real tests**, scored and set beside the one above. The one of
  2026-12-29, two Androids and an iPhone, moved 979 files in 13.5 minutes, one of
  the Androids leaving LangQuest three times on the way: nobody waited over 5
  minutes, and the longest wait was 3.8. Files took the Androids 0.32 seconds
  each and the iPhone 0.23.

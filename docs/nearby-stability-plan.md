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
same measures, worked out from a real test's diagnostics. Built.

**3. Several emulators with the app's real radio code.** Tried on
2026-12-23: three Android emulators ran the module's own Kotlin against each
other over Bluetooth, Wi-Fi Direct and a hotspot, and in 45 rounds 44 passed.
They cannot be iPhones, and show nothing of range or real speed. Not in the
repository yet: next would be `NearbyRoom` over it, with phones cut off
midway. It found the stall in section 4 and one fault in the Android module
that is still open (section 5).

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
| A file that goes nowhere ends its session in about a minute, not ten | 2, 5 |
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

## 5. What is still open

- **One phone serving several at once.** The only thing that would make a
  whole book much quicker for five phones and more. Large.
- **How long a file takes on an Android.** If it cost half of what it did, a
  book would reach five phones in about 24 minutes, not 35. The next real test
  says what section 4's change brought.
- **An iPhone's owner is asked to join a network more often**: 9 times in
  the replay, against 4. iOS asks for each new network.
- **A pipe the other phone is never told of** (`GattPipes.kt`,
  `onDescriptorWriteRequest`), when a connection is opened again within about
  a third of a second of its close. Seen on emulators only; whether the app
  opens one so soon is not known. Fixing it needs a store build.
- **A real test with this version**, scored and set beside the one above.

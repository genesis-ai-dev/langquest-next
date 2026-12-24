# Share nearby with three or more phones

Kind: plan
Status: in progress

Share nearby was built and tested pair by pair. A team is more than a pair.
This plan says what "good enough to use" means for three phones and more,
how each claim is tested without waiting for a team to meet, and what gets
fixed in which order. How Share nearby works is in
[nearby-sync-plan.md](./nearby-sync-plan.md) (5.11 for teams).

## 1. What the test of 2026-12-24 showed

Two Android phones and one iPhone, no internet, each lacking what the others
held: 4.5 GB in 3,200 files to move in all. Read from the phones' own
diagnostics.

| | |
| --- | --- |
| Everything arrived | yes, on all three |
| From the first session to all level | 49 minutes |
| Sessions that moved most of it | 5, one after another: 5, 7½, 11, 18 and 3 minutes |
| Longest a person waited with nothing arriving | 18 minutes (the iPhone), 11 minutes (an Android) |
| Times a phone was told "busy" | 60 |
| Times a person stopped and started sharing while waiting | 9 |
| Files a second, an Android receiving | 1.2 to 1.7 (1.2 to 2.1 MB a second) |
| Files a second, an iPhone receiving from the same Android | 5.6 (6.3 MB a second) |

Nothing was lost and nothing broke for good. It was slow, and two of the
three people at any moment saw nothing happen and were not told why. That is
what "not stable" looks like from the outside, and it gets worse with each
phone added, because only one pair of any three can share at a time.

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

**1. The room simulator** (`npm run fleet -- room…`, on simulated time). The
app's own `NearbyRoom`, `NearbySession`, file mover, cards and switch rules
run on every phone. Only three things are models, and each is set from field
records: the radios (how long finding, connecting and bringing Wi-Fi up take,
how often each fails, how fast each moves bytes, air shared by pairs in one
room), the phones (what one file and one message cost each kind of phone),
and the people (how soon they tap a card or iOS's Join question, and how long
they wait before they stop and start again). It must first **replay the test
above** and land near its numbers; until it does it proves nothing. Then it
runs rooms nobody has tested, many times over with different luck.

**2. The scorecard** (`npm run diag -- room-test <from> <to>`): the same
measures as section 2, worked out from a real test's diagnostics. A real test
and a simulated one then read the same way, and two real tests can be compared.

**3. Several emulators with the app's real radio code**, where the emulator
can carry it.

**4. Real phones**, for what only they show: how fast each phone takes files,
how often iOS's join fails, two pairs on the air at once.

## 4. Order of work

1. The simulator, and the replay that says whether to believe it.
2. Runs for 3, 5, 8 and 12 phones as the app is now: the baseline.
3. Each fix below tried in the simulator alone first, kept if it moves a
   measure of section 2, and dropped if it does not.
4. The fixes that earn it, each with a unit test, and the simulator's runs
   held to counts so a later change cannot undo them unseen.
5. The scorecard, for the next real test.

## 5. Candidate fixes

| Fix | Aimed at |
| --- | --- |
| Take files faster on Android | The whole length: 33 of the 49 minutes were Androids receiving |
| Turns: a pair that keeps a third phone waiting stops after a while and lets it go next | 2 |
| Tell the waiting person who is sharing, and that their turn comes by itself | 3 |
| Do not ask in every session for documents nobody in the room has | 4 |
| Fewer tries that cannot work (an iPhone's Wi-Fi join that just failed) | 2 |
| One phone serving several at once | The whole length with 5 phones or more; the largest change, so only if the rest is not enough |

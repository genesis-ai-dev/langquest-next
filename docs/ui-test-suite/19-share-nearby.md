# 19. Share nearby and joining without internet (NEAR)

Phones near each other sharing work with no internet, and a new person given
the app and let into the team from a teammate's phone
(`docs/nearby-sync-plan.md`).

Read [the README](README.md) first: G1 to G10, the fixture and the accounts
apply here.

Both are off for every organization until staff turn them on
(`npm run org-feature -- grant <org> nearby`, and `nearby_join` for a new
person). The phone runner turns `nearby` on for ORG2 alone, so the automated
tests here use OWNER2.

**No emulator can share.** The automated tests cover what one phone shows
before it meets another. What a pair of phones does with each other's work is
held by `npm test` (`nearbyWhileOpen.test.ts`, `nearbyRunModel.test.ts`,
`packages/sync/test`) and, over a simulated week, by the nightly fleet run
(`nearbyCarry`, `docs/fleet-simulation.md`). The radios are the Device tests',
on real phones. What a sniffer or a stopwatch must answer rather than a person
reading the screen is in the plan's section 11, not here; write its numbers
there.

For each Device test, write the makers, models and system versions in Notes.
"Offline" there means no internet with Wi-Fi and Bluetooth on: turn on
airplane mode, then turn both back on.

---

## One phone

### NEAR-001 Turn on Share nearby, and allow it
Roles: OWNER2 · Priority: P1 · Platforms: Android · Run: Auto

Preconditions: Share nearby is on in ORG2. The phone has not been asked for
nearby devices. Online.

Steps:
1. Look at the header, then at "Sync and offline".
2. Tap the "Share nearby" row, then turn the switch on.
3. Tap "Continue", and answer Android's question with "Don't allow".
4. Tap "Continue" again, and answer "Allow".
5. Turn airplane mode on, with the page still open. Turn it off.
6. Go back to "Sync and offline". Open Share nearby and turn the switch off.

Expected:
- 1: the header's button says "Share nearby: off", and the row "Off." Android
  has asked nothing.
- 2: a line says why Android will ask, before it does. The header's button
  says "Share nearby: on, needs your attention".
- 3: the switch stays on, and the page still offers a way to allow it.
- 4: "This phone has internet". The button says it waits until there is none.
- 5: the page names Bluetooth and Wi-Fi as what to turn on, not "Starting…".
  With the internet back, "This phone has internet" again.
- 6: the row says "On. It shares only while this phone has no internet."
  Where sharing began before the internet was back, the row says "On. Looking
  for teammates nearby." for up to a minute first. Off, the page and the
  button say so at once.

### NEAR-002 Neither shows where the organization has them off
Roles: TRANS · Priority: P1 · Platforms: iOS, Android · Run: Auto

Preconditions: Share nearby and Backup are off in ORG.

Steps:
1. Open "Sync and offline".

Expected:
- No Share nearby button in the header, and no "Share nearby" row or "Backup"
  fold on the page.

### NEAR-014 Refuse nearby devices twice
Roles: OWNER2 · Priority: P1 · Platforms: Android · Run: Auto

Preconditions: as NEAR-001.

Steps:
1. Open Share nearby from "Sync and offline", and turn the switch on.
2. Tap "Continue", and answer Android's question with "Don't allow". Do both
   again.
3. Tap "Open settings". Come back without allowing it.

Expected:
- 2: after the first no the page still offers "Continue". After the second,
  Android asks no more, and the page offers "Open settings" in its place.
- 3: the app's page in Android's settings. Back on the page, still "Open
  settings".

---

## Two phones and more

### NEAR-003 Two Android phones share by themselves
Roles: TRANS, REV · Priority: P1 · Platforms: Android · Run: Device

Preconditions: Share nearby is on in the organization, and on on both phones.
Both have been online once since. Both are offline.

Steps:
1. TRANS records and publishes a passage.
2. Put the phones side by side, with LangQuest open on both. Tap nothing.
3. REV plays the version and says "Needs changes" with a voice note.
4. Look at the passage on TRANS's phone.
5. Take one phone to the internet. Look at the passage on a third device.

Expected:
- 2: each phone says who it shares with, and then that it is up to date.
- 3 and 4: the recording and the review cross by themselves, and play.
- 5: both people's work is on the server, each under its own name, once.
- Write how long 2 took, and how long the recording took.

### NEAR-004 Recordings that wait for Wi-Fi
Roles: TRANS, REV · Priority: P1 · Platforms: iOS · Run: Device

Preconditions: As NEAR-003, on two iPhones, one with Wi-Fi off in its
settings. (An Android phone can tell that its Wi-Fi is off: it shares nothing
until it is on, and names it, as NEAR-001 checks.)

Steps:
1. TRANS publishes a passage. Put the phones side by side.
2. Read the card that shows. Turn Wi-Fi on, then tap "Share recordings" on one
   phone.

Expected:
- 1: the changes cross over Bluetooth, and the recording does not.
- 2: the card says how many recordings wait and to check that both phones have
  Wi-Fi on. The header's button says it needs you. After the tap the recording
  crosses and plays, and the card goes.

### NEAR-005 A team of five in one room
Roles: TRANS, REV, TREV, LADMIN, COORD · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions: As NEAR-003, on five phones, with a day's work on each.

Steps:
1. Put all five in one room with LangQuest open. Leave them.
2. Take one to the internet.

Expected:
- 1: each phone ends up to date with everyone. No phone waits for good.
- 2: everybody's work is on the server. Write how long the room took.

### NEAR-006 An iPhone and an Android phone
Roles: TRANS, REV · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions: As NEAR-003, with one iPhone. Its Bluetooth, Local Network and
Wi-Fi questions have not been asked.

Steps:
1. Turn Share nearby on on the iPhone. Answer each question as it comes.
2. Share a recording each way.
3. On a second iPhone, refuse Local Network.

Expected:
- 1: a line says why before the Bluetooth question. Write the questions, their
  order and their words.
- 2: both recordings cross and play.
- 3: the page says recordings cannot go across, and where to allow it.

### NEAR-007 Two iPhones
Roles: TRANS, REV · Priority: P1 · Platforms: iOS · Run: Device

Preconditions: As NEAR-003, on two iPhones that are on no Wi-Fi network.

Steps:
1. Share a recording each way, with full speed tapped on one.
2. Do it again with Wi-Fi turned off from Control Center on one.

Expected:
- 1: the recordings cross over Apple's direct Wi-Fi. Write how many sessions
  it took and how long from the tap.
- 2: write whether they still cross, and which card shows.

### NEAR-008 One phone walks away in the middle
Roles: TRANS, REV · Priority: P1 · Platforms: iOS, Android · Run: Device

Preconditions: As NEAR-003, with several long recordings to share.

Steps:
1. While recordings cross, walk away with one phone, or switch it off.
2. Come back.

Expected:
- 1: the other phone says it did not finish, within about half a minute, and
  can share with someone else.
- 2: it goes on, and what had crossed is not sent again.

### NEAR-009 A phone whose date is wrong, and one with an old app
Roles: TRANS, REV · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions: As NEAR-003. One phone's date is a day ahead. Later, one phone
has an app from a release too old to share with this one.

Steps:
1. Try to share with the wrong date. Read what each phone says.
2. Try to share with the old app.

Expected:
- 1: "A teammate's clock and this phone's differ by more than five minutes.
  Check the date and time on both phones."
- 2: it says the two apps are too far apart, and to update the older one.

### NEAR-010 A phone made for China
Roles: TRANS, REV · Priority: P1 · Platforms: Android · Run: Device

Preconditions: As NEAR-003, with a Xiaomi, OPPO, vivo, Honor or older Huawei
that has no Play services.

Steps:
1. Share a recording each way. Lock the screen, unlock it, and share again.

Expected:
- It shares as NEAR-003 does. Write what the maker's system asked, blocked or
  stopped.

### NEAR-011 An hour with Share nearby on
Roles: TRANS · Priority: P2 · Platforms: iOS, Android · Run: Device

Preconditions: The cheapest phone the field uses, charged, offline, with
nobody near.

Steps:
1. Leave LangQuest open for an hour with Share nearby on, then an hour with it
   off.

Expected:
- Write the battery each hour used. The phone stays cool to the hand.

---

## A new person, without internet

`nearby_join` is on in the organization. The phone that lets someone in is an
Android phone.

### NEAR-012 Give the app, and let someone in
Roles: LADMIN, NEW · Priority: P1 · Platforms: Android · Run: Device

Preconditions: LADMIN has got the install file while online. NEW's phone has
no LangQuest and has never been online. Both are offline.

Steps:
1. On LADMIN's phone, open Share nearby, "Give the app", and follow it with
   NEW's phone: join by the first code, then open the page by the second.
2. Install the app from the file. Write each warning the browser and Android
   show.
3. On LADMIN's phone, tap "Let them in", and choose a role and a book. On
   NEW's, type a name and tap "Join". Compare the two pictures on both phones,
   and let NEW in.
4. On NEW's phone, record a passage.
5. Later, take NEW's phone to the internet. Update the app from the store.

Expected:
- 2: the app opens. Every warning is one the steps on the screen name.
- 3: NEW is in the team with the role chosen, and has the language's work.
- 4: it shares to LADMIN's phone like any teammate's.
- 5: NEW is a member on the server, their work is there, and the store's
  update installs over the file's app.

### NEAR-013 A new person's phone with mobile data on
Roles: LADMIN, NEW · Priority: P2 · Platforms: Android · Run: Device

Preconditions: As NEAR-012, with mobile data on on NEW's phone.

Steps:
1. Follow "Give the app".

Expected:
- NEW's phone opens the page. If its browser goes to mobile data instead, the
  screen says what to do. Write what happened.

# Plan: nearby sync between phones

Kind: plan · Status: built and on `main`, while an organization has it on, labelled experimental:
phases 1 to 4 and 6 since 2026-11-13 (pull request 403, decisions 211 to 246), and phase 5,
iPhones sharing with Androids and with each other, since 2026-11-17 (pull request 481,
decision 256). Joining offline stays Android only; Give the app (section 14.5) joined it on
2026-11-19 (pull request 527, `docs/decisions/2026-11-18-give-the-app-over-wifi.md`).
Section 11's real-phone test has no results written in yet. Section 15, sharing while the app
is open, was drafted on 2026-11-23: its phases 7, 8 and 10 are built (the Teammates fold, on
Share nearby since 2026-11-30 (15.19), the
reminder, the `villageDay` fleet scenario, and the mode itself behind `nearby_open`, decision
`docs/decisions/2026-11-23-share-while-langquest-is-open.md`), and phase 9 needs real phones
(15.10). What follows is the plan as it
stood on 2026-11-07 (Carl Sauder), with the answers and sections added since. The purposes and the
future requirement in section 1, and the choices in section 2, are Carl's, and his answers
of 2026-11-06 and 2026-11-07 override anything older here. Everything else was checked
against the code at commit `bc1e7522` by reading it, and the second round's additions at
`eddb8297`; nothing was run. Section 5.12 is the contract that implementers code against.
Decision entries land with the phase that makes them (section 12), and everything merges
once, at the end (section 7). The security review's confirmed findings are folded in, and
what is still open is in section 13.

## 1. The goal

A team working on the same language, with no internet, can bring its phones up to date
with each other: events and audio, in both directions. Two people open a screen, the
phones find each other, and each ends up with the other's work. Reviews, requests and
recordings then move around the team as if the server were there. When any phone reaches
the internet, everything settles against the server as it does today.

Teams already work offline for a month or more (PLAN.md section 1), and today nobody sees
a teammate's work until both have been online.

Nearby sync has two purposes, in this order:

1. **Review before anyone is back online.** A teammate can review another's translation,
   and its translator can hear that review, while both are offline. This is the main
   purpose, and it decides what a phone takes first.
2. **One trip to town, and protection from a lost or crashed phone.** Every phone ends up
   holding all the team's unsent work, so any one of them can reach the internet and
   upload the whole team's work, and nothing is lost if a phone is lost or crashes (Carl,
   2026-11-06).

**A future requirement: joining offline.** A new person with a new Android phone and no
internet will need to get the app, the organization and the language from a teammate's
phone, and start work on the team (Carl, 2026-11-06). It comes after delivery (section
14). It is built on this branch as phase 6, behind a flag of its own (`nearby_join`,
section 5.10), so no team has it until staff turn it on.

## 2. Choices made

| Question | Choice |
| --- | --- |
| Which phones first? | Android with Android. iPhones come in a later phase; the protocol does not change for them. |
| Does a phone deliver a teammate's unsent work to the server? | Yes. Any one phone can upload the whole team's work. This is phase 4, and partners get the first release only with it. Keys and signatures go in from the start so that it can. |
| Which audio does a phone take? | Every recording the server does not have yet, from every phone: what this person needs first, then what they could review, then the rest. It stops only to keep 500 MB free. |
| What must the link work on? | Android phones without Google Play services, including in China, so it is our own link on Android's own APIs and not Nearby Connections. iPhones are a lower priority (section 4). |
| How does an exchange start? | Both people open Share nearby. The radios are on only while that screen is open. Section 15 proposes also sharing while LangQuest is open and offline (a draft). |
| When a phone runs short of space, may a backup go? | Yes. Files the server has and this person does not need go first, then backups, then recordings they could review. The rest are never deleted (section 5.6). |
| What are these copies called? | Nearby, for anything from a teammate's phone that the server has not confirmed. Needed and backup say why a file is kept (section 5). |
| Who gets it at the start? | It starts as experimental and off for everyone. Staff turn it on one organization at a time, beginning with a test organization. Later, an organization's admins may turn it on or off (section 5.10). |
| How do teams of three or more work? | The phones choose their own partners, and every phone ends up holding everything. Review audio goes ahead of backups across the team (section 5.11). |
| Will a new person be able to join offline? | Yes, in a later phase, on Android only, because an iPhone cannot install an app offline. The app comes from a carried APK file, built from the team's latest JavaScript. The earlier phases are shaped for it now (section 14). |

**Carl's answers of 2026-11-06.** These override the table above, the rest of this plan
and anything the readers of the code proposed.

| # | Question | Answer | Where |
| --- | --- | --- | --- |
| 1 | How does this land? | One merge at the end. Everything merges once, after one real-phone test of the whole branch. Nothing is merged by an agent. Phase 0 is not done first; the real-phone test takes its place. Certificates need a server the phones can reach, so that test needs someone's own stack, because no preview stack is deployed. | Section 7 |
| 2 | How does a phone track what a teammate has received? | A batch counter. Each phone numbers the batches it signs, and the vector records the highest number received in order, per device. Pulled events never feed it. A phone signs what is unsigned before it broadcasts a summary. Clock code and decision 15 stay as they are. Known weakness: a phone restored from a backup could reuse numbers, and teammates would skip those batches until the server has them. | Sections 5.3, 5.12 |
| 3 | How do the SQL and Kotlin get run? | A draft pull request plus a new CI job. Commit each phase on the branch and push to a draft pull request at each phase's end, so CI runs the SQL and web tests. Add a required `android-native` job scoped to the module (prebuild, compile, JUnit, lint), amending decision 150's list. Nothing merges. | Section 7 |
| 4 | What happens to work signed by a key later revoked? | Earlier work is accepted. Events dated before `revoked_at` are accepted and later ones refused, per event, in `relay_append_events`. | Section 6 |
| 5 | On a shared phone, whose unsent work may be shared? | A signed-out person's too, with the key unsealed. The install key and their certificate sit outside decision 168's seal, used only when someone signed in has opened Share nearby. Decision 168 is amended and this goes to the security review. Caleb should see it, since 168 is his entry. | Section 5.5 |
| 6 | What is in a starting copy? | State, member names and the library documents this language uses, checked by hash. No source audio or guide media. Documents from a publisher's import need a terms check that Carl has to confirm; until then they stay out of the copy. (2026-11-24: Carl confirmed the terms; every format goes, section 14.1.) | Section 14.1 |
| 7 | What do phones below Android 10 do? | The row is disabled, with a line saying why. | Section 5.8 |
| 8 | Which roles may a join pass grant? | Only roles with no manage privilege (Translator, Reviewer, Viewer and custom roles like them). An admin can raise the role after first contact. | Section 14.1 |
| 9 | How does a pass stop? | Automatically only: past expiry or uses, inviter lost Invite or that role, role retired, inviter's key revoked. An organization that is turned off refuses new joins. There is no withdraw button. | Section 14.1 |
| 10 | How long can a key sign in? | Until the key's first session, recorded on the `install_keys` row. After that, a helper's code as for anyone. Amends decision 75. | Sections 6, 14.1 |
| 11 | What flag does joining use? | Its own feature, `nearby_join`, granted separately in `org_features`. A pass is issued only when it is on. | Sections 5.10, 14.1 |
| 12 | Where do carried APKs live? | A new R2 bucket with a token limited to it, served by a Worker route `/apk/*`. A person creates the bucket and applies the credential. Someone with `PLAY_REVIEW_KEY` should try `GET generatedApks` on an existing build first. | Section 14.4 |

**What the security review did to these answers.** Three of its fixes touch their wording,
and none reverses them. Answer 2: the vector is kept per install key, not per device, which
gives the same numbers on one install (section 5.3). Answer 4: setting a phone's date back
is enough to date its work before `revoked_at`, so the rule protects a lost phone's earlier
work and does not stop whoever took it (section 6). Answer 9: a pass also stops when its
role gains a manage privilege, which follows from answer 8 (section 14.1). All three stand.

**Carl's answers of 2026-11-07,** the second round, after the security review. These override
the table at the top of this section, the rest of this plan and anything the review proposed,
in the same way.

| # | Question | Answer | Where |
| --- | --- | --- | --- |
| 13 | Does a language's discovery key rotate? | Yes, in the first release. A one-way hash chain of generations, made lazily, at most one per language per day, when the newest is over 90 days old, or older than a removal covering the language or a revocation. A one-hop hand-on after Hello. No timed drop. | Sections 5.5, 5.12 |
| 14 | Must every phone hold every teammate's voice? | No. A per-phone switch on Share nearby, "Hold teammates' recordings": on by default, off by default on a disguised phone. With it off a phone takes needed files and a small window of open-for-review passages in `upNextOf` order, sheds outside that set once the server has a file or another person is known to hold it, and keeps the last known copy. Ready to carry says so. On every phone, whatever the row says, a backup goes when the server confirms it. | Sections 5.6, 5.8, 5.11 |
| 15 | Is Share nearby offered under a disguise? | Yes, with limits. Opening the screen does nothing, with no radios and no prompts, and a press starts it. Ten minutes, an argument from JavaScript, or "Up to date" stops it, with no listening bursts. Going to the background stops it for good, and only a new press after the code restarts it. One warning before any permission prompt. `radios.joinHotspot` is false. Code goes through a `.android` seam and the words stay in `src/disguise/i18n`. | Section 5.8 |
| 16 | How far may a revoked key's backdated events go? | 50,000 events and 100 MB per revoked key, counted one by one on the `install_keys` row, with a reason that reads as `NOT_ALLOWED`, so the row is listed with Try again. A staff function raises one row's limit. Duplicates are not counted. No closing date. | Section 6 |
| 17 | What is a pass's id? | One id per organization, language, inviter, key and 90-day window, derived by the Worker, expiring at the window's end. (2026-11-24: in a window's last 30 days an answer holds the next window's pass too, and someone let in is accepted for 90 days from their invite link, not to the pass's end.) | Sections 5.12, 14.1 |
| 18 | May looked-after accounts hold join passes? | Yes. | Section 14.1 |
| 19 | Do publishers' documents and `study@2` go in a starting copy? | No, both stay out, and the allowlist fails closed. Carl may confirm terms later and widen it. (2026-11-24: Carl confirmed the terms, and both go: a phone that joined offline does what its inviter's does.) | Section 14.1 |
| 20 | What happens to other people on a lost shared phone? | Only the named person is revoked in the first release. No third helper question. A follow-up issue goes to Caleb. The list holds pairs. | Sections 6, 13 |
| 21 | Which of the security review's changes stand? | The vector per install key, the budget per signer (70,000 rows, 50 MB), the tap where no echo came, and a QR that holds no pass or key. | Sections 5.3, 5.4, 5.8, 14.1 |
| 22 | When does `android-native` run? | Also on changes to `apps/mobile/package.json` and the lockfile, as well as the module's files. This widens answer 3. | Section 7 |
| 23 | Who may revoke a member's phone? | New password and staff only. No admin action on this branch. | Section 6 |

**Carl's answers of 2026-11-16,** after the merge. These override the rest of this plan in
the same way.

| # | Question | Answer | Where |
| --- | --- | --- | --- |
| 24 | Should nearby sync reach phones below Android 10? | Not now. Production's diagnostics on 2026-11-16 held one install below Android 10, an Android 7 tablet, and none on 8 or 9, out of about ten real Android phones, most of them the team's and testers'. Answer 7 stands. Look again when field phones report. | Sections 5.8, 11 |
| 25 | What do iPhones need first? | Sharing between an iPhone and an Android, and between two iPhones. Joining offline on an iPhone is optional and comes after them. | Section 7, phase 5 |
| 26 | Two iPhones cannot see each other's echo without connecting. How does one start a session with the other? | One tap per opening, as answer 21: the iPhone shows "A teammate may be nearby", and one tap lets it connect to every teammate it cannot get an echo from, until the screen closes. | Section 7, phase 5 |
| 27 | When does phase 5 merge? | On a draft pull request, after a real-phone test with iPhones and Androids, and not before. Replaced by answer 28. | Section 7, phase 5 |

**Carl's answer of 2026-11-17.** It overrides answer 27.

| # | Question | Answer | Where |
| --- | --- | --- | --- |
| 28 | Must phase 5 wait for its real-phone test before it merges? | No. It merges once its checks pass and the App Store's answers are in (export compliance, App Privacy's Device ID, `nearby` on LangQuest Sample), and the real-phone test runs on the store builds it makes: TestFlight and Play's internal testing, as soon as each is built and before either store approves it. Only Carl's organization has nearby on in production, so only its phones can open Share nearby, and Android's nearby merged the same way (#403). A native fix the test finds costs another store build and review. | Section 7, phase 5 |

**Carl's answers of 2026-11-18,** on Give the app (14.5).

| # | Question | Answer | Where |
| --- | --- | --- | --- |
| 29 | Give the app: its own screen, or a step inside Let someone in? | Its own screen, opened from Share nearby's A new person and from Let someone in's line that the new phone needs LangQuest first. | Section 14.5 |
| 30 | Which language is the download page in? | The carrier's app language, with three pictures that carry the install steps for someone who does not read it. | Section 14.5 |
| 31 | How long does the carrier's phone keep the install file it chose? | Until a newer version is needed; no picking it again before each trip. | Section 14.5 |

## 3. Why this fits the app

Most of the hard part already exists.

- **Any subset, any order.** The fold is order-independent and idempotent (invariants 2
  and 3), so a phone can fold a teammate's events without an ordering step or a merge.
  There is no merge code to write, which is what PLAN.md section 2 warns about.
- **No new events.** Nothing here adds an event type, changes the reducer or bumps
  `REDUCER_VERSION`.
- **The log already holds other people's work.** On a shared phone, each session pushes
  only its own events (decision 11, `pushNow` in `packages/sync/src/syncClient.ts`).
- **A pull already turns a copy into the real thing.** A pull upserts by id (`putOn` in
  `sqliteStore.ts`), so a copy that came from a teammate becomes `confirmed` when the
  server's version arrives. The fold's guard ignores a second copy of an id, so a copy
  that differs needs a refold (section 5.4).
- **Audio is content-addressed and checked.** A received file is hashed before it is
  trusted (PLAN.md section 14), so it does not matter which phone it came from.
- **Audio delivery nearly comes free.** The upload list is every file that is referenced,
  unconfirmed and present here (`uploadWorkOf` in `packages/core/src/blobs.ts`), whoever
  recorded it. The Worker lets any member with more than `view_status` write files in a
  language (`blob_access`). So a phone holding a teammate's recording uploads it when it
  gets online.

## 4. Transport

Bluetooth is right for finding each other and fine for events, but too slow to be the only
way to move audio. Since 2026-12-29 it carries a few short recordings too (15.34).

Recordings are 128 kb/s AAC, 0.96 MB a minute (decision 106), so an hour is about 58 MB.
Reports put phone-to-phone BLE at about 20 to 70 KB/s, with no controlled benchmark behind
them. That makes one hour of one person's audio 14 to 48 minutes between one pair of
phones. A team of five recording an hour a day would never catch up comfortably. Events
are small enough for any radio.

The deciding factor is working on Android phones without Google Play services, including
in China, with iPhones a lower priority (Carl, 2026-11-06). Apps cannot rely on Play
services in China, and Nearby Connections needs them. Nothing below has been tested on
phones in China; speeds are reports, not measurements.

| Option | Needs Play services | Android to Android | With iPhones | Speed reported | Notes |
| --- | --- | --- | --- | --- | --- |
| **Bluetooth to find, Wi-Fi Direct to move** (our own link) | No, Android's own APIs | Yes, and silent to join on Android 10 and later | An iPhone joins an Android phone's group as an ordinary Wi-Fi client, after a prompt each time. One project's test failed. | 53 MB/s on 5 GHz | The mix Xiaomi, OPPO and vivo's own alliance uses (about 20 MB/s), which shows it suits their phones. We would own all of it. |
| Android local-only hotspot | No, Android's own APIs | Yes, after a system prompt to join | An iPhone joins after a prompt | 4 to 10 MB/s on 2.4 GHz | A fallback where Wi-Fi Direct fails. |
| Bluetooth alone | No | Yes | Yes | 20 to 70 KB/s; 7 to 17 on real phones, 2026-12 | The radio every phone shares, but too slow for a day's audio. Events use it, and a few short recordings (15.34). |
| Wi-Fi Aware | No, but needs the phone maker's support | Only on phones that have it; no public list | iPhone 12 and later on iOS 26; developer reports are mixed | No figures found | Too uneven to rely on. Worth a look when iPhones come. |
| Google Nearby Connections | **Yes** | Yes | Wi-Fi LAN only, as reported | "High-bandwidth" per Google | Least code, but cannot be the link for phones in China. Google's open-source repository does not say it can run without Play services. |
| Huawei HMS Nearby Service | Needs HMS Core instead | Could not confirm beyond Huawei and Honor phones | Could not confirm | No figures found | One maker's service. HarmonyOS NEXT phones run no Android apps at all, so they are out whichever link we use. |
| Mutual Transmission Alliance (Xiaomi, OPPO, vivo, Samsung and others) | No | Yes, between members | No | About 20 MB/s | A system feature. No SDK for other apps found. |
| Network framework (peer-to-peer Wi-Fi) | No | No | iPhone to iPhone | Wi-Fi | Apple's replacement for MultipeerConnectivity, which it is moving people off (TN3213). Do not build on MultipeerConnectivity. |
| Bridgefy (commercial SDK) | Could not confirm | Yes | Yes | No figures found | Built for messages over a mesh. Prices are not published, its file-size limits could not be found, and its iPhone licence check needs the internet the first time. |
| A shared Wi-Fi router | No | Yes | Yes | Wi-Fi | Needs a router. A cheap extra for a team office. |
| Ditto (commercial SDK) | Unknown | Yes | Yes | Unknown | Turned down. It replaces our sync with its own store and has contract-only pricing, against decision 5. |

**Chosen for the first release: our own link on Android's own APIs** (Carl's choice,
2026-11-06). The real-phone test at the end of the branch has to prove it (section 7).

1. **Find.** Phones broadcast and scan over Bluetooth LE (section 5.12, Find).
2. **Arrange.** A short Bluetooth exchange runs the key exchange and Hello, says who
   hosts, and passes the Wi-Fi network's name and passphrase, all encrypted with the
   session's keys (section 5.12).
3. **Move.** One phone hosts a Wi-Fi Direct group, and the other joins by name and
   passphrase (`WifiP2pConfig.Builder`, Android 10 and later), then they use sockets.
   Android and the phone maker choose the band, so speed varies widely. A phone asks for 5
   GHz only when both report it, and retries with any band if that fails. Where an iPhone joins,
   its person is asked each time, so there is no second group (`one-ask`, 15.31).
4. **If Wi-Fi will not come up.** A local-only hotspot is tried next, with a system dialog
   on the joining phone, and failing that, events still move over Bluetooth while audio
   waits.

A team can mix phones with and without Play services, and they all have to reach each
other, so using Nearby Connections on some of them would not help: every phone needs this
link anyway. It also means a factory-fresh phone no longer depends on its Play services
being up to date (section 14).

What this costs is that we own what Nearby Connections would have handled: more native
code, our own encryption (section 5.5), and the differences between phone makers. Nothing
has been tried on China-market phones. Carl chose to build the whole branch and let the
real-phone test decide (section 7), so the risk is that this native work is redone or
dropped; the model, identity and delivery work does not depend on the radio. If the link
holds up, but is much slower than Nearby Connections between phones that have Play
services, `NearbyLink` leaves room to add that later as a faster path.

Topology: the first release moves work in pairs. A phone hosts or joins one group at a
time, and moves on to its next partner by itself while the screen is open (section 5.11).
A group can hold more than one member, so the real-phone test compares pairs with one
phone hosting several at once. Since each phone passes on what it received, a few pairings
reach the whole team.

iPhones (phase 5): an iPhone has no Wi-Fi Direct API. It joins an Android phone's group as
an ordinary Wi-Fi client through `NEHotspotConfiguration`, after a prompt each time. This
is unproven: one project reports an iPhone 11 on iOS 18 failing to join a Galaxy A05s
group on 2.4 GHz. A team of only iPhones needs Network framework. Phase 5 (section 7) has
the design: an iPhone joins an Android's local-only hotspot, or its group if the real-phone
test shows that holds, and two iPhones use Apple's own direct Wi-Fi through Network
framework.

## 5. The design

One word says how a copy got here and others say why a file is kept, because one copy can
serve both purposes in section 1. These are working terms; people see "Holding for
teammates: N". "Peer" is avoided throughout, because Peer Review is a real review kind
(`kindId: 'peer'`).

| Word | Means |
| --- | --- |
| **Nearby** | An event or file from a teammate's phone that the server has not confirmed. Every nearby event is folded, so it can be reviewed. |
| **Needed** | A file in a passage this person was asked to work on, worked on, or chose to keep. |
| **Open for review** | A recording nobody has checked, on the phone of someone who can review it. Nobody asked them, but the app suggests it. |
| **Backup** | Any other nearby file, kept so that this phone can carry the whole team's work, and in case the phone it came from is lost. |
| **Batch** | Up to 200 of one author's events from one device, numbered and signed once by that device's install key. |
| **Manifest** | The signed list of a batch's event ids and digests. Any subset of a batch can be checked against it. |
| **Vector** | Per stream and per signer's install key, which batch numbers this phone counts as received (section 5.3). |
| **Generation** | One discovery key of a language. An older one can be worked out from a newer one, and never the reverse (section 5.5). |
| **Bound id** | An id that names its author, `by:<actorId>:<random>`, so that nobody else can take it (section 5.4). |
| **Attestation** | The Worker's signature on what the server holds, which lets a phone pass on what it only pulled (section 5.12). |
| **Newcomer** | Someone whose phone joined offline and who has no account on the server yet (section 14). |
| **Join pass** | A signed document that lets a person with Invite bring in a newcomer offline (section 14). |
| **Starting copy** | The organization and language state a newcomer's phone gets from a teammate's, which the server's first download later replaces (section 14). |

### 5.1 A nearby phone is not a server

A nearby phone is not a `Transport`. A `Transport` assigns `serverSeq` and confirms; a
nearby phone can do neither. Three rules follow, and they keep every existing server rule
true:

1. **Only the server moves a cursor.** A nearby phone never advances `cursor`.
2. **Only the server confirms.** A nearby event is never `confirmed`, and a nearby file
   never makes `isStored` true.
3. **Nothing a nearby phone says can delete anything.** Server-only events are refused
   from nearby phones. `privilegeFor` returns null for `v1.BlobStored`,
   `v1.BlobInvalidated`, `v1.InviteIssued`, `v1.InviteRedeemed` and `v1.JoinDecided`.
   `v1.Redacted` and `v1.ExternalValueSet` have ordinary privileges, so the door, the
   sender and the relay refuse them by name (sections 5.4 and 6). So a nearby phone cannot
   get a file evicted, delete a teammate's work or write a third-party value to the team's
   fold. The one exception is a phone whose person turned off "Hold teammates' recordings":
   a teammate's holdings entry can lead it to shed a teammate's file it chose not to keep
   (section 5.6). Its own work carries no mark, so that never goes.

   A row the server wrote in a language's stream (an id only it makes) travels only as an
   attested claim, and only when it is team work: a type this build knows whose privilege
   is not null, never `v1.BlobStored`, `v1.BlobInvalidated`, `v1.Redacted` or
   `v1.ExternalValueSet` (2026-11-24, review item 16). That takes in listener and
   review-link reviews (`api-`), releases (`api-release-`) and imports from LangQuest v2
   (`v2:`), so a reviewer back in the village sees them. A batch never carries one: a phone
   cannot sign for the server, and the door refuses one in a batch at step 6
   (`serverRowMayBeClaimed`, `packages/core/src/nearbyDoor.ts`).

A newcomer's starting copy keeps these rules: its cursor stays at 0 until the server moves
it (section 14).

### 5.2 A fourth status: `nearby`

`LocalEventStatus` (`packages/core/src/events.ts`) gains `nearby`: an event from a
teammate's phone that this phone holds and folds, and that the server has not confirmed to
this phone. `status` is a plain text column with no check, so it needs no migration, and
invariant 7 holds. Two other things do need one, and `SqliteStore.open` has no alter step
yet: a `via` column, which says how a row got here, and a `nearby_batches` table, which
holds manifests (section 5.12, The store). The pragma read that is already in `open`
guards the alter.

Why not reuse `pending` with another person's `actorId`, as a shared phone does:
`pendingStreamsBy` and the courier (decision 60) would send it as its author when that
person signs in here, which would launder a forged event. The same door exists through
retry, so `requeue` leaves out any row with a `via` (section 5.4).

Nearby rows do cost what pending rows cost: while any exists, `takeCheckpoint` takes the
slow path, and memory does not shed. Section 5.4 and the village scenario in section 8
deal with that.

The store's status queries then behave correctly for events. Push, the sync icon's number
and the sign-out check read `status = 'pending'`, so they ignore nearby events. The fold
reads `status <> 'rejected'`, so it includes them. Three things are not status queries and
need their own rule:

- **The sign-out check also counts files.** `pendingUp` comes from `uploadWorkOf`, and
  `unsent()` becomes a person's `HandOver.uploads`, so teammates' files would hold their
  session on the phone and go up as them. Files marked nearby are left out of both
  (`apps/mobile/src/account/useUnsent.ts`, `languageSession.ts`), and wait for the next
  session on the phone.
- **Refusals are counted per stream, not per person.** A teammate's refused copy is listed
  under the Sync screen's Refused by the server but does not drive the indicator
  (`syncStanding.ts`).
- **`count` now includes nearby rows.** `SyncInspection` gains a nearby count, and the
  fleet's `caughtUp` requires it to be zero.

### 5.3 What a phone sends

Each phone numbers the batches it signs, per stream (Carl's answer, 2026-11-06). The
vector records, per stream and per signer's install key, which numbers this phone counts
as received: a mark, everything at or below it, and a short list of ranges above it. One
key per install gives the same numbers as one entry per device. It is keyed by the key
because a `deviceId` is only a label the caller chose (section 5.5), so a number speaks
only for the key that signed it. The vector lives in device meta, is written in the same
commit as the events it counts, and outlives pruning.

- **Only a verified manifest moves an entry.** Pulled events and claims never do, and
  neither do clocks, Have or anything else unsigned. A plain clock vector cannot work:
  `restamp` moves a device's clock backwards, and a shared phone pushes one device's
  events out of clock order, so a clock entry can claim an event that is on neither side.
  A batch number has neither problem, so clock code and decision 15 stay as they are.
- **A number counts only when its batch is whole.** Each id in the manifest is here under
  the manifest's digest, or here under a later batch of the same signer (a restamp), or
  redacted here, or arrived on a page with a matching digest and this phone's door refused
  it for good, or the sweep found it on the server. A digest mismatch never counts. If any
  id is missing, the rows are still kept and folded, the number stays open, and every
  later partner sends the batch again, with known ids dropping out. That re-send is the
  asking, so there is no ask message and no table of missing ids. So a teammate cannot
  close a number by leaving events out, and a phone holding part of a batch can pass on
  what it holds without closing it for the next phone.
- **Gaps stay open.** A sender sends every batch it holds that the receiver has not
  counted, lowest number first, and a receiver records a number above a gap in its ranges.
  A gap costs one range and no re-sends. An entry that is too low is always safe, because
  it costs only bytes.
- **A signed floor closes gaps.** Each manifest carries `floor`: the signer's own word that
  no batch of its at or below that number has a row still pending or nearby on its phone,
  because the server has them or a restamp moved them. A receiver sets `mark = max(mark,
  floor)`, and a signer can hurt only its own entry. When a sync moves the floor,
  `signUnsigned` signs a batch with no events to carry it, and each phone keeps each
  signer's newest manifest after its rows go, so the floor travels on. If an author's phone
  is lost the gap stays open, which costs extra sessions and nothing else. The five-in-a-
  room scenario measures that cost after a trip to town, because summaries differ while a
  gap is open.
- **Signing comes first.** A phone signs what is unsigned before it broadcasts a summary.
  A restamped row loses its signature and goes in a later batch.
- **A phone's own count is its own.** `n` comes from a counter kept for this key, never
  from a number a teammate sent. It moves at signing, and when a teammate returns a
  manifest this phone's own key signed. Signing refuses an unsafe `n`.
- **Known weakness.** A phone restored from a backup could reuse numbers, and teammates
  would skip those batches until the server has them. Those events are not lost, because
  they are still pending on the phone that wrote them. The install key is not backed up
  (`configureAndroidBackup`), so a restored phone should have a new key and count from 1
  under it, which closes this. Nothing has tested that on a phone.

A session runs in this order, over any `NearbyLink`. Section 5.12 gives its messages, in
eight finer steps, and "step" there means those.

1. **Open.** A sealed key exchange, in which the initiator speaks first and a phone that
   cannot prove it holds the key gets silence (section 5.12, Session keys). Then Hello, the
   initiator first, unless it connected under an older generation (section 5.12,
   Generations): the range of protocol versions this phone speaks, what it can do, its
   `REDUCER_VERSION` and `LINES_VERSION`, its wall clock, its certificate for this
   organization and proof of key (section 5.5). The session uses the newest
   version both speak, and new abilities can be added to what a phone can do without a new
   version. Phones keep speaking old versions while any supported store build uses them,
   because a phone with no internet cannot update. If two ranges do not overlap, the
   message says to get a newer app from a teammate as well as from the store.
2. **Arrange.** Over Bluetooth only: who hosts, the Wi-Fi network to join, and any newer
   discovery key to hand on (section 5.12, Generations).
3. **Have.** The open language, the phone's `cursor`, the highest server sequence it has
   been told of, its vector and how new its holdings are (section 5.11). Then whichever
   holdings are newer pass across.
4. **Events.** Each side sends each batch the other has not counted as one page, lowest
   number first per signer (invariant 12). Each page commits in one transaction, as a pull
   page does, and one page is one batch, so one signature is checked per page. A dropped
   link resumes from the vector. Then it sends attested claims for what it only pulled
   (section 5.5).
5. **Files.** With the new fold in place, each side asks for the files it wants, which with
   "Hold teammates' recordings" off is fewer (section 5.6). Backups can be cut short if a teammate is
   waiting, and go on at a later pairing (section 5.11). A Bluetooth link stops before
   this step.
6. **Done.** Each side sends its final holdings and summary, and both show what came
   across.

The sender skips rejected rows, redacted events and files only they reference, and
server-only events other than team work it may claim (section 5.1). It also skips a confirmed row at or below the other's `cursor`, or a
phone whose language came from a server snapshot would be sent its whole unpruned log:
adopting a snapshot writes no events and no vector. A phone can send only what is still in
its log, or what its own checkpoints kept for claims: since 2026-11-24 (review item 18,
Carl's answer) a checkpoint this phone takes of its own log moves the confirmed rows it
drops to a side table, `nearby_claimable`, which keeps the newest 10,000 rows and at most
16 MB of them (`NEARBY_CLAIMABLE`), so a phone back from town whose pull checkpointed as it
went can still claim a consultant's reviews to a teammate a little behind. Claims and
attestations read the log, then that table (`claimableAfter`), and an answer goes only once
all its rows have. A server snapshot keeps none, since rows below it may never have been on
the phone. Nor does a checkpoint on a phone that holds no certificate for the organization
(`NearbyPart.claimable` is null then): it asks for no attestation, so nothing it kept could be
claimed, and its next checkpoint empties the table. Older confirmed events still arrive from the server later. That is safe:
unconfirmed events are never pruned. When what a sender can claim starts past what the
other was told of, it says so in its last events message, and the screen says older work
will come from the server.

### 5.4 Taking events in

`SyncClient.receiveNearby(page)` runs under `exclusive`, one page at a time, and takes
only part of the pull's path: apply, lines, revision and one commit. It does not take
`fill.beforeFold`, which calls the server and throws offline; the redaction branch; the
membership retry; or the checkpoint-as-it-goes. It never touches the cursor. The link is
never awaited inside `exclusive`, because a stalled radio there would stop sync, refold
and fill for that language.

An event must pass a door in core (`nearbyDoor`, `packages/core/src/nearbyDoor.ts`). It
holds the same rules as the server, and some stricter ones. `validateEvent`,
`eventSizeError`, `privilegeFor` and `privilegesFor` are not the whole rule set, because
`append_events` and `may_emit` hold rules with no TypeScript twin today. The door takes
what a person may do from one lookup, `NearbyPeople`, which reads this phone's
organization fold, and can also read a certificate or a newcomer's chain without the door
changing. Rows on disk are pre-read per page into `DoorFacts`, since the door is pure. Each
fact reads the log, then `kept_rows` by primary key, then the shared state, so an event
pruned into a checkpoint still answers. `entityTaken` stays a boolean. A passage not filled
in passes with no retry, because nothing reads it until the server is reached, and delivery
settles it first.

```ts
interface NearbyPeople {
  privilegesIn(profileId: string, languageId: string): ReadonlySet<Privilege>;
  languageListed(languageId: string): boolean;
}
interface DoorFacts {
  entityTaken(key: string): boolean;
  reviewAuthor(id: string): string | undefined;
  noteAuthor(id: string): string | undefined;
  departureType(id: string): string | undefined;
}
function nearbyDoor(e: AnyEvent, ctx: { orgId: string; languageId: string; people: NearbyPeople; facts: DoorFacts;
  claim?: boolean /* a row under a valid attestation: step 6 need not bind it, and steps 9 to 11 are skipped */ }):
  { reason: string; retry: boolean } | null;
```

Checks run in this order. `retry: true` means a reason that can change.

1. `nearbyPayloadError`: an iterative walk that refuses depth over 32, any string or key
   holding U+0000 or a lone surrogate, and non-finite numbers. Stricter than SQL on
   purpose: `canonicalJson` and `stable` recurse, and Postgres is believed to
   fail a whole relay page on one such event.
2. `validateEvent`. It must come early because `privilegeFor` reads payload fields and
   throws on a null payload.
3. `eventSizeError`.
4. `orgId` equals the session's and is not `PERSON_ORG`; `streamId` equals the open
   language and is not `ORG_STREAM`. `events.id` is unique across streams, so this also
   stops a row planted in one stream under an id the server later sends in another.
5. `isHlc` (`^\d{15}:\d{6}:[^:]+$`), and `decodeHlc(hlc).nodeId === deviceId`. Today a
   clock with too few parts throws and one like `x1:y:z` gives NaN.
6. `isServerEventId`, the twin of SQL's `_server_event_id`, and `idAuthor`: the event's id
   and the id a create makes must be bound, and bound to `actorId` (Bound ids, below). A
   claim need not be bound, because the server already holds those ids.
7. Any type in `ORG_EVENT_TYPES`, plus `v1.Redacted` and `v1.ExternalValueSet`, by name.
8. A type that is not an own property of `EVENT_PRIVILEGE` returns null: kept and passed
   on, as a pull would keep it. `EVENT_PRIVILEGE[type]` on an unknown type is undefined
   and `privilegeAllows` would throw, so this uses `hasOwnProperty.call`. When
   `REDUCER_VERSION` changes, the door runs again over nearby rows.
9. `privilegeAllows(privilegeFor(e), people.privilegesIn(actorId, language))`, which
   covers null and `bootstrap`. It says `retry: true`, because this phone's fold may be
   older, unless the privilege is null or `bootstrap`, which no fold changes.
10. `may_emit`'s look-ups: `v1.DepartureUndone` of an override needs
    `override_checkpoints`, and `v1.ReviewWithdrawn` and `v1.NoteWithdrawn` come only from
    the target's author. An unknown target passes, because arrival order is free here,
    unless its bound id names someone else, which is refused for good. A target that lands
    later runs this step again (traps, below).
11. `languageListed`, with `retry: true`.
12. `entityKeyOf` and `facts.entityTaken`.

Not held, on purpose: clock ahead (a trap below), `_grant_refusal` (organization stream
only), `_append_allowance_refusal` (the relay holds it, and a phone has a budget per signer
instead, below), and `require_client_version`. That one is a server setting no offline
phone can read, and Hello's `protocol` range is a separate number that only decides whether
two phones can talk. It gates whoever calls the server, as in a push, and says nothing
about who wrote an event (section 6). For a batch the caller rule is that the signer's
chain names the event's `actorId` and `deviceId`, which replaces "actorId does not match
the caller". The `deviceId` there is a label for the clock check and proves nothing.

**Bound ids.** Nearby hands teammates event ids and entity ids before the server has seen
them, and the server gives an id to whoever arrives first. So a teammate could push their
own events under Sam's ids, or sign a batch holding them. Sam's real event would then be
refused for good, the pull would overwrite his row with theirs, and nobody would see a
refusal. New builds mint ids that name their author: `by:<actorId>:<random>`, a marker no
build has used. A bare actor prefix would not do, because today's event ids are already
`<uuid>:<n>` and the server could not tell them from it.

- **Minting.** `commandId` comes from one core helper, `newCommandId(actorId)`, held by a
  lint rule over the command sites, so event ids (`<commandId>:<n>`) and `take:`,
  `review:`, `note:`, `req:`, `dep:`, `rendering:` and `adjustment:` ids inherit it.
  `SyncClient.append`'s default id binds too. Specs that set their own id
  (`draftSpecsFor`) get looked at one by one. A recording id is bound when its event is
  written, for whoever is signed in then, because the recorder's journal is per phone and
  `recoverRecordings` may run for someone else, and `hasRecording` still finds a copy
  written under another name. This adds about 40 characters to an id, and the longest
  stays under the 256 limit.
- **The rule.** `idAuthor(id)` in core has a SQL twin and a parity block. An event id, or
  the id a create makes, that carries `by:<x>:` with `x` not the event's `actorId` is
  refused. For `rendering:`, `adjustment:` and `audiorendering:` keys it reads the part after
  the term, which is shared by design (decision 75). The rule is in the door and in `append_events`, for
  callers only, after "actorId does not match caller" and before the id lookup, with a
  reason starting `malformed envelope`, so it reads as `INVALID`. `by:` is reserved from
  that migration on. Any other id behaves as today, so old builds keep their results
  (decision 152). This is the one change to `append_events` in this plan.
- **Nearby.** A batch event must be bound, or the door refuses it. `signUnsigned` leaves an
  unbound row out and counts it for the screen, so a missed site costs sharing, not
  integrity, and a test drives every `Commands` method and asserts the result can be
  signed. Rows made before this build stay unsigned until pushed.
- **Guards.** `known_events` also returns `actor_id`, and the sweep rejects a batch row
  under another author (section 5.7). A test holds that a pull cannot replace a pending
  bound row with another actor's event, since bound ids make that unreachable.
- **Known limits, for the security review.** `audioformat:<hash>` is a content address and
  cannot be bound, so a teammate can label one voice note first (earliest clock wins), and
  that note may get a wrong label. No recording event is lost. Take ids reach apps through
  the agent API, and would now show their author's profile id.

**A budget per signer.** Every phone keeps what it takes, these rows cannot be pruned until
they settle, and every load folds them, so one member's flood of valid events could stop a
language opening on every phone. `receiveNearby` checks a budget right after parsing a
manifest, before the chain and signature work. It sits outside the door, which runs again
over rows already counted on a `REDUCER_VERSION` change and would miss unknown types. Batch
rows count against the manifest's actor, and claims against the claimer, never the event's
author, because a teammate must not be able to spend Sam's budget. From phase 6, two-link
authors share one bucket per `passId`, read from the chain kept with each batch
(`passIdOfChain`), since one inviter can mint authors offline. That bucket counts their rows,
bytes and manifest text, bare manifests included, which a member's do not spend; a newcomer
key that would make more than the pass's `maxUses` newcomers held under it is dropped as over
budget; and a bare manifest from someone this phone no longer lets in (removed, or let in by an
inviter since revoked or removed) is counted but not kept, so it does not spread. The vector
takes no new key past `NEARBY_VECTOR_MAX_KEYS` (`countBatch`, `applyFloor`), so a flood of
signers cannot push the stored vector past what `parseVector` reads back. An
over-budget page is dropped and its number stays open, so nothing is skipped and the work
stays on its author's phone, and after a few dozen dropped pages in one session the phone
sends `bye` with `busy`. Counting is one grouped query at session start over `status =
'nearby'` (`json_extract` of actor and claimer, `count(*)`, `sum(length(json))`), then added
to in memory, with no new table. The numbers are Carl's (answer 21), from decision 169:
70,000 rows (the 99th percentile day, 1,150, times 60 days offline) and 50 MB, as arguments
from JavaScript. So "every phone takes everything" means room and budget allowing, and for
files the row in section 5.6, and any one phone carrying the team's work holds only for
authors within budget. Read the village
scenario with one member at the budget before phase 3. If those numbers do not fit a 2 GB
phone they go back to Carl, and are not lowered quietly. A runaway bug on an honest phone is
stopped the same way, so the screen's words accuse nobody (section 5.8).

Traps in today's code, each of which needs a test:

| Where | What goes wrong | Rule |
| --- | --- | --- |
| `takeCheckpoint`, fast path; `loadUnits` | The fast path assumes "nothing pending" means the live state is the confirmed fold. A nearby event would be saved into a confirmed checkpoint and become permanent. `loadUnits` reads the same count, so with nearby rows it reruns a whole slow checkpoint every time. | Both use `unconfirmedCount`. The slow path's `confirmedOnly` already leaves nearby rows out. This is safe against rollback only because nearby rows first appear with a native build whose fingerprint keeps older JavaScript off it. |
| `KeptLanguage.split` on the slow path (existing bug) | It reads priors only for passages not `ready`, but the slow path hands it a fold of checkpoint plus confirmed tail, so a passage open on screen has its row overwritten by the tail's value alone. Today this needs pending work across 2,000 pulled events; nearby rows make the slow path normal. | Fix it first, from a failing test: an option reads priors for every placed entry. |
| `putOn` upsert | It overwrites status, so a nearby copy could downgrade a `confirmed`, `pending` or `rejected` row. | `WriteBatch.receive` writes only ids this phone does not have (`on conflict do nothing`). Pulling still overwrites, and clears `via`. |
| `foldLog` `after` filter | A copy with a `serverSeq` at or below the checkpoint is skipped on refold. | `receiveNearby` removes the field by destructuring, because an `undefined` property survives in `MemoryStore`. A sender's claim goes in `via`. |
| `clock.receive` on pull | The server bounds clocks to 5 minutes ahead; nearby phones do not, and field phones often have wrong dates. A bad clock would spread to the whole team. | Receive a nearby phone's clock only when `clockCloseEnough` says it is within 5 minutes of this phone's (`CLOCK_AHEAD_TOLERANCE_MS`), written so that NaN fails. Still accept the event. Warn both people if their clocks differ by more, from Hello's `wallMs`. |
| A far-ahead stamp | M signs events stamped 2035. They pass, spread and win every latest-wins register M's role may write until 2035, and `CLOCK_AHEAD` alone would never settle them. | The door still takes them: its only baseline, `max(wall, last hlc)`, is itself often wrong, and refusing would hold back honest work offline, against purpose 1. `receiveNearby` compares each page's newest stamp with that baseline, and if far ahead, Share nearby and Sync show one line naming the author. The relay settles them (section 6). An offline phone keeps such a stamp until it first syncs: accepted, and the decision entry says so. |
| Malformed clocks at the pull (existing bug, any member can use it today) | `append_events` only strips non-digits from the wall. An hlc of `123` makes `decodeHlc` throw at `syncClient.ts:1529`, so every phone in that language fails every pull. `x1:y:z` gives NaN, and `clockMeta` persists it. | Fix it first, as its own commit and issue: `isHlc` at the pull, and a server-side format check that does not change `append_events`' results for old builds. |
| `restamp` (`CLOCK_AHEAD`) | The event keeps its id and gets a new `hlc`, so the guard in `apply` ignores the server's copy and the fold keeps the old clock. Comparing `hlc` is not enough: a copy can match in `hlc` and differ in payload. | A pull page batch-reads its ids (`getMany`) and refolds if a local row differs under `sameEventBytes`, which compares the whole envelope less `serverSeq`. Only a phone holding nearby rows, or that has ever restamped, reads at all, so others pay nothing. A restamp also clears `via`, since the old digest no longer matches. |
| Pull's redaction handling | It assumes a target it cannot find is inside the checkpoint. A nearby target has no seq, so it reads as in the log, and the refold removes it, which is right. | No change there. In the first release, redactions take effect only from the server: `privilegeFor` would let an admin's through, and the fold would apply it, so door and sender refuse it by name. |
| `requeue` and `retryRejected` | A rejected nearby row naming this actor passes `requeue`'s filter, because its reason reads as `UNKNOWN`, so pressing retry would put a forged event in `pending` and push it as them. | `requeue` leaves out rows with `via`. Try again on the Sync screen runs the door again and moves those back to `nearby`, never to `pending`. |
| `isOnline` on `TransferWorker` | Workers attempt nothing offline. | The nearby worker has its own: link up. |
| Upload list for `view_status` members | They now can hold unconfirmed files, and `blob_access` refuses them forever, so they retry forever. | `LanguageSession` takes `mayUpload` (core `mayWriteFiles`). Phase 4 lifts it for files an accepted event names (section 6). |
| `lostFilesView` (decision 92) | A lost backup would say "record this again" about someone else's recording. | `lostFilesOf` takes the nearby marks, so only the person's own files count as unsent there. A shared phone's unmarked files still count. |
| An undo or withdrawal that lands before its target | `earliestUndo` keeps a backdated entry and `withdrawnBy` ignores it, so the author's real withdrawal can no longer take the slot, and an undo counts for an override it could not have undone. | Step 10 refuses a bound target naming someone else at once. For an unbound one, when a review, note or departure lands and the fold's undo slot (`undoneDepartures`, `withdrawnReviews`, `withdrawnNotes`) already holds its id, `receiveNearby` runs step 10 again over nearby rows naming it, marks refused ones `rejected` and refolds, in the same commit. Ordinary pages pay nothing. The server's half is in section 6. |
| A dropped copy (section 5.7) | `foldLocal` marks lines owed only for events in the log and for rejected rows, so a removed leftover leaves its passage's line worked out from the old copy. | Call `lines.touched` on dropped events before refolding. |
| A passage not filled in | `touchedAt` only queues these, and `isLoaded` stays false, so a nearby review changes no line and the screen says the passage is not here. Filling needs the server. | In this release a phone mid-download cannot review an unfilled passage. Allowing it is a later, small change. |
| A pruned event coming back | With pulls not feeding the vector, a phone back from town gets an event again from a teammate who holds it as nearby. The guard no longer knows that id. | The fold tolerates it (invariant 3), and redactions hold through `state.redactions`. The row sits as nearby until the next sweep, blocks the fast path offline and inflates the count. Accepted, and tested. |
| Memory on a kept language | Decision 143's bound assumes checkpoints shed. Nearby entries stay in memory until settled, every load folds them, and "every phone takes everything" multiplies this by team size over a month. They must not shed without audio rows, because `LanguageFiles.plan` finds their files only through memory. | Read `load` and `foldMs` on the village scenario before phase 3 (section 7), with one member at the budget above. Read 2026-11-07 (`villageMonth`, seed 1, 5 phones, 300 passages, 30 days; Node on the build machine, not a phone): without that member each phone held about 1,830 nearby rows and its app opened in 29 to 45 ms. With one member's notes at 68,000 rows (70,302 unconfirmed rows on every phone, 42.7 MB of event JSON, a fold of 42 MB as JSON) it opened in 6.2 to 6.4 s, `foldMs` all of it, kept and memory phones alike, and one sync in town took 48.7 s of CPU. The fleet's `MemoryStore` sorts the whole stream for each page it reads, which inflates those two; the same 70,300 rows on the app's SQLite store open in 1.03 s, against 0.55 s for `foldLanguage` alone. A 2 GB phone running Hermes is slower than this machine by a factor nobody has measured here, so a phone would wait several seconds on every open for the month, and hold a fold of that size in memory, on every phone in the team. These numbers go to Carl (decision 216); the budget is not lowered. |

### 5.5 Who to trust

There is no server to ask, so identity is arranged while online. A newcomer's is arranged
through someone whose identity already was (section 14).

- **One key per install, one certificate per person and organization.** The phone makes
  its own Ed25519 key the first time someone on it belongs to an organization that has
  nearby sync on (section 5.10). For each such organization the Worker signs a certificate
  binding the key to that person and device and naming that organization alone, valid for
  a year and refreshed once a day or on a membership change. Hello, batches and a join
  grant carry only the session's organization's certificate, because they rest in plain
  SQLite on every teammate's phone, and a person's other organizations are no teammate's
  business (`_org` is members only). One install key stays, so two organizations' phones
  can still be matched on profile id, device id and that key. The first two already can
  today, and more would need separate accounts. The public half of the Worker's key ships
  in the app's public settings, as a list with key ids so that it can rotate. Until phase
  5, key making and the certificate call are Android only, behind `.android` files,
  because iPhones are out of scope and App Store answers are not in this plan. The key's
  randomness comes from `expo-crypto`, because Hermes has no global `crypto.randomUUID`
  and nothing here polyfills `getRandomValues`.
- **The key is outside the lock** (Carl's answer, 2026-11-06). A signed-out person's
  unsent work may be signed and sent, so the install key and their certificate sit outside
  decision 168's seal. They are used only when someone signed in has opened Share nearby,
  apart from proving the key to the Worker in the certificate call of whoever is signed in.
  This amends 168 and goes to the security review. Caleb should see it, since 168 is his
  entry. It weakens what 168 guards against: whoever controls that phone can sign, as any
  certified person on it, whatever is in its log, and with a live pass on the phone can let
  in a new person with no manage privilege. It is not a way to sign in: a copied key gets a
  server session only on an account made from a chain, before that account's first session
  (section 14.1). Discovery keys are not outside the lock: each person's are sealed with
  their session at sign-out and come back at sign-in, since only that person's Share nearby
  uses them.
- **A certificate is a chain.** The first link is the Worker's signature, and each further
  link is signed by the key named in the link before it, in a versioned format (section
  5.12, Chains). Until phase 6 issues any, every chain has one link. Phones check two-link
  chains from phase 2 and refuse a link kind they do not know, because phones must accept
  a newcomer vouched for by a teammate.
- **Membership comes from this phone's organization fold**, using the same rule as
  `can_read_stream`. If the fold is older than a teammate's certificate, the certificate
  decides, so someone added last week is not turned away. A list of role ids would not do,
  because an older fold may not know the role, so the certificate carries resolved
  privileges per scope and the organization stream's newest sequence at signing, and it
  decides only when that sequence is newer than this phone's. A newcomer's membership
  comes from their chain until this phone's fold has any entry for them, live or removed,
  so removing someone sticks on every phone that has seen it (section 5.12, Chains).
- **Discovery shows teammates only, and nothing fixed about the app.** A phone's Bluetooth
  broadcast is a rotating id worked out from a per-language discovery key from the server,
  with no fixed service id and no app name, because a fixed id would mark a phone as
  running this app where that is a danger (decision 171). The id is a salt and a MAC, with
  no clock in it, because field phones often have wrong dates. Any stranger can connect
  and list a phone's Bluetooth services, so those UUIDs are derived too, and a stranger who
  connects gets silence: nothing readable goes out until the other side proves it holds
  the key (section 5.12, Session keys). A played-back advert draws no connection, because a
  phone connects only after hearing its own current salt echoed (section 5.12, Find). The
  Wi-Fi network's name takes Android's usual form with random parts, so it does not stand
  out. A newcomer gets the key from the inviter's phone, after the inviter's tap, over the
  link that the QR code starts (section 14.1), so the broadcast stays the same.
- **Discovery keys rotate** (Carl's answer 13). Otherwise a removed member or a taken phone
  would keep a radar for the team for the life of the language: with `kFind` they can unmask
  any advert, the tag is fixed per install, and the log names the people. So a language has
  generations, made lazily by the server, with no timed drop. An older generation can be
  worked out from a newer one and never the reverse, so a phone needs only one key and a
  `floor`. A phone advertises under its newest and scans down to its `floor`, so a phone
  already on a newer generation can still meet one that is behind. It connects under the
  older generation and holds back its `hello` until the other's has passed, so a lure learns
  no name. A phone that got a generation directly from the server hands it to that teammate
  after Hello, one hop, so one trip to town moves the whole team (section 5.12, Generations).
  The limits that remain: a phone the new generation has not reached stays recognisable under
  the old key; a scan-only phone on an old key cannot meet a newer one until it syncs; someone
  holding an old key can draw a connection from a phone that scans down to it, or read the
  chain of a phone still on it, which tells them a team phone is near; and an informer who is
  still a member is unaffected.
- **What discovery does not hide.** A stranger gets no certain answer, and does not learn
  who it is or which language. But the broadcast's form is fixed and public, so a
  determined scanner may tell that a phone is probably running this. The system also sends
  things the app does not pick: the phone's Bluetooth name to anyone who connects (Android
  10 to 13, and phones whose controller lacks extended advertising), and in Wi-Fi Direct
  beacons and probe responses the device name and address, for host and joiner, where the
  address stays fixed on phones whose maker did not turn on randomization. Timing and
  signal strength can link a phone's adverts in a small room. Anyone holding a generation of
  a language's discovery key can recognise phones still advertising under it, and name them
  from any log, until the key changes, which for each phone is when it first takes a newer
  generation (above). The real bound is that the radios run only while the screen is open,
  for a limited time, and on a disguised phone only after a press and for ten minutes at most
  (section 5.8). The real-phone test measures the rest (section 11).
- **Session proof.** Wi-Fi Direct says nothing about who is on the other end, and its
  passphrase is only a shared secret. So each side runs a key exchange, proves it with its
  install key, and everything on the link is encrypted with the result (section 5.12,
  Session keys).
- **Authorship: a signed manifest of per-event digests.** Each batch is signed once by the
  author's install, at the first send or earlier. A signature over the whole batch would
  fail: a receiver may need 3 events of 200, a holder may have pruned the confirmed ones,
  a sender skips redacted ones, and a restamp changes one row. A manifest lists each
  event's id and digest and is signed once, so any subset can be checked, by a third phone
  and by the relay, with one signature check per batch (section 5.12, Manifests).
  Manifests are stored with their signature and the signer's chain (section 5.12, The
  store), and each page carries that chain, because a third phone and the relay need the
  author's chain, not only the sender's. A signature binds an event to its author's key and
  person. The `deviceId` in a chain is a label the caller chose, proves nothing, and can
  name a teammate's device, so nothing that matters is keyed on it. Only a verified manifest
  can move a vector, and only its signer's entry.
- **Events the phone only pulled.** A teammate who got someone else's event from the
  server has no author's signature for it, and their own word would let any certified phone
  write as anyone, or plant a copy that shadows real work. So the Worker vouches. While
  online, a phone that pulled asks the Worker to attest those rows, and the Worker reads
  them itself and signs their ids, digests and `serverSeq` (section 5.12, Claims). The phone
  sends the event with that attestation, and the receiver folds it as nearby, with `via`
  naming the claimer. Without an attestation the work simply waits for the server, so an
  offline team loses nothing it could have had. A claim is sent only for a row this phone
  holds as `confirmed`, so it is never passed on second-hand in this release.
- **A teammate who was removed.** A phone cannot know of a removal it has not seen, so it
  accepts them, and anyone they let in, until it syncs. Once it has seen the removal it
  refuses both (section 5.12, Chains). A certificate lasts a year: shorter revokes faster,
  but risks stranding long-offline teams.
- **A key that was revoked.** A person whose phone was marked lost is still a live member,
  so the fold does not help, and teammates would keep handing it the team's work. The
  Worker signs a revocation list per organization (section 5.12). Phones get it with the
  certificate answer and pass it on in each session, so one trip to town protects the whole
  team. Hello refuses a listed key, and later-dated events from it are refused one by one,
  under answer 4's rule, and past a cap, under answer 16's (section 6). A revocation also
  makes a new generation, so the taken phone keeps only keys that go stale as the team takes
  the new one, and ends the person's sessions, so a taken phone still signed in cannot answer
  `{ revoked: true }` with a new key and a fresh chain. Suspending an account revokes its keys
  the same way, and a suspended inviter's pass lets nobody in. A holdings entry from a listed
  key, or from someone removed, counts as no copy (section 5.12, Holdings). A team that has
  met nobody who has been online stays exposed.
- **Expiry.** Hello checks a teammate's certificate against `max(wall, last hlc)`, with no
  not-before: `HlcClock.last` never goes back, so setting the date back does not revive an
  expired certificate, and a phone with an old date does not refuse a fresh one. A newcomer
  let in offline is accepted for 90 days from when their invite link was made, on the
  inviter's same clock (section 5.12, Expiry). Batches
  are carried for months, so a batch's chain is checked with expiry skipped, on phones and
  at the relay, and a retired Worker key stays listed.

Bulk bytes stay out of JavaScript: files move, are hashed and are encrypted natively, with
the session's key. Signing and checking reach sync as constructor arguments (decision
104).

**Security review.** Run `security-review` on this section and section 5.12 before phase
1's wire types are written, and again on the code before the merge (section 7). The wire
format is free to change until the first store build. A first review on 2026-11-06 is
folded into this plan. The next should look at: signed manifests; the door's list; what
the fixes leave open, which is a backdated withdrawal of an unbound target, the
`audioformat:<hash>` slot, take ids showing an author's profile id, and a signer stating a
false floor for its own key; the unsealed install key, and a copied key with a live pass
letting in a new person; clocks for expiry; `kFind` in native memory during Find; what
stays visible with no key, which is the broadcast's form, the system's Bluetooth and Wi-Fi
names and address, a live relay past the echo, a replayed opening under one salt, and a
lure advertising under a held key; generations, which are the one-hop hand-on, `you-first`
giving a chain to someone holding an old key, and echoing a salt no key matched; a false
holdings entry making a phone with the row off shed a file; the warning and press on a
disguised phone; the typed name a QR holder could copy; what a taken phone holds, including
`nearbyPeers`, the vector, chains and `via`; the carried file's traces, which are the
browser's download entry and history, the APK's own label and icon, and Settings → Apps;
and the open items in section 13.

**The pre-merge review (2026-11-10)** ran on the whole branch in six parts: the Worker and
SQL, core's trust rules and the opening, a session against a hostile teammate, the native
module, identity and joining on the phone, and the install file with the build pipeline.
Signatures, chains, passes, the opening, the door, the server's grants and what a starting
copy carries held. It found four problems of medium weight, all fixed: a revocation's number
reused after an account deletion, so phones ignored the new list (decision 222); holdings with
no cap per pass, so one pass's newcomers could grow Have past what a link carries (229); Sign
out in `joined`, which reopened into the newcomer's work with no lock (243); and secrets passed
to `npx`, which writes its arguments to npm's debug log, the Worker's signing key among them
(`scripts/dotenvx-set.mjs` now takes a value on stdin). Fixed too: a room stopped before its
start had read the radio turned it on after; a join left while the inviter decided kept the
grant; a newcomer kept every Have sent during a copy; a page already counted never counted as
a drop; silent hotspot candidates held every place, and a copied `ready` could prove a second
(224); a parent a carrier added went to the server (236); the install file sat in the
browser's cache for an hour; and a link opened while a disguised phone was locked landed on
Scan a code under the cover, which opened the camera there (171). Section 11 has what needs a
real phone, and section 13 what stays open.

### 5.6 Audio

**Text whole, recordings by want (2026-11-25,
docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md).** Every member keeps a
language's events, state and the documents it uses; a recording moves only when the phone that
takes it wants it, for one of the purposes below. Nothing is pushed. A person adds to what their
phone wants by keeping a passage or a book offline, and where Share nearby can run that works
offline too (`useKeepToggle` and `offlineLook` in `apps/mobile/src/sync/`, from
`useNearbyCanRun`): the passage says a teammate's phone can bring it, then that it waits for one,
and any teammate who holds its files brings them, since a kept passage is needed. A book that would
not fit above the 500 MB kept for recording is still not kept, offline as online. A newcomer's
first passages come from the inviter's choice on Let someone in (14.1). While LangQuest is open a
session moves at most `NEARBY_OPEN_FILE_BYTES`, about 100 MB, with one teammate, both ways
together, in this order, and stops asking past it (`files.capped`, which also has the room pick the
pair again, as `docsAgain` does); Share nearby and a join have no limit.

The list a phone asks for follows the purposes in section 1, in order:

1. **Needed.** Files for the passages in its offline scope (`defaultOfflineScope`: asked
   of them, or worked on by them) or kept offline.
2. **Open for review.** For someone who can review: recordings nobody has checked, in the
   order the app offers them. `upNextOf` (`packages/core/src/passageLines.ts`) suggests
   these with no request behind them, so the offline scope misses them, and a reviewer
   would otherwise be sent to a passage with no audio. With "Hold teammates' recordings" off,
   only a small window of them (below).
3. **Backup.** Every other recording the server has not confirmed, from every phone, so
   that this phone can carry the whole team's work (section 5.11). The fewest known copies
   go first, then `plan.order`. No file has an age, and adding one would change kept rows
   for everyone. Only with that row on.

A phone asks for three files at a time (`NEARBY_WORKER`, 2026-12-11), so the next is on its way
while one is checked and kept; the teammate sends them one after another, as it always could.
Files whose size no event says, a library's, keep to one at a time where they share the room left.
What is wanted, held and left is worked out again a second after a file came, once for all that
came in it, not once for each.

Library files (2026-11-24, section 5.12, Library files) come between 2 and 3: small, and
what makes a guide show as it does on a teammate's phone (Carl: small files first).

A file the server already has does not need carrying, so it moves only if it is needed or
open for review. A kept language's plan names only what memory and the asked passages
name, so the wanted list comes from a store query over audio rows with no stored verdict,
not from a walk of the plan. It walks references rather than the passage index, so that an
unconfirmed aside file (a part as recorded, decision 176) is still carried.

Level 1 files below give way to make room. A phone stops taking files only when that would
leave less than 500 MB free, the room already kept for recording (PLAN.md section 14), and
the screen then says it cannot carry everything (section 5.8). A phone serves a file only
if it is referenced in that language and not redacted: `LanguageFiles` answers that from
memory and, on a kept language, from audio rows by hash.

Transfers reuse `TransferWorker`: its backoff and the pause while recording. A third
worker per session has `isOnline` as link up. It has its own `isPulling`, because the
session's flips true on every offline sync attempt, and it pays no shared byte budget,
because the budget bounds bytes held in JavaScript and native moves hold none. A link drop
is an `OfflineError`, so dropped radio links do not file Linear issues through the
user-issue watch. Files land in their own staging name, `<hash>.<format>.nearby.part`,
because `downloadBlob` deletes any existing `.part` for the same name. Native writes it,
hashes it, and JavaScript compares the hash and renames. A dropped file is sent whole
again; there is no partial resume in this release.

**When space runs short, files go in three levels** (Carl's choice, 2026-11-06). Today
there is only a yes or no (`evictableOf` in `packages/core/src/blobs.ts`).

| Order | What | Deleted when |
| --- | --- | --- |
| 1 | On the server and outside this person's offline scope. Today's rule, unchanged. It goes by passage, not by author. | Under 500 MB free, the store over 2 GB, or to make room for a nearby file |
| 2 (new) | Nearby files outside the offline scope: backups first, then files open for review. | Under 500 MB free, once level 1 cannot free enough |
| Never | Everything else: the person's own unsynced files, another person's on a shared phone (decision 60), needed nearby files, and files in the offline scope that the server has. | Never |

A backup may be the last copy, because the phone it came from may be gone, and it goes
before a kept file the server has safe. That is accepted: the person's own recording has
to win, and deleting a kept file could stop someone working while offline. A phone that
gives up a backup can no longer carry everything, and its screen says so. Files open for
review go last in level 2 rather than being protected, because a team's unreviewed audio
could otherwise fill a reviewer's phone and leave no way to free room for their own
recording.

What this needs. It is a work item of its own in phase 3, testable with no native code:

- **A nearby file is marked, never inferred.** The store knows a file only by its hash,
  and an unconfirmed file here could be anyone's. Each file that lands over the link gets
  a mark in the file ledger (`packages/sync/src/fileLedger.ts`, a new table beside
  `kept_files` and `lost_files`), and its group is worked out when space is short. So a
  backup in a passage this person is later asked to review becomes needed, and a file open
  for review becomes a backup once someone has checked it. No mark means protected. That
  keeps shared-phone recordings safe, and means nothing a teammate's phone sends can make
  this phone's own file deletable. A teammate's events can move a nearby file between
  groups, but only this phone deletes anything: when it runs short of space, when the server
  confirms a backup, or with the row below turned off (section 5.1). The session cannot reach
  the ledger today, since only `apps/mobile/src/sync/blobs.ts` holds it, so `LocalFiles` gains
  what it needs.
- **`evictableOf` does not change.** Level 2 is a new core function beside it,
  `nearbyEvictableOf`, given the marks, so today's guarantee and its tests stay as they
  are. A marked file no reference names goes first, or a file named only by a rejected
  event could never be freed.
- **One rule for open for review.** The list and `upNextOf` share one test
  (`isOpenForReview`: `recorded && !reviewed && steps.length > 0`), so what the app
  suggests and what the phone fetches cannot drift apart. What a line says does not
  change, so the linesVersion test's hash is recorded with no bump, which would cost a
  carried build.
- **Every level in one pass.** `reclaim` works out what to free once, and files leave the
  disk a moment later (`discard`), so a second call would still see the disk as short and
  delete too many backups. `LocalFiles.reclaim` takes ordered lists and one limits object,
  and uses up each list before the next. `blobs.ts` re-sorts everything by size today, so
  that moves to the caller: level 1 goes largest first, as today, so the fewest files go.
  Within level 2, the files with the most known copies go first, so a last copy goes last,
  and then the largest.
- **The 2 GB cap leaves nearby files alone.** `totalBytes()` leaves marked files out, so
  taking them pushes out no level 1 file, and the cap alone never deletes one.
- **Level 1 gives way first.** A phone frees level 1 before a nearby file lands, not
  after.
- **Another language's level 2 files can go too.** `reclaim` sees only the open language,
  and a person recording in one language must not be stuck behind another's backups. So
  the mark names the language, the file's group and its known copies, kept current by that
  language's session when it runs. Any session can free another language's level 2 files
  from the mark alone. A mark is keyed by hash and names one language, while the store is
  global by hash, so this could delete a file a second language also names. That is rare
  and accepted, and the decision entry says so.
- **A nearby file stops being one when the server confirms it.** The mark goes then, and
  when `discard` forgets the file. At the end of each sync `backupsConfirmedOf` lists marked
  files in the backup group that the server holds at the size held here, as `evictableOf`
  asks, and they go at once, on every phone, whatever the row below says (Carl's answer 14),
  so a phone back from town does not keep voices it never needed. A file open for review is
  then level 1. A needed one is kept.

**Hold teammates' recordings** (Carl's answer 14; since 2026-11-30 no row: a phone holds them
unless it wears a cover, `holdsTeammates`, 15.17). A voice is hard to deny, the events beside
it name the speaker, and no file has protection at rest, so after a month offline one taken
phone, even a viewer's, would hold a month of all five people. So every phone has a row on
Share nearby (section 5.8). It is phone-wide, in `meta` as `nearbyHold`, written only when
someone presses it. With nothing written it is on, or off on a phone that wears a disguise
(`holdByDefault(worn)` in `nearbyModel`, through the seam in section 5.8). A pressed choice
stays, whatever the disguise does later. It covers files only, and events still go to every
phone. Role does not decide it, because role is not risk. Open for review alone would not do
either, because Translators hold `review`, so nearly every phone would still take everything.

With it off:

- **What it asks for.** Needed files, and those of a small window of open-for-review
  passages: the first ones in `upNextOf` order, five as a starting guess, an argument from
  JavaScript. No backups. It still serves what it holds.
- **What it sheds.** `nearbyShedOf` lists marked files outside that set in two cases: the
  server has the file at the size held here, as `evictableOf` asks, or another person is known
  to hold it. "Known" means a holdings entry
  from an install key other than this phone's, certified to someone other than whoever is
  signed in here. Its owner must keep its files, which its signed `hold` says (the row on), or
  its key must sort below this phone's, so that two phones with the row off cannot each shed a
  file because of the other, and the lowest such key holding a file keeps it. So the phone
  keeps the last known copy, and a disguised phone with the lowest key does not keep voices that
  teammates with the row on hold. It runs when the row is turned off,
  in each session at step 8, before this phone's own entry goes, so that the final summaries
  already count it, and at the end of each sync, not only when space is short. Holdings can be out of date, and an owner's own entry
  can be false (section 5.11), so a copy believed safe may not be. That is accepted on a phone
  whose person chose not to hold these files.
- **What is accepted.** A team where everyone wears a disguise has no backups unless someone
  turns the row on. Third-phone audio bridging stops on those phones. A speaker's voice stays
  on any phone with the row on until the server confirms it.

`wantedFilesOf` takes this choice with no default, so a test has to say which it means.
"Every unconfirmed file is wanted" is true only with the row on. Fleet phones run with it on,
unless a scenario turns it off (section 8).

**This departs from two records**, both amended when this is built: PLAN.md section 14
("Unsynced recordings, kept units, and other languages' files are never touched") and
decision 60 ("recordings evicted only once the server has them"). The file store's own
promise in `apps/mobile/src/sync/blobs.ts` ("only for files the caller has proven the
server can give back") changes with them, and so does the `LIMITS` comment in
`appLanguage.ts`.

### 5.7 Keeping nearby events honest

When a phone with nearby events is online, after push and pull, it asks the server about
them through one small new read, `known_events(org, stream, ids)`, gated by
`can_read_stream`, in pages of 500. It returns each known event's `id`, `server_seq`,
`hlc` and `actor_id`, because the table below needs all four. Without it, a nearby event
already inside a checkpoint would stay nearby forever, because a pull only asks for what
is past the cursor. A phone with no nearby rows makes no call.

| The server says | What the phone does |
| --- | --- |
| It has that id under another author | Marks a batch row `rejected` with a reason, keeping `via`, and refolds. It is neither dropped, which would lose a teammate's copy and claim nothing was lost, nor left nearby, which would hold the slow path for good. Bound ids make this a guard only. This is checked before the next rows. |
| It has the event, past the cursor | Nothing. The next pull confirms it. |
| It has the event, at or below the cursor | Drops the leftover copy (`WriteBatch.dropNearby`, which deletes only nearby rows; `prune` touches confirmed rows alone), and calls `lines.touched`. It refolds if the clock differs, or the row's `via` is a claim. Nothing is lost, because the server holds it. |
| It does not have it, and a teammate's phone claimed it did | Should not happen, since the Worker signed that claim. Marks it `rejected`, names the phone, refolds, and puts its record of claims back to its cursor. |
| It does not have it, and it is signed by its author | Keeps it. The author has not sent it yet. |

An event the server refused from its author is the remaining case. Its author's phone
shows the refusal, but a teammate's copy stays folded until that teammate reaches the
server, when the sweep or delivery settles it (section 6). The first design had the
author's phone tell teammates at their next exchange, and they would drop it, but a
dropped id is unknown again and can come back from a third phone. So that message is not
built. The decision entry says so, and it can be added later as an ability with no new
protocol version.

### 5.8 The screen

- **Share nearby**, from the Sync screen (`sync_status`) when the organization has it on
  (section 5.10), as a new screen `share_nearby` labelled experimental (`Badge` tone
  amber). It has an `APP_ONLY` edge in `apps/mobile/test/specParity.test.ts`, since the
  demo has no such flow. It also goes in the screen list there, `appOnly` in
  `flow.test.ts`, the `SCREENS` map through `lazyScreen`, a `screens.share_nearby` title
  in 16 catalogs, and a top-level function in `src/screens/nearby.tsx` with
  `contractsFor`. PLAN.md section 13 and `docs/ux/demo-parity.md` get a row.
- **Two jobs, said as two** (Carl's choice, 2026-11-09). Share nearby brings teammates'
  phones up to date, and, with joining without internet (14.1), gives a new person the app
  and lets them join. Two headed sections each have a line saying what the job is for; the
  intro above them said both again, and from 2026-11-19 said only "Works without internet."
  beside the Experimental badge; since 2026-11-30 Share nearby has no intro at all, since it
  added nothing (Carl), and the switch row carries Experimental. Give the app and Get the
  install file keep theirs (`NearbyIntro.tsx`), which hold their own lines. "With teammates": phones that already have LangQuest
  bring each other up to date; it holds the stage, warnings, teammates, what was shared, what
  this phone holds and Hold teammates' recordings. On screen "What came across" is now "What
  was shared" (since 2026-12-21, lines on each teammate's row, 15.28) and "Ready to carry" is "What this phone holds" (2026-11-19: "share" for the
  act, "up to date" for the result); this plan keeps the older names. "A new person", shown
  only on Let someone in's terms (`joinRows`): give them the app, then let them join from this
  phone; it holds the install file's too-old line and three numbered steps: Download the
  install file (before you go offline), Give the app (when you are with the new person) and
  Let someone in (once their app is installed). Where the organization has nearby on and the
  phone holds no certificate or discovery key yet, the Sync row stays, disabled, saying what is
  missing, rather than vanishing (Carl, 2026-11-19, `nearbyRowShown` in `nearbyRowModel.ts`):
  the server signs at most five new install keys a day for one person (`nearby_certificate_facts`,
  a 429 saying `limited`), so a day of reinstalls left a carrier's phone with no row and nothing
  saying why; it now says the account set up too many new phones today and that it works from
  tomorrow, and otherwise that the phone must reach the internet while nearby is on. The row
  checks again whenever the server's flag or what the phone holds changes, so a certificate that
  arrives while Sync is open shows at once. The Sync row keeps its name and badge; its
  line names both jobs on the same terms, else teammates' phones alone, and a reason while it
  cannot run (`nearbyRowWords`). Its words say work goes both ways (Carl's words, 2026-11-09,
  shortened with him 2026-11-19 from "share work progress … without the internet"):
  "Share work with teammates, or bring in a new person, without internet", else
  "Share work with teammates without internet", with help to match. The install
  file is not reminded here: it is an item of Sync and offline's Ready for offline list (14.4,
  "Reminded while online"; docs/decisions/2026-11-18-sync-and-offline-one-screen.md).
- It asks for its permissions with a line saying why (section 9), and shows teammates who
  also have it open, with name and picture. Phones with equal summaries never connect, so
  a phone works out who it sees from the tag in the broadcast, and from what it already
  holds (section 5.12, Find). A tag it cannot match shows as "A teammate" until they
  exchange. A phone shows a teammate, and connects, only after hearing its own salt echoed,
  so a played-back advert shows nobody. After a while with no echo the screen says "A
  teammate may be nearby", and connecting takes a tap, so a phone that hears only one way
  is not stranded (Carl's answer 21). It is a small exception to starting by itself, and
  without it a played-back advert would test who is on a team. Otherwise it starts by itself,
  with no second confirmation, since both people opted in by opening the screen and the
  phones have checked each other, except on a disguised phone, which waits for a press (below).
  Each person shows progress, then "Up to date". Progress lives in a store read by this screen
  alone, because anything ticking in `ctx` or `LanguageHandle` redraws every mounted screen.
- **Hold teammates' recordings.** A switch row on this screen (section 5.6), 48 pt, in all 16
  catalogs and help mode, with no reason shown, here or in help, and no word about a disguise.
- **What the phone itself sends.** After the permission prompt and before the first Find,
  a one-time notice, shown again if the name changes. It shows the names others can see,
  where the test shows they leak (`BluetoothAdapter.getName()`, and
  `WifiP2pManager.requestDeviceInfo` for the Wi-Fi name), and how to change them. One
  general sentence covers the address, because a phone cannot read this about itself: some
  phones keep the same Wi-Fi address, so someone with equipment nearby could recognise this
  phone.
- **Ready to carry.** It says whether this phone holds all the team's work it knows of (the words
  said "everything" until 2026-12-08, though guides and Bible text, which now come last, were never
  counted), or how much is missing and why: no room, a file nobody in range has, pulled changes that can be
  shared only after this phone next reaches the server, or "This phone holds as much of
  Sam's work as it can. The rest stays on Sam's phone until someone reaches the internet."
  A file this phone knows the server has stored is never missing, whatever an older
  holdings entry says, since it needs no carrying (found on two emulators, 2026-11-09).
  It lists teammates from the vector, holdings and the language's members, not from who met
  whom, because no phone can know about work on a phone it has not met since. Each shows as
  "today", "since you were last online" or "not since you were last online", with the newest
  work held from them (`batchKeys`' `firstHlc`, the author's clock), which adds no new record
  and counts work relayed by a third phone. Since 2026-11-24 the words say so outright, because
  a bare "Today" read as "we shared today": "This phone has their work up to 3:05 PM today",
  "This phone has their work up to Dec 4, 3:05 PM", "This phone has none of their work from after
  you were last online" (`apps/mobile/src/nearby/carryWords.ts`; "This phone" from 2026-11-25, Carl: the line
  had no subject and read too terse; the last one said "Nothing new from them" until 2026-11-30, when Carl
  saw it claim what a teammate did beside "Last shared: unknown", 15.20). No meeting
  time is kept (section 5.12, The store). So the person leaving for town can see that
  nothing is left behind. When a teammate could not send what was pruned, it says that
  older work will come from the server. If a batch carries a stamp far ahead, it says one
  line naming the author (section 5.4). With "Hold teammates' recordings" off it says "This
  phone can carry the team's work, but not all of their recordings", with the row one tap
  away, so one person on a team where everyone wears a disguise can still carry.
- Share nearby's Ready to carry says "Holding for teammates: N", counting recordings (the Sync
  screen said it too until 2026-12-10). A teammate's refused copy is named under the Sync
  screen's Refused by the server, with why in plain words, but does not drive the indicator
  (section 5.2; docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md). The
  sync icon's number keeps its meaning (decision 165), but it does count a teammate's
  recordings waiting to upload, which is true of this phone. So do decision 166's upload
  bar and Waiting list: a phone holding backups shows the amber bar while offline, and
  lists other people's passages. The sign-out check does not count them (section 5.2).
  Carl sees this when it ships (section 13).
- A record's History gains one line for a row that is still nearby ("Came from Sam's
  phone, not on the server yet"), read from row status, since the fold does not know. A
  claim row says only "Came from Sam's phone", because the Worker has said the server holds
  it. No other list marks it.
- The screen stays awake from when Find starts, not only during an exchange
  (`expo-keep-awake`), because an unfiltered scan stops when the screen goes off.
- **The radios stop when it is not on screen.** Screens stay mounted and freeze, so an
  unmount effect or a render will not fire. One pure gate in `nearbyModel`,
  `radiosMayRun({ focused, onScreen, covered, worn, pressed, stopped })`, decides: focused,
  on screen, not covered and not stopped, and with `worn`, also `pressed`. Every start path
  asks it and asks again after any await: focus, coming back from the background, the
  continuation after a permission prompt, Let someone in's `host`, and the progress screen's
  retry. Keep-awake follows the gate, under its own tag. The radios stop on the navigation
  `blur` event and on going to the background, and on a phone with no disguise they resume
  from the vector. The hotspot's join dialog counts as leaving the app, so the hook ignores
  that one pause, as the recorder's `askingForMicrophone` does, or the fallback would cancel
  itself. A disguised phone never sees that dialog and ignores no pause. The upload bar was
  hidden on this screen, since its tap would push Sync over it; since 2026-12-03 there is no upload bar.
- **A start has 20 seconds** (`NEARBY_START_MS`). Reading this phone's summary waits on the
  language's turn, and a turn held by work that never settled left "Starting…" up with no
  button on two emulators (2026-11-09; what held it was not found). Past the deadline the
  room stops, the screen offers Look again, and an `expected` record's code names what the
  start waited on (`NearbyRoom.startingAt`: `summary`, `peers` or `find`). After each of a
  start's waits the room goes on only while still running, so a stop during one turns no
  radio on later. Opened again, the screen starts a new run with nobody heard, so it never
  shows the last run's "Up to date" while it starts.
- **Under a disguise, only after a press** (Carl's answer 15). A disguised phone stays
  mounted under its calculator and fires no `blur` (decision 171), so a person coming back
  would otherwise get a calculator that broadcasts, exchanges and holds the screen awake.
  `covered` and `worn` come from a seam: `src/shell/useAppCovered.ts` returns both false,
  `useAppCovered.android.ts` returns `useDisguise()`'s `locked` and `look !== null`, and
  `src/nearby/` reads only that, so iPhone and web builds carry no disguise code
  (`disguiseIphone.test.ts`). On a phone that wears one:
  - **Opening the screen does nothing.** No radios and no prompts. It shows a line and a 56 pt
    "Start sharing" button, whose words never name the cover. A press sets `pressed`. So this
    is the other exception to starting by itself.
  - **It stops sooner.** At ten minutes from the press, `runLimitMs`, an argument from
    JavaScript, even during a session, which ends with `bye` `stopped` and resumes from the
    vector at the next press. Or as soon as it says "Up to date", with no listening bursts
    (`stopWhenLevel`). Both latch, and only a new press starts it again.
  - **Going to the background stops it for good.** Decision 171 locks the app then, and a lock
    clears `pressed`. Typing the code does not set it again, because a code typed under
    pressure would light the radios and show teammates' names in front of whoever asked. The
    screen says sharing stopped because the person left the app, and only a new press after the
    code restarts it. So Home or the lock button is the quick way out.
  - **One warning before any permission prompt.** The first press, and any later press that
    would bring a prompt, first shows one notice: someone with equipment can tell a phone is
    broadcasting, and Android will show the app's real name, so do this alone. The prompts name
    the application, not the launcher alias (`withAndroidAppIcons.js:80`, from memory of AOSP,
    and the real-phone test checks it). A prompt counts as leaving (decision 171), so the code
    is typed and the press made again after it.
  - **`radios.joinHotspot` is false.** It sends that in `arrange`, whatever `capabilities()`
    says, because the hotspot's join dialog also names the application. It may still host, so
    two disguised phones whose Wi-Fi Direct fails stay on Bluetooth with audio waiting.
  - **Let someone in keeps the same rules.** Its QR is gone after a lock, and the tap makes a
    new one.
  - **Its words stay in `src/disguise/i18n`.** Every word only a disguised phone shows, in all
    16 languages and in help mode, goes there, not in `src/i18n` (decision 171, amended
    2026-11-05). The screen reaches them through `src/shell/NearbyCoverNotes.tsx`, which renders
    nothing, and `NearbyCoverNotes.android.tsx`, which imports `src/disguise`.

  Hiding it on a disguised phone would be safest, and would send the most exposed people to
  town and out of offline review while teammates' phones still broadcast beside them. Staff not
  granting `nearby` is the lever for a team where any broadcast is too much.
- **It stops by itself.** `NearbyRoom` holds an idle clock on the fleet's time, with its
  limit an argument from JavaScript (five minutes as a starting guess). The clock runs only
  while no session is open and `choosePartner` returns null or nobody is in range, and it
  restarts only when a verified session commits events or files, never on a Bluetooth
  connection, so a stranger cannot hold the radios on. A phone waiting on a busy teammate
  with something to swap keeps advertising, with a longer backstop (30 minutes as a starting
  guess). A running session is exempt and has its own stall deadline. At the limit the room
  calls `stopAll`, releases keep-awake and shows Look again. That stop latches: going to the
  background and back does not restart the radios, and only Look again or reopening the
  screen does, or on a disguised phone only a press. A latecomer asks a teammate to tap it, and
  the stopped screen says so. (Since 2026-12-04 only a disguised phone stops this way: a phone
  with no cover keeps the switch's timing and lets the screen sleep after its meetup, 15.22.
  Later that day the page stopped running a room on such a phone; a meeting keeps the screen on
  and ends itself ten minutes after the last transfer, its bound in place of the idle limit,
  15.23. Since 2026-12-08 a share a person tapped for on a card does, ending itself once up to
  date and within 30 minutes, 15.24.) Let
  someone in has the same limit, taking down the group and hiding the QR unless a join is
  under way. So a phone pocketed with its screen on does not broadcast through a market, and
  the screen can time out, which brings back the background stop and decision 171's lock.
- It needs help-mode lines (`help`, `HelpRow`), every string in all 16 catalogs, 48 pt and
  56 pt targets, and words that wrap at 360 pt (decision 139). On the web and on iPhones,
  for now, it is absent, through a plain stub with `.android` files (`NearbyRow.tsx`,
  `NearbyRow.android.tsx`), as `AppIconRow` does, so those builds carry none of it. A
  `.web` stub would still ship it on iPhones. Phase 5 moved the exchange's files to
  `.native`, which iPhones and Androids share, so only the web is without it now; the
  disguise, the install file and joining offline stay `.android` (section 7).
- **Disabled, with a line saying why** (Carl's answer, 2026-11-06), on an Android phone
  below Android 10, or without Bluetooth LE or Wi-Fi Direct. `minSdk` is 24, and
  `WifiP2pConfig.Builder` is API 29, so the module ships on those phones and does nothing.
  The disabled row keeps its `onPress`, or help mode cannot explain it. The screen also
  has states for Bluetooth, Wi-Fi or Location being off, from `capabilities()`, because an
  app generally cannot turn them on.

### 5.9 Where the code goes

| Layer | What |
| --- | --- |
| `packages/core` | The door and its lookup, what to send given a vector, holdings, signing texts, chains, ranking wanted files, level 2, the open-for-review test, protocol pick. Pure, no I/O. It goes through the index, since sync's lint and boundary test allow only that name. Core reaches the web bundle, so it stays small. |
| `packages/sync` | `NearbySession` (the protocol over a `NearbyLink`), the room's loop, partner choice, `receiveNearby`, signing, the sweep, delivery, store changes, ledger marks. Sign and verify arrive as arguments. The session and room go in their own entry, `@langquest-next/sync/nearby`, absent from `index.ts`, so the web bundle does not carry them. |
| `apps/mobile/modules/nearby-link` | A local Expo module, Android only and mechanism only: Bluetooth LE, Wi-Fi Direct, the local-only hotspot, sockets, native encryption, files to `.nearby.part`. Every tunable is an argument from JavaScript, because a Kotlin edit needs a store review. It does nothing at construction and names no API 29 class in its fields. It needs no config plugin: its own `AndroidManifest.xml` carries the permissions, so `app.json` stays unchanged. |
| `apps/mobile/src` | The screen, the hook, the certificate call in `src/server/` (decision 105), and the `.android` files with crypto and the native binding, so the web chunk carries neither. |
| `apps/web/worker` | Certificate signing, for organizations that are on; attestations; the delivery route; the join route; the APK route. |
| `supabase/migrations` | `org_features`, `install_keys`, the revocation list, discovery-key generations, certificate facts, `known_events`, the `get_user_state` fields, the relay functions, passes, the diagnostics allowlist. |
| `scripts` | The staff commands, `org-feature` and the one that lists and revokes a person's keys and raises a revoked key's limit, each with its line in `scripts/commands.mjs`; the signing key script; the carried build script. |

`NearbyLink` says nothing about any one radio. Any link that carries messages and files
will do, because the session proof and encryption sit above it. How two phones found each
other, by Bluetooth or a QR code, is kept apart from it. Section 5.12 names the files.

### 5.10 Experimental at the start

Nearby sync starts off for everyone and is turned on one organization at a time (Carl's
choice, 2026-11-06). No development or preview branch is deployed. The real-phone test
runs against someone's own stack (section 7), and after the merge the flag is how it gets
tried in the field. Share nearby stays labelled experimental until that ends.

| Stage | Who has it | How |
| --- | --- | --- |
| Before merging (the real-phone test) | A few test phones | An APK built from the branch, against someone's own stack, with the features granted there (section 7). |
| Testing after merging | A test organization | Staff turn it on for that one organization, on the store build and the production server. |
| Trying it out | Partners who ask | The same staff command. `nearby_join` is granted separately. |
| Later | Organization admins | A toggle in organization setup changes the same record. Not built now. |
| If it becomes standard | Everyone | The default becomes on, and the records list the organizations that turned it off. |

- **One record per organization and feature.** `org_features` on the server follows
  `org_importers` (decision 174): who turned it on and when, kept once revoked so the
  history stays. Staff use `npm run org-feature -- grant <organization id> nearby
  --hosted`, with `list` and `revoke`. The default compiled into the app is off.
- **Two features.** `nearby` is the exchange. `nearby_join` is joining offline (Carl's
  answer, 2026-11-06), granted separately. A pass is issued and redeemed only when both are
  on, because a newcomer also needs the discovery key, and staff turning an organization
  off by revoking `nearby` must stop joins too. From 2026-11-29 `nearby` covered joining
  offline as well (15.15); since 2026-11-30 joining is set apart again: granted by name, not
  with `nearby`, and revoked with it (`supabase/migrations/20261130140000_nearby_join_apart.sql`,
  docs/decisions/2026-11-30-joining-offline-is-set-apart-again.md). `nearby` alone covers the
  Share nearby switch and sharing while LangQuest is open.
- **The certificate carries it to the phone.** Nearby sync cannot run without a
  certificate and a language's discovery key (section 5.5). The Worker hands those out
  only for organizations that are on, one certificate each. Holding them is what makes
  Share nearby appear for that organization's languages, so it works offline. The one new
  call in sync is the attestation of pulled work, which only a phone holding a certificate
  makes (section 5.12, Claims). A teammate's phone checks the certificate at Hello, so
  unhiding the screen gets nobody in.
- **A phone learns through a call it already makes.** `get_user_state` gains a field,
  `orgFeatures`, saying which features each of the caller's organizations has on, and only
  then does the phone ask for a certificate. Someone in an organization that is off makes
  no new server call. `useGlobalViewer` reads `get_user_state` on every `OrgWork` mount
  and on token refresh, so it runs for everyone at sync time. `my_organizations` does not:
  it runs only on Me, More settings and the organization switcher, on a device with no
  saved organization, and while a join request waits, so a person who stays on their work
  screens would never learn the flag. `get_user_state` returns `jsonb`, so it takes
  `create or replace`, and old builds ignore the field.
- **A team can leave ready.** Everyone in an organization that is on gets a key and
  certificate the next time they reach the server, so nobody has to be online when they
  first open Share nearby. The certificate refreshes once a day or on a membership change,
  and discovery keys and passes travel on the same answer. Discovery keys and passes come
  only for the languages this phone has opened (decision 37), not all the person can read,
  so an admin's phone holds no key for a language it has never held. The phone asks again
  the first time a language with no key opens, so someone who opens a language in town can
  still share it offline. A call that got no answer is made again when the phone is back
  online, and while it stays online after 30 seconds, doubling to 10 minutes. So turning an organization off reaches a phone within a day of it
  being online.
- **It is still each person's choice.** The radios run only while someone has Share nearby
  open, and permissions are asked for there, so no personal switch for the radios is needed.
  What a phone holds for others has its own row (section 5.6).
- **The flag gates the way in, and nothing else.** Turning an organization off reaches
  each phone the next time it reaches the server: it drops the certificate and discovery
  key, and Share nearby disappears. The sweep (section 5.7), uploads, delivery and freeing
  space keep running, so nearby events and files already on a phone still settle. Gating
  those could leave an event unsettled forever. The one exception is a newcomer with no
  account yet, because the relay will not make an account once the organization is off
  (Carl's answer 9), so that work waits (section 14.3). A phone with no internet keeps
  working until it next reaches the server.
- **It cannot contain everything.** The changes to the shared sync path in phase 1
  (`takeCheckpoint`, `putOn`, the store's queries) run for everyone, so they rest on the
  tests in section 8, not on the flag. Each store build from a merge goes public once
  approved, with no staged rollout (decision 157), so everyone gets the native module and
  its permissions (section 9). There is no way to leave the module out while it is in the
  repository: autolinking picks up `apps/mobile/modules/*`, and the fingerprint hashes the
  folder, so the only real gate is not merging it, which is why the real-phone test comes
  before the merge. Someone in an organization that is off has no nearby rows and sees no
  prompt.
- **Knowing who is using it.** `list` shows the organizations, and diagnostics record
  exchanges, so a field report shows whether a phone has used it (`docs/diagnostics.md`).

**This amends decision 53.** It keeps 53's per-organization control, default of off,
offline behaviour, lack of a third-party service, and its rule that a flag gates screens
and behaviour, never events. It leaves out the synced configuration document, because the
certificate would still need its own server check, and two places would have to agree.
That document can come when a second feature needs a flag; `org_features` names its
feature, so it can grow. As 53 asks, a follow-up issue tracks the rollout and removing the
flag. No such issue exists yet.

### 5.11 Teams of three or more

A team still moves work in pairs (section 4), but the phones arrange them. People never
choose a partner or decide when to switch: each person opens Share nearby and keeps it
open until it says "Up to date". When the exchanges are done, any one phone with "Hold
teammates' recordings" on can reach the internet and upload the whole team's work, and a phone
with it off uploads every event and the files it holds (section 6).

**Every phone takes everything, unless its person says no** (Carl's choice, 2026-11-06, and
answer 14). Every event the server has not confirmed goes to every phone, and every such file
goes to every phone with "Hold teammates' recordings" on, room and budget allowing (sections
5.4 and 5.6). That includes people who only view (`view_status`), so that any phone can carry.
The relay takes a file from them when an accepted event names it (section 6). It also means
one taken phone with the row on holds a month of every teammate's voice under their name,
until the server confirms those files.

Five people recording an hour a day, with nobody reaching the server and the row on:

| Per phone | |
| --- | --- |
| Stored per month | 8.7 GB |
| Received per day | 232 MB |

This is arithmetic from 58 MB an hour, not a measurement. It is the cost of letting any
phone carry everything, and a cheap phone can fill up, which is why the screen says when
one cannot. Space comes back after a trip to town: once the server confirms a backup it goes
at once, on every phone (section 5.6). A file that was open for review falls to level 1 and
goes only under space pressure, so up to about 35 hours of teammates' voices that a reviewer
could have reviewed can stay on a phone after that trip.

Each phone also keeps its **holdings**: for each install key it has heard from, which
unconfirmed files that phone last said it holds, signed by that phone, with a counter so
that newer news replaces older (section 5.12). Holdings pass along after the Have step, stay
in device meta beside the vector, and never reach the server or the log. They decide which
file to fetch and which to delete first, and whether two phones have anything to swap. They
can be out of date until the next exchange corrects them.

**Review ahead of backups.** A session moves events, then needed files, then files open
for review, then backups. If the phone saw another teammate with something to swap before
this session began, backups stop after a time limit (two minutes as a starting guess) and
both phones move on, and the rest goes at a later pairing. So two phones copying backups
cannot keep a third person from audio they need. Needed files and files open for review
are never cut short, and with nobody else in range, backups run until they finish.

**Partners chosen, not rotated.** Each phone gives a short summary in its Bluetooth scan
response, with a device tag, both masked (section 5.12, Find), so phones can decide before
bringing up Wi-Fi:

- **Skip what would achieve nothing.** With equal summaries, two phones know the same
  things, so each can tell from its holdings whether the other has a file it wants. If
  neither does, they do not connect. Two phones that finished together and have not
  changed since do not connect either, even if their summaries differ, as they will when
  one has no room for what the other holds. Each records both final summaries at Done.
- **Spread the work.** Among the rest, a phone picks the teammate it swapped with longest
  ago, or has not met on this screen.
- **Only one side connects.** Of two phones that pick each other and have each heard the
  other's echo (section 5.12, Find), the lower device tag connects at once. The other waits
  with a time-out and then may connect, since a phone that can only scan is never seen by
  anyone. A phone that heard the other under an older generation does not wait, because the
  other cannot hear it (section 5.12, Generations).
- **Stop when level.** Once nobody in range has anything new, the screen says "Up to date"
  and stops connecting. With nobody met since the radios started, the room is level at once,
  and the screen stays on "Looking for teammates" (`nearbyRunModel`'s `met`), or "Up to date"
  would tell a person alone that they are done. Met is a phone that echoed, one the person
  tapped, or a session that began (`NearbyRoom`'s `everMet`), not a phone merely heard, which
  may be a played-back advert; so a disguised phone never stops at level having found nobody. It keeps listening in short bursts, up to the room's idle limit
  (section 5.8), so a teammate who arrives is still found. A disguised phone stops instead
  (section 5.8). Android reportedly allows at
  most 5 scan starts per 30 seconds, failing silently, and downgrades a scan left running
  over 30 minutes, so starts stay 6 seconds apart and a long scan restarts about every 25
  minutes. All of these are arguments from JavaScript.

With a good order, five phones need 6 pairings rather than the 10 it takes for every pair
to meet (at least 2N - 4 for N of four or more). A fleet scenario measures how close this
rule gets, before any radio code exists.

The loop that chooses partners, runs bursts and moves on lives in `packages/sync`
(`nearbyRoom.ts`), not in the fleet or a hook. The fleet's promise is that phones run the
app's real code, so the fleet supplies only time and the link.

**Trust.** A summary and a counter in Have are claims from teammates' phones, and they only
decide whom to talk to and what to send. A holdings entry is signed by its owner, so a
teammate can pass one on but cannot forge or wedge it, and a false entry naming fifty devices
adds at most one copy, because `copiesOf` counts certified people (section 5.12). What an
owner says of itself can still be false, which changes the deletion order or puts off an
exchange. It cannot delete anything by itself on a phone with "Hold teammates' recordings" on,
because only that phone running short of space does that. On a phone with the row off it can
make a file go that the phone would have kept (sections 5.1 and 5.6). The room also treats
"nothing to swap" as a hint: two phones that have not exchanged for a set time connect anyway,
once.

### 5.12 The implementation contract

This is what the people and agents building this must not disagree on. It lands as one
small commit of types and golden test vectors before any phase (section 7). A file named
here that does not exist yet is where the thing goes. All of it can change until the
merge. After the first store build it can only grow, through the protocol range and
abilities in Hello, because phones in the field keep speaking what they shipped with.

Plain bytes on the wire: public keys and signatures are base64url with no padding (32 and
64 bytes), digests are lowercase hex SHA-256 (core's `isHash`), and messages are UTF-8
JSON. Tags and summaries are hex (Find, below). Every other byte string in a message, a
route, a QR code or a native callback, such as `idSalt`, a discovery key, a salt, `r` and
`echo`, is base64url with no padding. Every time is whole milliseconds since 1970
(`wallMs`, `expiresAt`, `revokedAtMs`).

**Where each thing lives** (decisions 104 and 105).

| Package | File | What |
| --- | --- | --- |
| core | `version.ts` | `NEARBY_PROTOCOL = { min: 1, max: 1 }`, `pickProtocol(mine, theirs)`, beside `CLIENT_PROTOCOL_VERSION`. |
| core | `hlc.ts` | `isHlc`, `CLOCK_AHEAD_TOLERANCE_MS = 300000`, `clockCloseEnough`. `HlcClock` and `decodeHlc` do not change. |
| core | `validate.ts` | `idAuthor`, with a parity block in `scripts/record-parity-sql.ts`, and `sameEventBytes`: every client needs both (a command mints a bound id, and a pull compares). |
| core | `commands.ts` | `newCommandId(actorId)`, the one way to mint a `commandId` (section 5.4, Bound ids). |
| core | `org.ts` | Export `EventPrivilege`. In phase 6, `withChainMembership` and `newcomerOrgState`. |
| core | `nearbyDoor.ts` | `NearbyPeople`, `DoorFacts`, `peopleFromOrg`, `nearbyDoor`, `nearbyCopy` (envelope only, no `serverSeq`), `isServerEventId` with its parity block, `serverRowMayBeClaimed` (2026-11-24). |
| core | `nearbySend.ts` | `NearbyVector`, `parseVector`, `countBatch`, `applyFloor`, `batchRowsToSend`, `shouldClaim`. |
| core | `nearbyHoldings.ts` | `Holdings`, `mergeHoldings`, `withMyHolding`, `copiesOf`, `parseHoldings`, `summaryText`, `nearbyGroupOf`, `wantedFilesOf`. |
| core | `nearbySigning.ts` | The texts below, `eventDigest`, the manifest and attestation types, the opening's bytes, `utf8Encode`, since core has no `TextEncoder`, `nearbyPayloadError`, and in phase 6 the two pictures from `th`. |
| core | `nearbyChain.ts` | `ChainLink`, `JoinPass`, `Verify`, `Sha256`, `checkChain`, `newcomerProfileId`, `RevocationList`, `peopleWithChains`. |
| core | `nearbyGenerations.ts` | `olderDiscoveryKey`, `discoveryKeyAt`, `handedKeyHolds` (Generations, below). |
| core | `nearby.ts` | The barrel behind `@langquest-next/core/nearby` (`packages/core/package.json`), for every `nearby*` file here. Absent from `index.ts`: Metro does not shake an entry's unused modules out of the web bundle. |
| core | `libraryInUse.ts` | In phase 6, `STARTING_COPY_FORMATS`, `mayGoInStartingCopy`, `docsThisLanguageNames`, `guidesThisLanguageOffers`, `docsThisLanguageUses` (Documents a language uses, below), which walks `docHeadOf` heads from `libraryDocs.ts`. |
| core | `passageLines.ts` | `isOpenForReview`, `openForReviewOf`. |
| core | `blobs.ts` | A third argument to `lostFilesOf`, and `forScope` exported. `nearbyEvictableOf`, `nearbyShedOf` and `backupsConfirmedOf` are in `nearbyHoldings.ts`, behind the nearby entry, since they take marks and no plan. In phase 4, `filesNamedBy`. |
| sync | `nearbyLink.ts` | `NearbyLink`, `NearbyRadio`, `NEARBY_MESSAGE_MAX`. |
| sync | `nearbyWire.ts` | The messages below, `encodeMessage`, `parseMessage`. |
| sync | `nearbySession.ts` | `NearbySession`. Link, `NearbyCrypto`, door lookup and file moves are constructor arguments, plus a narrow port onto `SyncClient`. It holds no store handle for writes. Since 2026-12-10 its types and options are in `nearbySessionTypes.ts` and `nearbySessionOptions.ts`, Let someone in's ports in `nearbyJoinPorts.ts`, the radio plan and `bringUp` in `nearbyArrange.ts`, and the copy and files steps in `nearbyCopyStep.ts` and `nearbyFilesStep.ts`. |
| sync | `nearbyRoom.ts`, `nearbyPartners.ts` | The room's loop; `choosePartner`, pure, with no clock inside. The room's options and events are in `nearbyRoomOptions.ts`, its cadence's clock in `nearbyCadence.ts`. |
| sync | `nearby.ts` | The barrel behind the `./nearby` entry in `packages/sync/package.json`. Absent from `index.ts`. |
| sync | `nearbyClient.ts` | `nearbyClient(platform)`, `NearbyPort`: signing, receiving, the sender's reads, the door again, attesting, the sweep and settling batches, through a narrow port onto `SyncClient`'s private state. A client takes it as its `nearby` argument, which only the Android app passes. |
| sync | `syncClient.ts` | What every client needs: the checkpoint gates, `requeue` leaving out rows with `via`, the pull's comparison and refold, `inspect().nearby`, and one-line calls handing on to `nearbyClient.ts`. Everything here is in the web bundle. Its options, records and checkpoint rows are in `syncClientOptions.ts`, `syncRecords.ts` and `checkpoints.ts`. |
| sync | `types.ts`, `sqliteStore.ts`, `memoryStore.ts` | The store below, on both stores. |
| sync | `languageFiles.ts`, `languageSession.ts`, `nearbyMarks.ts`, `nearbyFiles.ts` | `holdChoice`, `mayUpload`, `fetchFile` and `nearbyFiles` on `LanguageSession`, own-file counts and `holding`, the multi-list `reclaim`. Behind the nearby entry: the marks (a `nearby_files` table in the ledger's database) and `nearbyFiles(platform)`, which holds the wanted list, serving, the third worker, level 2, shedding and a confirmed backup going. |
| sync | `testing/memoryNearbyLink.ts`, `testing/fleet/nearby.ts` | `memoryNearbyPair`, `fakeSigner`, and the fleet's time and link for the room. |
| app | `modules/nearby-link/` | Native (section 5.9). `src/wire.ts` and `test-vectors.json` hold the id, mask, frame and pipe formats, and both vitest and JUnit read them. |
| app | `src/nearby/` | `nearbyLink.ts` and `nearbyLink.android.ts` (the binding, sign, verify, `@noble/curves`), `useNearby.ts`, `useNearbyIdentity.ts` and `.android`, `nearbyModel.ts`, `nearbyPermissionsModel.ts`, `NearbyRow.tsx` and `.android`, and in phase 6 `useFirstContact.ts`. `src/shell/useAppCovered.ts` and `.android`, `src/shell/NearbyCoverNotes.tsx` and `.android`, the disguised phone's words in `src/disguise/i18n`. |
| app | `src/server/nearby.ts`, `src/server/nearbyKey.ts` | Certificate, attestation, relay and join calls, plain with no hooks; the install key in `secureStorage`. In phase 6, `src/server/localPerson.ts`. |
| app | `src/screens/nearby.tsx` | `ShareNearby`, and in phase 6 `LetSomeoneIn` and the progress screen; their parts are `src/nearby/shareParts.tsx` and `src/nearby/letInParts.tsx`. Not split by platform: `screenContracts.test.ts` reads every file there. |
| worker | `apps/web/worker/nearby.ts`, `relay.ts` | `POST /api/nearby/certificate`, `POST /api/nearby/attest`, `POST /api/nearby/join`, `POST /api/relay`, written as literals so `server-calls` sees them. In phase 6, `GET /apk/*`. |

`@langquest-next/sync/nearby` needs an exception at `eslint.config.mjs:32`, which refuses
every package subpath from `apps/mobile/src`, and only `.android` files may import it
(since phase 5, `.native` and `.ios` files too: `nearbyOnPhones`). No
app file imports a sync subpath on Metro today, so `expo export -p android` must prove it
resolves. No `.rpc('known_events')` or `/api/...` text may appear in `apps/mobile/src` or
`packages/sync/src`, even in a comment, before the migration or Worker route that defines
it is committed, or `serverCalls.test.ts` fails. A new `Transport` method goes in three
lists by hand: `FakeServer.transportFor`, `shapeTransport` and `SimDevice.observed`.

**The link and the radio.** `packages/sync/src/nearbyLink.ts`. Every call rejects with
`OfflineError` on a drop.

```ts
export const NEARBY_MESSAGE_MAX = 1024 * 1024; // the native frame ceiling, on every kind of link

export interface NearbyLink {
  readonly kind: 'wifi-direct' | 'hotspot' | 'bluetooth' | 'memory';
  readonly canMoveFiles: boolean; // false on 'bluetooth', which carries a few short recordings at most (15.34)
  /** One whole message, resolved when taken, so a full queue slows the sender. */
  send(message: Uint8Array): Promise<void>;
  /** The next whole message, in order, also one that came before the link ended. Null once the other side closed cleanly. */
  receive(): Promise<Uint8Array | null>;
  /** The opening: an exact number of raw bytes with no frame, before `secure` (Session keys, below). */
  sendOpening(bytes: Uint8Array): Promise<void>;
  /** Null at the deadline, or once the other side has closed. */
  receiveOpening(size: number, deadlineMs: number): Promise<Uint8Array | null>;
  /** Encrypt everything from now on, both ways. Once per link, after the opening and before any message. */
  secure(keys: { send: Uint8Array; receive: Uint8Array }): Promise<void>;
  sendFile(file: { transferId: string; uri: string; size: number }): Promise<void>;
  receiveFile(file: { transferId: string; stagingUri: string; maxBytes: number; minFreeBytes: number }):
    Promise<{ size: number; sha256: string }>;
  cancelFile(transferId: string): Promise<void>;
  close(): Promise<void>;
}

export interface SeenPhone { peer: string; salt: string; r: string; tag: string; summary: string; echo: string; connectable: boolean; rssi?: number; scan: number /* the place in scanKeys of the key it matched */ }

/** How phones find each other and bring up a link. A QR start uses only host and join. */
export interface NearbyRadio {
  capabilities(): Promise<NearbyCapabilities>; // sdk, advertise, directByName, band5, hotspot, joinHotspot, bluetoothOn, wifiOn, locationOn
  // Advertises under kFind, its newest generation's, and scans for every key in scanKeys, newest first (Generations, below).
  startFind(args: { kFind: Uint8Array; scanKeys: Uint8Array[]; payload: Uint8Array /* tag + summary + echo, 14 bytes */; r: Uint8Array; tunables: FindTunables }): Promise<void>;
  updateFind(args: { payload: Uint8Array; r: Uint8Array }): Promise<void>; // a new scan response under a new mask, never a new salt
  stopFind(): Promise<void>; // and the Bluetooth service a caller's pipe is served under: that pipe is dead, and the caller is not told
  onFound(hear: (seen: SeenPhone) => void): () => void;
  onFormSalt(hear: (salt: string, rssi?: number) => void): () => void; // the salt of an advert of this form that no key in scanKeys matches
  onSalt(hear: (salt: string) => void): () => void; // this phone's salt, at each start and rotation
  onPipe(hear: (pipe: NearbyLink, salt: string) => void): () => void; // someone connected; nothing is trusted until the opening checks
  openPipe(peer: string, salt: string, scan: number): Promise<NearbyLink>; // kind 'bluetooth'
  // On Wi-Fi Direct, whose server is bound to the group's own address, the first connection takes the link. A hotspot's
  // address cannot be found reliably, so its server listens on every network and `nextLink` hands up each later
  // connection: the session tries them all, and the one that proves the attempt's keys is the link. Once settled, a
  // second phone is refused, and reported so the inviter can be told.
  host(kind: 'wifi-direct' | 'hotspot', opts: HostOptions): Promise<HostDetails & { link: Promise<NearbyLink>; nextLink?(): Promise<NearbyLink>; onRefused(hear: () => void): () => void; takeDown(): Promise<void> }>;
  join(kind: 'wifi-direct' | 'hotspot', details: HostDetails): Promise<NearbyLink>;
  stopAll(): Promise<void>;
}

/** What sync may not import: a platform's crypto, an argument to NearbySession and SyncClient (decision 104). */
export interface NearbyCrypto {
  publicKey: string; // this install's key
  sign(message: Uint8Array): Promise<string>;
  verify: Verify;
  sha256(bytes: Uint8Array): Uint8Array;
  hmacSha256(key: Uint8Array, message: Uint8Array): Uint8Array;
  hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: string, length: number): Uint8Array;
  x25519Pair(): { secret: Uint8Array; public: Uint8Array };
  x25519(secret: Uint8Array, theirPublic: Uint8Array): Uint8Array;
  randomBytes(size: number): Uint8Array;
}
```

`HostDetails` is the `host` message below without its `t`. `HostOptions` is `{ ssid?, passphrase?,
band5: boolean }`, with no name or passphrase for a hotspot, because the system chooses them.
`FindTunables` holds Find's times and retries, `connectable` among them. `fakeSigner`
implements `NearbyCrypto`.

A pipe is a `NearbyLink` whose frames go over GATT. No frame is ever plain. The opening is
raw bytes of a known size, which JavaScript seals and checks. After `secure`, each frame is
a sealed header of 21 bytes holding `u32be len` and `u8 type`, then the sealed body, each
AES-256-GCM with nonce `0^4 || u64 counter` per direction, so a sniffer sees no length prefix
or type byte. `len` is checked against 1 MiB after the header opens and before allocating.
GATT chunks carry only sealed bytes, in order. A failed tag closes the link. Native never
sees a key but `kFind` and the link's two frame keys, and never logs them. Native error
codes are an enumerated list, because the diagnostics allowlist holds them.

How a pipe sends is JavaScript's to say (`configureLinks`, from the first store build after
2026-12-11; docs/decisions/2026-12-11-share-nearby-moves-more-at-once.md), in `NEARBY_PIPE`
(`apps/mobile/src/nearby/nearbyLink.native.ts`). `pipeLowLatency`, on, asks for the short
connection interval while a pipe is open: the connecting Android by its connection's priority,
the advertising iPhone by its connection's latency, so each value waits less for its turn on the
air. `pipeAckBytes`, 16 KB, lets the connecting phone write without an acknowledgement but for
one each that many bytes (`AckPace`); at 0, and between phones that are not both on that store
build, it waits for one after every value of at most 512 bytes. The other phone's notifications
never wait for one. A phone says by its GATT characteristic that it takes such writes. A lost
one fails its frame's tag and so ends the link (`TAG_FAILED`); no two real phones have tried it
yet, and 0 in an app update takes it back.

What the answering phone keeps of a connection (`PipeEnds`, from the first store build after
2026-12-24). Android holds a connection for about a second after a pipe closes, so a phone that
dials again within it does so over the same one, and nothing says that the first pipe ended: the
newer pipe takes the older one's place, and the older one is ended. The size of a packet is agreed
once for each connection, before the pipe opens, so it is kept for the connection and not for the
pipe. Before that build the answerer said nothing of a pipe reopened so soon, and the dialling
phone waited `replyMs` for it; and an Android that answered sent 20 bytes at a time, whatever was
agreed.

How a stop ends the links (`stopAll`, which the native code also runs by itself as LangQuest leaves
the screen; from the first store build after 2026-12-29). Only the phone that called can end a
Bluetooth connection: iOS gives the other no way to, and Android 16 leaves it up when the other asks
(its log: "the central device is responsible to disconnect"). So a stop first ends finding, and
nobody hears this phone from then on; then every link says its goodbye, all at once and for two
seconds at most (`LinkRegistry.sayGoodbyes`), and whichever is not done is cut; and only then do the
pipes' service, the groups and the networks go. A link that is closing sends its goodbye next, after
the one message being written: those still waiting their turn are refused `LINK_CLOSED`, since
behind six pages the goodbye ran out of time and was never sent. A `startFind` asked for meanwhile
waits for the stop to end, or it would be stopped with the rest. An iPhone asks iOS not to freeze
the app until the stop is over (`performExpiringActivity`), the one exception to "never in the
background" (15.3; docs/decisions/2026-11-23-share-while-langquest-is-open.md, amended 2026-12-29).
Before that build the service went first, so a phone that was called said nothing.

The same call says two things of a Wi-Fi link (`NEARBY_LINKS`, from the first store build after
2026-12-11; section 15.25). `deadAfterMs`, 30 seconds: a link whose other phone gives no sign of
life for about that long counts as gone. Both phones set TCP keepalive's own times from it (a
third of it idle, then four probes a sixth of it apart: `NetLinks.tcp`, `keepAliveWithin`), and
an iPhone also drops a link whose sent bytes go unacknowledged that long
(`connectionDropTime`). An Android that is sending to a phone that went still waits on the
system, since Linux asks nothing of a link with bytes on their way, and the limit that would
end it (`TCP_USER_TIMEOUT`) can end a healthy link whose reader is slow on some kernels; for it
the session's stall clock is the limit, as before. At 0, and in a build from before it, the
system's times stay, which wait two hours. `freeCheckBytes`, 4 MB: a file being received asks
the disk what it has free once each that many bytes and not at every 64 KB write, and between
reckons from what it last heard less what it wrote (`PartWriter`); the disk is asked again
before that reckoning refuses a write.

**A session, in order.** Both sides send at once wherever the table says "each". Both
directions stream at the same time, so nothing waits for an acknowledgement. A message a
phone does not know is ignored. A malformed one ends the session with `bye`. Before `secure`
there are no messages, so no `bye` either: a phone that has not checked the other side's
opening says nothing at all. A side starts a step once it has both sent and received the end
of the step before: `have`, `holdings-end`, `events-done`, `files-done`.

| Step | Channel | Messages | Then |
| --- | --- | --- | --- |
| 1. Open | The first channel: a pipe, or a QR link | The initiator sends its opening. The responder checks it, then sends its own or stays silent. Both call `secure`. | Keys below. |
| 2. Hello | Same | The initiator sends `hello`. The responder checks it, then sends its own or `bye`, so a refused phone gets no chain. An initiator that connected under an older generation sends `you-first` instead, and the order reverses (Generations, below). | Ranges overlap (`pickProtocol`), chain and proof pass, no key in the chain is on the revocation list, the read gate passes (`privilegesIn(peer, language).size > 0`, which leaves Global Viewers out). Otherwise `bye`. |
| 3. Arrange | A pipe only | Each sends `arrange`. Once the other's has come, an initiator with a generation to hand on sends `discovery-key`. The host sends `host`. | The other joins. Both `secure` the new link and each sends `ready`, which proves the keys, and the pipe closes. With no `ready` by the deadline the host sends `host` again with the next kind, ending with `bluetooth`, when the pipe carries on as the link, so both sides always agree. |
| 4. Have | The best link | Each sends `have`. The side with the newer revocation list sends `revoked`. | Each side now knows what the other lacks, and nothing else: `have` moves no entry. If a newer list names this partner, the session ends. |
| 5. Holdings | A link that can move files | Each sends `holdings` for entries where its counter is newer than the other's, then `holdings-end`. | Drops what does not verify, and writes holdings once. |
| 6. Events | Same link | Each sends one `batch` per batch the other has not counted, lowest number first per signer, then `claims` pages, then `events-done`. | Nothing is merged. Each entry has moved only on the manifests that passed. |
| 7. Files | A link that can move files | Each asks with `file-ask`, in the order of section 5.6. The other sends the file natively or answers `file-no`. Each sends `files-done` when it wants no more. | Backups may be cut by the asker (section 5.11). A file the asker's own end refused (too big for the room left, a write that failed) is given up at once, and the sender's `file-no` for it, which can come after the asker's `files-done`, is dropped in any later step (Carl, 2026-12-02; before, it ended the session in step 8 as a protocol error). |
| 8. Done | Same link | Each sends `holdings` for its own entry if it changed, then `done`. On the other's `done` it merges and sends `final`, and on the other's `final`, `bye` with `done`. | Each records both final summaries in `nearbyPeers`. |

```ts
type Message =
  | { t: 'hello'; protocol: { min: number; max: number }; can: string[]; reducerVersion: number;
      linesVersion: number; deviceId: string; wallMs: number; chain: ChainLink[]; proof: string }
  | { t: 'you-first' } // the initiator, in place of its hello, under an older generation
  | { t: 'discovery-key'; gen: number; key: string } // the hand-on, one hop: a newer generation of the session's language
  | { t: 'arrange'; summary: string; radios: { directByName: boolean; band5: boolean; hotspot: boolean; joinHotspot: boolean /* false on a disguised phone */ }; soon?: boolean } // `soon` only between phones that say files-when-wanted: a starting copy is coming now (2026-11-24)
  | { t: 'wants'; files: boolean } // after the events, only between phones that say files-when-wanted: the link that moves files comes up only if either says true (2026-11-24)
  | { t: 'short-ask'; files: [hash: string, format: string][]; more: boolean } | { t: 'short-held'; sizes: number[] } // after `wants`, only between phones that say short-files (2026-12-29, 15.34)
  | { t: 'host'; attempt: number /* its place in the arranged plan */; kind: 'wifi-direct' | 'hotspot' | 'bluetooth'; ssid?: string; passphrase?: string; port?: number; band?: string; security?: string }
  | { t: 'ready' }
  | { t: 'have'; orgId: string; languageId: string; cursor: number; claimedSeq: number; revokedSeq: number;
      vector: Record<string, { mark: number; ahead: [number, number][] }>; // by install key
      holdings: Record<string, number> /* counters, by install key */ }
  | { t: 'revoked'; text: string; kid: string; sig: string } // the Worker's list, sent only when the other's seq is lower
  | { t: 'holdings'; key: string; counter: number; files: string[]; more: boolean; hold?: boolean; sig?: string; chain?: ChainLink[] } // at most 8,000 hashes a message; hold, sig and chain on the last part
  | { t: 'holdings-end' }
  | { t: 'batch'; manifest: string; sig: string; chain: ChainLink[]; events: AnyEvent[] }
  | { t: 'claims'; text: string; kid: string; sig: string; events: AnyEvent[] } // the Worker's attestation; events may be a subset of its rows
  | { t: 'events-done'; older: boolean }
  | { t: 'lib-held'; files: string[]; more: boolean; refused?: [key: string, at: number][]; sizes?: number[] } // step 7's start, only when both say library-files; at most 8,000 a message; `refused` with links-refused, `sizes` with lib-held-sizes
  | { t: 'lib-print'; mine: string; yours: string } // after the events and before wants, on any link, only when both say lib-list (2026-12-29): the first 16 hex of a fingerprint of the sender's list, '' for one too long to say, and of the list it keeps of the other's, '' for none
  | { t: 'lib-list'; files: string[]; sizes: number[]; more: boolean } // only where the other's `yours` is not this phone's `mine`; the start of each key, at most 2,000 a message
  | { t: 'units-held'; units: string[]; more: boolean } // after done and before final, only when both say units-held; the passages held whole, at most 2,000 a message (2026-11-30)
  | { t: 'file-ask'; transferId: string; hash: string; format: string }
  | { t: 'file-no'; transferId: string; reason: 'not-here' | 'not-referenced' | 'redacted' }
  | { t: 'files-done' }
  | { t: 'done' }
  | { t: 'final'; summary: string }
  | { t: 'bye'; reason: 'done' | 'nothing' | 'busy' | 'protocol' | 'identity' | 'not-member' | 'stopped' }
  // Phase 6, with the abilities let-in and starting-copy (section 14.1):
  | { t: 'join-ask'; installKey: string; idSalt: string; profileId: string; deviceId: string; name: string; proof: string } // the newcomer, first
  | { t: 'join-grant'; chain: ChainLink[]; proof: string; discoveryKey: string; gen: number; floor: number; features?: string[]; revoked?: { text: string; kid: string; sig: string }; kept?: string[] } // the inviter, after one tap; the pass is inside the chain; `revoked` as a `revoked` message carries it (2026-11-24); `kept`, the passages the newcomer will work on (2026-11-25)
  | { t: 'copy-ask'; part: 'state' | 'rows' | 'names' | 'doc' | 'held' | 'labels' | 'shared' | 'sizes'; stream?: string; after?: string; hash?: string; lang?: string } // 'held' only to a phone that says copy-library; 'labels', with `lang`, only to one that says copy-labels; 'shared' only to one that says copy-shared (2026-11-24); 'sizes', with `hash` (an item's head), only to one that says doc-sizes (2026-12-11)
  | { t: 'copy-part'; part: string; stream?: string; next: string | null; body: string; seq?: number } // body at most 900 KiB; `seq` on a `rows` part, the sender's checkpoint (2026-11-24)
  | { t: 'copy-no'; reason: 'versions' | 'not-filled' | 'not-allowed' | 'not-here' };
```

`hello` never loses a field, because it is how two versions learn to talk. `can` holds
ability names, and one a phone does not know is ignored. The first release says `files`,
`let-in` and `starting-copy`. `copy-library` (2026-11-24) says a phone answers `copy-ask`
`held` and serves the library documents its language uses of every format: with
`starting-copy` on the same versions, and as any member on any versions (Documents a language
uses, below). An older phone ends the session on a `copy-ask` part it does not know, so `held`
goes only to a phone that says `copy-library`; `NEARBY_PROTOCOL` does not change, since abilities
grow without a new version. `copy-labels` (2026-11-24, review item 13) says a phone answers
`copy-ask` `labels` with `lang`: the names its language's library items go by in that
language, from what it keeps (`library-labels:<lang>`), only for the followed items its list
uses (`labelKeysOf`), as `[key, { name, description? }]`, at most 5,000 and 2 MB. `lang` is a
language code and nothing else, since it names a saved key. `copy-shared` (2026-11-24, review
item 9) says a phone answers `copy-ask` `shared`: the rows of the Bibles other organizations
share that its team reads (Documents a language uses, below). `docs-after-events` (2026-11-24,
review P4) says a phone takes documents after the events on a link that moves no files, and
serves the other's asks until its `done`; when both say it on the Bluetooth pipe, both do, else
documents come before Have. `docs-after-files` (2026-12-07, LAN-388) says a phone asks, where
`docs-after-events` puts the documents, only for the few its language is set up with
(`docsThisLanguageSetsUp`), and for the rest of its list after the files, on any link; then each
says `done` once it has asked all it will, answers asks until the other's, and only after both
says its holding, ended by `holdings-end`. Both must say it (Documents a language uses, In the
order of what matters, below). `files-after-docs` (2026-12-23) says a phone says `wants` a second
time once it has asked for the rest of the documents, and moves the files they name before `done`
(In the order of what matters, below); both must say it, and a join never does. `one-ask`
(2026-12-23) says a phone works out one Wi-Fi Direct attempt where an iPhone joins an Android, and
gives each network the iPhone joins a minute (`askMs`), for the question iOS asks its person
(15.31); both must say it. A phone whose side of an attempt is over with no link says `no-link` with
the attempt's number (2026-12-23, 15.32), which needs no ability: a phone from before ignores a message it
does not know. `files-when-wanted` (2026-11-24, review P3) says a phone over the
Bluetooth pipe arranges the link that moves files before the events but brings it up only after
them, if either phone's `wants` says files should move (it lacks a recording it needs or
reviews, a backup the other holds, a library file its kept passages need or text the other can
bring (`NearbyLibrary.wantsText`, 2026-12-22), or holds a file the server lacks that the other is
not known to hold), or at once if either's `arrange` says `soon`
(a starting copy is coming); holdings then go over that link. Both must say it. `library-files` (2026-11-24) says a phone sends `lib-held` and serves
and takes library files in step 7 (Library files, below); both must say it. `join-exchange`
(2026-11-24) says a phone on a QR link runs steps 4 to 8 after a whole starting copy; both
must say it, since an older inviter waits for `bye` after the copy and an older newcomer sends
it. `units-held` (2026-11-30) says a phone sends, after `done` and before `final`, the passages
whose own recordings it holds whole, and keeps the other's list for the Map (15.16); both must say
it, and a phone that says it keeps an empty list for one that does not. `doc-sizes` (2026-12-11,
`docs/offline-content-plan.md` section 6) says a phone answers `copy-ask` `sizes` (What a person
left out, below); both must say it, a join never does, and it is asked only over a link that moves
files, never the Bluetooth pipe. `lib-held-sizes` (2026-12-16) says a phone's `lib-held` carries
beside each file its size on that phone, and that it keeps the other's with its list (Sizes passed
on, below); both must say it. `lib-list` (2026-12-29) says a phone says which library files it holds on
any link, before `wants` (15.35); both must say it, and a join never does. `packed` (2026-12-11) says
a phone reads a message packed for the Bluetooth pipe (`nearbyPack.ts`): a byte of 1, the message's
size as `u32be`, then its JSON as raw DEFLATE, which comes to half or less. Both must say it; over
the pipe alone, and only `have`, `batch`, `claims`, `holdings`, `lib-held`, `lib-list`, `units-held` and
`copy-part` of 1 KB or more, none of which carries a key, because how small a sealed message packs
says a little about what is in it. A packed message is at most 1 MiB unpacked, as any message is,
and one that does not come out at the size it says is malformed. `wallMs` lets each side warn about a clock over 5 minutes
off and refuse to let someone in (section 14.1). `short-files` (2026-12-29) says a phone moves a few
short recordings over the Bluetooth pipe (`short-ask`, `short-held`; 15.34); both must say it. A link
that cannot move files leaves out steps 5 and 7 and the `holdings` of step 8, so but for those
recordings it costs only events. Parse `vector`,
`holdings` and every other map into a `Map`, using `objectMemberNameIn`, because assigning
a `__proto__` key on a plain object sets its prototype. Cap every list by size. A QR link has
no step 3. `join-ask`, `join-grant` and the copy come between steps 2 and 4, and so does a
copy asked of a teammate after an ordinary Hello, and the documents any member lacks. On a QR
link where both Hellos say `join-exchange` (2026-11-24), a whole copy is followed on the same
link by steps 4 to 8: the newcomer sends `have`, and each side says `files` and `library-files`
in its Hello for those steps, the newcomer before the grant by what it will bring (section 14.1,
4, The newest work).

**The batch counter.** `n` is a safe integer from 1, per install key and stream, kept in its
own row, `nearbyCount:<org>/<stream>:<key>`, so a new key after a revocation counts from 1.
A number a teammate states never moves it; only a verified manifest this key signed does.
`vector` is
`nearbyVector:<org>/<stream>` in `meta`, one JSON row `{ "<public key>": { "mark": n,
"ahead": [[from, to], ...] } }`, because `meta` has no prefix scan. `parseVector` requires a
32-byte base64url key and ranges that are sorted, disjoint, safe and capped (32 as a
starting guess, an argument). Past the cap a phone keeps verified rows but records no number
that neither fills nor extends a range, so a hostile sender can fragment the list but cannot
force a gap closed, and under-recording costs only a re-send. The vector survives pruning,
`dropStaleCheckpoint` and `resolvePendingRedaction`, since what those drop is confirmed.

`signUnsigned` runs before every summary goes out, under `exclusive`, one batch at a time.
It walks this device's `pending` rows with no `via`, in clock order, and groups them by
author. It leaves out anyone on this phone with no certificate for this organization, any
row whose id or entity id is not bound to its author, and `v1.Redacted` and
`v1.ExternalValueSet`. Those rows stay as they are, and the first two kinds are counted for
the screen. It closes a batch at 200 events or 512 KiB of event text, so a page always fits
in a message. `n` is the counter plus 1, refused if that is not a safe integer. `floor` is
worked out at the end of a sync: one below this key's lowest `nearby_batches` row that still
has a row `pending` or `nearby` here, or the counter if none does. When it has moved, the next
signing makes a batch even with no events. One commit writes the rows with `via`, the
`nearby_batches` row, the counter and `n` in this key's own vector entry. Without that entry
a phone's summary could never equal a teammate's who holds all its work, and "Up to date"
would never come. A restamp writes its rows with no `via`, which is all it takes to re-sign
them in a later batch.

Sending a batch reads the row and `getMany` of its ids, then keeps those `batchRowsToSend`
allows: `pending` or `nearby`, `via.batch` equal to `n` and `via.key` the signer, not
redacted, not `v1.Redacted` and not `v1.ExternalValueSet`, each stripped by `nearbyCopy`. It
sends the manifest even with no events, so its floor travels, and a phone already holding
every id can count it. A confirmed row goes by claim instead.

Receiving a `batch` runs in this order. A failure in 1 to 3 drops the page, and its number
stays open.

1. Parse the manifest. `orgId` and `streamId` are the session's, `n` and `floor` are safe
   integers, there are at most 200 entries and no id twice. A number this phone has already
   counted is ignored. A signer over budget is dropped here, before any signature work
   (section 5.4).
2. `checkChain(chain, { now: null, ... })`. The holder's `installKey`, `deviceId` and
   `profileId` equal the manifest's `key`, `deviceId` and `actorId`.
3. Verify `sig` with the holder's `installKey`, outside `exclusive`.
4. For each event: its id is in the manifest, `eventDigest` matches, its `actorId` and
   `deviceId` equal the manifest's, and if the revocation list names this key and person, its
   `hlc` wall is before `revokedAtMs`. A mismatch or a later date is refused for good, and
   holds nothing.
5. Pre-read `getMany` of every id in the manifest and the door's facts, and leave out ids
   already here. Run the door.
6. In `exclusive`: bounded clock, apply, `lines.touched` and `refresh`, `revision += 1`,
   then one commit: `receive` (status `nearby`, `via: { batch: n, key }`), `batches` if any
   row was kept or this is the signer's newest manifest here, clock and vector meta. A row
   the door refused, for good or with `retry: true`, is not written, so a flood of refused
   rows takes no disk.
7. Count `n` if the batch is whole (section 5.3) and the door said no `retry: true`. Otherwise
   it stays open, and the next session sends it again. Either way, `mark = max(mark, floor)`.
   A refusal for good counts as here, unless it was a digest mismatch. If `key` is this
   phone's own, its counter becomes `max(counter, n)`.

`older` in `events-done` is true when this sender's log starts above the other's `max(cursor,
claimedSeq)`, so it could not send all it knows of, and the screen says so.

When a phone takes a newer revocation list, it goes over `nearby_batches` by their stored
chains, marks later-dated rows `rejected` with a reason, calls `lines.touched` and refolds.
Try again does not bring those back.

**Claims.** After each pull, a phone holding a certificate for this organization asks `POST
/api/nearby/attest` to vouch for what it pulled, so `syncNow` becomes push, deliver, pull,
attest, sweep. It checks each answer against its own rows as it arrives, so a mismatch shows
in diagnostics while it is still online, and keeps answers in `nearby_attests`, dropped as
`prune` passes them, or with a checkpoint of its own once the side table lets all their rows
go (section 5.3). It asks from the oldest row it still holds, the side table's included, so
rows a checkpoint moved there are vouched for at the next syncs. It attests in `serverSeq` order and claims only up to the contiguous
attested seq, so a failed page cannot push `claimedSeq` past rows the receiver never got. It
sends only attested rows, and Ready to carry counts the rest.

Claims have their own mark. `nearbyClaimed:<org>/<stream>` is the highest `serverSeq` this
phone has been sent by claim, and Have carries it as `claimedSeq`. `shouldClaim` is true
for a `confirmed` row with `serverSeq` above `max(them.cursor, them.claimedSeq)`, attested
here, not server-only unless it is team work (section 5.1), not `v1.Redacted`, not `v1.ExternalValueSet`, not of an organization
type, not redacted. Claims go in `serverSeq` order, 200 to a page or 512 KiB. Receiving a
`claims` page verifies `sig` against `rootKeys[kid]`, checks that `orgId` and `streamId` are
the session's, and that each event's digest and `serverSeq` are in the attestation's rows. A
claim with no valid attestation is refused. It runs the door with `claim: true`, which is
steps 1 to 8 and 12, with step 6 letting through a server-written row that is team work,
skipping 9 to 11 because the server already held the event, which also
means a reviewer added after the village went offline is not refused. It commits with `via: { claim: { key, seq } }`, `key`
being Hello's, and the new mark. A row already here is left as it is, whichever way it came,
because any difference is a pre-restamp clock and the pull's comparison settles it. If every
row of a batch was already here by claim, no manifest is kept unless it is that signer's
newest, which is safe because the server has all of it. A receiver stores no attestation in
this release, so a claim is first-hand only.
Passing one on later is an ability in Hello.

**Manifests and canonical bytes.** `packages/core/src/nearbySigning.ts`. Every text is
built on `canonicalJson` (`packages/core/src/libraryDocs.ts`), with a prefix per purpose
so that a signature made for one cannot be replayed for another. The bytes are always
`utf8Encode(prefix + text)`. Signatures are plain Ed25519 over those bytes. `sha256` and
`verify` are passed in, and either may answer with a promise (`Sha256` and `Verify`, under
Chains), so `eventDigest`, `newcomerProfileId` and whatever else takes one are async. On a
phone `sha256` is `@noble/hashes`, which is
synchronous and already a dependency of `apps/mobile`, and on the Worker it is
`crypto.subtle`, which is not.

| Purpose | Prefix | Text | Who |
| --- | --- | --- | --- |
| Event digest | `lq-nearby-event-v1\n` | `canonicalJson({ id, type, orgId, streamId, actorId, deviceId, hlc, parentEventId, payload })`. No `serverSeq`. An absent parent canonicalizes as absent. | Hashed, not signed |
| Batch | `lq-nearby-batch-v1\n` | The `manifest` string below | The author's install key |
| Attestation | `lq-nearby-attest-v1\n` | The `text` string: `canonicalJson({ v: 1, kid, orgId, streamId, rows: [[id, digest, serverSeq], ...] })`, at most 200 rows, with no expiry. A golden vector holds the Worker's digest equal to a pulled row's, including an absent parent. | The Worker, over rows it read itself |
| Revocation list | `lq-nearby-revoked-v1\n` | The `text` string: `canonicalJson({ v: 1, kid, orgId, seq, keys: [[publicKey, profileId, revokedAtMs], ...] })` | The Worker |
| Holdings entry | `lq-nearby-holdings-v2\n` | `canonicalJson({ v: 2, orgId, streamId, key, counter, filesHash, hold })`, `hold` true when the owner's "Hold teammates' recordings" row is on, `filesHash` being the lowercase hex SHA-256 of `utf8Encode(canonicalJson(files))`, files sorted, which the receiver works out itself | The owner's install key |
| Newcomer's id | `lq-nearby-newcomer-v1\n` | The 32 decoded key bytes, then the 16 `idSalt` bytes (section 5.12, Chains) | Hashed, not signed |
| Session proof | `lq-nearby-proof-v1\n` | `<i or r>\n<hex of th>` | The sender's install key |
| Chain link | `lq-nearby-link-v1\n` | `canonicalJson({ kind, kid, body, prev })`, `prev` being the link before's `sig`, or `''`. An `invite@1` link has no `kid`, which canonicalizes as absent; its body's `madeAt`, when there is one, is signed with the rest, and a body with none signs as before. | The Worker, or the key the link before names |
| Join pass | `lq-nearby-pass-v1\n` | `canonicalJson({ kind, kid, body })` | The Worker |
| Pass id | `lq-nearby-passid-v1\n` | `canonicalJson({ orgId, languageId, inviter, inviterKey, window })`, of which `passId` is the first 16 bytes of the SHA-256, in lowercase hex (The server's names, below) | Hashed, not signed |
| Certificate request | `lq-nearby-certreq-v1\n` | `canonicalJson({ profileId, deviceId, publicKey })`. No time, since field clocks are wrong and this is useless without that person's token. | The install key |
| First contact | `lq-nearby-join-v1\n` | `canonicalJson({ profileId, deviceId, publicKey, requestId })` | The newcomer's key |
| Summary | `lq-nearby-summary-v1\n` | `summaryText`, below | Hashed, not signed |

```ts
interface BatchManifest {
  v: 1;
  orgId: string;
  streamId: string;
  key: string; // the signer's install key; the vector and n are per this
  deviceId: string; // a label for the clock check, which proves nothing
  actorId: string; // one author to a batch, because a certificate names one person
  n: number;
  floor: number; // none of this key's batches at or below this has a row still pending or nearby on its phone
  events: [id: string, digest: string][]; // in clock order, at most 200
}
```

The `manifest` on the wire and in the store is the string `canonicalJson(manifest)`,
exactly as signed, so nobody has to reproduce it. Golden vectors in
`packages/core/test/nearbySigning.test.ts` fix each text, and the Worker's test reads the
same ones.

**The store.** A manifest cannot live on a row: it holds up to 200 ids and digests.

```sql
-- SqliteStore.open; MemoryStore mirrors it. No index on events: it would run over everyone's log.
alter table events add column via text; -- guarded by the pragma read already there
create table if not exists nearby_batches (
  org_id text not null,
  stream_id text not null,
  signer_key text not null,
  n integer not null,
  device_id text not null,
  actor_id text not null,
  first_hlc text,           -- its oldest event's clock, for delivery's order; null with no events
  manifest text not null,   -- the canonical text as signed
  sig text not null,
  chain text not null,      -- the signer's chain at signing, JSON
  primary key (org_id, stream_id, signer_key, n)
);
create table if not exists nearby_attests (
  org_id text not null,
  stream_id text not null,
  last_seq integer not null,
  text text not null,       -- the canonical text as signed
  kid text not null,
  sig text not null,
  primary key (org_id, stream_id, last_seq)
);
```

```ts
// packages/sync/src/types.ts
export type NearbyVia = { batch: number; key: string } | { claim: { key: string; seq: number } };
export interface LocalEvent { event: AnyEvent; status: LocalEventStatus; rejectReason?: string; via?: NearbyVia }
export interface NearbyBatchRow {
  orgId: string; streamId: string; key: string; n: number; deviceId: string; actorId: string;
  firstHlc: string | null; manifest: string; sig: string; chain: string;
}
export interface NearbyAttestRow { orgId: string; streamId: string; lastSeq: number; text: string; kid: string; sig: string }
// WriteBatch gains, inside the same transaction:
receive?: LocalEvent[];                                                 // insert only: on conflict do nothing
dropNearby?: { orgId: string; streamId: string; ids: string[] };        // deletes only where status = 'nearby'
batches?: NearbyBatchRow[];                                             // insert only: the first signature for a number stays
dropBatches?: { orgId: string; streamId: string; keys: { key: string; n: number }[] };
attests?: NearbyAttestRow[];                                            // insert only
dropAttests?: { orgId: string; streamId: string; upToSeq: number };
// EventStore gains, all required, so a store missing one cannot silently break a trap:
unconfirmedCount(orgId, streamId): Promise<number>;                     // pending + nearby: the two checkpoint gates
nearbyCount(orgId, streamId): Promise<number>;
nearbyPage(orgId, streamId, afterId, limit): Promise<LocalEvent[]>;     // by id: for the sweep
getMany(ids): Promise<LocalEvent[]>;                                    // ids as one JSON array with json_each, in slices
unsignedPage(orgId, streamId, afterHlc, limit): Promise<LocalEvent[]>;  // pending with no via
confirmedAfter(orgId, streamId, afterSeq, limit): Promise<LocalEvent[]>; // by server_seq: for claims
batchKeys(orgId, streamId): Promise<{ key: string; n: number; actorId: string; firstHlc: string | null }[]>;
batchesAfter(orgId, streamId, key, afterN, limit): Promise<NearbyBatchRow[]>;
attestedUpTo(orgId, streamId): Promise<NearbyAttestRow[]>;
clearMeta(prefix): Promise<void>;                                       // for nearbyPeers at sign-out, and must not block it
// Transport gains, all optional, each in the three lists by hand (above):
knownEvents?(orgId, streamId, ids): Promise<{ id: string; serverSeq: number; hlc: string; actorId: string }[] | null>; // null: the database is behind
attest?(orgId, streamId, afterSeq): Promise<{ text: string; kid: string; sig: string } | null>;                        // null: off, or not yet
relay?(orgId, streamId, batches: RelayBatch[]): Promise<{ key: string; n: number; refused?: string; verdicts?: AppendResult[] }[] | null>; // null: not yet; LQ001 throws ClientTooOldError
export interface RelayBatch { manifest: string; sig: string; chain: ChainLink[]; events: AnyEvent[] }
```

`SupabaseTransport` has `knownEvents`. It knows no Worker address, so
`apps/mobile/src/server/sync.ts` adds `attest` and `relay` from `src/server/nearby.ts`.

The upsert in `putOn` writes `via = excluded.via`, so confirming a row, restamping it or a
push refusing its author's own row clears `via`. That last is what lets `requeue`, which
leaves out rows with a `via`, still take an author's refused row, which then signs again in
a later batch. A batch goes when nothing is left for it to speak for: at the end of a sync
on a phone holding any `nearby_batches` row, each batch's ids are read with `getMany`, and
one with no row that is `pending`, `nearby` or `rejected` with that `via` goes
through `dropBatches`, because Try again can return a refused row to `nearby`. Each signer's
newest manifest stays, so its floor travels on, at the cost of one manifest and chain per
signer. A manifest's chain is at most 2 to 3 KB by estimate, and each page carries it in full,
for simplicity. The contract tests run on both stores, and include the same id on another
stream.

Other meta rows, one row each and written at the moments given, never per file:
`nearbyHoldings:<org>/<stream>:<key>`, holding the entry with its `sig` and `chain`, and
`nearbyHoldingsIndex:<org>/<stream>`, at the end of step 5 and at step 8;
`nearbyPeers:<org>/<stream>`, at step 8, an ordered list of `{ tag, gen, mine, theirs }`, most
recent last, with no time, device or person; `nearbyToday`, one phone-wide `{ day, tags }`
for "today", dropped when the day changes, and both dropped when this phone takes a new
generation; `nearbyHold`, one phone-wide true or false, written only when someone presses the
row (section 5.6); `nearbyNames:<org>`, install key to `profileId`,
filled from every checked chain, which does not by itself say a meeting took place;
`nearbyRevoked:<org>`, the newest list; `nearbyMet:<org>`, on a phone that may share while
LangQuest is open (15.8), each teammate's install key, `profileId` and the day this phone last met
them on Share nearby, none older than the quiet mode's window; `nearbyRestamped:<org>/<stream>`, by a restamp;
`nearbyChain:<profileId>`, a map of organization id to that organization's chain, replaced
whole when a certificate answer arrives, never merged, so a turned-off organization's goes,
except that an organization whose new chain this build cannot check (the Worker's key rotated
past it) keeps the chain it held, and its discovery keys, while that chain still checks;
in phase 6, `nearbyPasses:<profileId>`, that person's join passes, replaced whole the same
way, and `startingCopy:<org>/<stream>`; from 2026-11-24, `nearbyLetIn:<org>/<language>`, the
ids of the people this phone let in under each of its last 8 passes (14.1, 3, Uses), gone at
any sign-out like `nearbyPeers`; from 2026-11-30, `nearbyLast:<org>/<language>`, each teammate's
`profileId` with when the last session with them finished and when a later try did not, none older
than 14 days (15.20).

The install key is in `secureStorage`, and so is `nearbyFindKeys:<profileId>`, the discovery
keys of whoever is signed in, one entry per language (Generations, below). At sign-out they
are sealed with that person's session, in the
same place (`server/lock.ts`), and they come back at sign-in. Everything above is plain
SQLite, and `nearbyPeers`, `nearbyToday`, the vector and chains
say who is on the team, so they are not secrets but not harmless either, because a taken
phone gives them up. So no meeting time is kept, but two: `nearbyMet`, only the day, at most 14
days old, only where the quiet mode may run, and gone at any sign-out and the moment a cover is on
(15.8, decision 230 as amended); and `nearbyLast`, when the last session with each teammate
finished and a later try did not, at most 14 days old, with the same limits (15.20). `nearbyPeers` and `nearbyToday` are cleared
at the end of any completed sync, unless the room is running, and at any sign-out. All that
costs is partner order and perhaps one extra session. Android's backup rules leave the
database out today (`configureAndroidBackup`), and a test holds that, so a later rules change
cannot reopen it.

**Chains.** `packages/core/src/nearbyChain.ts`.

```ts
type Verify = (publicKey: string, message: Uint8Array, signature: string) => boolean | Promise<boolean>;
type Sha256 = (bytes: Uint8Array) => Uint8Array | Promise<Uint8Array>;

interface ChainOrg {
  orgId: string;
  orgSeq: number; // the newest seq of this organization's _org stream at signing
  scopes: { level: 'org' | 'language'; languageId?: string; privileges: Privilege[] }[];
}
interface WorkerLink {
  kind: 'worker@1'; kid: string;
  body: { installKey: string; profileId: string; deviceId: string; expiresAt: number; org: ChainOrg }; // one organization to a link
  sig: string;
}
interface JoinPass {
  kind: 'pass@1'; kid: string;
  body: { passId: string; orgId: string; languageId: string; inviter: string; inviterKey: string;
          roles: { roleId: string; privileges: Privilege[] }[]; maxUses: number; expiresAt: number };
  sig: string;
}
interface InviteLink { // issued from phase 6; checked from phase 2
  kind: 'invite@1';
  body: { pass: JoinPass; installKey: string; idSalt: string; profileId: string; deviceId: string; name: string;
          roleId: string; privileges: Privilege[];
          madeAt?: number }; // ms, the inviter's Hello clock at the tap; from 2026-11-24, absent before
  sig: string; // by the installKey the link before names
}
type ChainLink = WorkerLink | InviteLink;

function checkChain(chain: readonly unknown[], opts: {
  rootKeys: ReadonlyMap<string, string>; // kid to public key
  orgId: string;
  languageId?: string;
  now: number | null; // null skips every expiry
  verify: Verify;
  sha256: Sha256;
  revoked?: RevocationList; // given at Hello and for a copy; not for a batch, which applies its date rule per event
  maxLinks?: number; // 2
}): Promise<{ ok: true; holder: { installKey: string; profileId: string; deviceId: string; name?: string };
              org: ChainOrg; links: number; inviter?: string; roleId?: string } | { ok: false; reason: string }>;
```

`checkChain` is a loop. It refuses a kind it does not know before any verify, and more
links than `maxLinks`. For a two-link chain, `holder` is the newcomer, and `org` is built
from the invite link's privileges at language scope, with the first link's `orgSeq`.

- **The first link** must be `worker@1`, verified against `rootKeys[kid]`. An unknown
  `kid` is refused. `body.org` must be one object naming `orgId`. Its `deviceId` must be a
  UUID, as the Worker also requires, once `diag.installs` confirms no live phone holds
  anything else.
- **A later link** must be `invite@1`, verified against the `installKey` of the link
  before. Its pass is verified against `rootKeys`, and its `orgId` and `languageId` must
  match. Its `inviterKey` and `inviter` equal the link before's `installKey` and
  `profileId`. Its chosen `roleId` is in `pass.roles` with the same privileges, none of
  them in core's `MANAGE_PRIVILEGES`. The link before holds `invite_members` and every one
  of those privileges in that language. That is `mayGrantRole`'s rule on signed
  privileges, so it works with a stale fold. Uses are counted by the server at first
  contact, and by the inviter's phone, the pass's only user, before each grant (14.1, 1,
  2026-11-24): a teammate cannot count them, and keeps at most `maxUses` newcomers' keys
  under one pass.
- **A newcomer's id follows from their key.** A newcomer who chose their own `profileId`
  could name an admin, or an imported v2 person who has not signed in yet, and the inviter's
  tap shows only a typed name. So an `invite@1` link's `profileId` must equal
  `newcomerProfileId(installKey, idSalt)`: the first 16 bytes of the SHA-256 of the
  newcomer's-id text, with UUID version 4 and variant bits set, in lower case. `checkChain`
  recomputes it, by exact string, and refuses a non-canonical base64url key, a salt that is
  not 16 bytes, and a link whose `installKey` equals the link before's. Aiming at a chosen
  id then needs about 2^122 work, on phones and at the server alike, against existing
  accounts, imported people, v2 people not yet imported and other newcomers. The salt means
  a second person on one install gets a new id rather than the first person's account. It
  applies only to `invite@1`, so a `worker@1` link and a key replaced after revocation are
  unaffected. `deviceId` is not derived, since it proves nothing and comes from
  `ensureDeviceId`.
- **The revocation list.** With `revoked` given, a chain with a listed `(installKey,
  profileId)` pair in any link is refused. Pairs, not bare keys, so another person on a
  shared phone is not refused because of one person's lost phone (section 6). The list's
  highest `seq` wins, and an entry drops a year after `revokedAtMs`, when Hello's expiry
  covers it.
- **Expiry.** With `now` a number, the `worker@1` link must not be past `expiresAt`. Hello
  passes `max(wall, last hlc)`. Nothing has a not-before. Every batch's chain and the relay
  pass `now: null`: batches are carried for months, and for the relay the `install_keys` row
  is the truth. A newcomer's life is counted from their link, not from the pass's window
  (Carl, 2026-11-24, decision 240 as amended): every pass expires at its 90-day window's
  end, the same date for every pass, so a newcomer let in the day before was refused by
  every teammate the day after. The inviter's phone signs `madeAt`, its Hello clock at the
  tap, into the link, and a link with `madeAt` must not have been made past the pass's
  `expiresAt`, whatever `now` is (so `now: null` refuses it too), and with `now` a number,
  `now` must be within `NEARBY_NEWCOMER_MS` (90 days) of `madeAt`. Every newcomer gets the
  same 90 days, and an inviter whose clock runs ahead can give at most 90 days past the
  pass's expiry. `madeAt` is optional rather than a new link kind, because a phone on an
  older build reads the signed body whole and still accepts the newcomer, until the pass
  expires, where it would refuse a kind it does not know; a link with none, from an older
  inviter, is held to the pass's `expiresAt`, as before. The server applies the same rule at
  first contact (`pass_refusal(pass, role, madeAt)`, section 14.1). A refusal is `pass
  expired` either way, which field diagnostics record as `pass-expired` (section 15.8).
- **Which door answer it gives.** `peopleWithChains(org, verdicts, orgSeqHere, revoked)` wraps
  a `NearbyPeople` and takes the `OrgState`, because it must tell no entry from a removed
  one. `orgSeqHere` is `max(store.cursor, the organization checkpoint's serverSeq)` on every
  phone, since `OrgState` holds no seq. `adoptStartingCopy` keeps the sender's `serverSeq` in
  that checkpoint with the cursor still at 0, so a starting copy's fold beats a year-old
  certificate. Then:
  - A one-link chain answers only when `org.orgSeq` is above `orgSeqHere`.
  - A two-link chain answers only while `org.members` has no entry at all for that person,
    so a removed entry refuses and a live one answers from the fold, which keeps an admin's
    raised role working (Carl's answer 8).
  - When `orgSeqHere` is at or above the chain's `orgSeq`, a two-link chain also needs
    `mayGrantRole(org, inviter, roleId, { level: 'language', languageId })` and an inviter
    key not on the list. That is core's twin of `_invite_still_granted`, so it covers a
    removed inviter, lost Invite, lost privileges and a retired role, and refuses only people
    the server would refuse too. It then answers with the signed privileges the role still
    holds in the fold. Below that sequence the signed link decides, so a team that has not
    synced carries on.

  A refusal is the door's `retry: true` and Hello's `bye` `not-member`, so nothing is
  dropped. Only people the fold can speak for are covered: uses and an organization turned
  off stay with the server. That is the one extension the door needs for phase 6.

`rootKeys` comes from `EXPO_PUBLIC_NEARBY_CERT_KEYS` on a phone and `NEARBY_CERT_KEYS` on
the Worker, both `kid:base64url,...`, and a test holds them equal. `EXPO_PUBLIC_*` is
inlined at bundle time, and a phone trusts only what is bundled in it, so rotation
overlaps, and a retired `kid` stays listed. The private key is `NEARBY_SIGNING_KEY`, one
compact JWK with its `kid`, a secret of its own and not derived from the service key,
since rotating that would strand offline phones.

**The server's names.** All in migrations later than `20261106120000`, with new functions
revoked from every role that should not call them, because functions default open.

- `org_features(org_id, feature check (feature in ('nearby', 'nearby_join')), granted_at,
  granted_by, revoked_at, revoked_by)`, primary key `(org_id, feature)`, copying
  `org_importers`, with `org_feature_grant`, `org_feature_revoke` and `org_feature_list`
  for staff.
- `install_keys(public_key, profile_id references auth.users on delete cascade,
  install_id, created_at, last_certified_at, first_session_at, revoked_at, revoked_by,
  after_revoked_events int not null default 0, after_revoked_bytes bigint not null default 0,
  after_revoked_events_limit int not null default 50000,
  after_revoked_bytes_limit bigint not null default 104857600, after_revoked_raised_by text)`,
  primary key `(public_key, profile_id)`, because one key can serve several people on a
  shared phone. `install_id` is the `deviceId`, a label with no uniqueness: a first-come rule
  would let a member take an id before its owner certifies, and would refuse a phone whose
  key was lost. The last five are section 6's cap. The service role only.
- `install_key_limit_raise(p_key, p_profile, p_events, p_bytes, p_by)`, for staff, the service
  role only. It sets one row's two limits to the greater of what they are and what it is given,
  so it never lowers one, and keeps `p_by` in `after_revoked_raised_by`.
- `install_key_revocations(org_id, seq, public_key, profile_id references auth.users on
  delete cascade, revoked_at)`, the service role only, written in `revoke_install_keys`'
  transaction (section 6), one row per organization of that person, with `seq` per
  organization. It is its own table, because a list derived from current memberships would
  shrink when someone is removed.
- `language_discovery_chains(org_id, language_id, top int not null, seed bytea not null)`,
  primary key `(org_id, language_id)`, and `language_discovery_keys(org_id, language_id,
  generation int, key bytea not null, org_seq bigint not null, created_at timestamptz not null
  default now())`, primary key `(org_id, language_id, generation)`, both the service role only.
  `org_seq` is the `_org` stream's newest seq when the row was made. `_discovery_generation(p_org,
  p_language)` makes the chain and a generation when they are due (Generations, below).
- `nearby_certificate_facts(p_profile, p_install, p_key, p_languages)`, the service role
  only. It reads for a revoked row first, and sets `first_session_at = coalesce(
  first_session_at, now())` on all of that person's rows, before any feature check, because
  a bearer token is a session. It then finds organizations with `nearby` on where the person
  has a live membership, and upserts the `install_keys` row only if there is one, so open
  sign-up cannot add rows. A row it inserts starts with `first_session_at` set. It allows a
  small number of new keys per person in a rolling window (5 in 24 hours as a starting
  guess); refreshing a known key never counts, and nothing is evicted, so a reinstall cannot
  strand anyone and a stolen token cannot push out the real phone's key. It answers, per
  organization, the `_org` stream's newest seq, resolved privileges per scope, the newest
  generation and its `floor` for each language the phone named and the person may read, after
  `_discovery_generation`, and the revocation list. From phase 6, roles for passes too, for
  anyone holding Invite there, looked-after or not (Carl's answer 18, and decision 67), with no
  check of `is_managed_account`.
- **A pass's id and expiry,** worked out by the Worker when it signs a pass (Carl's answer 17),
  on its own clock, with nothing stored:

  ```
  window    = floor(nowMs / 7776000000)                      // 90 days in milliseconds
  passId    = the Pass id text above, with that window
  expiresAt = (window + 1) * 7776000000
  ```

  So every certificate answer in a window gives the same id for the same organization,
  language, inviter and key, and the daily refresh makes no new uses. A new key after a
  revocation gets a new id, and so does a new window. A golden vector holds the id.
- `known_events(p_org, p_stream, p_ids) returns table(id, server_seq, hlc, actor_id)`: raises
  42501 unless `can_read_stream` for the caller, and 22023 above 500 ids, and filters by
  organization and stream so no other stream's id leaks. On `PGRST202`,
  `SupabaseTransport.knownEvents` answers null.
- `get_user_state` gains `orgFeatures`, `{ "<orgId>": ["nearby", "nearby_join"] }`, for
  the caller's organizations, and `nearbyRevokedSeq`, `{ "<orgId>": seq }`, so a phone behind
  it asks at once instead of waiting a day.
- `POST /api/nearby/certificate`, with a bearer token and `{ publicKey, deviceId, languages,
  proof }`, answers `{ chains: [{ orgId, chain }], discoveryKeys: [{ orgId, languageId, gen,
  floor, key }], passes, revocations: [{ orgId, text, kid, sig }] }`. With no organization on, every
  list is empty, and the phone drops what it holds. With a revoked key it answers `{ revoked:
  true }`: the phone drops every certificate naming the old key and makes a new one. A
  signed-out person's rows there stay unsigned and are counted for the screen until they next
  sign in, and their earlier signed batches still travel. It answers 503 with no
  `NEARBY_SIGNING_KEY` or on `PGRST202`, and 429 past the limits, when the phone keeps what it
  holds and tries again at its next check. The route goes through `profileOf` and asks
  `session_is_live` uncached, because decision 118's 30-second cache would let a phone whose
  sessions were just ended make a new key, and has a per-minute limiter keyed by profile id,
  a binding of its own.
- `POST /api/nearby/attest`, with a bearer token and `{ orgId, streamId, afterSeq }`. There
  are no digests in the request, or the route would sign whatever it was sent. The Worker
  calls `pull_events` with the caller's token, so `can_read_stream` gates it, maps rows
  exactly as `SupabaseTransport.pull` does, computes `eventDigest` itself and signs at most
  200 rows. It refuses `_org` and `_person` streams, answers 403 to anyone who may not read
  the stream before it asks whether `nearby` is on (so it tells no outsider which
  organizations have it on), answers null when `nearby` is off for the organization, and
  answers 503 with no key. A confirmed tail is usually about 10 pages,
  because `checkpointEvery` is 2,000. It answers `{ text, kid, sig }`.
- `POST /api/relay`, with a bearer token and `{ orgId, streamId, clientVersion, batches:
  RelayBatch[] }`, answers `{ batches: [{ key, n, refused?, verdicts? }] }`, `verdicts` being
  section 6's per-event answers and `refused` the reason a whole batch was not tried. A phone
  sends one batch at a time, so each batch's verdicts are saved before the next. LQ001
  answers 426 with `{ code: 'LQ001', message }`, and a missing secret or `PGRST202` answers
  503.
- `POST /api/nearby/join`, signed out, with `{ chain, proof, profileId, requestId, token? }`
  (section 14.1), `proof` being over the First contact text with the invite link's key and
  device. It answers as `supabase/functions/join` does: `{ session, orgId, signInName }`,
  with `session` left out once key sign-in no longer applies, 410 with `{ error, status? }`
  for a refusal, and 503 or 429 for not yet.

On a phone, `useNearbyIdentity` (Android only, from `SyncEffects`) reads `orgFeatures`
through a small reader shared with `useGlobalViewer`, drops the signed-in person's chain and
discovery keys for any organization no longer listed there, with no call, makes the key if
there is none, and asks for a certificate after an organization pull, once a day, when this
person's membership changed, when `nearbyRevokedSeq` says it is behind, or the first time a
language with no key opens. It asks only while some organization of theirs is listed. It
names the languages this phone holds (decision 37). `useFirstContact` calls the
same route whatever the flag says, so that `first_session_at` gets written (section 14.1).

**Find, and the short Bluetooth exchange.** With `discoveryKey` the key of one generation of
the open language (Generations, below):

```
kFind   = HKDF-SHA256(ikm = discoveryKey, salt = '', info = 'lq-nearby-find-v1', 32 bytes)
kSess   = HKDF-SHA256(ikm = discoveryKey, salt = '', info = 'lq-nearby-sess-v1', 32 bytes)
salt    = 6 random bytes, new at each start and each rotation
r       = 2 random bytes, new at each refresh, never repeated under one salt
tag     = HMAC-SHA256(kFind, 'tag' || install key bytes)[0..6], with the top 4 bits of byte 4 cleared
summary = SHA-256(utf8('lq-nearby-summary-v1\n' + summaryText))[0..4], with the top 2 bits of byte 0 cleared
echo    = HMAC-SHA256(kFind, 'echo' || a heard salt || r)[0..4], or 4 random bytes

advert        = v4(salt || HMAC-SHA256(kFind, 'find' || salt)[0..10])
scan response = v4(r || ((tag || summary || echo) XOR HMAC-SHA256(kFind, 'sum' || salt || r)[0..14]))
v4(x)         = x as one 128-bit service UUID, with byte 6's top 4 bits set to 0100 and byte 8's top 2 to 10
```

A `deviceId` is `ensureDeviceId`'s; there is no second install id. The tag is worked out
from the install key because a `deviceId` can name a teammate. In a message or in
`nearbyPeers`, a summary is the hex of its 4 bytes and a tag the hex of its 6, with those
bits clear wherever they are used, because a receiver clears the same bits after
unmasking; a golden vector holds equal summaries equal under two salts. A legacy advert
has room for this and nothing else. There is no manufacturer or service data, because
their fixed ids would mark the phone, and no device name or transmit power. Core Bluetooth
can advertise only a local name and service UUIDs, but Apple's documentation says an
iPhone's scan response holds only a name, and a UUID that does not fit the advert goes to an
overflow area that only an iPhone scanning for that UUID sees. So an iPhone sends the advert
alone, other phones know it by its salt until Hello (`onAdvert`), and the protocol does not
change (section 7, phase 5). Every UUID is a valid version 4, because the random version and
variant bits of an underived one are themselves a thing to filter on, and that leaves 74
bits of MAC. Native matches each advert itself, with a cache per salt, and hands up matches,
unmasked, and the salts of adverts of this form that match no key. So the `kFind` of every
generation it scans for sits in native memory while Find runs. GATT service and
characteristic UUIDs derive from the advertiser's `kFind` and the salt in the same way. A phone
that cannot advertise can still scan and connect. A phone writes `nearbyPeers` under the tag worked
out from Hello's chain, never the advert's, and ends the session if they differ.

**No mask is reused.** The room refreshes the scan response on a fixed tick (about 2 seconds
as a starting guess, an argument from JavaScript), whether or not anyone was heard, with a
new `r` and so a new mask. Otherwise the XOR of two responses under one salt would show six
zero bytes and then bytes that vary, which is the tag and summary layout, to a scanner holding
no key. So a summary can change at any tick, even during a session, and a stranger sees 14
fresh random bytes each time and cannot tell an echo from noise. A teammate can link them, and
may. A summary that has not changed still goes out under a new mask.

**Rotation.** A rotation stops the advertising set, swaps the GATT service and starts a
new set with a new salt, and waits for the stopped callback in between. Nothing changes
the salt on a live set, so salt and Bluetooth address change together and neither carries
a link across the other's change. Native runs the timer, on a jittered period set from
JavaScript whose top stays below the stack's shortest own timer (7 minutes in AOSP), so 4
to 6 minutes as a starting guess. Rotation keeps running through a Wi-Fi session, because
the pipe has closed by then. While a pipe that has passed its opening is open the salt
stays, and rotation happens as soon as it closes. A connection that has not passed its
opening holds nothing back (Session keys, below). Advertising stays on throughout, so a
third phone keeps hearing a busy teammate and does not say "Up to date". On some
controllers a restart keeps the address, or the address is the public one. Section 11
measures that. Those phones still run, because refusing could strand a team, and two
sightings with a gap between them stay unlinked. The decision entry says so.

**The echo.** An advert has no clock, so a recording of one verifies for good. Played back
elsewhere, it would draw any teammate's phone to connect, and the connection alone says
that phone holds that team's key. So a phone that can advertise connects only after
hearing its own current or previous salt echoed, and forgets every echo when its own salt
changes, so a recording made while a teammate was live stops counting once it names neither
salt; a live teammate echoes again at once, since its advert names the previous salt until
it hears the new one. Each tick fills the `echo` slot for the
next salt it has heard, chosen partner first, so every pair in a room of five gets a turn
(until 2026-12-29 only the first heard got one at "Up to date", 15.35),
then salts no key matched (Generations, below), and with random bytes when it has heard none.
A recording cannot answer a salt made after
it. No clock is involved, so wrong dates do not matter. The gate is in `NearbyRoom`, in
JavaScript, and a teammate shows on screen only once echoed. There is no timer that
connects anyway, since a stranger would simply wait. After a while with no echo, the
screen offers a tap (section 5.8): a minute from first hearing a phone that never echoed,
and five minutes from the last echo for one that did (`tapAfterLapseMs`, 2026-12-10). A
teammate that listens only in bursts at "Up to date", or is in a session with another
phone, has forgotten the salt by the time this phone's turns, so it echoes the new one only
when it next listens; until then it still shows, and nobody is asked to tap. A phone that
cannot advertise has no salt to echo, so it connects as it does today and keeps this risk,
which an argument from JavaScript can change to a tap. A failed connect backs off, so a
replay cannot hold off "Up to date". A live relay to a real team phone can still pass, and
needs a teammate live at the far end.

**The phone's own names.** On API 34 and up, advertise with `setDiscoverable(false)`,
which should stop unencrypted reads of the Device Name characteristic (0x2A00) on phones
with extended advertising. On API 29 to 33 a stranger who connects can read the phone's
Bluetooth name. `FindTunables.connectable`, `'always'` or `'after-hearing'` with its
window lengths, lets the real-phone test measure going connectable only after hearing a
teammate, and it starts as `'always'`. A flip keeps the salt, so `openPipe` still works.
Use `'after-hearing'` only where it costs no meetings, because a team that cannot meet
loses more than a name, and it only means connectable for less time.
`BluetoothAdapter.setName` could rename the phone for the session, which would close this
fully, but it changes a phone-wide setting and stays changed if the app is killed, so it
is turned down and left for the review.

A phone maps a tag to a person by computing, under the generation the advert matched, the
tag of each key in its vector and holdings, and each one named by a chain it holds, then
reading `nearbyNames` and the organization's names.

What goes over Bluetooth is steps 1 to 3 of a session: the opening, `you-first` and `hello`,
`arrange`, `discovery-key`, `host`. The vector and holdings wait for the faster link. If Wi-Fi
never comes up, the pipe carries on with steps 4, 6 and 8, for events alone. The GATT server
hosts, or the other phone if `radios` says the server cannot. For the hotspot, a phone says it
cannot join with `joinHotspot: false`, so the other joins and it hosts, and if neither can join
that kind is skipped. Both sides work this out from `arrange` and the abilities both Hellos list,
so they agree on who sends `host`.
The order tried is Wi-Fi Direct, the
hotspot, then staying on the pipe. That order, retries and deadlines are arguments from
JavaScript. For Wi-Fi Direct JavaScript chooses a name in Android's usual form,
`DIRECT-xy-Android_ab12`, with `xy` and the suffix fresh for each group, and a random
passphrase, and never calls `enablePersistentMode(true)`, because a saved group keeps the
device address. For the hotspot the system chooses, and `host` passes on what it chose.
Scanning stops during a session and advertising stays on, so a session notices nobody who
arrives after it began.

**Generations** (Carl's answer 13). `packages/core/src/nearbyGenerations.ts`.

```
key(g - 1) = SHA-256(utf8('lq-nearby-gen-v1') || key(g))     // 32 bytes each
```

Hashing runs only downward, so a chain has to be made from its far end. The first time a
language is named, the server picks a random 32-byte `seed` and `top = 10000`, so that
`key(top) = seed` and `key(g)` is `seed` hashed `top - g` times. Generations start at 1. At one
a day, the fastest allowed, that lasts over 27 years, and nothing handles running out. A golden
vector holds SQL and core equal (`scripts/record-parity-sql.ts`).

- **When the server makes one.** Only in `nearby_certificate_facts`, through
  `_discovery_generation`, for a language the phone named, with no trigger on the append path.
  The newest row is due when it is over 90 days old; or when a `v1.MemberRemoved` event on
  `_org` has a `server_seq` above the row's `org_seq` and a scope of the organization or this
  language; or when an `install_key_revocations` row for this organization has a `revoked_at`
  after the row's `created_at`. A due row more than a day old gets a next generation, so there
  is at most one per language per day, and a younger one waits for a later call. Two calls at
  once work out the same key, and `on conflict do nothing` keeps one. It compares `org_seq`
  and not `removed_hlc`, because that clock is the admin's. Removing someone who never held a
  key still makes a generation, which costs one hand-on per teammate.
- **What the answer holds.** One key, the newest, as `{ gen, floor, key }`. `floor` is the highest
  generation at least a year old, or 1. A phone behind that also has an expired certificate,
  since both came in one answer.
- **What a phone stores.** `nearbyFindKeys:<profileId>` is `{ "<org>/<language>": { gen, key,
  floor, direct } }`. A certificate answer replaces an entry with `direct: true`. A hand-on writes
  `gen` and `key` with `direct: false` and leaves `floor`. A `join-grant` writes all three with
  `direct: false`. A phone keeps no drop timer, because a timer strands long-offline teams on
  wrong dates, and its `floor` moves only when it hears from the server. Older keys are worked
  out when needed and never stored.
- **Advertising and scanning.** A phone advertises under its newest generation only. `scanKeys`
  holds the `kFind` of each generation from the newest down to `floor`, newest first, at most
  16, an argument from JavaScript, so a phone over 16 generations behind is not heard until it
  syncs. `SeenPhone.scan` says which key matched. JavaScript knows which generation that is, and
  native knows no generation numbers. Tags follow the generation, since `kFind` keys them, so a
  tag in `nearbyPeers` carries its `gen`, and taking a new generation costs partner order and
  perhaps one extra session.
- **Meeting a phone that is behind.** Only the phone with the newer key can hear the other, so
  it is always the initiator, and it connects under the generation it heard, whatever the tags
  say. The responder uses its own newest, the only key it advertises under. A phone behind cannot
  match a newer advert, so it could never echo that phone's salt, and the phone ahead would stop
  at the tap. So the room also fills the `echo` slot with salts from `onFormSalt`, after the
  salts it matched, in turn, strongest signal first, at most eight, an argument from JavaScript.
  It learns nothing from them, and the slot changes at the same rate. The phone ahead checks the
  echo under the generation it heard the other on, so a phone that is behind meets it with no
  tap. A scan-only phone has no salt to echo, and connects as it does today.
- **Holding back `hello`.** Under an older generation the initiator sends `you-first` in place of
  `hello`. The responder sends its `hello`, and the initiator checks it as in step 2, then sends
  its own or `bye`. So a lure playing an old advert learns no name: a removed member's chain fails
  against this phone's fold, and someone holding only a key has no chain. The cost is that
  someone holding an old key can send `you-first` to a phone still on it and read its chain. That
  phone is recognisable to them already (section 5.5).
- **The hand-on, one hop.** Once the responder's `arrange` has come, which says it passed this
  phone's `hello`, the initiator sends `discovery-key` if its entry is `direct`, its `gen` is above
  the session's, and its `orgSeqHere` has reached the `orgSeq` in the certificate that came with
  that key. That last rule means it has seen the removal that made the generation, so it has
  already refused that person at Hello. A phone that got its key by hand-on never passes it on,
  because its fold may not have seen the removal and it could hand the key to the person
  removed.
- **How the receiver checks it.** `handedKeyHolds(mine, handed, sha256, 1000)`: `handed.gen` is
  above `mine.gen` by at most 1,000, `handed.key` is 32 bytes, and hashing it down `handed.gen -
  mine.gen` times gives `mine.key`. Only someone holding a newer key can make that. A failure
  drops the message, ends nothing and counts in diagnostics. A success writes the entry at once,
  and the room restarts Find under it when the session ends, as it does when a certificate answer
  moves the key. The session stays on the keys it opened with.

**Holdings and the summary.** `packages/core/src/nearbyHoldings.ts`.

```ts
type Holdings = ReadonlyMap<string /* install key */, { counter: number; files: readonly string[]; hold: boolean; sig: string; chain: ChainLink[] }>; // sorted, unconfirmed hashes only; hold: the owner's row is on
```

- Only the owner changes its own entry, and it signs what it sets, `hold` included. `withMyHolding`
  bumps the counter only when the set or `hold` changed, and never jumps on a number it heard. A restored phone
  has a new key, so it has a new entry. Nobody else prunes an entry, or two phones would hold
  different lists under one counter.
- A receiver works out `filesHash` itself after the last `more` part, and verifies the entry
  outside `exclusive` and before `mergeHoldings`, using `checkChain` with `now: null` and the
  holder's `installKey` equal to the entry's `key`. It drops what fails, one entry at a time,
  and never ends the session for it. So a member cannot forge a teammate's entry, and a forged
  counter near the top of the safe range cannot pin one. A counter in `have` only says what to
  send. The chain is checked against the revocation list, and an entry whose holder Hello's
  read gate would refuse is dropped too. Stored entries can outlive a revocation or removal,
  so the files part reads them through `holdingsInForce`, which leaves out an entry whose key
  and holder, or first link's key and person, are listed, or whose person has only removed
  entries in the organization's fold.
- `mergeHoldings` skips this phone's own key, and takes the higher counter wholesale per
  key, so a phone can retract a file. A tie with different files, which only a restored or
  lying owner makes, goes to the lower `canonicalJson(files)`, so merging is commutative,
  associative and idempotent. A tie on files goes to `hold` false, then as before.
- `copiesOf(holdings)` gives hash to the number of distinct certified people holding it,
  by the first link's `profileId`. One person's many keys add one copy, so inventing
  devices cannot make a last copy look safe to delete. Counting a person with two phones,
  or an inviter and their newcomer, as one errs the safe way: the file looks rarer, so it
  is fetched sooner and deleted later. `parseHoldings` refuses member names, unsafe
  counters and non-hash files, and caps sizes.
- `summaryText(knownSeq, vector, holdings, revokedSeq) = canonicalJson({ k: knownSeq, v:
  vector, h: counters, r: revokedSeq })`, where `knownSeq = max(cursor, claimedSeq)`, `v`
  is `have.vector` with any entry at mark 0 and no ranges left out, so an absent entry and an
  empty one compare equal, and `h` maps key to counter. Counters stand for their
  lists, since only the owner changes one, so no phone hashes thousands of names at each
  change. `knownSeq` is in it so that a phone back from town has something to offer, and
  `r` so that a newer revocation list reaches a phone that otherwise knows the same
  things.

**What a phone keeps.** `packages/core/src/blobs.ts`, pure, given marks from the ledger.

```ts
type HoldChoice = { hold: true } | { hold: false; reviewWindow: number }; // passages, an argument from JavaScript; 5 as a starting guess
type NearbyGroup = 'needed' | 'review' | 'backup' | 'unnamed'; // nearbyGroupOf; 'unnamed' is a marked file no reference names, which goes first
interface NearbyMark { hash: string; format: string; languageId: string; group: NearbyGroup; copies: number } // the ledger's row (section 5.6)
interface WantedFile { hash: string; format: string; group: 'needed' | 'review' | 'backup' }
interface WantedFacts { // what the store query in section 5.6 and the session give
  refs: readonly { hash: string; format: string; confirmed: boolean }[]; // every file a reference names, with no stored verdict
  offlineScope: ReadonlySet<string>; // file hashes the offline scope names
  reviewOrder: readonly (readonly string[])[] | null; // file hashes per open-for-review passage, in upNextOf order; null for someone who cannot review
  copies: ReadonlyMap<string, number>; planOrder: readonly string[];
}
function wantedFilesOf(facts: WantedFacts, choice: HoldChoice): WantedFile[]; // no default, so each caller and test says which it means
function nearbyShedOf(marks: NearbyMark[], wanted: ReadonlySet<string>, holdings: Holdings, me: { key: string; signedIn: string },
  stored: (hash: string) => boolean): string[]; // called only with hold false; another person's entry counts when its hold is true or its key sorts below me.key
function backupsConfirmedOf(marks: NearbyMark[], verdict: (hash: string) => { stored: boolean; size: number } | undefined,
  localSizes: ReadonlyMap<string, number>): string[]; // called on every phone, at the end of each sync
```

`LanguageSession` takes `holdChoice: () => HoldChoice | null`, null meaning not known yet, so
nothing is shed. The screen is not enough, because a phone back in town sheds at the end of a sync
with Share nearby closed. So `useNearbyIdentity`, which runs from `SyncEffects` whatever screen is
open, reads `nearbyHold` and `worn`, works out the choice with `holdByDefault`, and keeps it where
`openLanguage` reads it, and a build with no `.android` files answers `{ hold: true }`. So sync
never reads a disguise. `NearbyRoom` takes `{ idleLimitMs, waitLimitMs, runLimitMs?: number,
stopWhenLevel: boolean, radios: (caps: NearbyCapabilities) => Radios }`, `Radios` being `arrange`'s
`radios`. `useNearby` passes 600000 and true only when `worn`, and a `radios` that says
`joinHotspot: caps.joinHotspot && !worn`.

**Choosing a partner.** `packages/sync/src/nearbyPartners.ts`, pure, and `NearbyRoom`
calls it after each scan burst and after each session.

```ts
function choosePartner(me: { tag: string; summary: string }, inRange: {
  tag: string; key: string | null; summary: string; position: number | null; // in nearbyPeers, oldest first
  finished: { mine: string; theirs: string } | null; // both final summaries from nearbyPeers
  hasWhatIWant: boolean; // from holdings; an unknown key counts as true
  wantsWhatIHave: boolean;
  echoed: boolean; // it has echoed this phone's salt; true for a phone that cannot advertise
  older: boolean; // heard under a generation below this phone's newest, so it cannot hear this phone
  listed: boolean; // its key is on the revocation list
  dueAnyway: boolean; // from the room's own timer, so this stays pure
  docsAgain?: boolean; // its last session here ended docsAgain (14.1, review item 15)
  filesChanged?: boolean; // the files this phone holds changed since the two finished (2026-11-25)
  cutAgain?: boolean; // its last session here was cut partway, or it answered busy (2026-11-30)
  shareDue?: boolean; // a share the person tapped is for it, and the two have not finished a session in it (2026-12-21, 15.27), or recordings still wait and a try is due (15.28)
  wantedHeld?: boolean; // it holds whole a passage kept here that is not whole here (2026-11-30), or a library file kept passages here need (2026-12-01), or text this phone lacks (2026-12-22)
  stale?: boolean; // its advert is from before the last session, which ended settled: own reasons only (2026-11-30)
}[]): { partner: string; connect: boolean } | null;
```

It drops a listed key's tag, and a phone whose `finished` equals both summaries now. A
`bye` with `not-member` or `identity` records `finished` too, so a refused newcomer does
not keep picking the same teammate, and a session that cut backups records none, so the
pair can go on later. It drops one with an equal summary and nothing to swap either way,
unless `dueAnyway` says the two have not exchanged for a set time, which overrides only
this rule, because it rests on what others claim. That gives each pair at most one extra
session, so five phones need 10 pairings at worst, not 6, and only after the wait. A phone
whose last session with it ended `docsAgain` keeps it whatever the summaries and `finished`
say, a set number of times a run (14.1, Again after the events). So does one whose files have
changed here since the two finished (`filesChanged`, below, A gap per teammate). It
prefers one never met, then the lowest `position`, then the lowest tag. `connect` is
`echoed && (older || me.tag < partner)`, and the other side waits with a time-out from
JavaScript, then calls it again with connecting allowed. A phone that answers `busy`, or gives no
answer to an opening, is tried again later. The room says "Up to date" when this returns
null.

**Session keys.** The opening is X25519MLKEM768 (draft-ietf-tls-ecdhe-mlkem), on every link,
a QR link's too (`docs/decisions/2026-12-10-nearby-opens-only-with-x25519mlkem768.md`). Role
`i`, the GATT client or the QR joiner, makes an X25519 key `eph_i`, an ML-KEM-768 key pair
(`ek`, 1184 bytes, and its decapsulation key) and a 32-byte `nonce_i`. Role `r`, the other,
makes an X25519 key `eph_r` and a `nonce_r`, and encapsulates to `ek` (a 1088-byte
ciphertext and a 32-byte shared secret). Randomness comes from `expo-crypto`, ML-KEM-768's
seed and coins included. Nothing readable goes out until the other side proves it holds
`kSess`, because anyone can connect to a pipe, and a readable first message in a public
format would be a certain yes that a phone runs this app, with no key needed. So the
opening is raw bytes, with no JSON, no type and no version, 1264 bytes from `i` and 1168
from `r`:

```
kOpen = HKDF-SHA256(ikm = kSess, salt = '', info = 'lq-nearby-open-x25519mlkem768-v1', 32 bytes)
share_i = ek || eph_i                 share_r = ciphertext || eph_r
i sends nonce_i || masked_i || HMAC-SHA256(kOpen, 'i' || salt || nonce_i || masked_i)[0..16]
        masked_i = share_i XOR HKDF-SHA256(kOpen, '', 'lq-nearby-eph-i-x25519mlkem768-v1\n' || hex(salt) || '\n' || hex(nonce_i), 1216 bytes)
r sends nonce_r || masked_r || HMAC-SHA256(kOpen, 'r' || salt || i's whole opening || nonce_r || masked_r)[0..16]
        masked_r = share_r XOR HKDF-SHA256(kOpen, '', 'lq-nearby-eph-r-x25519mlkem768-v1\n' || hex(salt) || '\n' || hex(nonce_i) || '\n' || hex(nonce_r), 1120 bytes)
```

`salt` is the responder's current advert salt, which the initiator has from `openPipe` and
native hands up with `onPipe`, and on a QR link it is the fixed bytes `qr`. The salt stops
a frame recorded from one phone opening on another, or after a rotation. The role labels
stop reflection, and binding `i`'s opening stops reuse of a recorded reply. The mask makes
the keys, whose bytes are not uniform (an X25519 key's top bit is always clear), look
random. A responder keeps each `nonce_i` seen under the current salt in memory and treats
a repeat as a stranger. It checks the HMAC first, and runs ML-KEM and X25519 only after that
passes; an encapsulation key FIPS 203 refuses gets silence too. JavaScript does all of this
with `@noble/hashes`, `@noble/curves` and `@noble/post-quantum` (ML-KEM-768, 0.7.1, pinned),
so native still never sees `kSess`, and the size is checked before anything is allocated.
`memoryNearbyPair` mirrors the opening, and `fakeSigner` runs Node's own ML-KEM-768, which
makes the phone's keys from the same seeds, so the fleet runs it too.

A stranger gets silence. Wrong bytes, too few bytes, a repeat and no bytes at all get the
same thing: nothing, then a close at a short random deadline set from JavaScript. Such a
connection holds nothing: it does not count as an open pipe, hold off rotation, stop
scanning or make the phone busy. A busy phone replies with its opening and then sends `bye`
`busy`, sealed. For the initiator, no reply by a deadline counts as `busy` in `NearbyRoom`,
and the QR screen says to ask for a new code. Both sides count these locally in the
diagnostics allowlist (open refused, no answer), because a phone silent to its peer must not
be silent to `npm run diag`.

The opening's form is frozen for the life of the app, because a phone that cannot open it
never reaches Hello's "get a newer app". A build from before 2026-12-10, whose opening was 80
bytes of X25519 alone under `lq-nearby-open-v1`, and a build since then are strangers to each
other: each gets silence from the other. No organization but the test one had nearby sync on
then, so no phone in the field was left behind. A later form would get a new `info`, and a
responder would try every form it knows.
Everything else is negotiated in Hello. Which discovery key to use follows from the
advert, since each phone advertises under one key: the initiator uses the generation it
matched and the responder its own newest. So neither the opening nor Hello carries a `gen`.
Only `discovery-key`, `join-grant` and the certificate answer do, beside the key itself.

```
th  = SHA-256(utf8('lq-nearby-th-x25519mlkem768-v1\n') || share_i || share_r || nonce_i || nonce_r)
ss  = ML-KEM-768 shared secret || X25519(my ephemeral private, their ephemeral public)   // refuse an all-zero X25519 result
okm = HKDF-SHA256(ikm = ss || kSess, salt = th, info = 'lq-nearby-keys-x25519mlkem768-v1', 128 bytes)

first channel:  i to r = okm[0..32],  r to i = okm[32..64]
Wi-Fi keys:     i to r = okm[64..96], r to i = okm[96..128]

Wi-Fi link of attempt n (its place in the arranged plan, from 0):
  ok  = HKDF-SHA256(ikm = Wi-Fi i to r || Wi-Fi r to i, salt = '', info = 'lq-nearby-attempt-v1\n' || decimal n, 64 bytes)
  i to r = ok[0..32], r to i = ok[32..64]
```

Ed25519 is not part of this opening. `i` decapsulates `r`'s ciphertext; a ciphertext that
was changed on the way gives a different shared secret, not an error (FIPS 203's implicit
rejection), so the first sealed frame fails to open. The session keys mix all three secrets,
so a recording of a session stays closed to someone who later breaks X25519 unless they also
break ML-KEM-768, even if they hold `kSess`. That matters most for a join: its `kSess` comes
from the code's secret, which a photo of the screen gives, or, after Give the app, a crack of
the group's Wi-Fi password, and the join carries the language's discovery key.

On a QR link the inviter is `r`. It draws `eph_r` and `nonce_r` before it shows the code
(`drawOpening`), so the code can hold a pin on them, `SHA-256(eph_r || nonce_r)[0..16]`. Its
ciphertext cannot be drawn ahead, since it is made to the newcomer's `ek`. The pin does not
need it: a rogue group that learned the secret from a photo of the code can send the pinned
`eph_r` and a ciphertext of its own, but cannot work out the X25519 secret, so it has no keys.

Each attempt's link has keys of its own, because every link starts its nonces at counter 0:
a link secured for an attempt that was then abandoned, and the goodbye it seals as it closes,
would otherwise reuse the winning link's nonces under the same key. A hotspot hands up every
connection under one attempt's keys, so within an attempt only the proven link may seal: the
joiner sends `ready` first, the host seals nothing on a candidate until the joiner's `ready`
has opened, and native sends no goodbye on a link whose other side has not proven the keys. The host's `host` message
names its `attempt`, since two attempts can be of one kind (Wi-Fi Direct at 5 GHz, then any
band), and the joiner refuses one the plan it worked out does not hold, with `bye`
`protocol`. `ATTEMPT_KEYS` in core's vectors is the golden vector.

`hello.proof` is the install key's signature over the session proof text. The receiver
checks it against the `installKey` of `hello.chain`'s holder, and that holder's `deviceId`
against `hello.deviceId`. So a relay in the middle cannot pass, and a stranger with no
discovery key never reaches Hello. A Wi-Fi link takes its attempt's keys from the same
exchange and does not run Hello again, since `ready` proves the peer holds them. A new session is a new
exchange and new keys. Keys are never reused, logged or sent in events.

On a QR start, `kSess = HKDF-SHA256(ikm = the QR's secret, salt = '', info =
'lq-nearby-qr-v1', 32 bytes)`, the newcomer refuses any opening that does not match the
QR's pin (section 14.1), and Hello from both sides has an empty `chain`, an empty `proof`
and an empty `deviceId`, on a QR link only and only until the grant. It keeps the protocol
range, `can`, reducer and lines versions and `wallMs`, so the version and clock checks
still run before the tap. The newcomer proves their new key in `join-ask` and the inviter
proves theirs in `join-grant`, over the same proof text. From then on the session takes
the peer's key and device from `join-ask` on the inviter's side, and from the grant
chain's first link on the newcomer's.

**Documents a language uses.** `packages/core/src/libraryInUse.ts`, in phase 6. It settles what
answer 6 means by "the library documents this language uses": what a language's own events name
and what is chosen for it, and (2026-11-24) the guides the app offers it from the rest of the
organization's library, not everything it could reach.

```ts
export const STARTING_COPY_FORMATS: readonly LibraryDoc['format'][]; // every format, from a table over LibraryDoc's
export function formatMayGoInStartingCopy(format: unknown): boolean;
export function mayGoInStartingCopy(doc: LibraryDoc | null | undefined): boolean;
type OrgLibrary = Pick<OrgState, 'library' | 'recommendations'>;
export function docsThisLanguageNames(org: OrgLibrary, state: LanguageState): string[];
export const GUIDE_FORMATS: readonly LibraryDoc['format'][]; // study@1, study@2, collection@1
export function guidesThisLanguageOffers(org: OrgLibrary, state: LanguageState): string[];
// libraryDocs.ts: what a walk needs of a document, never the whole document
export interface DocHead { format: string; refs: readonly string[] | null }
export function docHeadOf(doc: LibraryDoc): DocHead;
export function docsThisLanguageUses(org: OrgLibrary, state: LanguageState, get: (hash: string) => DocHead | null | undefined): string[];
```

`mayGoInStartingCopy` is true when `doc.format` is on the table (2026-11-24: every format this
build reads, Carl having confirmed the terms for publishers' documents). A format added to
`LibraryDoc` does not compile until someone decides on it there, and any other string is false.

`docsThisLanguageNames` gives these, sorted, with no repeats, and only what `isHash` passes:

1. `state.template?.value.docHash`, and every key of `state.templateHistory`, because
   `useEarlierSections` reads them.
2. `state.flow?.value.docHash`. A `custom` flow has none.
3. `state.bookNamesFrom?.value.docHash`.
4. Each item id from `recommendedFor(org.recommendations, state)`, and each with a true
   register anywhere in `state.passageLinks`: `libraryItemView(org.library, id).current`, unless
   the view is null or archived, as `offeredGuideSources` and `useKeyWordLists` do.
5. Each `item:<id>` with a true register anywhere in `state.checkHelps`: the same view's
   `current`, archived or not, as `useCheckHelpRows` does.

In 4 and 5 an item counts whether the organization owns it, copied it or follows it (2026-11-24).

`guidesThisLanguageOffers` gives what the app's guide offer (`reference/offered.ts`) reads beyond
those: the current version of every material item in the organization's library, not archived and
not hidden by the language, less what `docsThisLanguageNames` names. Only its guides count.

`docsThisLanguageUses` walks from the names, then from the offered guides. A hash `get` cannot
answer stays on the list, with nothing to walk. A document whose format may not go, or one this
build cannot read through (`refs` null), leaves the list and is not walked. An offered document
that is not a guide leaves the list too. Any other stays, and each of its `refs` goes by the same
rule, which brings a template's or a material's numbering and a collection's guides. The result is
what the names reach, sorted, then what the offered guides reach, sorted, so a phone that can take
only some this time takes what the language chose first.

`NearbySession` takes a port, `docs: { head(hash): Promise<DocHead | null>; text(hash):
Promise<string | null>; keep(hash, text): Promise<boolean> }`, which `src/nearby/nearbyLibrary.native.ts`
builds over `docStore.ts`, since sync has no file store. `head` reads a document from disk once a
run and keeps only its head (`heldDocHead`), and `keep` writes a guide, a source's book or a timing
to disk only, so a walk over FIA's 1,525 English guides (65 MB) never holds them in memory.

- **The sender's check.** It works the list out once a session, for the language in the checked
  chain, calling `docsThisLanguageUses` with what `head` has returned so far until the list stops
  growing. For `copy-ask` with `part: 'held'` it answers the sorted hashes on the list that it holds,
  as a JSON list in parts. For `part: 'doc'`, a `hash` not on the list gets `copy-no` `not-allowed`,
  and one on the list that this phone lacks gets `not-here`. Otherwise it answers `copy-part` with a
  slice of the canonical text, `after` and `next` being character offsets in decimal, and drops the
  text once its last part has gone. So no other document leaves a phone, whatever hash is asked
  for: not another language's template, and nothing the language does not use. Besides the
  list it serves, and says it holds, the older versions of the items on it (2026-11-24, review
  item 17): those the organization's library records (`olderVersionsOf`, at most four an item),
  and the documents this language's earlier lists named on this phone, which it keeps naming in
  `nearbyListed:<org>/<language>` (at most 2,000, newest first, noted from every walk), since a
  followed item records only its newest pin. So a teammate whose organization data is behind
  still gets the version of a guide its own data names. Both are this language's own.
- **What a person left out** (2026-12-11, `docs/offline-content-plan.md` section 6). A phone does
  not ask for the documents below an item its person left out of their downloads
  (`docsChoiceLeavesOut`, `packages/core/src/libraryInUse.ts`): a guide collection's guides, a
  Bible's books, a book of notes, a dictionary's articles. It still takes the item's head, so the
  download's list can name it, and what a head marks `always` (`DocHead.always`: its numbering, and
  a dictionary's index of each book, which the list is worked out from). A document the language is
  set up with (`docsThisLanguageSetsUp`), or one an included item also names, always comes. An
  item's documents come while any type that needs them is included: a Bible's books for its
  recordings too, which they name, and a collection's guides for their videos (2026-12-22). The
  app says what is included (`NearbyLibrary.includes`, `phoneIncludes` in
  `apps/mobile/src/nearby/nearbyLibrary.native.ts`): the admins offer the type, and the choice the
  phone remembers or the choice kept with any passage includes it (`includedAnywhere`). The sender
  does not change: it serves what the language uses, to whoever asks. For the documents it left
  out, a phone asks sizes instead, when both say `doc-sizes` (`takeDocSizes`): for each item head
  with a lacking document below, `copy-ask` `sizes` with the head's `hash`, answered with a JSON
  list of `[hash, DocumentSize, here]` for the content documents below that head which the sender
  holds, `here` being the files of each it holds (`docSizesText`; at most `COPY_SIZES_MAX_COUNT`
  documents and `COPY_SIZES_MAX_CHARS` an answer). The asker keeps them for that teammate
  (`nearbySizes:<org>/<language>` and one entry a teammate, the latest four teammates, each head
  asked again after six hours; `apps/mobile/src/nearby/nearbySizes.native.ts`), for the list on
  "Download from Sam's phone". It goes at any sign-out with `nearbyLibHeld`.
- **The taker's check** (`takeLibraryDocs`). It works out the same list from its own state (a
  newcomer's from the adopted copy), and asks nothing when it lacks nothing. Of a phone that says
  `copy-library` it asks `held` once (at most `COPY_HELD_MAX_CHARS`) and then only for those;
  of an older phone, each hash it lacks. Each text is at most `COPY_DOC_MAX_CHARS` (4 MB, the
  server's own limit), every character that comes counts against the bounds below, kept or not,
  and a teammate whose text does not check or runs past its bound is asked nothing more that
  session (security review, 2026-11-24). A phone under a cover takes only what its language itself
  names, not the library's other guides. `keep` takes the joined text only if its SHA-256 is the
  name, it is canonical, `validateDoc` passes and its format may go, and writes no outbox row,
  because this phone did not make it. A copy or session keeps at most `COPY_DOCS_MAX_COUNT` (5,000)
  documents and `COPY_DOCS_MAX_CHARS` (128 MB), so a forged collection cannot fill a newcomer's
  disk, and over the Bluetooth pipe a member's session takes `NEARBY_TOP_UP_PIPE_CHARS` (256 KB)
  and leaves the rest for the next, so events are not held up.
- **Several at once** (2026-11-24, review P5). A phone keeps up to three asks out (`copyAsker`), and
  every build answers them in the order they came, so no message changes: a newcomer's fill takes
  up to 16 passages a page, three in flight, kept in one commit (a page cut short keeps the
  passages that came in order before the failure, and the next page meets it), and over a link
  that moves files the first parts of the next two documents are asked ahead, the rest of each in
  its turn. Heads are kept on disk beside the documents (`heads-nearby<NEARBY_HEAD_VERSION>.json`),
  so the first walk after a launch reads one file; documents are hashed by the phone's native
  hash, a teammate's text is checked once, and a sent text by its hash alone (review P6). A
  document the phone lacks has no head to keep, so the folder's names are listed once a run and
  a walk looks no file up that is not among them (`docStore.ts`, 2026-12-23): two phones that
  both lacked 1,440 guides looked for each four or five times a meeting.
- **Over the Bluetooth pipe** (2026-11-24, review P4). When both phones say `docs-after-events`,
  a member's documents come after the events, not before Have, so a slow link moves the work
  first and an event that names a document in the same session is covered. The session's first
  document may be as long as any (so a large one still comes in time); each one after it only
  within what is left of the share, the rest waiting for the next session. `held` counts against
  the share, and over the pipe is asked only when a phone lacks more than `HELD_WORTH_ASKING` (16)
  documents; fewer are asked one by one, so a phone lacking a handful no teammate holds is not
  sent the whole list every session. A phone that finishes first serves the other's asks while
  it waits for its `done`.
- **Any member** (2026-11-24). Every phone passes `library` to its sessions, Share nearby and
  while LangQuest is open, on Android and iPhone: it says `copy-library`, serves `held` and `doc`
  from its own state on any versions to whoever passed its read gate, and, after Hello as a copy
  is, asks a teammate that says `copy-library` for what it lacks (`report.topUp`). So a copy that
  came short, or a guide one teammate read online, reaches the rest. While one phone asks, it
  answers the other's asks, so two phones asking at once both go on. Phones whose summaries are
  equal do not meet for documents alone: they come with the next exchange.
- **In the order of what matters** (2026-12-07, LAN-388,
  docs/decisions/2026-12-07-a-session-sends-the-work-first-and-the-library-last.md). Between
  phones that say `docs-after-files`, a session asks, where it asked for every document, only for
  the few its language is set up with (`docsThisLanguageSetsUp`): what the language names, such as
  its templates, flow, book names and the items it chose, and what those refer to, such as a
  template's numbering, but nothing below a guide collection, a Bible, study notes or a
  dictionary, whose guides, books and parts a screen reads one passage at a time. Usually none is
  lacking. The rest of the list, those first, comes after the files, over whatever link the files
  left: over the Bluetooth pipe with its share, over Wi-Fi with no share. So a session goes:
  Hello, a starting copy if one is wanted, the events both ways, the documents the language is set
  up with, `wants` and the link that moves files, holdings, the recordings and library files in
  5.6's order (asked for, needed, open for review, a team's guide pictures and audio, backups,
  Bible chapter audio), the rest of the documents, a second `wants` and the files those documents
  name (`files-after-docs`, below), `done`, holdings, the passages held whole and
  `final`. On 2026-12-07 a teammate's new takes came over the pipe again and again, and
  their recordings never did: FIA's guides and the Bibles' books went over the pipe before either
  phone said it wanted files, up to a minute a session, and each session was cut by then. Over
  Wi-Fi they had gone before the events, with no limit. An older teammate's sessions go as before.
- **The files of documents that came** (2026-12-23, `files-after-docs`; the amendment to the same
  decision). A guide that came with the rest of the documents had its pictures and audio wait for
  the next session, which on an iPhone is another "wants to join Wi-Fi network". Between phones
  that both say it, on a link that moves files, each says `wants` again once it has asked for every
  document it will (`filesAfterDocs`), and answers the other's `copy-ask` until the other's. A phone
  that no document came to wants none. One that some came to first waits until its app has worked
  out what the kept passages need of them (`NearbyFileMoves.reference.settled`, the platform's
  `needsSettled`): the app reads the new guides after they are saved, and finds a Bible's chapters
  and the notes' pictures some seconds later. That is 10 seconds at least, 2 with nothing changed,
  and 30 at most. It then names its library files again and takes from what the teammate's `lib-held`
  said (`heardLibrary`), whose list it keeps again with the files it can now name. If either wants
  some, both run the files step once more (`runAfterDocs`), for library files alone: never one listed
  before in the session, and past `fileBytes` only what the person asked to save. A guide that
  cannot be worked out in time leaves its files to the next session, as before.
- **Again after the events** (2026-11-24, review item 15). Documents are asked for before Have,
  from the state as it was, so an event in the session can name a template, flow, book names or
  material no ask covered. Once the events are in, a phone works out what it lacks again
  (`docsLackingOf`); when that names a document the walk before them did not, or the top-up or copy
  stopped at a bound, the session reports `docsAgain` and records no partner line. The summaries
  cannot say so, and the other phone counts the pair finished, so the room of the phone that
  reported it keeps that teammate worth a session (`PartnerInRange.docsAgain`), though the
  summary it hears is one from before, and meets it again in the same run, after the usual wait
  for the other to connect: that session asks for the rest, and then for their files. A run does
  this at most `docsAgainMax` (3) times with one teammate, so a pair whose documents never settle
  does not meet for ever. A later run meets the pair for documents only with new work or once
  it is due (`dueAfterMs`), and a phone that stops at "Up to date" (a disguised one) may be gone
  before the second session. Over the pipe between phones that say `docs-after-events` the
  documents come after the events, so an event in the session that names one is covered then;
  between phones that say `docs-after-files` the rest come after the files on any link, so it is
  covered then too.
- **A gap per teammate** (2026-11-24, review P3). A room meets a teammate it finished with less
  than `partnerGapMs` (2.5 minutes) ago only when files wait either way (`hasWhatIWant`,
  `wantsWhatIHave`) or documents do (`docsAgain`): a review mark alone waits. The room's summary
  is worked out again only after a write (`SyncClient.writeStamp`) or a minute, and each find tag
  once per key and generation (review P1).
- **Files gained since** (2026-11-25,
  docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md as amended). The summary
  says nothing of the files a phone holds outside holdings (confirmed recordings it downloaded,
  library files), so a phone that gained some online, as an inviter whose chapter audio a library
  version named by hash, never met its teammates again for them: it read "Up to date". A pair's
  record (`NearbyPeerRecord.files`) now keeps `filesFingerprint` of the files this phone held as
  the two finished (`NearbyFileMoves.fingerprint`: their count, sum and exclusive-or of hash
  heads, the same in any order). The room compares it with the phone's own now
  (`NearbyRoomFacts.filesFingerprint`); a difference makes that teammate worth a session
  (`filesChanged`), after the gap above and the usual wait for the other to connect, which counts
  the pair finished. The summary, and so "Up to date" and the quiet mode's rest, are unchanged,
  since teammates hold different files by design. A record from before it has no fingerprint and
  counts as unchanged. What it cannot do: a library version that arrived on one phone from the
  server is not current on another until that phone hears it from the server, since organization
  changes do not travel between phones (14.1); only a starting copy carries them.
- **A transfer cut partway** (2026-11-30,
  docs/decisions/2026-11-30-a-share-cut-partway-is-picked-up-again.md). When any session ends, the
  room counts every summary it heard from that teammate before as stale, and `choose` passes over a
  stale summary before the back-off, `filesChanged` or a want is weighed. Files move under no
  summary, so a session cut partway was never picked up again in the run, and nor was a teammate
  that answered `busy`. Now a session cut partway with a teammate whose Hello checked
  (`cutPartway`: `dropped`, `stalled`, `failed`, or `bye` `stopped` heard), and a `busy` answer,
  keep that teammate worth a session whatever the summaries say (`PartnerInRange.cutAgain`), after
  the back-off (for `busy`, `busyRetryMs`, which stays short however often it comes: 15.32). A cut session
  that moved anything (events committed, a file got or served) starts
  the back-off and the count again; after `cutAgainMax` (3) cut sessions in a row that moved
  nothing, the pair waits for its summaries as before. A `busy` answer counts no try. Both phones
  see a cut, so the tags say who connects. A session this phone's room cut for a recording
  (`hold(true)`, review P2) ends `bye` `stopped` said, which `cutPartway` does not count, so from
  2026-12-07 (LAN-388) the room counts that one too (`cutForRecording`): before, only the teammate
  counted it, and where the tags said the recording phone connects, the two met again only after
  `waitToConnectMs`. From 2026-12-29 the radio goes off, for a hold (`hold`) or a stop (`halt`), only once the session's
  Bluetooth pipe has closed, its `bye` with it (`pipeGone`): a phone that was called serves its pipe under what finding
  puts on the air, so stopping that at once cut the session with nothing said, and the teammate waited out its stall, a
  minute (Carl's test; the same on two emulators). A session cut so ends within the `bye`'s 2 seconds and the link's own
  close; one under a clip finishes first, with this phone still on the air meanwhile. When LangQuest leaves the
  screen the native code stops every radio before JavaScript hears of it, and says the goodbyes itself (5.12, `stopAll`).
  `NearbyRoom.ask` clears the asked teammate's back-off,
  so "Try again" on the Map does not wait out the cut it tries again.
- **A phone's own reasons** (2026-11-30,
  docs/decisions/2026-11-30-a-phones-own-reasons-to-meet-stand.md). Under an advert heard before
  the last session with a teammate, `choose` keeps that teammate (`PartnerInRange.stale`) when the
  session ended settled, done with its partner line recorded, and `worthBesidesGreeting` then counts
  only this phone's own reasons: `filesChanged`, `unitsUnknown` and `wantedHeld`, never the
  summaries, holdings, `dueAnyway` or a greeting. A pair whose last session did not end settled
  (`NearbyRoom.unsettled`: cut, refused, backups cut, its file bytes used, documents again) is met
  again only by `cutAgain`, `docsAgain` or an ask, as before, so their bounds hold. `wantedHeld`:
  the room's facts give, for each teammate, the passages kept here whose own recordings are not all
  here (`NearbyFileMoves.keptLacking`) that its `units-held` list names (`unitsWanted`, the app's
  `unitsWantedOf`); any makes it worth a session, past the gap after the last. A session with it
  that ended done and brought no file keeps a short fingerprint of that want (`fruitless`), and the
  same want is not met again in the run; a file from it, or a different want, clears it. The want
  holds library files too (2026-12-01,
  docs/decisions/2026-12-01-study-files-a-teammate-holds-are-a-reason-to-meet.md): the library
  files kept passages here need and lack (`NearbyFileMoves.libraryLacking`: their guides' files and
  source chapters by hash, the study files their guides name by address) that a teammate's last
  `lib-held` or `lib-list` named (`nearbyLibHeld`, below), by key (`libraryWanted`, the app's `libraryWantedOf`),
  after its passages in the same list. What is lacking is worked out each turn, so a file just
  come draws no other session. And it holds text (2026-12-22, the same decision, amended): the
  library documents this phone's choice includes and it lacks (`docsLackingOf`) that the teammate
  said it holds, in its `sizes` answers (`docsWanted`, the app's `docsWantedBy` in
  `apps/mobile/src/nearby/nearbyText.native.ts`, worked out again as documents come, the choice
  changes or a teammate answers). With them the text the save under way waits for.
- **Names in the app's language** (2026-11-24, review item 13). Between phones that say
  `copy-labels`, a member's top-up and a newcomer's copy also ask `labels` for the app's language
  (`takeLabels`): the names other organizations give the followed items the language uses, from
  what the sender keeps (`library-labels:<lang>`), filtered by the sender to its list's items
  (`labelKeysOf`). A phone asks only while what it keeps there came from no server read
  (`library-labels-teammate:<lang>` marks a teammate's), only for keys it lacks, and keeps none
  over what it has. English asks for none. The server's next read replaces the set whole. A store
  that cannot read or keep them gives none and tells the app (`NearbyLabels.failed`, noted as an
  expected error, `nearby: labels`), and the session or copy goes on, as the names step does; a
  sender holds one language's names at a time.
- **Shared Bibles** (2026-11-24, review item 9; Carl: shared Bibles travel). A team whose
  language recommends no Bible reads other organizations' shared ones, from the list a phone
  keeps of what others share (`library-shared:material`). The list of documents a language uses
  takes, after what the language names and before the offered guides, the shared Bibles the app
  lists (`NearbyShared.hashes`: other organizations' `source@1` in the team's languages, and any
  whose document is not here to tell) and their books; a phone under a cover takes none. Between
  phones that say `copy-shared`, a member's top-up and a newcomer's copy first ask `shared`
  (`takeShared`): the rows behind them, at most 200 and 512 KB, each a row of material naming a
  document by hash. A phone keeps them only while its list came from no server read
  (`library-shared-teammate:material` marks a teammate's; asked again just before it writes), and
  only rows for items it has none for, never its own organization's, at most 200 in all; the
  server's next read replaces the list and clears the mark. Below a shared Bible the walk follows
  only its books, numbering and timings, at most `SHARED_DOCS_MAX` (2,000) documents, and a row
  whose document came and is no Bible in the team's languages is dropped (security review,
  2026-11-24). A teammate's document waits while the phone is short of the room it keeps for
  recording. A store that cannot read or keep them gives none and tells the app (`nearby: shared
  bibles`), and the session goes on.

**Library files** (2026-11-24, docs/decisions/2026-11-24-library-files-move-between-teammates-as-reference-files.md).
The files the documents on a language's list name go in step 7 as wanted files, never in the
starting copy, which comes before the person is set and partly over Bluetooth.

- **What counts.** Core's `libraryFilesOf` (the nearby entry, which the web never loads), in each
  head a phone's walk reads (`nearbyDocHeadOf`): a team's guide's (`study@2`)
  step and word audio and the phone's copy of each picture, map and illustration
  (`mediaFileOf`, which `guideMatch.mediaFile` uses too), and a key-word list's audio by its
  hash, with or without an address beside it (before 2026-12-11 only one with no address). Audio
  and picture formats only (`LIBRARY_FILE_FORMATS`), so never a carried build's file. Since
  2026-12-11 (`docs/offline-content-plan.md` section 8) also, as `kind: 'film'`, a film's phone
  copy (an MP4, the only one a phone keeps) and its still picture, a guide's (`study@2`) and a
  dictionary article's (`dictionaryPart@1`), never a film with no phone copy; as `kind: 'words'`,
  LangQuest's copy of a picture on verses (`helpBook@1` `pictureFile`, UBS's); and, though no
  document names them, the recordings of the organization's shared key words as this phone's copy
  of the organization has them (`libraryFilesNamed`, `sharedRecordings`), as `kind: 'words'`, so
  each phone asks only for those its own copy names. Heads kept before name none of these:
  `NEARBY_HEAD_VERSION` is 5. A source book's (`sourceBook@1`) chapter audio by hash, as `kind: 'source'`,
  but taken only for chapters this phone's kept passages want and lack (`sourceAudioWanted`, from
  the sources' pass), within the sources' 1 GB share: never a stream-only source's, and never
  Bible Brain's. The pass indexes such a chapter offline too. The BSB's chapters are named by
  hash once `npm run library:bsb-audio` has hashed each MP3 (`library/bsb-audio.json`, which the
  seed reads); a chapter a phone downloaded by its address moves to its hash's entry and is
  recorded as the library's (2026-11-24, review item 19). Audio the web guide editor recorded as
  webm counts where a document names audio, never as a picture (item 21).
- **Named by address** (FIA's). `libraryLinksOf`, in the same heads: the https addresses of
  audio and pictures a guide names, as the app takes them along for a passage kept offline
  (`studyUrls`), never a film. Since 2026-12-11 an address beside a file the guide names by hash
  (FIA's guides since LangQuest keeps their files, a team's guide) is not one of them: that file
  goes by the hash of LangQuest's copy, checked, as any library file. A phone keeps them by address in its study folder
  (`study/studyFiles.ts`), so it lists the SHA-256 of each address it holds in `lib-held`, never
  the address, and asks for one with `file-ask` under that key, as group `link` with its address.
  No hash holds the bytes to it: they come on the teammate's word (Carl, 2026-11-24). They land
  under the address's name in the study folder (`nearbyStudyFiles.native.ts`), what a kept
  passage needs first and the rest only while the folder's spare room for files no kept passage
  needs lasts. Each is at most 8 MB, all of them not yet fetched again stay within that spare
  room, needed or not, and only bytes that begin as a picture or audio of the address's kind are
  kept (security review, 2026-11-24). The address is written down before the file takes its
  name. Each address is written down (`study-files:nearby`). What kept passages need has a room
  of its own besides the spare room, `STUDY_LINK_NEEDED_BYTES` (512 MB), and both are worked out
  each session from the files here, so one the folder's clearing deleted no longer counts (review
  items 22 and 23). Once online the phone fetches again from its address each one a kept passage
  needs, replacing the teammate's word, and lets the rest go once the wish list is whole (P12);
  one its source refuses goes.
- **Saying what is held.** When both Hellos name `library-files`, step 7 opens with each phone
  sending `lib-held`: the hashes of `libraryFilesNamed(library)` that its file moves say it
  holds (`reference.held`), sorted, at most `NEARBY_HOLDINGS_MESSAGE_FILES` a message and
  `NEARBY_HOLDINGS_MAX_FILES` in all. Of the other's it keeps only those its own documents name.
  A file named by hash is said to be held only if it is in the phone's record of where library
  files came from (`LibraryFileOrigins`, below). It keeps that list under the teammate's install
  key too (2026-12-01): `nearbyLibHeld:<org>/<language>` (`NearbyKeep.noteLibraryHeld`), the first
  `NEARBY_LIBRARY_KEY_CHARS` (16) characters of each key, one list a teammate, the newest in place
  of the one before, at most `NEARBY_LIBRARY_KEPT` (16) teammates, cleared at sign-out. A passage
  kept here later that lacks one of them makes that teammate worth a session (5.11, A phone's own
  reasons). Between phones that both say `lib-list` (2026-12-29) that list comes earlier in the
  session, on any link, and holds all the phone holds (15.35). When both Hellos also name `links-refused` (2026-12-01), the first `lib-held` carries
  `refused`: the keys of the addresses its documents name that their source refused, with when
  (15.21).
- **Asking.** After needed and review recordings and before backups, it asks with `file-ask`
  for those it lacks that the other holds, as group `reference` (the native hash check holds),
  then those named by address, as group `link`; a source's chapters last, after backups. Of a
  team's guide files, those its kept passages' guides name come first (`guideFilesWanted`, review
  item 20). Since 2026-12-09 every phone takes only the guide files and FIA files its kept
  passages need, as a phone under a cover (decision 171) did before, and a source's chapters
  only for chapters they want; a key-word list's audio (`kind: 'words'`) comes within the spare
  room, and not under a cover (docs/decisions/2026-12-09-guide-files-go-only-to-phones-that-keep-the-book.md).
  Since 2026-12-11 a `words` file a kept passage's download wants (`guideFilesWanted`: the
  recordings of the key words linked to its chapters, the pictures on them, and the shared words
  its language links to) comes as a guide's file does, under a cover and past the spare room too;
  and a film's copy and still picture (`kind: 'film'`) come only when a kept passage's download
  includes videos, last, with a source's chapters, after backups.
  On a join, when both Hellos name `join-work-set`, the inviter's `lib-held` names only the
  library files of the passages it gave the newcomer (`keptLibrary`, `libraryKeysOf`) and key
  words' audio, and the newcomer, whose app has not yet worked out what its passages need, takes
  all of them as its kept passages' (`lacking`'s `join`), outside the spare room. Since
  2026-12-11 (`docs/offline-content-plan.md` section 7) it takes only the kinds its person chose
  to bring (`joinIncludes`: a guide's files, by hash or by address; a source's chapters; key
  words' audio and pictures on verses; films): what they answered on a download's list on this
  phone, and until they have answered one, every kind but a source's chapters and films, the
  largest, which wait for the list the
  newcomer's Map shows after the join (`apps/mobile/src/map/JoinList.native.tsx`,
  `docs/reference-material.md`, After a join offline). Its book's
  chapters come before backups there, and its report says when backups begin
  (`files.backupsBegan`), which is when its screen offers Start now.
- **Serving.** A `file-ask` the language's recordings do not name falls through to a library
  file its documents name, in the format they say, only while it is here, is in the record of
  where library files came from, is not a teammate's recording marked here, and no `audio` row in
  any organization or stream on this phone names it (`EventStore.keptIdsAnywhere`), nor this
  language's file plan. The record (`LibraryFileOrigins`, a `library_files` table in the file
  ledger's database, security review 2026-11-24) holds a guide file fetched from the
  organization's guide files or uploaded from the guide editor, a library source's chapter
  downloaded with its hash checked, and a library file taken from a teammate. A redacted
  recording, another language's unsent one, or Bible Brain's audio never enters it, so a document
  naming one never makes a phone pass it on.
- **Landing.** With no nearby mark: no holdings entry counts it, and it never makes room by
  deleting. With less free than every file keeps, it waits and the rest go on, and the session
  says how many waited (`libraryFiles.short`; Share nearby: "Guide pictures and audio that did
  not fit"). Library files no kept passage of any language on the phone needs
  (`libraryFilesKept`: kept passages' guide files, as each language last listed them whole, and
  every source chapter the sources keep) are spare: a teammate's comes only within
  `LIBRARY_SPARE_BYTES` (256 MB) of them, and when the phone is short of room they go after level
  1 and before teammates' recordings (review item 24). A phone that cannot say treats none as
  spare. No `lib-held` says a file's size, so a file is asked for with what is left of its room
  as its `maxBytes`, and the radio refuses one bigger (`FILE_TOO_BIG`). That one waits too
  (`libraryFiles.short`), and its room, the spare 256 MB, the study folder's spare room or its
  512 MB, takes no more that session (`NearbyFileMoves.tooBig`, `NearbyStudyLinks.tooBig`), since
  the room left is then smaller than a file: before (Carl, 2026-12-02), a phone let in offline
  was refused 258 of its teammate's library files one ask at a time and counted each as failed,
  with 15 GB free. One over the most any file may be (50 MB, or 8 MB by address) is still a
  failed file and leaves its room as it was.
- **Ahead of time** (review item 20). A team's own guide's files, named by hash, are fetched for
  kept passages while online (`study/guideFilesAhead.ts`), counted among the passage's study files
  so it is not called ready without them, and an open guide shows a picture or plays audio that
  arrives without being reopened (item 25).
- **Report.** `report.libraryFiles`: how many this phone said it holds, how many of the other's it
  could use, and how many it got and served. Field diagnostics record them (`libHeld`, `libTheirs`,
  `libGot`, `libServed`), and the documents a session topped up (`docsKept` and the rest).
- **On screen** (2026-11-24). Share nearby counts what came, apart from recordings, only when any
  did: "Guide pictures and audio, and Bible audio, received" (`guideFilesIn`; from 2026-12-08 the
  words name the Bible audio a library source's chapters bring, which this count always included),
  and "Guides, notes and Bible text received" (`docsIn`, the documents a session topped up,
  2026-12-08). Since the documents come at a session's end (In the order of what matters), their
  line is what moves then: it counts each as it is kept (`LibraryDocsAsk.onKept`), so the session's
  last minute does not look stuck after the recordings. A starting copy carries none, but
  since 2026-11-24 the join's link brings them after a whole copy when both phones run a build
  from then (`join-exchange`, `library-files`). So Let someone in once the person is in
  (`letInGuideFilesLine`), and the new phone's progress screen once the copy is left to finish
  or whole (`joinGuideFilesLine`), each say in one line that guide pictures and audio come
  later, in a Meeting with a teammate (from 2026-12-08: not "over Wi-Fi", which people cannot
  see; a Meeting always brings them, and Automatically between two Android phones may bring
  them sooner), only when none came on
  the link: the session did not end done, or its library files step moved none
  (`letInGuideFilesWent`, `joinGuideFilesCame`). While the copy comes the progress screen says
  nothing of them, since they may yet come on the link. When some came, neither says anything:
  any the inviter's phone did not hold come in a later session, as for everyone (review of
  2026-11-24, item 2).

**Where the readers disagreed, and what was decided.**

- **Vector.** Carl chose a batch counter, so `since()`, global clock order and the
  `events_stream_hlc` index go. Pages are batches, which needs one signature check per
  page and no index over everyone's log. The security review then keyed it by the signer's
  install key and counted only whole batches, for the reasons in section 5.3.
- **Restamps.** No epoch in the node id, since clock code stays as it is, so the door
  keeps its `nodeId === deviceId` check.
- **Flag carrier.** `get_user_state`, not `my_organizations` and not a daily call:
  `useGlobalViewer` already reads it on every `OrgWork` mount and token refresh.
- **Chain shape.** `checkChain` with an injected `Verify`, over a list of checks for the
  caller to run, since a synchronous verify wraps into an async one, with kinds `worker@1`
  and `invite@1`. The domain prefixes come from the other design.
- **Who connects.** The lower device tag, over install ids, which a scanner cannot see, or
  salts, which rotate. A time-out covers phones that can only scan.
- **Summary contents.** Counters, not a hash of every file name, for the reason above.
- **Hashing on a phone.** `@noble/hashes`, over `digestStringAsync`, because a batch would
  cross the bridge 200 times. Its speed under Hermes is unmeasured, and `sha256` is an
  argument, so it can change.
- **Sealing on the pipe.** Native `secure` on every link, over sealing in JavaScript on
  the pipe, so there is one wire format and no bulk crypto in JavaScript.
- **The room's loop.** `packages/sync`, over the fleet or a hook, so the fleet runs the
  app's code.
- **Platform stubs.** A plain stub with `.android` files, over `.web`, which would ship on
  iPhones.
- **Join route.** A Worker route shared with the relay, over the Edge Function, which
  cannot import core and stays as it is for store builds. `sessionSafeFetch` needs no
  exemption.
- **Upload bar.** It counts teammates' recordings, over leaving them out, because section
  12 already settled it. Carl sees it when it ships.
- **The module's off switch.** There is none. Keeping it out of `app.json` does nothing,
  because autolinking finds it.

**What building phase 1 found in this contract** (2026-11-07). Nothing above is changed by
these; they say where the code differs from the text or what the text left out.

- `choosePartner` takes a third argument, `{ waited }`: the time-out that lets the higher tag
  connect after waiting, which the text describes as "calls it again with connecting allowed".
- `NearbyRoom` takes more than the list under Find gives: `radio`, `crypto`, `keys()` (the
  newest generation and its `floor`), `facts` (the summary after signing, peers, known keys,
  what each side lacks, the revocation list), `openSession`, `find` (`FindTunables`),
  `tunables` and `report`, besides `idleLimitMs`, `waitLimitMs`, `runLimitMs`,
  `stopWhenLevel` and `radios`.
- `NearbyRadio` has no way to take down a group hosted for an abandoned attempt, no way to
  stop scanning while it keeps advertising during a session, and no signal that an opening
  passed, which rotation needs so that it holds the salt while a session opens. Phase 3's
  native work must add all three.
- The manifests a signer has stored have a budget of their own,
  `NEARBY_BUDGET.maxManifestBytes`, 50 MB, beside Carl's rows and bytes, which are unchanged
  (decision 214).
- A nearby undo of an unbound target holds its slot until delivery settles it.
  Section 5.7's prose says "the sweep or delivery"; the table there stands as written.

**What building phase 3's steps 1 and 2 found** (2026-11-07).

- A holdings entry carries a signed `hold`, the owner's row, and its text is version 2 with a
  new prefix. Without it the tie-break made a phone with the row off and the lowest key keep every
  file, even those teammates with the row on hold. The wire was free to change, since no store
  build has signed version 1.
- The marks, level 2, shedding, the wanted list and the third worker sit behind the nearby
  entries (`nearbyMarks.ts`, `nearbyFiles.ts`, `nearbyHoldings.ts`), not in `fileLedger.ts` and
  `blobs.ts`, because the web bundle had no room: every client carries only `LanguageSession`'s
  options, the own-file counts and `holding`, and the multi-list `reclaim`.
- The third worker is per language session. `NearbySession` hands its file step to it through
  `NearbyFileMoves.take` when given one, and fetches one by one itself otherwise (the fleet).
- `mayUpload` leaves only teammates' files off the upload list. Leaving a person's own off as
  well would bring their sign-out count to zero while their recordings sat unsent.
- A choice not known yet asks as the row off would, five passages of review, and sheds nothing.
  A phone that cannot read holdings counts no copies and sheds only what the server has.

## 6. The delivery phase

A phone that reaches the internet sends its signed nearby events to the server on their
authors' behalf, and uploads every file it holds that the server lacks. One trip to town by a
phone with "Hold teammates' recordings" on sends the whole team's work, and a lost phone's work
survives on teammates' phones, its recordings on those with that row on or holding the last known
copy (section 5.6). This is a requirement,
so partners get the first release only with this phase (section 7).

- **Route.** `POST /api/relay` on the Worker checks the caller's token, that the caller
  may read that language (`can_read_stream`), and each batch's chain, signature and event
  digests (section 5.12), with expiry skipped. If the caller may not, the batch is refused
  with a reason the phone keeps and shows, and the signed events stay for a later try: after a
  minute, then 5, 15 and 60, the batch waiting out of the way of the others until then
  (`REFUSED_WAIT_MS`, 2026-12-11; before, it went whole at every sync). Sync now tries at once. It
  does not check `org_features`, because the flag gates only the way in (section 5.10). It
  makes one call per author and signer's key, at most 500 events each, because `append_events`
  requires `actorId` to equal the caller and raises above 500, and `relay_append_events` takes one
  key, so a request mixing authors gets
  separate transactions and partial success. It answers per event `{ id, accepted,
  serverSeq, reason }` with `append_events`' own reason strings, so `rejectCodeOf` reads
  them. A missing secret or a database behind the Worker (`PGRST202`) answers 503, which
  the phone takes as "not yet", since Supabase, Cloudflare and EAS each deploy on their
  own.
- **A lost phone.** One service-role function, `revoke_install_keys(p_profile, p_by)`, sets
  `revoked_at` and `revoked_by` on that person's unrevoked `install_keys` rows and adds them
  to the revocation list (section 5.12), in one transaction, and ends every session of the
  person's, so a taken phone still signed in cannot answer `{ revoked: true }` with a new key.
  Each caller signs the person in again afterwards on the phone they hold. It is idempotent,
  and three things call it, beside `suspend_account`, which revokes a suspended person's keys
  through the same body (`_revoke_install_keys`):
  - `take_sign_in_code_v2`, when a code with `lost` is taken, for a looked-after account, and
    `take_sign_in_code`, an older build's password branch, the same way.
    `issue_sign_in_code_v2` only stores a flag on a code, and nothing happens until that
    code is used. Looked-after accounts hold join passes (Carl's answer 18), so this is how an
    inviter who has no email stops a taken phone's pass. It is the flow a helper already has,
    acting at that person's own sign-in, and adds nothing to any screen.
  - Forgot password's New password step (decision 200, flow G), through a new choice, "A
    phone of mine was lost or taken". `password-reset`'s `choose` takes an optional `lost`,
    which old builds never send, and calls the function before setting the password, so a
    failure can retry. Setting a password already ends the account's other sessions. The
    authority here is the mailbox, not a session, so a taken phone cannot use it against its
    owner's new phone. More settings gets a row, for email accounts, that only sends that
    link. If the mail app on the taken phone is signed in, no design here helps. The choice
    is opt-in, because revoking on every forgotten password would refuse newcomers that
    person let in, and the warning beside it says so (section 14.3).
  - A staff command that lists and revokes a person's keys, beside `org-feature`, which also
    ends their sessions as `global_viewer_revoke` does, for someone who cannot reach their
    email. It lists each row's counts against the cap below, and has `raise` for its limits.

  No admin can revoke a member's phone on this branch: New password and staff only (Carl's
  answer 23), with no admin action and no new screen for it. So a detained person, who cannot
  take a code or read their email, depends on staff.

  The phone that did this makes a new key at its next certificate call (section 5.12).
  Only the named person is revoked (Carl's answer 20). A lost mark names a person, not a phone,
  and revoking every row with that key would refuse an innocent person on a shared phone still
  in use. So the list holds `(key, person)` pairs, and on a shared phone that was taken, the
  rows of the others stay good although the private key is gone for all of them. There is no
  third helper question in the first release, and section 13 has the follow-up. Phones never
  learn of a revocation directly from the server, so a team that has met nobody who has been
  online stays exposed.
- **Earlier work is accepted** (Carl's answer, 2026-11-06). Events dated before
  `revoked_at` are accepted and later ones refused, per event, in `relay_append_events`,
  using the wall part of `hlc`. Refusing everything would fail purpose 2 in the most
  common case, a phone that was simply lost.
- **What that rule does not do.** Setting a phone's date back is enough to date new work
  before `revoked_at`, because `HlcClock.next()` keeps the last wall when the clock is
  behind, and whoever made a key dates events as they like. The author's daily allowance
  does not bound this: `_append_allowance_refusal` counts per event day, with the day held
  between the account's creation and today, so a key holder gets 20,000 events and 100 MB
  for every past day of the account's age, about 7.3 million events a year, the same bound
  decision 169 accepts for any account. All they need is some reader's token. A redaction
  is one event per target and adds to the same log, so it is no practical remedy at that
  scale, and what stops a flood is removing or suspending the author. So the date rule
  protects a lost phone's earlier work and does not stop whoever took it. Hello's refusal,
  on phones holding the list, is what stops a taker (section 5.5). Keys that are never
  revoked, such as an email account's with nobody using the new choice, and other people
  on a shared phone, stay at decision 169's rate.
- **A cap on a revoked key** (Carl's answer 16). So that 7.3 million backdated events cannot
  take 2 GB phones out of service for a language, a revoked `install_keys` row may add 50,000
  events and 100 MB through the relay. A month at the 99th percentile day is 34,500 events, and
  50,000 redactions take an admin three days. There is no closing date, because a date would
  override answer 4's wording and add nothing to the volume limit. Work under a key that a stolen
  token registered is accepted up to this cap too, since refusing all of it would narrow answer
  4. The check runs in `relay_append_events`, for a row with `revoked_at` set, last before
  `set_config`:
  1. Lock the row (`for update`), only when `revoked_at` is set, so ordinary delivery takes no
     lock. Each call has one key, and takes it before the stream's lock, so calls cannot deadlock.
  2. Walk the events still standing, in order. An id already on the server passes uncounted, so
     several carriers count once. Otherwise an event costs 1 event and
     `octet_length((ev->'payload')::text)`, the same size the daily allowance counts.
  3. Add to `after_revoked_events` and `after_revoked_bytes` only what `append_events` took: answers
     `accepted`, with no reason `duplicate`, so an event it refuses never uses up room for a later
     one in the same call. When everything standing fits even if all of it is taken, one call
     takes it. Otherwise `append_events` is called once per event, and an event that would pass
     either limit of what has been taken so far is refused alone with `may not emit <type>: this
     revoked key has reached its limit`, which `rejectCodeOf` reads as `NOT_ALLOWED`.

  A refused row is listed on the Sync screen with Try again. A thief who goes first can use up
  the cap and get the real work refused, so staff can raise that one row's limit with
  `install_key_limit_raise`, and Try again then delivers it. That is the remedy, and until
  someone notices, real work waits as `rejected` on the phones that carry it.
- **Append as the author, not as the service role.** `append_events` skips its per-account
  checks (size, reserved ids, allowance, what someone may grant) when it has no caller, so
  a relay through it directly would bypass them. A thin new function,
  `relay_append_events(p_author, p_key, p_events, p_client_version)`, does this in order:
  it raises 42501 if `caller_id()` is not null, before anything else; it answers a refusal
  for every event if the `(p_key, p_author)` row is missing or if
  `auth.users.banned_until` is in the future, since a ban lives only there and Auth
  enforces it when issuing a token; it applies the revocation rule above; it refuses
  `v1.Redacted` and far-ahead stamps per event (below); it refuses `_org` and `_person`
  streams; it applies the cap above; it calls `set_config('request.jwt.claims', ..., true)`,
  local to the transaction, with the author; and it returns `append_events`' result, with the
  refusal of an undo whose departure the server lacks rewritten to `departure not here yet`,
  after counting what was taken against the cap. It does not restate those
  230 lines, and `append_events` itself changes only for the `by:` rule (section 5.4), so old
  builds keep their results (decision 152). `v1.ExternalValueSet` is refused because the
  caller is then not null. The function must be revoked from every role but the service
  role, because new functions default open to every API role. It counts against the
  author's daily allowance (decision 169).
- **No redaction by relay.** `append_events` allows a redaction on a language stream to
  anyone holding `manage_structure`, which includes every Coordinator, and a redaction
  cannot itself be redacted. So someone holding a Coordinator's copied key could sign
  batches of `v1.Redacted`, post them with any member's token, and take the team's work
  off every phone for good. A stolen key's other events can still be redacted, but these
  could not be undone. The relay refuses `v1.Redacted` by name, per event and before
  `set_config`, with `invalid payload: a redaction is not relayed`, which reads as
  `INVALID`, so no Try again retries it for ever. No honest batch holds one, because the
  door, the sender and `shouldClaim` refuse it. Redactions still take effect from
  `remove_content` and an author's own push.
- **A stamp too far ahead.** `CLOCK_AHEAD` alone would never settle an event stamped 2035:
  the server neither accepts nor refuses it, the sweep keeps it because it is signed, and
  every phone stays on the slow checkpoint path until that date. So the relay refuses a
  stamp more than a day past server time, with `stamped too far ahead: <date>`, a reason
  `rejectCodeOf` does not read as clock ahead. The limit sits beside
  `clock_ahead_tolerance_ms` in `server_config`, so it needs no app update. Only the relay
  does this. An author's own push still gets `CLOCK_AHEAD`, and restamps as today.
- **An undo that arrives first.** `may_emit` gives an undo of a departure the server lacks
  only the plain privilege, on the premise that it changes nothing. With nearby, a
  translator holding Carla's override from a batch could push an undo before the override
  lands, and it would then read as undone for good. A migration restates `may_emit`: an
  undo of an override, or of a departure the server does not have, needs
  `override_checkpoints`. Holders keep today's result. So an honest undo of a teammate's
  unsent set-aside is not lost, `pushNow` in new builds holds back a `v1.DepartureUndone`
  whose departure is on this phone and unconfirmed, and pushes those rows once more after
  delivery in the same `syncNow`. An old build on a shared phone can send one person's
  undo before another's set-aside, since `pushNow` filters by actor. That is now refused,
  and Try again recovers it. Decision 97's amendment says so.
- **Which version gate applies.** `p_client_version` is the delivering phone's
  `CLIENT_PROTOCOL_VERSION`, so `require_client_version` gates the caller, as in a push,
  and says nothing about who wrote the events. A below-gate build's signed work is
  accepted when a current phone delivers it, as it already is when its author updates,
  because offline teams and lost phones are why delivery exists. A bad but valid event is
  dealt with by redaction. LQ001 from the relay comes back as a whole-request answer that
  the phone reads as `ClientTooOldError`, leaving every row `nearby`, never `rejected`.
  Delivery joins `SENDS` in `syncGate.ts`, so a carrier below the store minimum can still
  deliver, which matches decision 154's reason. If a per-build stop is ever needed, it
  gets its own setting, not `min_client_version`.
- **Order in `syncNow`: push, deliver, pull, attest, sweep.** Delivery comes before the pull.
  While any nearby row exists `takeCheckpoint` stays on the slow path, where `shed` and
  `compactGuard` do not run, so a month-long catch-up pull in town would hold everything
  in memory on a 2 GB phone, which is what decision 143 exists to stop. It also means
  events go first.
- **Per author, oldest clock first.** `deliverNearby` takes `nearby_batches` per author,
  by `first_hlc`, and events in clock order within a batch, as `pendingPage` does. Paging
  by id could get a withdrawal refused because its target is not on the server yet
  (`may_emit`), and that refusal is final on a phone carrying a lost author's work. Each
  batch's verdicts are saved before the next is sent, and any verdict that marks a row
  `rejected` refolds. A row held only by a claim is never delivered. At the start of each
  `deliverNearby`, rows refused as too far ahead whose stamp is now within a day of `max(wall,
  last hlc)` go back to `nearby`, so the server takes them when their date comes.
- **Files.** Events go first, because they are small, so a slow link still gets the record
  up. Files then go as they do today (`uploadWorkOf`). So that any phone can carry,
  someone who only views may upload a file by naming an accepted event: the `x-named-by:
  <event id>` header on the PUT asks `blob_named_by(p_name, p_profile, p_event)`, which is
  true when the person holds any privilege there, the language is listed, the event with
  that primary key is in that stream, is not server-only and is not redacted, and its type
  names the file under exactly that name. `v1.BlobStored` records only hash and size, so a
  recording's bytes PUT as `H.wav` when phones ask for `H.m4a` would count as safe on the
  server, and level 1 would free it from phones with no object to fetch back.
  - **What names a file.** Not a search of the payload's text. A SQL `_event_files(type,
    payload)`, held to a core `filesNamedBy(event)` by `scripts/record-parity-sql.ts`,
    returns `(hash, format)` for events that make a reference and no others:
    `v1.RecordingAdded` cards (`format`, default wav), `v1.ReviewRecorded` artifacts
    (`format`, default wav), `v1.CardCleanUpSet`'s `cleanedHash` (`cleanedFormat`), and
    the voice note fields of `VOICE_NOTE_FIELD`, with their format from the
    `audioformat:<hash>` row, otherwise m4a. Nothing else names a file: not
    `v1.TakeComposed`'s `cardHashes`, not `v1.CardVerseSet`, and not free text. A phone
    picks the event to name with the same helper, a live one that makes the reference, and
    a pruned row is gone.
  - **What it costs.** A primary-key read of the event, one `events_entity_idx` read for
    `audioformat:<hash>`, and one `events_type_idx` read for a redaction, as `_content_events`
    does. Neither scans the stream. A removed version's parts stay named by its unredacted
    `v1.RecordingAdded`, so this stops redacted voice notes and artifacts and not a removed
    version's audio, which is unchanged from today (decision 16 as amended).
  - **Repair, for writers too.** A writer passes `blob_access` and names no event, and a
    supported build's PUT has no header, so `blob_named_by` cannot hold them. So
    `reconcileBlobs` compares each object's format with `referencedBlobs(state)`'s, and on a
    mismatch with no object at the right key, copies the bytes across (idempotent, since the
    `BlobStored` id is hash plus size), and `missingHashes` compares the full name, so a run
    reports `partial` until it is repaired. The bytes never leave R2, so the worst case is a
    day of failed downloads.

  It also covers a viewer who pulled the event and got the file from a teammate. The
  server has no idea which files an event names without this, since references are worked
  out by folding. It bypasses `cachedBlobAccess`, which remembers per person and stream,
  so one allowed file would open the whole stream for 60 seconds. Global Viewers hold no
  privilege, so they are not let in.
- **Attribution holds.** The event keeps its author, device and id. When the author's
  phone pushes later, the server answers `duplicate`.
- **Authors with no account yet.** A newcomer's batch carries their chain (section 14).
  The relay treats it as the join route would, through the same `accountFromChain`: if the
  pass still allows it, it makes the account with that id and applies the events as the
  author. If not, it makes no account, and each event gets `NOT_MEMBER` rather than a
  missing key row's refusal, so a teammate's copy keeps its Try again for when the author
  is let in. The manifest's signature is the proof of key. Only the phone holding the key
  can sign in to that account later, until that key's first session (section 14.1).

A verdict has to say which refusals are final, or a lost phone's work is dropped for a
passing reason. The signature covers `hlc`, so a relaying phone cannot restamp.

| Verdict | What the delivering phone does |
| --- | --- |
| Accepted | Writes the row `confirmed` with its `serverSeq`, as `pushNow` does. |
| Accepted, reason `duplicate` | Leaves the row nearby, and the pull or sweep settles it. The duplicate branch of `append_events` compares only organization, stream, actor and type, so this copy's clock may differ from the server's, and confirming it would leave the fold wrong. For the same reason the pull's comparison (section 5.4) also runs on a phone that has ever restamped: its own restamped push can come back `duplicate` once a teammate has delivered the older copy. Delivery keeps the ids so answered, by batch, and sends them no more: on a carrier whose pull is behind, the server's copy is past its cursor, so the sweep cannot settle it until the pull gets there, and sent again each sync those batches would use up its 25 and keep later ones, perhaps a lost phone's work only it holds, from going at all. A batch left with nothing to send is not counted. |
| `CLOCK_AHEAD` | Leaves it nearby, and tries again later. The server's check passes once real time reaches the stamp. Only a stamp within a day gets here. |
| `stamped too far ahead` | Marks it `rejected`, keeping its `via`, with a reason naming the date, and refolds. So it leaves every register, `unconfirmedCount` falls and memory sheds again. A pull still overwrites, so an honest author's restamp arrives under the same id, and the row goes back to `nearby` on its own once its date comes. Until then a refused row's file is not wanted by other phones and is freed first under space pressure, so a lost phone with a far-ahead date can lose that audio. The decision entry says so. |
| `departure not here yet` | Marks it `rejected`, keeping its `via`, as push does for `NOT_LISTED`, so it leaves the fold and does not hold the slow path. Sent again once this phone holds that departure as delivered or pulled, including at the end of the same delivery. A departure that never lands costs one read per sync. |
| `NOT_LISTED` | Leaves it nearby, and tries again later. |
| `NOT_MEMBER`, `NOT_ALLOWED` | Marks it `rejected`, keeping its `via`. It is listed on the Sync screen, whose Try again moves it back to `nearby`, for when the author's membership has changed, or staff have raised a revoked key's limit. |
| Anything else | Marks it `rejected`, keeping its `via`, with the reason. |

This closes the gap in section 5.7 for any phone that reaches the server.

This amends decision 11 and PLAN.md section 9: an event comes from its author, or from a
phone holding the author's valid signature, unless it is a redaction.

## 7. Phases

**Everything merges once, at the end** (Carl's answer, 2026-11-06). Phases 1, 2, 3, 4 and
6 are built in that order on this branch. There is no phase 0 first. One real-phone test
of the whole branch takes its place as the gate, and then there is one merge. Nothing is
merged by an agent.

Each phase is committed on the branch and pushed to a draft pull request at its end, so CI
runs what this machine cannot: SQL, the web tests and the Kotlin. It ends green on `npm
run guardrails` here and on the `gate` job in CI. Only a person merges, and only after the
gate.

**Before any phase.**

1. Run `security-review` on sections 5.5 and 5.12 (the list is in 5.5).
2. Land the contract as one small commit: `NearbyLink`, the opening, the wire messages, the
   manifest, chain link kinds, the vector's meaning, the Find payload, the generation hash, and
   golden vectors.
   Sub-agents start after it. Those touching `syncClient.ts` or `types.ts` go one at a
   time.
3. Sub-agents share one small machine: whole-repo runs (typecheck, coverage, guardrails)
   go behind one lock, targeted test runs use 2 workers, `TMPDIR` is on the real disk, and
   no worktree goes under `/tmp`, which is a RAM disk.

**CI.** `guardrails.yml` has no Android step today, so `build_android` is the first
compile, after a merge, and a failure stalls every Android merge. A new required job,
`android-native`, runs when `apps/mobile/modules/nearby-link/**`, `apps/mobile/package.json` or
the root `package-lock.json` changes (Carl's answers 3 and 22): `expo prebuild -p android
--no-install`, then `./gradlew :nearby-link:compileReleaseKotlin
:nearby-link:testDebugUnitTest :nearby-link:lintDebug`. It goes in `gate.needs`, and in
`JOBS` in `scripts/ci-scope.mjs`, with an `android-native=` output. Two rules and the fallback
for unmatched files say `JOBS` today to mean every job, so they get a new constant, `SHARED`,
holding the three they run now, or a change to core or a script would compile Kotlin.

The first rule that matches a file still decides alone, and nothing adds two rules' jobs
together. So each new rule lists all its files need, and both go directly before today's
dependency rule, which matches any `package.json` and would otherwise take them first:

| Pattern | Jobs | Why |
| --- | --- | --- |
| `/^apps\/mobile\/modules\/nearby-link\//` | `[...APP, 'android-native']` | Its files keep the browser jobs they would get from the `apps/mobile` rule, and a `package.json` of its own runs the job too. |
| `/^apps\/mobile\/package\.json$\|^package-lock\.json$/` | `[...SHARED, 'android-native']` | They keep the three jobs the dependency rule gives them today. |

Another package's `package.json` still falls to the dependency rule and compiles no Kotlin. The
root lockfile moves with any dependency anywhere, so the job runs on those changes, on purpose,
because they can move `expo-modules-core`, which the module compiles against. A nightly run, a
manual run and a scope error run every name in `JOBS`, so something else that breaks the Kotlin,
such as `app.json` or the job's own workflow, shows by the next night. This amends decision
150's list. That GitHub's runner has a suitable SDK is unconfirmed until the first run.

**Phase 1: the model, no radios.**

1. Fix the two existing bugs, each from a failing test and in its own commit:
   `KeptLanguage.split` on the slow path, and the malformed clock at the pull (section
   5.4). They depend on nothing nearby.
2. Core leaves, none depending on sync (section 5.12), `nearbyGenerations` among them. Negative
   paths tested as they land, because core's coverage thresholds apply to the whole folder.
   `nearbySigning` lands now with fake sign and verify, because `NearbySession`'s pages contain
   signatures.
3. Status and store, on both stores: `nearby`, `via`, `nearby_batches`, `nearby_attests`,
   the `WriteBatch` fields and the required reads, with contract tests.
4. `SyncClient`, with the two checkpoint gates first, so no test can ever write a nearby
   row into a checkpoint. Then bound ids (`newCommandId`, `idAuthor` and the lint rule), the
   `requeue` exclusion, `signUnsigned`, `receiveNearby` with its budget, the vector and
   manifest in one commit, the pull's comparison and refold, the inspect count.
5. The sweep with `Transport.knownEvents` optional, on `FakeServer`, `shapeTransport` and
   `SimDevice.observed` together, because a missed list silently disables it.
   `known_events` itself comes in phase 2.
6. `NearbySession`, with `you-first` and the hand-on, `NearbyRoom` with its stop options,
   `choosePartner`, `memoryNearbyPair`, `fakeSigner` and a fake attester, in the `./nearby` entry.
7. Fleet scenarios: a village month, a wrong date, five in a room, a lost phone asserting
   survivors only, one phone back with a newer generation. `nearbyConverges` as an async
   property. Parity in `keptLanguage.test.ts`. Read load and fold times on the village scenario before going
   further. Decision entries, amend 60 and 104, and `status` values in PLAN.md section 7.

No user-visible change. The door's privileges come from `privilegesOfFixedRole` in the
fleet, which has no organization stream.

**Phase 2: identity and the flag.** JavaScript and server only. It does not ship by update
on its own, since everything merges once, but it needs no native code, so CI can run all
of it with no phone.

1. `checkChain` in core with a fake verify, including two-link checks and `orgSeq`,
   because the Worker imports it. `peopleWithChains` with its one-link rule, because a newer
   certificate decides from this phase on (section 5.5).
2. One migration, in one commit with the `SupabaseTransport` call: `org_features` with
   staff functions (`feature in ('nearby', 'nearby_join')`), `install_keys` with the cap's
   columns, `install_key_revocations`, the discovery chain and its generations with
   `_discovery_generation` and a golden vector against core, certificate facts, `known_events`,
   the `get_user_state` fields, and the `by:` rule in `append_events` with `test:old-sync`
   green. Smokes, the `SMOKES` list and `surfaceSmoke` loops, and the delete-account
   check. This SQL first runs in CI, so keep it close to `org_importers` and
   `pull_events`.
3. The Worker routes for certificates and attestations, with injected deps, answering 503
   with no secret and on `PGRST202`. Real Ed25519 tests on Node, plus one sign and verify
   under workerd, since the root of trust depends on it and nothing here has run it there.
   `scripts/org-feature.ts`, the key script, `secrets.mjs`, wrangler vars in both places,
   public keys in env files.
4. The app last: `src/server/nearby.ts`, Android-only key making and storage, the flag
   read beside `useGlobalViewer`, `useNearbyIdentity` after an organization pull, writing the
   generation entries, the door's lookup with real sign and verify. `@noble/curves` and its
   facts. Decision entries, amend 53, 152 and 168, and the Device IDs answer.

`Ed25519` speed under Hermes is unknown. Manifests keep it to one check per batch, and the
first real number comes from the branch APK.

**Phase 3: the link and the screen, experimental.**

1. The space pipeline, with no native code (section 5.6): the hold choice in `wantedFilesOf`,
   `nearbyShedOf`, and a backup going when the server confirms it. PLAN section 14 and decision
   60 amended.
2. The third worker on `fetchFile`, the nearby `.part` name, own-file counts in `unsent`
   and `pendingUp`, `holding` in the status store.
3. The `android-native` job first, with its two `RULES` entries and `SHARED`, so the Kotlin is
   compiled from its first commit. Then `wire.ts` and test vectors, pure Kotlin classes with
   JUnit, radio classes with `scanKeys` and `onFormSalt`, the module manifest with `uses-feature`,
   `requireOptionalNativeModule`, text guards over the Kotlin, `playDeclarations.test.ts` extended
   for module manifests. Every tunable is an argument from JavaScript.
4. The app: the `.android` adapter, the permissions model, `useNearby` with the
   `radiosMayRun` gate, `useAppCovered`, `NearbyCoverNotes` and the idle stop, the disguised
   phone's limits, warning and words in `src/disguise/i18n`, the hold row and `holdChoice` from
   `useNearbyIdentity`, the screen, flow edges,
   the parity and flow lists, 16 catalogs, help, the PLAN section 13 row, demo-parity, the
   History line. The `carried` profile in `eas.json` goes in here (section 14.4). Run
   `guardrails --web` and `expo export -p android`, which needs no SDK and proves Metro
   resolves the sync subpath for the first time.
5. Diagnostics: the migration restated with the schema, the facts, the privacy page,
   `diagSignals`, the smoke. Decision entries, amend 92, 150, 165, 166 and 171. Say which
   Play answers change.

**Phase 4: delivery.** Section 6. No native or pipeline work.

1. SQL: `relay_append_events` with its guard before `set_config`, per-event revocation, the
   cap, its refusals of `v1.Redacted` and far-ahead stamps, `banned_until`, `may_emit` restated,
   `blob_named_by` and `_event_files`, `revoke_install_keys`, `install_key_limit_raise` and
   `take_sign_in_code_v2`. Run
   every `grantsSmoke` refusal through it, and every type the door refuses by name. Add a
   smoke for an event holding NUL, which is believed to fail a whole call in `jsonb`; nothing
   has run this.
2. The Worker's `/api/relay` with its literal route in source, `x-named-by` on PUT, the
   `reconcileBlobs` repair, `password-reset`'s `lost` and the staff command.
3. Sync: `deliverNearby` between push and pull, `pushNow` holding back an undo, and lifting
   `mayUpload` for named files. The same three by-hand lists for the fake.
4. Scenarios: carry, town, and a lost phone asserting the server has everything. The phase
   4 clause in `nearbyConverges`. Decision entries, amend 11, 97, 152, 154 and 200, and PLAN
   section 9.

**Phase 5: iPhones.** After the first release. Sharing between an iPhone and an Android and
between two iPhones comes first; joining offline on an iPhone is optional and comes last
(Carl's answer 25). It merges before its real-phone test, which runs on the store builds
(answer 28).
The protocol stays at 1, so the carried file's name does not change: a new link kind is
named in `arrange`'s radios, whose fields older phones drop when they do not know them
(`nearbyWire.ts`), and a plan offers it only when both phones name it. What an iPhone can
do decides the design:

- **Find.** It scans and connects as any phone does, but it cannot send the scan response.
  Apple's documentation for `startAdvertising` gives an app 28 bytes of advert for service
  UUIDs and a scan response for the local name only, and puts a UUID that does not fit in an
  overflow area that only an iPhone scanning for that exact UUID sees. Find's UUIDs change
  with every salt and `r`, so nobody could scan for them. So an iPhone advertises the advert
  alone, and serves the same GATT service under it. A phone that hears a teammate's advert
  with no scan response (`onAdvert`) knows it only by its salt until Hello: no tag, summary
  or echo. It still echoes that salt, so an iPhone can check an Android's echo and connects
  to an Android only once echoed, as Androids do. Reading anything more would take a
  connection before the echo, which is what the echo exists to stop (section 5.12, The
  echo). An iPhone cannot choose when its Bluetooth address changes (reportedly about every
  15 minutes), so on an iPhone salt and address do not change together, and two salts can be
  linked through one address. The decision entry says so.
- **Move.** An iPhone has no Wi-Fi Direct API and no way for an app to host a network. It
  joins one by name and passphrase (`NEHotspotConfiguration`, with `joinOnce`), after a
  system prompt each time. It sends `radios: { directByName: false, band5: false, hotspot:
  false, joinHotspot: true }`, and `arrangePlan` already has an Android host a local-only
  hotspot for that. Between two iPhones a new link kind, `awdl`, uses Apple's own direct
  Wi-Fi: the host opens a Network framework listener with `includePeerToPeer`, as a Bonjour
  service under a one-time name it sends in `host` (as `ssid`), and the other connects to that
  name. The service type is fixed in `Info.plist` (`NSBonjourServices`), and is on the air
  only while a link comes up, as Android's `DIRECT-` name is. Anyone could connect to it, so
  the host gives each connection in turn as a hotspot does (`nextLink`), and only the one that
  proves the attempt's keys becomes the link. `arrangePlan` offers `awdl` only when both
  phones say `awdl` in their radios. An iPhone also says `joinDirect`: it can join an
  Android's Wi-Fi Direct group as a plain client, by name and passphrase, which is faster
  than the hotspot and is tried first; the real-phone test says whether it holds, and a
  tunable turns it off. Not MultipeerConnectivity (section 4). Wi-Fi Aware (iOS 26,
  iPhone 12 and later) is worth another look once it has matured, as a link to Androids that
  have it. Failing all of these, events move over Bluetooth while audio waits, as today.
- **Androids must hear iPhones too.** Only the phone with the newer discovery key can hear
  the other, so it starts the session (section 5.12, Generations), and a new generation
  comes at least every 90 days. An Android ahead of an iPhone hears nothing today, because
  `FindMatcher.hear` drops a matching advert that has no scan response, and the iPhone
  cannot match the newer advert, so the two cannot meet until the iPhone reaches the server.
  So `hear` hands up a matching advert alone (`onAdvert`), and the room echoes its salt.
  That is Kotlin, so an Android store build, and it moves the Android fingerprint, which
  makes a carried build (decision 246).
- **Who connects.** A phone heard by its advert alone is in the room under `@` and its salt.
  An Android leaves such a phone on its own generation to connect, since it can check the
  Android's echo, and only echoes it. Heard under an older generation, it cannot hear the
  Android, so the Android offers answer 21's tap and connects after it. An iPhone cannot get
  an echo from another iPhone, or from an Android without the change, so after a while it
  shows "A teammate may be nearby", and one tap covers every such teammate until the screen
  closes (answer 26). The while is a minute (`tapAfterMs`) where an echo may yet come, and 10
  seconds (`tapAfterAloneMs`) for an iPhone hearing another iPhone by its advert alone, from
  which none can: in the first real-phone test (2026-11-19) people left after 30 to 60 seconds
  before Connect showed. A phone that echoed earlier in the run waits five minutes from its
  last echo (`tapAfterLapseMs`, 2026-12-10). Room records count those bare adverts (`alone`), which `heard` leaves
  out, so a report tells an iPhone that heard another from one that heard nothing. Of two iPhones that both tapped, the lower salt connects at once and
  the other waits, as the lower tag does today. With no summary to compare, a phone heard
  only by its advert is tried once per salt: after a session with it the room waits for its
  next salt, so new work between two iPhones can wait up to one rotation (4 to 6 minutes).
  An Android cannot see an iPhone's summary either, so it can say "Up to date" while an
  iPhone in range still has something; the iPhone connects when it sees the summaries
  differ.

1. **The real-phone test,** on the store builds after the merge (answer 28): TestFlight
   and Play's internal testing, since the simulator has no Bluetooth. Its questions are in
   section 11. Steps 2 to 7 were built before it, so what it finds is fixed after: by an
   update in JavaScript, by another store build in Swift or Kotlin.
2. Core and sync, which reach Androids by update: `onAdvert` and the `@` entries in
   `NearbyRoom`, with the tap that covers every such teammate and the salt order between two
   iPhones; `awdl` and `joinDirect` in the radios, `awdl` in `NearbyLink` and `host`, and
   both in `arrangePlan`. The fake radio gains an iPhone's radios, and `arrangePlan` cases and
   fleet scenarios cover both pairs, an iPhone behind on its generation and a mixed room of
   five.
3. The Swift half of `nearby-link`, with `ios` in `expo-module.config.json`: Find (the scan,
   the advert, the GATT service, both ends of a pipe), the join, the
   `awdl` host and join, `secure` with CryptoKit's AES-GCM on the same wire format, frames,
   streams and file parts, the codes in `src/codes.ts`, every tunable from JavaScript,
   nothing logged and nothing done at construction, as decision 224 holds the Kotlin to.
   `Info.plist` gains `NSBluetoothAlwaysUsageDescription`, `NSLocalNetworkUsageDescription`
   and `NSBonjourServices`, and the app the entitlement
   `com.apple.developer.networking.HotspotConfiguration`. Each of these moves the iPhone
   fingerprint, so this costs an iPhone store build and review.
4. Kotlin: `FindMatcher.hear` hands up a matching advert with no scan response as `onAdvert`,
   with JUnit cases. Its store build goes public before the iPhone's, or with it.
5. The app. Each `.android` file is sorted. The exchange's move to `.native` files, which
   Metro resolves for both phones, while the web keeps the plain stub: `useNearby`,
   `nearbyRun`, `nearbyLink`, `nearbyIdentity`, `nearbyKey`, `nearbyRelay`, `NearbyRow` and
   the like, and whatever an iPhone needs to take an Android newcomer's work
   (`useChainMembership` may be one). These stay Android only: the disguise's (`AppCover`,
   `useAppCovered`, `NearbyCoverNotes`, `LetInCoverNote`, `AppIconRow`), the carried file's
   (`useCarriedApk`) and joining offline's, until step 8. An iPhone
   gets its own permissions file: Bluetooth's state and permission; Local Network, which has
   no way to ask ahead and prompts at the first connection; and the Wi-Fi prompt at each
   join. The install key goes in the Keychain for this device only, so a restored iPhone
   makes a new key as a restored Android does (decision 217). Every new line goes in all 16
   catalogs, with help lines. iPhones carry no disguise, so Share nearby shows on them
   undisguised, and `disguiseIphone.test.ts` still passes.
6. Stores. Nothing records the App Store's answers as `docs/play-store-declarations.md` does
   Play's, so this starts `docs/app-store-declarations.md`: App Privacy, the review notes
   with a video of two phones, and `nearby` on LangQuest Sample. `app.json` says
   `ITSAppUsesNonExemptEncryption: false`, and an iPhone will now carry its own encryption
   between phones (AES-GCM, X25519MLKEM768, Ed25519), so that answer is checked before the build.
   While either store build is in review, hold merges touching these files (decision 155).
7. CI: `ios-native`, scoped as `android-native` is and in `gate.needs`, on a macOS runner,
   builds the module and runs its XCTest against `test-vectors.json`.
   `nearbyNative.test.ts` holds the Swift files and the `Info.plist` keys to the same text
   guards. Decision entries: a new one for the iPhone link, and amend 150, 217, 224 and 231.
8. Optional, last: joining offline on an iPhone that already has the app from the App Store.
   The newcomer only has to join a network, so an Android lets an iPhone in over a hotspot
   (or its group, after step 1), and an iPhone can let in only another iPhone, over `awdl`.
   "Give them the app" stays Android only. The limit is the reducer version: a starting copy
   needs the same `REDUCER_VERSION` (decision 110), and with no carried build an iPhone runs
   the JavaScript of its last update, so this likely waits on section 14.3's fallback.

**Phase 5's gate.** The real-phone test again, with iPhones, on the store builds after the
merge (answer 28): an iPhone with each kind of Android in the gate's list below, two
iPhones, a mixed room of five, an iPhone behind on its generation meeting an Android ahead,
and a disguised Android hosting for an iPhone.

**Phase 6: joining offline.** Section 14: carried builds, join passes, the screen that
lets someone in, the starting copy, the local person and the join route. Someone with
`PLAY_REVIEW_KEY` must try `GET generatedApks` before the pipeline work starts.
Publishers' documents stay out of the copy until Carl confirms the terms, which holds up
nothing.

1. Core: the `invite@1` issuing side, `peopleWithChains`' two-link rule,
   `withChainMembership`, `newcomerOrgState`, `libraryInUse.ts`, and the two pictures from `th`,
   with a golden vector.
2. Sync: `adoptStartingCopy` with its marker, in one change with the `pullNow` gate, the
   no-snapshot drop and the `loadUnits` skip, because any one alone keeps a forged copy
   for good. Then the row source for `KeptFill`, which throws `OfflineError` and never
   answers null, the sender with its `docs` port and check, and the organization stream through
   a temporary client. The `nearbyNewcomer` scenario before any screen.
3. Server: passes in the certificate facts, with `passId` and `expiresAt` worked out by the
   Worker, `redeem_pass_for`, `_redeem_invite_row`,
   `pass_refusal`, `accountFromChain`, `deleted_profile_ids`, `take_sign_in_code_v2` closing a key's
   first session, the join route with its limiter, the relay's no-account branch, smokes for chain
   joins.
4. The app, in this order because each stands on the last: local person store, identity in
   `App.tsx`, the membership overlay at `Workspace`, the fetch gate, `signedIn` and
   `serverSession` split, `parseKey` and its two consumers, Let someone in, the progress
   screen, local-person branches on Me and Sign In, first contact. Finish a copy before
   setting the person, because `Shell` remounts on the actor id.
5. Pipeline: `scripts/carried-build.mjs`, workflow jobs independent of the store build so
   a failure there cannot stall `publish_android_update`, `store-build-guard`,
   `server-calls` for both profiles, the APK route. It first runs in EAS after the merge,
   so it must fail closed. `docs/invites-and-accounts.md` gets the new flow, PLAN section 13
   its rows, decision entries, amend 59, 75, 155 and 157, and the Play answers.

**The gate: one real-phone test of the whole branch.** This takes phase 0's place. The
real code needs a certificate and a discovery key from a Worker, and no preview stack is
deployed: `preview` builds talk to a stack that does not exist. So it runs on someone's
own stack: a branch-only `eas.json` profile, not merged, that makes an APK pointed at
their Supabase and Worker, with a local signing pair, and the features granted there
(section 13 asks whose). A local stack the phones reach over Wi-Fi is enough, with that
Wi-Fi standing in for the trip to town.

- **The phones.** Two cheap 2 GB Androids, one mid-range one, one factory-fresh phone that
  has never been online, and China-market phones with no Play services. Up to five
  together, for section 5.11.
- **What it runs.** The Phones row in section 8, in airplane mode with Bluetooth and Wi-Fi
  on.
- **What it records.** The answers to section 11, written into this document with their
  numbers.
- **If it fails.** Nothing merges. The link is fixed or rethought on the branch, and the
  test runs again. A finding about joining offline need not hold up the rest:
  `nearby_join` stays off until it is fixed.
- **The security review runs again** on the code before the merge. Done on 2026-11-10
  (section 5.5); run it again if the real-phone test changes the link.

**The merge.** A person merges, with this done first, in this order:

1. Generate the signing key (`scripts/nearby-signing-key.sh`). Agents may not read
   `.env.keys` or print decrypted values.
2. `npm run secrets -- production`, and `npm run env:eas -- push production`. This must
   happen before the first update with this code, or the update ships with no trusted key
   and every chain is refused.
3. Create the R2 bucket and apply its credential (section 14.4).

`runtimeVersion` is a fingerprint, so an update cannot deliver the native module. One
merge costs one Android store build and one iPhone review, even with no iPhone change,
because the `carried` profile moves `eas.json`, which both fingerprints hash. The store
build goes public once approved, with no staged rollout (decision 157), and `app.json`
stays unchanged. After the merge, names are frozen: `known_events`, `/api/relay` and
`/api/nearby/*` cannot be renamed while a supported build calls them (decision 151). While
the new store build is in review, a later merge touching these files is copied to
`release/android`, where they do not exist, and conflicts (decision 155), so hold such
merges until it is public. Then `npm run org-feature -- grant <test organization> nearby
--hosted`.

**Only a person can do these:** the key steps above, the `org-feature` grants, raising a
revoked key's limit, every Play Console answer (section 9), the read-only `generatedApks` call,
the R2 bucket and its credential, and the real-phone runs. A Linear issue for commit messages,
decision 53's follow-up issue and the lost shared phone's (section 13) do not exist yet. An
uncommitted change to `package-lock.json` (78 `libc` lines removed) is not this work's and must
not be committed, so stage files by name.

**What stays untested until when.**

| Until | What |
| --- | --- |
| CI on the draft pull request | Every migration and SQL smoke, `test:old-sync`, the record parity SQL, Edge Functions, browsers, the web smoke, Kotlin compile, JUnit and lint. This machine has no Docker, no `psql` and no Android tools. `integration.test.ts` skips itself when the stack is unreachable, so a green run here says nothing about the database. |
| The real-phone test | Bluetooth LE, GATT, Wi-Fi Direct, the hotspot, native encryption at speed, Ed25519 under Hermes, every number in section 4, and all of section 11. No JVM harness can show Android radio behaviour. |
| After the merge | A Play-signed universal APK and its install, Play updates after that install, the carried build job (it first runs in EAS after merge), and the store review. |
| In the field | Real team sizes, time to level (the fleet's is relative until there are link speeds), and phones reaching the server from China. |

**Phases 7 to 10: sharing while the app is open.** A draft, in section 15.10. Unlike the
first release, each merges on its own: phase 7 at any time, and phase 10 only after phases 8
and 9 and a security review.

**Later, if asked for:** section 10.

## 8. Tests

Screen states are tested through a model (`src/nearby/nearbyModel.ts`), not a rendered
screen, because the web has no Share nearby, the automated UI suite runs only on the web
export, and Maestro cannot run radios. New tests go where `docs/testing.md` says.

| Layer | What |
| --- | --- |
| Property (`packages/core`, `packages/sync`) | Any split of events among phones, any sequence of pairwise exchanges with drops, then any order of reaching the server: every phone ends equal to the server's fold. In `nearbyConverges.test.ts`, an async property, with fresh stores and `FakeServer` each run. Until phase 4, a lost phone's scenarios assert only that survivors hold the work and agree, since only the author can push. From phase 4: after a full round of exchanges, any one phone with "Hold teammates' recordings" on, alone reaching the server, leaves the server with every event and file, for authors within their budget. Runs also generate phones with the row off: any phone reaching the server still leaves it with every event, a file reaches the server once any phone holding it does, and no two phones with the row off shed the last copy between them. Merging holdings is commutative, associative and idempotent, and hostile keys do not change it. A vector entry never counts a batch this phone neither holds whole nor could get from the server, against a hostile sender too: a hostile `have`, an empty or subset replay of a real manifest, a certificate naming someone else's device and a signer with a huge `n` change no other signer's entry, and an honest phone relaying part of a batch closes it for nobody. |
| Unit | Every trap in section 5.4. The door against hostile input over mangled fixtures: `__proto__` names, reserved ids, oversized payloads, depth, NUL, lone surrogates, server-only types, `v1.Redacted`, `v1.ExternalValueSet`, a bad clock, the wrong stream. It returns a refusal or null and never throws. Batches: forged, tampered, a subset still checks, the wrong key or author, a manifest with no events counts only when every id is already here. A number stays open while any id is missing, a digest mismatch never closes an id, a floor moves only its signer's mark, and ranges past their cap record nothing new. A restamp clears `via` and signs again in a later batch. A retry refusal leaves the number open. A manifest goes once no row needs it, and each signer's newest stays. Bound ids: another author's `by:` id or entity id is refused, an old unbound id behaves as today, every `Commands` method's result can be signed, and a pull cannot replace a pending bound row with another actor's event. Claims: one with no attestation or a digest not in it is refused, a door refusal at steps 9 to 11 cannot happen, and a row already here stays. A listener's review, a release and a v2 import the server wrote pass as claims and are refused in a batch; a file's record, a redaction and a server row of a type this build does not know are refused either way (review item 16). A checkpoint of a phone's own keeps the rows it drops for claims, newest first within 10,000 rows and 16 MB, read after the log, an id in both read once, an answer dropped only once all its rows have gone, and a server snapshot, or a phone without a certificate, keeps none; a teammate a little behind is claimed what the checkpoint pruned (review item 18). Budget: a claim flood naming Sam does not stop Sam's batches, unknown types count, a `REDUCER_VERSION` re-run refuses no counted row, and the number stays open over budget and closes after settling. Revocation: a listed pair is refused at Hello, its earlier events pass and later ones are refused one by one, a newer list marks rows already taken, and another person on that key is not refused. The opening: golden vectors for both sides, no byte position constant across sessions, and random bytes, a wrong key, a replay, a reflection and a silent connection all drawing zero bytes and the same close, with rotation not held off. Find: a fake radio fails if a mask repeats under one salt, equal summaries compare equal under two salts, a recording draws no connection and no row on screen, and the slot changes at the same rate with or without a replay. Generations: a golden vector for the hash, a chain made from its far end agrees with core at any `g`, and a phone scans from its newest down to `floor` and no further than 16. A phone ahead hears a phone behind, is echoed through a salt no key matched, connects whatever the tags say, and sends `you-first`. A lure with no valid chain gets no name from it, and a chain this phone's fold has seen removed draws `bye`. The hand-on goes only from a `direct` entry whose `orgSeqHere` has reached the certificate's `orgSeq`, only after the other's `arrange`, and never from a key got by hand-on. `handedKeyHolds` refuses a wrong key, a lower `gen`, a jump over 1,000 and the wrong length, and a refusal ends nothing. A hand-on leaves `floor` alone, and a certificate answer moves it. Radios: a disguised phone opening the screen starts nothing and asks nothing, and a press starts it; a lock clears the press, a typed code is still refused, and a new press is allowed; a resume, focus and the continuation after a prompt all ask the gate; it stops at `runLimitMs` even during a session, and at "Up to date" with no bursts, and both latch; the warning comes before any prompt; `arrange` says `joinHotspot: false` and it may still host, and two such phones stay on Bluetooth with audio waiting. An undisguised phone resumes, a waiter outlasts a long swap, a stranger's connection does not extend the idle clock, waking does not restart the radios, and a latecomer is found after Look again. Golden vectors for each signing text. Store contract for `nearby` on both stores: excluded from pending queries, included in the fold, never pruned, `receive` never overwrites, `dropNearby` removes only nearby rows, a confirm clears `via`, the same id on another stream. Freeing space (section 5.6): an unmarked file is never deleted, a backup goes only once level 1 cannot free enough, a file open for review goes after every backup, the 2 GB cap alone deletes no nearby file, one pass does not over-delete, a confirmed backup goes at once with the row on or off, a confirmed file open for review falls to level 1, a confirmed needed file stays, a marked file no reference names goes first. The list and `upNextOf` agree on what is open for review. Hold teammates' recordings (section 5.6): with nothing written the row is on, and off when `worn`, and a pressed choice stays whatever the disguise does. Off, only needed files and the window are wanted, the window follows `upNextOf`'s order and holds to its size, and no backup is asked for. `nearbyShedOf` sheds a file the server has, or one held by another person with a lower key, and keeps a last known copy; another install of the signed-in person does not count; two phones with the row off cannot both shed one file; an unmarked file never goes, and neither does a file in the wanted set. Ready to carry says so. Teams (section 5.11): with the row on, every unconfirmed file is wanted and a confirmed one is not, level 1 gives way for a nearby file, the fewest copies are fetched first and the most copies deleted first, the time limit cuts only backups, only one of two phones connects, and two phones that finished unchanged do not reconnect, unless one's session ended `docsAgain`, when its room meets the other again that run and takes the document, at most three times (review item 15). Holdings: a forged entry, a wrong key and an unknown chain are dropped alone, a counter near the top of the safe range pins nothing, and 50 chains from one person add one copy. A `not-member` bye does not make a phone pick the same teammate again. Chains (section 5.5): one link and two links are accepted, and an unknown link kind, an unknown `kid`, an expired pass (a link with `madeAt` lasts 90 days from it, past the pass's expiry, and one made past the pass's expiry is refused even with `now: null`), a wrong organization, a role the inviter could not grant, a role with a manage privilege, an id that does not derive from the key and a self-link are refused; `now: null` skips expiry. A removed entry refuses a two-link chain, a live one answers from the fold, a removed or demoted inviter or a retired role refuses at or above `orgSeq` and not below, and on a starting copy the fold beats an older one-link chain. A person in two organizations: no `hello`, `batch` or `join-grant` for one holds the other's id. Hello picks the newest protocol both speak. |
| Joining (phase 6) | Any starting copy, any exchanges, then first contact with the server: the phone ends equal to the server's fold, with every pending event pushed under the newcomer's id. A forged starting copy does not survive first contact, whether or not the server has a snapshot. `docsThisLanguageUses`: a language's template, its template history, its flow and its book names are on the list, and a template's numbering follows. A recommended, linked or helping `material@1` is on it whether the organization owns, copied or follows it, and FIA's key words with it. Every `LibraryDoc` format may go; a format made up for the test, and a document a build cannot read through, are refused and not walked. A guide the wider library offers is on it, after what the language names; another kind of document it offers is not, nor a guide the language hid or an archived one. An item the language hid, or an archived recommendation, is not on it, and an archived help is. Another language's template is not. A sender answers `not-allowed` to any hash off the list, `not-here` to one it lacks, serves the rest in parts, and answers `held` with only what it holds of the list. A taker asks `held` once of a phone that says `copy-library` and then only those, asks each hash of an older phone, asks nothing when it lacks nothing, stops at 5,000 documents or 128 MB, and over the Bluetooth pipe at its share. Two members asking each other at once both finish and the session ends `done`; a phone that serves no documents is asked none. A taker's `keep` refuses a text that does not hash to its name, a failed `validateDoc` and a format off the table, even from a teammate who sent it. A teammate's guide goes to disk only, and a walk reads heads, never documents. Library files: a guide's audio and the phone's copy of each picture count, a film, a format that is not audio or a picture, a name that is not a hash and an address-only file do not; each phone says what it holds and asks for the rest before backups and not as recordings; a guide that names a recording's hash moves nothing as a library file; a phone that cannot take them is sent no `lib-held`; the Bluetooth pipe has no files step; one lands unmarked, counts for no one and makes no room; `keptIdsAnywhere` answers across organizations and streams on both stores. FIA's addresses: only https audio and pictures count, never a film, an install file or another scheme; a phone takes one on its teammate's word under the address's SHA-256, which is all `lib-held` says; one with no study folder lists none and is asked for none; the folder takes what a kept passage needs first and the rest while its spare room lasts, never with the phone short of room, never under another address's staging name, and online fetches each again, dropping one its source refuses. A pass: every answer in a window gives the same `passId`, a new key or window gives a new one, `expiresAt` is the window's end, a golden vector holds it, an answer in a window's last 30 days also holds the next window's pass, which is the one the next window gives, and a first use's row holds the fields section 14.1 lists. Let someone in offers the pass in effect on Hello's clock, says the days left and warns under 30. A newcomer let in an hour before their pass expired still shares with every teammate in the days after, until 90 days from their link. A looked-after account holds a pass, and a helper's code with `lost` then stops it at the join route and the relay. The join route is safe to repeat, and refuses a pass past expiry (for a link with `madeAt`, one made past it or over 90 days ago, while one made before it is let in past it) or uses, one from an inviter who lost Invite or that role, a retired role, a role raised to a manage privilege, a revoked inviter's key, an organization turned off, and a key that does not match, and a refused join leaves no `auth.users` row unless one existed before the call. A chain naming an imported person's id, a v2 id not yet imported, another newcomer's id, a shared phone's other person or an upper-case id is refused, and none makes an account. A role widened with no manage privilege still redeems. A repeat by someone already in still answers the organization after the uses run out, the flag goes off or the key is revoked, a retry after `createUser` with no key row recovers, and a refused first use leaves no `v1.InviteIssued`. Key sign-in stops at the key's first session: a certified key on an ordinary account gets no session, no redemption and no `v1.MemberAdded`, nor does another person on a shared key; a revoked row gets no session; a lost reply retried hours later succeeds; sign-in is refused after the certificate call and after a helper's code on another phone; and a chain person's old batch still passes after their first session. A pass cannot be reached by a token: `redeem_invite_v2` and `preview_invite` refuse tokens built from a pass's fields, `issue_invite_v3` refuses a `pass:` hash, and neither new function is callable by an API role. A second newcomer with another role gets that role. A QR holder who is refused, or never tapped, ends with no pass, chain, discovery key, inviter device id, copy part or event, and nothing sent before the tap holds any of them. A second phone is refused and the inviter told. A copy from a sender in two organizations with organization-level Invite and a pending join request holds only this organization's live members, and only this language. A starting copy moves only between phones on the same reducer and lines versions, and a mismatch names the file needed. A merge that changes those versions, the protocol range or the Android fingerprint makes a carried build, and `play-review.mjs` never promotes one. Before any phone reaches the server (2026-11-24): with `join-exchange` on both sides, the newcomer leaves the join holding every unit, recording, take and note its inviter's phone held, confirmed past the copy's checkpoint, unsent or carried, and the files it wants, also when its pieces are the language opened idle on the copy's store; an older newcomer, an older inviter (sent no `have`), pieces that cannot open or a person who left end with the copy, both phones say done, and the newcomer says which; the inviter waits past its minute while the newcomer opens its language after the copy, and not while the copy's state is still to come; a record marked when the copy came whole sets the person at the next start with no teammate; a newcomer whose grant answers no keep of the person's goes on, holding the list for the session. The join notes the other as met on both phones, so the quiet mode takes the two though the inviter's certificate is older than its window, and notes nothing where the phone may not share while open. The grant's revocation list is kept before the copy, so the newcomer turns a listed phone away at its first Hello; a list the Worker did not sign is dropped and counted; a chain the list names is refused. Both phones record the join in field diagnostics. The review of 2026-11-24, items 3 to 7 and 26 to 28: a link that goes during the names or documents leaves the copy whole, said once and before them, with what came kept (`docs.cut`), and a drop before the passages are filled says nothing whole; every rows part says its checkpoint's seq, rows from another checkpoint fill no passage, the newcomer then drops its part-filled copy and takes that teammate's whole, a teammate at the same checkpoint finishes it, and with no way to drop it the copy is refused; a teammate that cannot give a passage's rows refuses the copy and the session ends done; a stream whose first download was cut short gives no copy, and says `downloading`, until a pull reaches the server's newest, and one still filling says how far; Let someone in shows no code until both streams can give a whole copy, nor once the pass has let in its count; the inviter counts each person once per pass, offers a pass with room first, and turns the next away before the tap; a copy another reducer dropped is marked lost and needed, a copy taken again or the first download clears the mark, and a phone that downloaded from the server marks nothing; Share nearby and the quiet room take a copy only for the local person of that organization and language, and ask nobody once it is whole; no update is looked for while a copy is held, and expo-updates never looks by itself; a document this build cannot read, listed first, is skipped and remembered, every readable one after it is taken, the next session asks for none of it, and a wrong hash still ends the asking. Items 12, 13, 15 and 17: a session reports the names the chains of the newcomers' batches and holdings entries it took give, and a copy's names hold the authors whose batches the language holds and none from another team; the names followed items go by in the app's language come with the copy and a top-up from a phone that says `copy-labels`, only those the language uses, only what the taker lacks, never while what it keeps came from the server, and a phone that says none is never asked; a document an event in the session names leaves the pair unfinished, and the next session takes it, as does a top-up cut short over the pipe; a sender serves an older version of an item on its list, and one its earlier lists named, and a phone behind takes it. The rest of the review (2026-11-24): after the join the newcomer holds the inviter's documents and the guide and key-word files they name, each known to have come from the library; members on different versions top each other up; every key the app saves says what a newcomer gets of it (`savedKeysInventory`); a guide's screen plays and shows only files and addresses that move (a property test); a copy's texts split and join exactly, and the walk's shortcut ends where the walk would (property tests); a sender drops each passage's rows after its last part and holds a few at most; a newcomer's fill takes several passages a page; documents go three at a time over Wi-Fi and one over the pipe, a held list counted against the share; only events stay on the pipe with no group formed; a held room finds nobody and meets its teammate once released; a teammate met a moment ago is met again only for files; shared Bibles' rows and documents move; source chapters named by hash in the seed are library files, and a chapter downloaded by its address moves under its hash. |
| Parity | Nearby events through `keptLanguage.test.ts`: a kept phone agrees with a memory phone, across checkpoints, restarts and a reducer bump. The `phone()` helper needs a materializer option first. The door against SQL's rules, and `isServerEventId` against `_server_event_id`, in `scripts/record-parity-sql.ts`'s style. |
| Flag | Organization off: no Share nearby, no radios, no key, no prompt and no new server call, and the Worker's certificate answer holds no chain, key or pass for it. Turned off after use: nearby events still settle and nearby files still upload, except a newcomer's with no account yet. A certificate that does not name the language's organization is refused at Hello. With `nearby_join` off, no pass is issued, and the join route refuses, and likewise with `nearby` off and `nearby_join` on. No file an iPhone or the web bundles imports `modules/nearby-link`. |
| Fleet | New scenarios: a village team with no server for a month, one phone with a wrong date, one phone lost (`Fleet.lose`), five phones in one room (pairings and time to level, with chosen partners against plain rotation, and again with one phone behind after a trip to town), a batch stamped ten years ahead whose author never returns, where a phone reaching the server ends equal to the server's fold with `unconfirmedCount` at 0, an honest restamp arrives by pull and a lost author's row is delivered once its date passes, a phone 45 days behind that still folds its teammates' work, one phone back from town with a newer generation that moves the room in one trip while a removed member's phone stays on the old key and draws nothing, a room with the row off on two phones, (phase 4) one phone carrying everyone's work to the server and a trip to town, and (phase 6) a newcomer joining with no server. The village scenario also reports load and fold times, and again with one member at the budget. Fleet phones run with the row on unless a scenario turns it off. |
| Server | `known_events`, certificates, attestations (no route signs a digest it was sent), generations (the first key call makes a chain, a key is due at 90 days, after a removal covering the language and after a revocation, not for a removal in another language, at most one a day, and two calls at once make one; a row under `floor` is never returned, and no event append makes one), (phase 4) every `grantsSmoke` refusal through the relay, the cap (events and bytes counted one by one as `append_events` took them, a duplicate uncounted across two carriers, the event past either limit refused alone and read as `NOT_ALLOWED`, an unrevoked key taking no lock, a raise then Try again delivering it, the raise never lowering a limit and not callable by an API role), every type the door refuses by name through the relay, a relay then an author's push answering duplicate, a coordinator's signed redaction refused with its target kept, even by a revoked key with a backdated clock, while their own push and `remove_content` still work, a revoked key per event, an email account's key revoked through a reset with `lost` and its pass then refused at the join route and the relay, a reset without `lost` leaving keys alone, a suspended author, a far-ahead stamp refused while a near one answers `CLOCK_AHEAD`, a translator's undo of an unknown departure refused and an override holder's kept, a below-gate caller answered as a whole request, a file from someone who only views, by each event type, and refused under the wrong extension, by an event that names no file, or by a redacted event, (phase 6) chain joins, in SQL smokes and the integration test. Worker routes with real Ed25519 and injected deps, including one under workerd. `install_keys` and a person's revocation rows go with the account. Every supported store build still passes (decision 152). |
| Native | JUnit in `android-native` over the pure classes: golden vectors from `wire.ts`, matching an advert against several `scanKeys` with the right `scan` given back, a form match handing up a salt and nothing else, tamper and truncation, oversize `len`, nonce order, the framer at MTU 23 and 517, `PartWriter`'s limits, and a real `LinkSession` pair on a loopback socket moving 50 MB with encryption and a mid-transfer drop. `apps/mobile/test/nearbyNative.test.ts`, text guards over the Kotlin: module functions equal the TypeScript class, API 29 symbols only behind `SDK_INT`, no manifest components, no `ACCESS_LOCAL_NETWORK`, and a guard that fails when `targetSdk` reaches 37. |
| Phones | The gate (section 7). Real phones, including China-market ones with no Play services: airplane mode with Bluetooth and Wi-Fi on, record on one, review on the other (asked, and not asked), then reach the server. One phone carries the team's work. One phone with a wrong date. One phone back from a server with a newer generation, which meets the others with no tap and moves them on. A disguised phone: open Share nearby, and a second phone sees nothing and no prompt comes. Press "Start sharing": the warning, then the prompts, each naming the application as the warning says, then the code and a new press, and it finds the teammate. Press Home, then reopen, and with the calculator up a second phone sees nothing and the screen sleeps, after the code still nothing, and after a press it runs. It stops at ten minutes, and at "Up to date", and a second phone then sees nothing. Two disguised phones with Wi-Fi Direct failing stay on Bluetooth with audio waiting. Each Android version in the field, including one below 10, for the disabled row. A factory-fresh phone: install, join, record, then first contact. The QR scanner on a phone with no Play services, since `expo-camera`'s analyzer has not been run on one. Maestro cannot run radios, and any flow there is tagged `android-only`. |

Tests for sharing while the app is open (phases 7 to 10) are in section 15.11.

## 9. Store declarations

Each phase updates `docs/play-store-declarations.md` in the same change. The Play Console
answers change when the branch merges, and a person changes them. Phase 2 puts install
keys and certificates on the server, and adds `@noble/curves`, so the Device or other IDs
answer and `mobileDependencies` in the facts block change with it. The rest changes in
phase 3. Phase 5 starts `docs/app-store-declarations.md` for the App Store's answers
(section 7).

The permissions come from Android's pages for Wi-Fi Direct, the local-only hotspot and
Bluetooth. The real-phone test confirms the list. They go in the module's own
`AndroidManifest.xml`, not `app.json`: `app.json` cannot express these attributes, and any
edit there moves the iPhone fingerprint.

| Permission | Attributes | Android API |
| --- | --- | --- |
| `BLUETOOTH`, `BLUETOOTH_ADMIN` | `maxSdkVersion=30` | up to 30 |
| `BLUETOOTH_SCAN` | `usesPermissionFlags=neverForLocation`, or a scan needs fine location past 32 | 31 and up |
| `BLUETOOTH_ADVERTISE`, `BLUETOOTH_CONNECT` | | 31 and up |
| `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` | `maxSdkVersion=32`. Both, or Android 12 may ignore the request. | up to 32 |
| `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `CHANGE_NETWORK_STATE`, `ACCESS_NETWORK_STATE` | | all |
| `NEARBY_WIFI_DEVICES` | `usesPermissionFlags=neverForLocation` | 33 and up |

- **Not `ACCESS_LOCAL_NETWORK`.** It follows the app's target SDK, not the phone's Android
  version, and at target 36 Android says not to add it. A guard fails when `targetSdk`
  reaches 37.
- **Not `FOREGROUND_SERVICE` or `REQUEST_INSTALL_PACKAGES`.**
- **`uses-feature required=false`** for `android.hardware.bluetooth`, `bluetooth_le` and
  `wifi.direct`. The Bluetooth permissions imply the feature, and Play would filter phones
  without it from the listing, for everyone, flag or no flag.
- **What a phone asks at run time**, by `Platform.Version`, only when Share nearby opens,
  or on a disguised phone only after a press and the warning (section 5.8): on 29 and 30, fine and coarse; on 31 and 32, the three Bluetooth ones plus fine and
  coarse, which is two prompts; on 33 and up, the three plus `NEARBY_WIFI_DEVICES`, which
  is one. On 31 and 32, "Approximate" grants only coarse, and Wi-Fi Direct needs fine
  there, so the screen asks again and says why.

The flag does not reduce this list: the permissions are in the build for everyone who gets
it (decision 157), and only the prompts wait until someone opens Share nearby.

`scripts/playDeclarations.test.ts` reads `app.json`, not module manifests, so these
permissions would pass it unnoticed. Phase 3 extends `actual()` to parse them, with
`modulePermissions` and `moduleFeatures` in its facts block. AGENTS.md forbids updating
that block without checking the Play Console answers it stands for. Expected answers to
review in the Play Console:

- **App access:** the reviewer's test account must be in an organization that has it on,
  or the reviewer cannot reach the feature behind the new permissions.
- **App content, permissions:** the new permissions. Android 10 to 12L phones will see a
  location prompt although nothing about location is collected. People will question that
  prompt, so the screen has to explain it first.
- **Data safety, Location:** stays "not collected". No new Google SDK is added, since the
  link uses Android's own APIs.
- **Data safety, Device or other IDs (phase 2):** the install key and certificate are new
  identifiers kept on the server. They are made for everyone in an organization that has
  it on, so the answer cannot say each user chooses. Account deletion (decision 46) must
  remove them, which a cascade on `install_keys` and `install_key_revocations` does.
  `deleted_profile_ids` keeps only a bare id, which names nobody once the account is gone
  (phase 6). Revocation lists carry an organization's install keys and profile ids between
  its members' phones, and phone-to-phone certificates carry them already. Discovery-key
  generations are about a language and no person, and the cap's counters sit on
  `install_keys`, so neither changes this answer.
- **Data safety, Data shared:** audio and events now also go phone to phone, to the same
  team members who could already read them. "Hold teammates' recordings" changes how much a
  phone keeps and not who may read it, so it changes no answer.
- **The disguise note (phase 3):** a disguised phone can now share nearby, after a press, so
  Android's prompts will name the app in front of whoever is there. No Play Console answer
  changes and no permission is added, but the disguise section of
  `docs/play-store-declarations.md` gets a line saying so, because it says what the disguise does.
- **Data safety, Encrypted in transit, and the US export question (phase 3):** the app now
  has its own encrypted protocol between phones. `docs/play-store-declarations.md:27`
  ("standard HTTPS encryption only") and `:86` (HTTPS services only) become untrue.

Phase 5 adds iOS strings (`NSBluetoothAlwaysUsageDescription`,
`NSLocalNetworkUsageDescription`, `NSBonjourServices`), and needs a fresh look at
`ITSAppUsesNonExemptEncryption`, which is `false` today.

Phase 6 needs a fresh look too:

- **Data safety, Data shared:** a newcomer's name, and a language with that organization's
  member names and the library documents it uses, go phone to phone before the server has
  approved the person.
- **Account deletion:** someone with no account yet can only erase the phone, through
  "Remove me from this phone" (section 14.1), and the answers have to allow for that.
- **Distribution:** the app is also offered as an APK on next.langquest.org, and carried
  builds use a Play track of their own. `docs/play-store-declarations.md:29` ("Internal
  testing only") is stale since decision 157 and must also name it.
- **Permissions:** `REQUEST_INSTALL_PACKAGES` stays out of the app. Google restricts it to
  apps whose core purpose is installing packages, and the app never installs itself.

Diagnostics (phase 3): a new value such as `transfer.t.src: 'nearby'` needs the
`diag.schema()` migration and enters the user-issue watch by itself. A new `nearby` kind
or field needs that migration and the facts block too, and the watch does not see it
unless its filter is restated. Only transfers go to the watch for now: a file failing its
hash check is worth an issue, and exchange records are for reading a field report. Neither
records the other person's id (`docs/diagnostics.md`), and
`apps/mobile/public/privacy.html` gets the same change.

Sharing while the app is open (phase 10) changes no console answer; section 15.12 says which
wording in the two declaration docs changes with it.

## 10. Not in the first release

Each of these is a separate decision, and none is blocked by this design. Phase 6 needs
the first two, in the forms section 14 describes.

- **A language this phone never opened.** It needs a whole state from a teammate's phone,
  which this phone cannot check. A new teammate with an account still gets it from the
  server first. A newcomer gets a starting copy, which the server replaces.
- **The organization stream.** Roles and memberships come only from the server, since they
  decide what a phone will accept. A language created offline therefore does not spread
  until someone is online. An admin's unsent organization changes therefore wait for that
  admin's phone, so "the whole team's work" in section 1 means each language's work. They
  could travel sealed and unfolded later, if admins' changes turn out to matter. In phase
  6 a newcomer's starting copy includes the part of the organization this language needs,
  and this rule stays for everyone else.
- **Bible Brain audio.** One phone downloading in town and sharing with
  the team would be very useful, but its license says never exportable, purged if FCBH revokes
  (`docs/source-bible-audio.md`, `docs/licensing.md`), and a phone cannot be purged offline. It is
  not in a starting copy either (Carl's answer, 2026-11-06). Guide media and a library source's
  chapter audio do move between teammates since 2026-11-24 (section 5.12, Library files).
- **A file bundle by share sheet or SD card**, for phones whose radios cannot do this.
- **Sharing in the background.** Turned down in section 2, and again in section 15.3,
  which proposes sharing while the app is open instead.
- **Reviewing a passage a phone has not filled in.** A follow-up after phase 6, since the
  row path will exist by then.
- **The author's phone telling teammates what the server refused** (section 5.7).
- **Resuming a dropped file part-way, L2CAP channels, and one phone hosting several at
  once.** Each waits on numbers from the real-phone test.

## 11. What the real-phone test must answer

There is no spike now. Every question here stays open until the test at the end of the
branch (section 7), and its answers and numbers get written in here. What a person can see on
the phones' own screens is a test of the suite, in each release's run sheet
(`docs/ui-test-suite/19-share-nearby.md`, NEAR-003 to NEAR-013); this table keeps what must be
measured. Section 15.7 adds four battery cases for sharing while the app is open.

| Question | Why it matters |
| --- | --- |
| Real throughput and discovery time on 2 GB Androids, in a hut and across a room | Everything in section 4 is reported, not measured here. |
| Does the link hold up on China-market phones with no Play services: Xiaomi, OPPO, vivo, Honor, older Huawei? | The deciding factor (section 4). Nothing has been tested there, and their systems may kill or block what stock Android allows. Whether they deliver unfiltered scan results is unknown; one empty `ScanFilter`, the usual workaround, is an option from JavaScript. |
| Which Android versions and phone makers does the field use? Query `diag.installs` (`npm run diag`) | The docs say "partner phones are 2 GB Androids", but nothing here has counted them. Phones below Android 10 get a disabled row, so this says how many people that leaves out. On 2026-11-16 production held one install below Android 10 (an Android 7 tablet) and none on 8 or 9, from about ten real Android phones, mostly the team's and testers' (answer 24). Field phones are still uncounted. |
| Can a phone in China reach next.langquest.org, Supabase, R2 and EAS Update? | Carrying the team's work means nothing if the server cannot be reached from there. Not tested. |
| How often does the band end up 5 GHz, and what does each band really deliver? | Reports range from 4 to 53 MB/s, and every phone now has to receive everything. |
| Does a Bluetooth broadcast with a rotating id and no fixed service id work between phone makers, and on iPhones later? Does `neverForLocation` pass a rotating UUID, given it filters some beacons? | It is what keeps a phone from being marked as running this app (decision 171). |
| Using an outside scanner, by Android version and controller type (`isLeExtendedAdvertisingSupported`, `isMultipleAdvertisementSupported`), with the maker named: does a restart give a new address, is the address ever the public one, and over an hour against a phone under Find, does one address appear under two salts, or one salt under two addresses outside a held pipe? | Where a restart keeps the address, rotation does not stop a continuous scanner, and the decision entry must say so. On a legacy-only controller AOSP says there is no way to use a different address. A phone advertising its public address breaks "nothing fixed" (section 12). |
| Scanning a market's worth of ordinary phones: how many match this form of broadcast, and how many change UUIDs? Record counts only, not addresses. | Section 5.5 says a determined scanner may tell a phone is probably running this. This says how far that goes, what the warning on a disguised phone should say (section 5.8), and how many salts no key matches a phone would echo there (section 5.12, Generations). |
| With a sniffer, by Android version and maker, for host and joiner: what does 0x2A00 return with discoverable on and off, which services can a stranger list, what do beacons and probe responses carry, what does a stock group's name look like, and do the BSSID, device address and name repeat across groups, Wi-Fi restarts and reboots with no persistent group saved? | Decides what the notice on Share nearby names (section 5.8), and whether `'after-hearing'` is worth using. |
| With `connectable` at `'always'` and `'after-hearing'` on Android 10 to 13: discovery time and failed meetings. | `'after-hearing'` is used only where it costs no meetings (section 5.12, Find). |
| How often does a pair hear only one way, how long does a mutual echo take with five phones, does every maker report a changed scan response under an unchanged advert, and does refreshing it every 2 seconds hold up? | The echo decides when phones connect, and the tap covers what it misses. |
| How many phones cannot advertise (`capabilities().advertise`)? | They cannot be echoed, and two such phones cannot meet. It also says how many phones a new generation leaves unable to meet a newer one until they sync (section 5.5). |
| What do Android's permission prompts and the hotspot's join dialog name on a disguised phone, by Android version and maker? | The warning says the app's real name will show, from memory of AOSP (section 5.8). If they name the launcher alias, the warning changes. |
| How long does a phone ahead wait to be echoed by one a generation behind, in a room of five and in a crowded place? | That echo is a salt no key matched, and it decides whether one trip to town moves a team without taps (section 5.12, Generations). |
| Is five minutes the right idle limit, and what does an hour under Find cost in battery on a 2 GB phone? | A field phone may have little power. A latecomer pays one tap. |
| Does a phone restored from a backup have a new install key? | Closes the batch counter's known weakness if so (section 5.3). |
| Ed25519 and `@noble/hashes` speed under Hermes on the slowest phone, and native encryption at Wi-Fi speed | Decides whether signing and hashing go native. A dev-only self-test could loop a 50 MB encrypted file over `127.0.0.1` on any phone. |
| Pairs against one phone hosting several, with five phones, including how long Wi-Fi takes to come up | Time for a whole team to converge, now that every phone takes everything. Moving between pairs is only worthwhile if reconnecting is fast. |
| Can members of a group reach each other, or only the host? | Decides whether a host has to pass everything on. |
| Can two pairs run at once in one room, and how much do they slow each other? | Nothing found says. It decides how long a team of five takes. |
| Can a phone keep scanning during a session, and does the scan limit bite? | A session stops scanning while it talks over Bluetooth. Once its files go over Wi-Fi it scans 6 seconds of every 45 (15.33), which no real phone has shown yet. The burst lengths in section 5.11 are from reports. |
| How long should backups run while a teammate waits? | Two minutes is a guess. |
| Bluetooth and Wi-Fi with recording, and with hotspot in use | What breaks in real use. |
| What does the merged manifest of a real build hold? | The manifest merger's result cannot be read on this machine, so check it once, including that no other entry widens `ACCESS_FINE_LOCATION` past 32. |
| Load and fold times with a month of a team's nearby rows on a 2 GB phone | Decision 143's bound assumes checkpoints shed, and these do not. |

For joining offline (section 14):

| Question | Why it matters |
| --- | --- |
| Does the link work on a factory-fresh phone that has never been online? | It should, since it uses only Android's own APIs, but nothing has tested it. |
| Does a universal APK file signed with the Play key install offline, sent by Quick Share and copied by SD card? | It is the main route. Answerable only after the merge, since only then is there a Play-signed build of this code. A person can try it on an older build first. On 2026-11-17 carried build 56 installed from Files on an Android 16 phone, offline and online, but Play's automatic protection then sent it to the Play Store and closed it (section 14.4). Protection is now off; a file made after that is still to be tried, by Quick Share and SD card too. |
| Can Quick Share through Files by Google send an installed app as a complete copy? | It would mean nobody has to prepare a file, but production builds are app bundles, so a phone holds split APKs, and Play's own "Share apps" is reported removed. |
| Does a phone installed that way take Play updates later? | It has to reach the normal update path when it first gets online. |
| Does Android developer verification get in the way of installing offline? | It expands globally in 2027, and Google's page does not cover this. On 2026-11-17 the verifier passed carried build 56 on an Android 16 phone that was online; offline, the install finished, but whether the verifier ran is not known. |
| Do phones join a Wi-Fi Direct group as plain Wi-Fi from a QR code (14.5)? | Give the app depends on it. Pixels should; makers vary, and phones in China most of all. Android 8 and 9 have no Wi-Fi QR reader, so their people type the name and password. |
| Does a new phone's browser download an app file from the carrier's page over plain `http`, and what does it warn (14.5)? | Chrome does, after two warnings (Carl's test, 2026-11-20): the file can't be downloaded securely, and it may be harmful. Code 2 now says to keep it and download it anyway. Makers' own browsers, common in China, are untested. Each warning is one more tap for someone not technical. |
| Does the carrier's browser hand the `.carried` file to the app with its Open (14.4)? | Chrome 113 on an Android 14 emulator did, with no warning (2026-11-20). Today's Chrome, makers' own browsers and Samsung Internet are untested; where Open finds nothing, Choose the downloaded file still works. |
| With mobile data on, does the new phone open the carrier's page at all (14.5)? | A Wi-Fi with no internet can lose the browser to mobile data. The screen would then say to tap "Stay connected" or turn mobile data off. |
| Does `GET generatedApks` give a universal APK on the `alpha` track without waiting for review, may `PLAY_REVIEW_KEY` read it, and how big is the file? | Section 14.4 depends on it. Someone with the key tries it first on an existing build (Carl's answer, 2026-11-06). The file holds four ABIs and the speech models, and carriers download it on town connections. |
| Does a QR code with this payload scan on 2 GB phones in poor light, and does the camera's scanner work with no Play services? | Section 14.1 keeps the payload small for this reason. |
| What do Files by Google, common makers' file managers and Chrome's download list show for this APK? | The neutral name only stops a casual look (section 14.4). If a file manager draws the app's own icon beside it, the line a disguised carrier sees (`apkTrace`) must say so (security review, 2026-11-10). |
| Can a phone read a starting copy from another reducer version? | The fallback if carried files often go out of date (section 14.3). |
| How long does a starting copy take for a big language on a 2 GB phone? | Koro Miyan has about 160,000 rows (decision 143). |
| How large is the largest text in a big language's starting copy? | `COPY_TEXT_MAX_CHARS` lets a sender make a newcomer join 256 million characters, more than a 2 GB phone holds. It should be a few times the largest real one, once measured (security review, 2026-11-10). |
| Do Bluetooth connections that never turn on notifications use up a phone's connection places, or stop it advertising, or does Android drop them? | The GATT server reacts only to a disconnect, so a stranger's silent connections are held until they leave (security review, 2026-11-10). If they block teammates, the module cancels a connection with no pipe after a few seconds. |

For iPhones (phase 5, section 7), answered by phase 5's own test:

| Question | Why it matters |
| --- | --- |
| Does an iPhone's advert really leave out a second service UUID, as Apple's documentation says? | Phase 5's advert-alone form and its taps exist because of it. If an iPhone sends both, an iPhone can send Find as an Android does, with no taps. |
| Does an iPhone hear an Android's advert and scan response in the foreground, and connect to its GATT service? | iPhone with Android rests on it, with no Android change. |
| Does an iPhone join an Android's local-only hotspot, and its Wi-Fi Direct group as a plain client, on several makers and both bands, and what does each deliver? | One project saw an iPhone 11 fail to join a Galaxy A05s group (section 4). The group is faster, so it goes first if it holds. |
| How often does an iPhone change its Bluetooth address, and does stopping and starting the advert change it? | It says how far two salts can be linked on an iPhone (phase 5, Find). |
| Between two iPhones, how long does `awdl` take to come up, and what does it deliver? | It is the only fast link between iPhones. An offline iPhone 17e and a Mac: under a second, and 11 to 60 MB a second (15.29). |
| How do the Bluetooth, Local Network and Wi-Fi prompts read, in what order do they come, and does Local Network's come back once refused? | Each needs a line before it, and a refused Local Network prompt stops every Wi-Fi link to an iPhone. |
| Can a phone that connects to an iPhone's GATT service read the iPhone's own name (Generic Access, 0x2A00)? | It would name the person's phone to anyone who connects, as Android's did before `setDiscoverable(false)` (section 5.12). |
| With the advert going off and on again each two seconds for a new name, does Core Bluetooth answer every `startAdvertising` once and in order, and does one ever go unanswered? Read `onSalt` and `ADVERTISE_FAILED` over an hour beside another iPhone. | `BleFind.swift` asks for one start at a time and gives an answer ten seconds (section 15.25). If answers come late or doubled, the name on the air goes stale and the two iPhones stop echoing. |
| On an iPhone on no Wi-Fi network, with Local Network allowed, does the check answer `granted` (it looks over Apple's direct Wi-Fi since 2026-12-11), and how long does it take? | Since 2026-12-22 `unknown` no longer keeps two iPhones off direct Wi-Fi (15.30), but Share nearby then asks the person to check Wi-Fi, which is wrong if it stays `unknown` with Wi-Fi on. |
| Two iPhones, one with Wi-Fi off in Settings, then both turned off from Control Center instead: does direct Wi-Fi come up in either case, does the card come after the session that left a recording behind, and do Wi-Fi back on and Share recordings on both bring it across? | The card (15.27) rests on Wi-Fi off in Settings stopping direct Wi-Fi. Control Center only leaves the network, as Apple describes it, so there a recording that waits has another cause: read `upCode` and `localNet`. |
| Two iPhones with Wi-Fi on, both sharing at full speed with one recording to bring: how many sessions does it take, and how long from the tap? Read `upCode` on each session. | A share tries direct Wi-Fi again after 10 seconds, doubling to a minute (15.28). In the first test recorded, every try ended `JOIN_TIMEOUT` at the joining phone, with Wi-Fi on on both. Tests with an iPhone 17e and a Mac on 2026-12-21 showed why: an offline iPhone that has stopped looking for the other never connects. A joining iPhone with the change in 15.29 keeps looking; that needs the new iPhone version, and is not yet measured between two iPhones. |
| With an iPhone that has something new beside an Android with LangQuest open and nothing to do, which of the two opens the link, and how long after the iPhone's change? And beside an Android in a long session with a third phone? | The iPhone waits 90 seconds for the Android (`waitForAndroidMs`, 2026-12-11), a number not measured on phones. If the iPhone still opens links to Androids that read its name, the wait is too short; if the Android comes within a few seconds every time, a pair with an older build waits longer than it need. |
| An iPhone taps Download from an Android's phone, both under the switch: does the Android connect within seconds of the call (15.26), do the save's files and sizes come over the hotspot, and does no pairing request show? | Once the save's share starts, the iPhone's run record says `card` `recordings` and a session with `role` `r` and `link` `hotspot` follows. A session with `role` `i` over `bluetooth` that drops means the Android did not come and the iPhone connected itself. |
| What does a nearby phone that browses `_nlink._tcp` see of an iPhone's service: is the host name in its SRV record the phone's own name ("Marias-iPhone.local") or a made-up one? | The service's name is random, but the record points at a host name that iOS sets. If it names the phone, anyone browsing learns it while a link comes up, and only a different way to find the port would hide it. |
| When "wants to join Wi-Fi network" is up and the person waits, what does the join answer and when: `pending`, a timeout at 25 seconds, and does the question stay up after the attempt has moved on? And does Cancel answer `userDenied` on every iOS version in the field? | A no is remembered for ten minutes only if it arrives as `userDenied` (section 15.25). A question left up after its attempt ended would join a network nobody is waiting on. |
| Does that question, or Local Network's, ever take LangQuest to `background` rather than `inactive`? | The app treats only `background` as leaving. If a question does it, a join would stop itself. |
| With an Android gone mid-file (switched off, walked away), how long until the iPhone's link ends, receiving and sending; and the same for the Android when the iPhone goes? | `deadAfterMs` asks for about 30 seconds (section 5.12). An Android that is sending is expected to wait for the stall clock. |
| How long does `volumeAvailableCapacityForImportantUsage` take on an iPhone, and what does a 50 MB file deliver over direct Wi-Fi with `freeCheckBytes` at 0 and at 4 MB? | It took 15 ms on a Mac, which at one question for each 64 KB would have been most of a file's time. Not timed on an iPhone. |
| Does Core Bluetooth on an iPhone report an Android's advert and scan response as two service UUIDs and nothing else, and an iPhone's advert as one? | The Swift matcher refuses a record with a name or other data, as the Kotlin does, so a phone whose stack adds either would never be heard. |

## 12. Decisions this touches

Entries are written in the same commit as the phase that makes them, with `By: Carl
Sauder`. The next free number when this was written is 205, and each is renumbered after
merging main.

- **New entries:** a nearby phone is not a server, `nearby`, the batch counter and signed
  manifests, whole batches and a signed floor, ids bound to their author, and a budget per
  signer (phase 1); install keys, one certificate per organization, certificates as chains,
  the per-organization flag, attested claims, the revocation list, and discovery-key
  generations with their one-hop hand-on and the limits that remain (phase 2); our own
  link on Android's own APIs, Android first, the sealed opening, the echo and echoing a salt no
  key matched, the three levels for freeing space, every phone taking everything and "Hold
  teammates' recordings", a backup going when the server confirms it, signed holdings, and what
  a phone keeps of who it met (phase 3); delivery, accepting a revoked key's earlier work and the
  cap on it, no redaction by relay, and the author's phone not telling teammates of a refusal
  (phase 4); carried builds and their R2 bucket, join passes with an id per window, looked-after
  accounts holding them, the starting copy, which documents a language uses and what it leaves
  out, a newcomer's id derived from their key, accounts made with a phone's own id, and the QR's
  contents (phase 6); leaving experimental, when that is decided.
- **Amends:**
  - **11** and PLAN.md section 9: an event comes from its author, or from a phone holding
    the author's valid signature (phase 4).
  - **53:** the app's first flag has no synced configuration document (section 5.10, phase
    2).
  - **59:** a join can come through a new Worker route taking a chain and a phone's own
    id. `supabase/functions/join` stays as it is for current builds (phase 6).
  - **60:** nearby events never go through the courier, a nearby file can be evicted
    before the server has it, and teammates' files are not in a hand-over's uploads
    (phases 1 and 3).
  - **75:** proof of a key can sign someone in to an account made from a chain, until that
    key's first session, recorded on `install_keys`. After that, a helper's code as for
    anyone (phase 6).
  - **92:** lost backups are not the person's own (phase 3).
  - **97:** taking back a departure the server does not have also needs Override
    checkpoints, because "it changes nothing" stopped being true, and an old build on a
    shared phone can get a refusal that Try again recovers (phase 4). Caleb should see this.
  - **104:** a `./nearby` entry in `packages/sync`, with a lint exception at
    `eslint.config.mjs:32` (phase 1).
  - **150:** a required `android-native` job, on the module's files, `apps/mobile/package.json`
    and the root `package-lock.json` (phase 3).
  - **152:** `append_events` is restated once, for the `by:` rule. Any other id behaves as
    today, so old builds keep their results (phase 2). `may_emit` is restated once too, which
    changes one result for an old build on a shared phone, as 97's amendment says (phase 4).
  - **154:** LQ001 takes nothing per caller, not per author, so a below-gate build's signed
    work goes up when a current phone delivers it, and delivery joins `SENDS` (phase 4). Caleb
    should see this, since 154 is his entry.
  - **155:** a phone with no Play Store gets a carried file after a native change, because
    `release/android` goes once the new build is public (phase 6).
  - **157:** carried builds never go to production review (phase 6).
  - **165 and 166:** a teammate's recordings count as waiting to upload here, on the icon,
    the bar and the Waiting list (phase 3).
  - **168:** the install key and certificates sit outside the seal, used only when someone
    signed in has opened Share nearby, and discovery keys stay inside it (phase 2). Caleb
    should see this.
  - **171:** a disguised phone is offered Share nearby, with limits. The radios never run behind
    the cover. Opening the screen does nothing, and a press starts it. Ten minutes or "Up to date"
    stops it, with no listening bursts, and going to the background stops it for good, so only a
    new press after the code restarts it. One warning comes before any permission prompt, because
    Android's prompts name the app whatever icon the phone shows. `radios.joinHotspot` is false.
    Its code goes through a `.android` seam and its
    words stay in `src/disguise/i18n`, as the amendment of 2026-11-05 asks. "Hold teammates'
    recordings" is off by default there. The broadcast has nothing fixed the app picks, but its
    form may tell a determined scanner, and the system's own names and address are not the app's
    to hide (phase 3). Caleb should see this, since 171 is his entry.
  - **200:** New password gains "A phone of mine was lost or taken", which revokes that
    person's keys (phase 4). Caleb should see this, since 200 is his entry.
  - **110,** only if a fallback in section 14.3 is needed.
  - **PLAN.md section 7** (`status` values, phase 1), **section 13** (a row for each new
    screen, phases 3 and 6) and **section 14** (the three levels, the row, and a backup going
    when the server confirms it, phase 3).
  - **`docs/invites-and-accounts.md` flow E:** a new person can come in offline, and a
    third kind of key (phase 6).
- **Sharing while the app is open** (section 15, a draft): phase 7 amends
  `docs/decisions/2026-11-18-sync-and-offline-one-screen.md`, and phase 10 records the
  decision in section 15.13, which partly supersedes 232, amends 220 with a third feature, and
  keeps 171, 211 and 230.
- **Kept:** 5 (our own sync); 15 (clocks are as they were, since the vector counts
  batches); 51 (no private key in a build system); 58 (no nearby sync on the web); 110
  (pruning stays, so phones cannot supply pruned events); 143 and 147 (nearby events take
  part of the pull's path); 151 (the new names and functions stay for supported builds);
  invariants 1 to 12. For a newcomer, 11 also stays true: their phone pushes only once the
  author is the caller. 67 stands: Invite goes by permissions alone, so looked-after accounts
  hold join passes (Carl's answer 18), and 54's "cannot invite" was superseded by it.

## 13. Open questions

Only what is still open. Everything else this section used to ask is now settled where it
belongs: section 2 for Carl's answers, and sections 5 to 14 for the rest.

| Question | Who | Draft answer |
| --- | --- | --- |
| Which phones, and whose stack, for the real-phone test? | Carl | Section 7 lists the kinds of phone. It needs someone's own Supabase and Worker. Nobody has been named. |
| Are the terms clear for publishers' documents to go in a starting copy? | Carl, whenever he can | Answered (2026-11-24): yes. Every format goes (section 14.1, docs/decisions/2026-11-24-a-starting-copy-carries-every-library-document-a-language-uses.md). A team's guide and key-word files, FIA's guide media on a teammate's word, and a library source's chapters a phone's kept passages want move in step 7 (2026-11-24, section 5.12, Library files); Bible Brain audio stays out. |
| Is the amber upload bar right on a phone holding backups? | Carl, when it ships | It counts them, as true of this phone (section 5.8). He should be told, so he can object. |
| Is decision 168's amendment acceptable? | Caleb | Carl's answer stands: the pre-merge security review (2026-11-10) found no reason against it (section 5.5). A copied key with a live pass can let in a new person with no manage privilege, and he should know that too. |
| A teammate holding any of the Worker's attestations can push a phone's claim mark past rows it never got. Fix it, or accept it? | Carl | Open (security review, 2026-11-10). Honest teammates then send that phone no claims below the mark, so work confirmed in town reaches it only from the server; nothing is lost or wrongly confirmed. A fix signs `afterSeq` into the attestation and moves the mark only over rows held or on the page, which changes the Worker's answer, so it waits for his word. |
| Smaller items the pre-merge security review left open | Carl, after the first release | A certificate call racing a revocation could sign a fresh key within about 100 ms (both could take one lock on the person). A phone serves a file by hash from any language whose fold names it, looser than the server's rule per stream, though the asker must know the hash. A member could backdate one-event batches so every carrier delivers theirs first, 25 a sync. Teammates' certificates show a newcomer their other languages before first contact, as the organization stream shows members. Left open by the review of 2026-11-24 (library documents and files): a phone holds one document store and one file store for every organization and person on it, so a document an organization's library names is served if held, whichever organization fetched it (the one naming it must know its hash); a study file's name is a 52-bit FNV hash of its address, so a guide could name an address made to share an FIA file's name; and the join grant's `features` are the inviter's unsigned word, which turns on sharing while LangQuest is open until first contact. |
| Follow-up issue, "A lost shared phone: other people's keys stay good" (section 6). Should a helper's code say a shared phone is gone? | Carl raises it with Caleb, after the first release | Only the named person is revoked for now (answer 20), and the list holds pairs. A taken shared phone's private key is gone for all of its people, but the others' rows stay good. A third question in a new `issue_sign_in_code_v3`, "Was the shared phone lost too?", with v2 left as no, would revoke every row with that key. It changes the helper flow (decision 59), so it needs Caleb. The issue does not exist yet. |
| A pass fetched late in its 90-day window has little time left, so should an answer also hold the next window's pass in that window's last 30 days? | Carl | Answered (2026-11-24): yes. An answer in a window's last 30 days holds the next window's pass too, and Let someone in says the days left and warns under 30. A newcomer now lasts 90 days from their invite link, not to the pass's end (section 14.1, decision 240 as amended). |
| What ends the experiment? | Carl, later | A follow-up issue, as decision 53 asks. A suggested test: teams have used it offline for a month, the test's numbers hold in the field, and no work was lost or wrongly confirmed. |
| When admins get the toggle, may they turn it on without staff? | Later | Yes, once it is no longer experimental. Until then, staff choose who tries it. |
| Can an iPhone that already has the app join offline? | Later | Optional, as phase 5's last step (answer 25). Only the install is impossible, and with no carried build the reducer version is the real limit. |
| Could an existing member use a starting copy for a language they never opened? | Later | By the same path. Newcomers come first. |
| Sharing while the app is open: build it at all, the switch's default, a disguised phone, `asOf`, the battery bar | Carl, with Caleb for the disguise | Section 15.14, with draft answers. |

## 14. Joining offline

A new person with a new Android phone and no internet gets the app, the organization and
the language from a teammate's phone, and starts work on the team (Carl, 2026-11-06). It
is phase 6, behind its own flag, `nearby_join` (section 5.10). An iPhone cannot install an
app offline, so this is Android only. The requirement is decided; section 11 lists what
could still change this design.

Joining adds no event type. Membership enters the log through the server's redemption, as
it does today (decision 54).

### 14.1 How it works

1. **The pass, beforehand.** A person's certificate answer (section 5.10) also holds a
   *join pass* for each language they can invite to, when their organization has both
   `nearby` and `nearby_join` on. Looked-after accounts hold them as anyone does (Carl's answer
   18): decision 54's "cannot invite" was superseded by 67, Invite goes by permissions alone,
   and most field admins are looked-after. A pass is a signed document naming the organization,
   language, inviter and inviter's key, the roles allowed, 10 uses and an expiry (section 5.12).
   **One pass to a window** (Carl's answer 17). The Worker derives its `passId` from the
   organization, language, inviter, key and 90-day window, and it expires at the window's end,
   so the daily refresh makes no new uses. A pass's expiry ends only who may be let in: a
   newcomer is accepted for 90 days from when their invite link was made (section 5.12,
   Expiry). In a window's last 30 days the answer holds the next window's pass too, after this
   one's (core's `passWindowTimes`, Carl, 2026-11-24, answering section 13). It is the very
   pass the next window's own answers give, so it adds no third id, but up to 10 more uses in
   those 30 days. A phone offers the pass in effect (`passInEffect`): of those not past their
   expiry, the one that ends soonest, so this window's uses go first; a build before then takes
   the first a language has, which is this window's. Let someone in checks it on the clock
   Hello checks with (`nearbyHelloNow`), which setting the date back does not move, as the
   session that signs the link does. It says how many days this phone can still let people
   in, to the last of its passes' expiries, and under 30 warns that it needs the internet
   once before they run out, and that people already let in are not affected; past them it
   says the pass has run out and that it needs the server again.
   **Nothing is written at issue.** An invites row could not be refreshed this way,
   because `issue_invite_v3` appends `v1.InviteIssued` for each one, so one per inviter,
   language, role and sync would grow the immutable log without end. The first use at the
   server makes the row and the event. Nobody has to prepare it.
   - **Roles** (Carl's answer, 2026-11-06). Only roles with no privilege in core's
     `MANAGE_PRIVILEGES`, whose privileges the inviter holds: Translator, Reviewer, Viewer
     and custom roles like them. An admin can raise the role after first contact. So a
     local person never holds a role that makes other hooks write organization events
     (`useLibraryFollow`), which could not travel.
   - **How a pass stops: automatically only** (Carl's answer, 2026-11-06). Past expiry or
     uses, the inviter has lost Invite or that role, the role is retired or has gained a
     manage privilege, the inviter's key is revoked, or the inviter is suspended (which also
     revokes their key). An organization with either feature
     off refuses new joins. There is no withdraw button, and no withdrawn state exists on
     `invites`. Demoting an inviter is undone if the role comes back, so for a taken phone
     the key's revocation is the stop that holds. Every account can now reach it: one with an
     email through New password, a looked-after one through a helper's code with `lost`, and
     anyone through staff (section 6).
   - **Uses, on the inviter's phone** (2026-11-24, review item 7). A pass is used only by
     the phone that holds it, so that phone counts exactly whom it let in under each pass,
     by id (`nearbyLetIn:<org>/<language>`, at most 8 passes kept), written before the grant
     is sent, so a grant that never arrives costs a use here and never one past the count.
     It says who joined the team through this phone, so it goes at any sign-out with
     `nearbyPeers` and `nearbyMet` (`nearbySignOut.ts`); a pass's count starts again only if
     the same person signs in again while that pass still holds, and the server still
     refuses past the count at first contact.
     The same person again (a link that dropped, another code) is still one use. At
     `maxUses` the session turns the newcomer away before the tap (`join.refused` `pass used
     up`, `bye` `stopped`, which the newcomer reads as not let in), and Let someone in shows
     no code and says the phone has let in as many people as it can without internet. Before,
     nothing counted: an eleventh newcomer was let in, then cut by teammates, each keeping the
     first ten keys it met, so differently on each phone, and refused by the server at first
     contact. Of the passes held, Let someone in offers one with room first (`passInEffect`),
     so the next window's pass, held in this one's last 30 days, takes over when this one is
     used up.
2. **The app.** A coordinator or teammate carries a universal APK file in one piece, built
   from the team's latest JavaScript (Carl's choice, 2026-11-06, section 14.4), and sends
   it by Quick Share or copies it by SD card or USB. The newcomer has to allow installing
   from outside the Play Store, a system prompt they will need guidance through. The app
   never installs itself (section 9). Sending the app already installed on a teammate's
   phone would be easier, because nobody has to prepare anything, so the real-phone test
   tries that too.
3. **Letting them in.** The inviter opens a new Let someone in screen, from Share nearby
   or from Invite someone, and chooses a role. It is hidden for a local person, who holds
   no pass. It lets the new person into the open language only, whose pass it uses, and names
   that language under its title; where the inviter holds a pass for another of the
   organization's languages, a line says to switch to it on the Map first (Carl, 2026-12-11:
   there was no way to tell which language a newcomer joined). The inviter's phone makes its
   opening for this link, hosts a Wi-Fi Direct group
   and shows a QR code holding only how to connect, a one-time secret and a pin on that
   opening: `langquestnext://join?v=1&t=<kind>&s=<network name>&p=<passphrase>&h=<port>&k=<16
   random bytes>&c=<first 16 bytes of SHA-256(eph_r || nonce_r)>`, about 120 characters. The
   newcomer refuses any opening that does not match the pin, so a rogue group cannot pose as
   the inviter. The pass, its chain and the discovery key travel over the link only after the
   inviter's tap, because a photo of the QR gives anyone all they need to get that far, and
   the key cannot be taken back once it is out. After Give the app the same link also reaches
   the new phone over the carrier's own Wi-Fi, with no code to scan, and the link is hosted on
   that group (14.5, The new phone, 4; 2026-11-20).
   - The newcomer scans it with the scanner already on Sign In and types their name.
     `parseKey` in `inviteCode.ts` gains a third kind of key, `langquestnext://join?...`
     only, because the `https` form would need app.json `intentFilters`. `ScanQr.read` and
     `useIncoming.receive` both branch on it before `invite.scan`, since the scan screen
     refuses a new person offline today.
   - **Only on a phone with nobody on it:** no saved session, lock, hand-over, local person or
     unsent row. Otherwise the screen says this phone already holds someone's work, because a
     local person makes Sign In unreachable, which would lock out everyone signed out here
     (decision 168). A family sharing one phone cannot add someone offline.
   - Their phone joins the group, and both run Open and Hello with `kSess` from the QR's
     secret (section 5.12). The first opening takes the link: from then on the inviter's
     phone refuses new connections and tells the inviter. Hello on this link has an empty
     chain, proof and device id from both sides, which only this screen accepts, so a QR
     holder learns nothing about the inviter. The two clocks must agree within 5 minutes,
     because a new phone's date is often wrong.
   - When the inviter's Hello lists `let-in`, the newcomer's phone makes a new install key,
     replacing any leftover, and a 16-byte `idSalt`, derives its profile id from them (section
     5.12, Chains), keeps them with the join's progress, so a dropped link or another inviter
     gets the same id, and sends `join-ask` with its name and proof of key. Until the grant,
     neither side acts on anything but `join-ask`, `join-grant` or `bye`, and `copy-ask` gets
     `copy-no` with `not-allowed`.
   - The inviter gets one tap, "Let Nyibol in?", because this gives a person the
     language's content and member names. Beside it are two of decision 168's sixteen
     pictures, worked out from `th`, and the newcomer's phone shows the same two, so a QR
     holder who connected first and typed the expected name is caught. The list's order
     becomes part of the wire contract. The inviter's phone then signs the second link,
     naming the chosen role, and sends `join-grant` with its proof, its newest discovery key
     and that key's generation and `floor`. The newcomer runs `checkChain`, checks the proof
     against the first link's key and that the invite link names the key, profile, device and name it asked
     with, and only then stores the key.
   - **A copy to give** (2026-11-24, review item 5). Before it shows the code, Let someone
     in asks the language and the organization whether each would give a whole copy now
     (`canGiveCopy`): not while the language's passages are still being filled in, and not
     before the stream was downloaded right up to the server's newest (step 4, Only from a
     whole download). Otherwise it shows no code and says why, with how far the fill has come,
     and that only the internet finishes it. Before, an inviter whose own download never
     finished let the newcomer in with only the organization (`copy-short`), and so did every
     teammate who downloaded the same way.
   - **How long.** A QR nobody has used dies at two minutes, and "New code" is one tap
     that keeps the chosen role and makes a new secret, group and opening. So does a No.
     After the first opening a longer deadline covers the ask and the tap. After the grant
     the link stays up until the session ends, because the starting copy runs over it, and
     after a whole copy the newest work (step 4, The newest work). A
     drop before the grant needs a new code. A drop after it resumes through ordinary
     Find, because the newcomer now holds the chain and key.
   - **A meeting** (2026-11-24, review item 8). The join counts as a meeting on both
     phones, as Share nearby's Hello does (section 15.8, Noting): each notes the other's
     install key and person (`nearbyNames`), and where it may share while LangQuest is open
     (`notesMetOf`; the newcomer by the grant's `features`) the day, `nearbyMet:<org>`. The
     newcomer's chain starts with the inviter's certificate, so it is exactly as old as the
     inviter's, and the quiet mode refused the two until they opened Share nearby together.
     The join happens on a screen with a tap, never quietly, so a taken phone still cannot
     keep itself in.
4. **The starting copy** (Carl's answer, 2026-11-06). The inviter's phone, or any
   teammate's whose read gate passes the chain as Hello's does and that runs the same
   reducer and lines versions as the newcomer, sends the following. A newcomer looking for
   a teammate to finish the copy who meets one on other versions asks nothing of them, and
   its screen says that teammate cannot finish it but one on the same version, or the
   internet, can (`copyRefused: 'versions'`). It takes the language
   from the checked chain, never from `copy-ask`, and answers `copy-no` with `not-allowed`
   for any other stream.
   - **State:** the part of the organization this language needs and the language
     checkpoint, and the part rows, verdicts and lines, by the same `(unit, kind, id)`
     order as the server's first download (decision 147, `keptFill.ts`), through
     `copy-ask` and `copy-part`, so a dropped link resumes. A phone has no `snapshotRows`,
     so the sender reads `store.keptUnits`, `keptByUnit(PART_KINDS)` and `keptAll`. It
     skips audio and filled rows, and refuses passages it has not filled. Checkpoint and
     part rows hold only confirmed work. Line rows do not, because `KeptLines` works them
     out from live state, and verdict rows have `unitId` '' where the server's cut files
     them under a passage. Both are accepted, since the copy is replaced later. A language
     kept on disk writes its first checkpoint only at `checkpointEvery` (2,000) confirmed
     events, and one the server has no snapshot of pulls every event, so a young language
     has none: asked for a copy, the sender takes one then, which holds only confirmed work
     and prunes as any checkpoint does. Without it every copy of such a language stopped
     after the organization (found on two emulators, 2026-11-09).
     **Only from a whole download** (2026-11-24, review item 27). A stream gives a copy only
     once a pull on this phone reached the server's newest since its cursor last went back to
     0 (`downloaded:<org>/<stream>`, written with the last page's cursor; `startingCopy`
     answers null without it), or while it holds a whole copy itself. A first download cut
     short, or a checkpoint another reducer dropped and a pull from 0 not yet finished, gave
     whatever was there: an organization missing roles, members or library items, which the
     newcomer kept for good, since it asks for the organization only while it holds none. A
     stream from a build before the mark counts as downloaded once it holds anything from the
     server, as that build gave copies.
     **One checkpoint** (2026-11-24, review item 4). Every `rows` part says the seq of the
     sender's checkpoint its rows belong to (`copy-part` `seq`, read with the rows in the
     stream's turn), and a fill takes rows only of the checkpoint its copy came from. A
     teammate at another checkpoint, or one that says none (a build before then) when the copy
     was not taken from it in the same session, finishes no passage: the newcomer asks for
     that teammate's whole copy, and only once it has come and been read drops its part-filled
     language copy (`dropStartingCopy`, which keeps the log and its unsent work) and takes the
     new one in its place, both on the phone (`fillAgain`), so a link that goes during the ask,
     many parts on Bluetooth, leaves the filled passages as they were. A teammate whose rows
     and state came from two checkpoints, or whose checkpoint moved during the fill that
     follows, refuses the copy (`CopyRefused` `moved`), and the session goes on; a teammate from
     before then (no seq) whose state is at the copy's own checkpoint holds the same copy, so
     the fill goes on from it with nothing dropped. Before, a copy the inviter began and
     an older teammate finished filled passages with the older rows, or none, and said it was
     whole; claims start above the copy, so the gap never closed until first contact. A
     teammate whose own fill is unfinished answers a passage's rows `copy-no` `not-filled`,
     which refuses the copy (`copyRefused`) and lets the session go on, where it was a drop
     that ended the session. The
     organization part is `newcomerOrgState(state, languageId)`, a pure function in core
     that starts empty and copies an allowlist: the organization, `roles`, `license`,
     `library`, `recommendations`, the content types it offers (`contentTypes`, 2026-12-11,
     so the newcomer's download list shows only what the admins offer), this language, and
     live members at organization scope or at this language. `invites`, `joinDecisions`, `clusters`, redactions and other
     languages stay out, and so does any field added later. It costs nothing later,
     because the first pull from 0 replaces it. It is idempotent, since a teammate who is
     still local may pass on a copy they were given.
   - **Member names:** what `profile-directory:<id>` holds, which seeds the newcomer's, or
     every teammate shows as "someone", filtered by the sender to the `members` of that
     cut. That key caches `my_directory`, which holds the people of every organization the
     caller belongs to and, for someone with Invite, everyone with a pending join request,
     so unfiltered it would give a stranger the inviter's other team. A name the fold has
     not caught up with shows as "someone" until first contact. The chain's name is merged
     in on teammates' phones. Since 2026-11-24 (review item 12) the sender lays its chain
     names under the directory and keeps the authors of the signed batches its language
     holds as well as the cut's members, so people let in offline show by name; at most
     4 MB, 256 characters a name.
   - **Names in the app's language** (2026-11-24, review item 13). From a sender that says
     `copy-labels`, after the member names: the names the followed items of the language go by
     in the newcomer's app language, as the sender's phone keeps them (section 5.12,
     Documents a language uses), so a newcomer whose app is in French sees the names its
     inviter sees. The server's first read replaces them.
   - **Spoken help** (decision 81) stays out until the first sync (2026-11-24, review item 10,
     Carl's answer). Help recordings come only from the Worker, on an unmetered network, and
     neither the copy nor a teammate carries them: a phone that joined offline shows help mode's
     words without the play button until it reaches the internet. Bundling them into the app,
     or moving them as files checked against an index the Worker signs, was weighed and not
     taken.
   - **Library documents this language uses,** checked by hash: a document's name is the
     SHA-256 of its canonical text (`library/docStore.ts`). `library_get_documents` is
     signed-in only, so without these a screen such as `map_home` has nothing to read.
     - **What "uses" means.** Core's `docsThisLanguageUses` (section 5.12, Documents a language
       uses) says: what this language's own events name, which is its template and every
       template it has used, its flow and its book names; the current version of each library
       item chosen for it, by being recommended and not hidden, linked to a passage, or a help
       on a check; the guides the app offers it from the rest of the organization's library,
       not archived and not hidden by the language (2026-11-24, Carl: everything the app
       shows); and what those refer to, such as a template's numbering or a collection's
       guides. Nothing else of the library counts. What other organizations share counts only
       as the Bibles the team reads (2026-11-24, review item 9: Shared Bibles, section 5.12). The
       sender and the newcomer work out the same list.
     - **What may go** (2026-11-24, Carl confirmed the terms: a phone that joined offline
       does what its inviter's does). Every format this build reads, on a table in core over
       `LibraryDoc`'s formats (`STARTING_COPY_FORMATS`): templates, flows, materials (FIA's key
       words among them), versifications, book names, study guides and collections (`study@1`,
       `study@2`, `collection@1`), sources (`source@1`, `sourceBook@1`, `timing@1`) and
       `labels@1`. A format added later does not compile until someone decides on it there,
       and any other string is refused, so the copy still fails closed. A material the language
       chose counts whether the organization owns it, copied it or follows it.
     - **What stays out.** Whatever the language does not use, and any format this build does
       not read. The files those documents name never go in the copy: a team's guide's pictures
       and audio, its key words' audio and FIA's step audio, pictures and maps (on the
       teammate's word) come in the first Wi-Fi session after, from any teammate that holds
       them, and a library source's chapters for the passages it keeps (section 5.12, Library
       files). Bible Brain audio never does.
     - **The check.** A sender answers `copy-no` to any hash off that list, so a chain holder
       cannot read another language's template through it, and the newcomer keeps a text only
       if it hashes to its name, is canonical, validates and is a format on the table.
     - **Only what the sender holds, within bounds** (2026-11-24). A sender that says
       `copy-library` answers `held`, and the newcomer asks only for those, not one round trip
       per guide of a 1,525-guide collection. One copy keeps at most 5,000 documents and 128 MB.
       Setting the person never waits on documents (2026-11-24, review item 3): the copy is
       whole once its passages are filled, before the names and documents, which are the
       longest part, one round trip each. The session says so then (`whole`, and
       `report.copy`), so a drop or a stall during them leaves the copy whole and the person
       set, with what came kept and `docs.cut`; the rest is asked of the next teammate, or at
       first contact.
     - **A document this build cannot read** (2026-11-24, review item 28). A text that hashes
       to its name and is in canonical form, but in a format this build does not know or does
       not take (one a newer build added, as `labels@1` was without a reducer change), is no
       forgery: it is skipped, counted (`unreadable`), remembered under this build
       (`library-unreadable`, at most 1,000) so no session asks for it again, forgotten when
       the app updates, and the rest are still taken. Only a wrong hash, or a text not in
       canonical form, is a forgery that ends the asking. Before, one such document listed first
       stopped every later document from that teammate, every session.
     - **Any teammate finishes it.** After the join, every member's phone tops up the
       documents its language uses from any teammate, on any versions and over any link
       (section 5.12, Documents a language uses), so what one sender lacked comes from another.
   - **Guide media and a library source's audio** come in step 7 (above), never in the copy.
   - **The organization's nearby features** (2026-11-24). The join grant carries them as the
     inviter's phone last heard them (`join-grant` `features`), and the newcomer keeps
     `nearby_open` (`nearbyOpenOrgs:<profile>`) until its first contact replaces it, so it
     shares while LangQuest is open as its inviter does. An older inviter sends none, and an
     older newcomer ignores the field.
   - **What they will work on** (2026-11-25,
     docs/decisions/2026-11-25-text-goes-whole-and-recordings-go-by-want.md). Before the code,
     beside the role, the inviter may pick a book the new person will work on ("They will work
     on", `WorkSetChoice` on Let someone in, `letInBooks`). The grant carries its passages
     (`join-grant` `kept`, at most `NEARBY_GRANT_KEPT_MAX`, 1,000, each once), and the newcomer's
     phone keeps them offline in the grant's language (`keepGrant`'s `keepOffline`,
     `keepOfflineUnopened`) before the steps after the copy open it, so the recordings the
     inviter's phone holds of them come on the join's link rather than never: before, the team's
     confirmed recordings were in no purpose of a newcomer's (5.6), and their Map called them not
     on the phone. The passages around them are not added. This build offers a book; choosing
     passages one by one is left for later. An older inviter sends none, and an older newcomer
     ignores the field. Since 2026-12-09 the choice is required, as the role is: Show the code
     waits for a book or "Nothing for now" wherever the language has a book to offer
     (`letInReady`), and Let someone else in clears it. The join brings that book's guide
     pictures and audio too, and no other book's (`keptLibrary`, step 7 above); Let someone in
     names the book as they go (`letIn.copyRestBook`), and once backups are next the new phone
     says what it needs to start is here and offers Start now, which stops the join and sets the
     person (docs/decisions/2026-12-09-guide-files-go-only-to-phones-that-keep-the-book.md).
   - **The revocation list** (2026-11-24, review item 11). The grant carries the Worker's list
     as the inviter's phone holds it (`join-grant` `revoked`, exactly a `revoked` message's
     text, `kid` and signature). The newcomer checks it against the Worker's keys for the
     granted organization, checks the grant's chain against it, and keeps it in its own keep
     (`nearbyRevoked:<org>`) before it asks for the copy, unless it holds a newer one. A list
     that does not check is dropped and counted (`revokedDropped`), as a `revoked` message's
     is, and the join goes on. So from the start the newcomer turns away a stolen phone still
     signed in, which before took it for a teammate until it met an honest one. A list too long
     to ride in one message with the chain goes as before, after `have`. An older inviter sends
     none, and an older newcomer ignores the field.
   - **The newest work** (2026-11-24, review item 2). The copy is the sender's last checkpoint,
     up to 1,999 confirmed events old on a language kept on disk, and the session used to end
     straight after it, so the newcomer started behind the phone beside it: without what that
     phone had pulled since, its unsent work, the teammates' work it carries, and their files.
     Where both Hellos say `join-exchange`, once the copy is whole the newcomer sends `have` and
     the two run steps 4 to 8 on the same link (have, holdings, events, files and library files
     when both say so, done), exactly as any session does. The newcomer runs them on its own
     pieces (`exchange.open`): its language opened as the app opens it but idle, with no server,
     sync or transfer worker, on the store the copy went into, so the session moves each file
     itself; its door, its signer with the granted chain, and its own keep. It is closed when the
     session ends, before the person is set, since setting the person starts the app over as
     them and the app then opens the language itself. Setting the person waits on these steps,
     on the progress screen the copy already shows; a drop, leaving or a stop during them still
     sets the person, since the copy is whole, and the inviter's screen says done
     (`join.exchange`). A phone that dies during them, or an app swiped away, is covered too:
     the session says the copy is whole (`whole`) before the steps, the app marks the record
     (`copyWhole`, still `filling`, so `Shell` does not remount), and the join screen's check
     at the next start sets the person from that mark with no teammate (`wholeAtStart`). Once
     the inviter has answered the names or a document, every state part is given, and it waits
     for the newcomer's `have` a file's time (`fileStallMs`) rather than a message's, since the
     newcomer keeps its documents and opens its language meanwhile and the link shows none of
     it. A copy that is not whole, a newcomer whose pieces cannot open, a newcomer whose person
     left, or a phone on an older build ends with the copy, as before, and the next session
     brings the rest; the report says which (`join.exchangeSkip`: `older`, `no-pieces`,
     `left`). A newcomer whose `granted` answers no keep of the person's (the app always
     answers one) holds the grant's list for the session alone, notes no meeting and runs no
     steps after the copy, rather than writing to `joinOnlyKeep`, which refuses. No QR link
     knows a find tag, so its pair is never recorded in `nearbyPeers`.
   - **Field diagnostics** (2026-11-24, review item 14). Only rooms wrote session records, and
     the join runs outside a room on both phones, so a newcomer who came away short showed only
     as a complaint. Both phones now record the join as a `nearby` `session` with `mode` `join`,
     `granted` and `exchanged` and, when the steps after a whole copy did not run, why, as one count
     of `exchangeOlder`, `exchangeNoPieces` and `exchangeLeft` (the inviter says `exchangeOlder`
     only once the newcomer has ended a copy it gave whole), so the newcomer's own language
     failing to open is told apart from an older app; and any session that moved a copy says what of it: the taker
     `copyWhole`, `copyFilled` and the documents kept, missing and refused, the giver the parts
     it sent and refused, and either why a teammate gave no more (`copyNo`). Counts and words,
     never who (decision 235). The inviter's record goes with the rest of its queue; the
     newcomer's waits in its queue until its person is set and it is online. A quiet room's
     finished session that moved a copy writes its own record rather than adding to the room's
     sums (`docs/diagnostics.md`, `20261124233000_diag_nearby_join.sql`). From 2026-12-04 a join
     that ended before Hello still says `granted` 0, one between apps on other versions says
     `copyNo` `versions`, and one this phone stopped before the grant says why as a `refusal`:
     `used-up`, `said-no` or `no-tap`. A newcomer never let in writes no record, having no
     organization to file it under; the inviter's says why.

   `adoptStartingCopy` writes it in one commit with the cursor at 0, a marker,
   `startingCopy:<org>/<stream>` (section 5.1), and `nearbyClaimed` set to the copy's
   `serverSeq`, so claims resume above what the copy already holds. The steps after the copy,
   and every ordinary exchange after them, then bring everything newer as `nearby`, and audio
   follows section 5.6. A new person's phone that held the team before keeps what is newer
   than the copy, and takes the copy over what is older (2026-12-23, 15.32). Only a newcomer takes an
   organization state from a phone; everyone else still gets it only from the server. A
   link's row source throws `OfflineError` on a drop and never answers null, or `KeptFill`
   reads it as a gone cut and drops the language. A sender that gives no organization or
   language (`copyServed.stateRefused`: its own download still running, or nothing from the
   server yet) still lets the person in, and its screen says so (`copy-short`): they are in,
   and any teammate with Share nearby open can finish the copy. A link that goes after the
   newcomer asked for names or documents (on a build that names `join-exchange`, which sets
   the person once the passages are filled) cut only those and what follows: the inviter's
   report says the copy was whole (`join.copyWhole`), and its screen says they are in and can
   start working, and any teammate gives the rest (`dropped-docs`), rather than that their copy
   needs finishing (`dropped-after`, 2026-11-24, review item 3). Once the copy has committed, the progress
   screen says one line, to everyone: "This phone no longer needs the install file. You can
   delete it, unless you will pass it on." and a second: until the phone reaches the internet,
   install no other version of LangQuest on it, since the copy would be removed and a teammate
   would have to give it again (2026-11-24, review item 26).

   While the copy goes, Let someone in shows a bar beside the parts sent (Carl, 2026-11-25).
   The inviter sees only the asks it answers, so it estimates in characters (`CopyTally` in
   `packages/sync/src/nearbyCopy.ts`, `copyServed.progress`). It counts against what a newcomer
   with nothing asks for: each passage whose rows follow the state, with its rows
   (`kept.units`), and each document on the language's list that it holds. An item not yet
   asked counts at the average length of those gone (500 characters a row and 40,000 a
   document before any has). The bar never moves back and stops short of the end until the
   copy is whole. Then, while the newest work and the guides' files follow on the same link
   (`join.exchange`), the screen says so over a moving bar, since nothing measures them. No
   message changes: the newcomer's screen still counts parts.

   Both screens count the same parts (Carl, 2026-12-16): Let someone in "Parts sent: 40"
   (`copyServed.parts`, each `copy-part` it answered), and the newcomer's "Parts: 40"
   (`copyTaken.parts`, each `copy-part` it took). Before, the newcomer's counted everything
   that moved on the link, its own asks and each `copy-no` too, so it said about twice the
   inviter's number. Now they differ only by one part on its way. No message changes: a
   newcomer from before still counts the old way.

   From then on both screens count files (Carl, 2026-12-03): Let someone in "Files sent: 12"
   (`letInFilesSent`: the report's `files.served` and `libraryFiles.served`), and the
   newcomer's "You have the starting copy… Files received: 12" (`joinFilesGot`: `files.got` and
   `libraryFiles.got`), which counts nothing else from then on. Before, the newcomer's "Parts"
   went on counting every message that moved, and the inviter's screen counted nothing, so
   the two never agreed. Each side counts a file once it has gone or come whole, so they
   differ only by one on its way, or one the newcomer found broken (`files.failed`). The bar
   still moves without a share: the inviter cannot know how many files the newcomer will
   ask for, since what it takes depends on its room. No message changes.
5. **Working.** The app runs with a *local person*: an actor id and no server session, in
   `secureStorage` (`src/server/localPerson.ts`). Only one per install, because a local
   person cannot sign out and Sign In is unreachable for them.
   - **Identity.** `App.tsx` reads them beside `savedSignIn`. `signedIn` splits into
     `signedIn` for routing and a new `serverSession`, at about 6 call sites. Finish the
     copy before setting the person, because `Shell` remounts on the actor id. Until then,
     a progress screen, which `GUEST_SCREENS` lists, keeps progress so a dropped link
     resumes. Once the server answers, though, a copy left part way needs no teammate
     (Carl, 2026-11-09): the progress screen asks the server's health on opening, on a
     network change and every 30 seconds while the copy is left to finish, and at the
     first answer sets the person all the same (`goOnOnline`). The app starts as them,
     first contact makes their account, and the server's first download fills in what
     the copy did not. Found on two emulators: such a person sat online on that screen and
     never reached the server, since first contact runs only once the person is set.
   - **A copy short or lost, after the person is set** (2026-11-24, review items 6 and 26).
     A person never goes back a stage, so the join screen's Look, which finishes a copy only
     while the person is `filling`, cannot help once they are set: by `goOnOnline` with the
     signal gone before the first download, by a join the server refused, or with a copy an
     update dropped. Share nearby and the quiet room (section 15.6) therefore pass a copy
     target (`roomCopyTargetFor`) whenever the local person's organization or language needs
     one (`SyncClient.copyNeed`: `missing`, `filling`, or `lost`), and every session with a
     teammate on the same versions takes it, asking nobody once it is whole (`wanted`). A
     stream with anything from the server counts as held, since a member's phone refuses a copy
     over it; only the join itself takes one so (`adoptAsNewcomer`, 15.32). Share
     nearby says the copy is short, or that an update removed it, and the quiet room serves
     copies on Android as Share nearby does, only to a phone that asks.
   - **Updates while a copy is held** (2026-11-24, review item 26). A build on another
     reducer cannot read the copy's checkpoint, so at its next start it was dropped, with the
     copy's marker, and offline the organization was empty and the language held only events
     above the copy. A checkpoint dropped that way that was a starting copy leaves a mark
     (`copyLost:<org>/<stream>`, cleared by a copy taken again or the first download), which is
     how Share nearby tells `lost` from `missing`. The app's own looks for an update, on coming
     back to the front and at the first launch, do not run while the phone holds a starting copy
     the server has not replaced (`startingCopyHere`, `startingCopyHeldIn`), nor does its own look
     at each start (`useUpdateAtStart`), which runs only once a build stops expo-updates looking
     by itself (`updatesLookByThemselves`). That is app.json's `checkAutomatically: NEVER`, a
     native setting that changes the fingerprint, so it lands with the next store build, not in
     a change that must reach phones by update; until then expo-updates' own look at each start
     (`ON_LOAD`) can still fetch an update while a copy is held. An install file is a person's
     choice, so it is warned of, not held: Share nearby's line that the two apps are too far
     apart says, on a phone holding a copy, to install no other version until it reaches the
     internet, and so does the progress screen once the copy is whole.
   - **Membership.** An overlay of the chain's membership (`withChainMembership`) on
     `org.state` at `Workspace` means nothing below it changes, and `privilegesFor` gives
     real answers. It gives the link's signed privileges, not the fold's role of that id,
     because any teammate may send the starting copy, and a role raised since would otherwise
     hand a local person manage privileges. It writes nothing to the log.
   - **Requests.** Without a session a request gets a refusal, not a network failure, and
     sync shows `refused`. So `hasSavedSession` also answers true for a local person, and
     `sessionSafeFetch` turns as-no-one requests into offline failures. Their transport
     throws `OfflineError` until first contact, because `pushNow` marks anything the
     server answers as rejected. Events stay `pending`. The live channel, asked for once
     when a stream opens, waits for the sign-in to change and opens once first contact
     saves a session; checked only at the start, it never opened, and Sync said Connected
     until the app started again (Carl's test, 2026-11-18). The streams' syncs are woken
     then too (`onGateOpen`): turned away as offline until then, each waited out its offline
     backoff, and Sync said Offline 15 seconds or more after the phone came back online
     (Carl's test, 2026-11-20).
   - **Teammates.** Their events are `pending` here and reach teammates as `nearby`, shown
     under the name in their chain: the session reports it (`peer.name`, from a two-link
     chain only), so does the inviter's tap, and the app keeps it under
     `chain-names:<actorId>`, laid under the directory, which a read from the server
     replaces whole, so the server's name wins once it has one (`chainNamesModel.ts`).
     Since 2026-11-24 (review item 12) a session also reports the names the checked chains
     of the batches and holdings entries it took give (`report.names`, at most 64, each as a
     join gives a name), so a phone that never met them shows their work by name too; and a
     starting copy's names take the sender's chain names under its directory, for its
     members and for the authors of the batches its language holds (`nearbyAuthors`), and the
     newcomer keeps those its copy's organization does not list as chain names too.
     Teammates see them by name only until first contact,
     and cannot ask them for work yet. Account changes wait in the account outbox
     (`durableOutbox.ts`), which already gives a retryable error with no session.
   - **Me.** No Sign out, no notification switch, no Switch or new organization. "Remove
     me from this phone" under More settings, with a warning about unsent work, takes the
     place of Sign out and Delete account, and deletes the install key, with the chains,
     passes, discovery keys and `nearbyPeers:` rows it leaves behind, the record last. `useHeldInvite`,
     `useOnboarding`, `useInbox` and `useIncoming` take `serverSession`. App icon stays under
     More settings, so a newcomer can choose another look.
6. **First time online.** `useFirstContact`, above the organization, calls `POST
   /api/nearby/join` on the Worker when the server answers, with the chain, proof of key,
   the profile id and a request id. It is a Worker route, shared with the relay as
   `accountFromChain`, so one implementation can be tested here with fakes.
   `supabase/functions/join` stays untouched for current builds, and Edge Functions cannot
   import core.
   - **What field diagnostics say (2026-11-25).** A newcomer's phone came online and nothing
     said when first contact went through, since only its failures were noted. An `auth`
     record, op `first_contact`, says `ok` with action `session` when the join route's
     session is saved and `certificate` when the certificate route answers, or how it was
     refused (`joinRefusalRecord`), with the call's ms and the turn since the app started.
   - **The account.** `accountFromChain` takes a two-link chain only, and `checkChain` has
     already recomputed the id from the key, so it cannot name an existing member, an
     imported v2 person who has not signed in yet, or anyone else (section 5.12, Chains).
     An imported person has live memberships and no `auth.users` row until `v2-sign-in`,
     and `org_memberships` is plain text with no foreign key, so without this a chain
     could claim their id and inherit every role, and `v2-sign-in` would then lock the
     real person out. It runs in this order, in one function both routes share:
     1. An id that already exists is accepted only if its `app_metadata.chain_key` equals
        this key, and a missing `install_keys` row is then added again, so a failure
        between the two calls recovers on retry. Anything else is refused.
     2. A deleted id is refused, from `deleted_profile_ids`, a small table `_delete_account`
        writes, because `accountdeleted:` events are written only for live memberships.
     3. `pass_refusal(pass, role, madeAt)` is asked before any Auth call, unless this person
        has already redeemed this pass. It is read-only and shares its checks with
        `redeem_pass_for`, so a dead pass makes no account at all, and `createUser` is not
        an unlimited factory. `madeAt` is the invite link's, after `checkChain` checked its
        signature, and is left out for a link with none: the pass then stops a first use
        made past its `expiresAt`, or, with `madeAt`, a link made past it or more than 90
        days ago (2026-11-24, `20261124232000_nearby_newcomer_life.sql`). A pass's own
        invites row keeps the pass's expiry and no longer refuses by it, since
        `pass_refusal` has just decided under the same `now()`.
     4. `createUser` with the phone's own id and `app_metadata: { managed: true, chain_key }`,
        which is atomic with the account and only the service role can write. Today's retry on
        "already" errors is wrong with a fixed id, so it does not copy that.
     5. The `install_keys` row, then `redeem_pass_for`.

     A repeat with the same request id is safe. The route never deletes an account this
     request did not make, because a relay-made one may already hold events. If redemption
     is refused after a create, in a race for a pass's last use, the account stays: it
     holds nothing, and only this key can reach it. A database error or `PGRST202` answers
     503, never a refusal. `JOIN_RATE_LIMIT`, a binding of its own at about 20 a minute
     per address, runs before any signature check, and `useFirstContact` reads a 429 as
     not yet, because a town's phones can share one address.
   - **`redeem_pass_for`,** in this order. A token derived from a pass would let anyone
     who has seen one redeem it through `redeem_invite_v2`, `preview_invite` or
     `supabase/functions/join`, past every stop here, because `redeem_invite_for` finds a
     row only by hashing a plain token. So no token exists:
     1. If this person has already redeemed this pass, return the organization id, before
        any stop, so a repeat still answers after the uses run out, the flag goes off or
        the key is revoked.
     2. Refuse unless both `nearby` and `nearby_join` are on (`_org_joins_on`, which
        `nearby_certificate_facts` also uses to issue passes).
     3. Refuse an inviter's key that is revoked, or live privileges of the role this link
        chose that overlap `_manage_privileges()`, a SQL copy held to core's
        `MANAGE_PRIVILEGES` by the parity script. A role widened with no manage privilege
        still redeems, because `_invite_still_granted` caps it at what the inviter holds,
        and automatic upgrades such as `useTranslatorReview` must not refuse people months
        into their work.
     4. On a first use, insert the invites row, on conflict on `token_hash` do nothing, holding:
        `id = gen_random_uuid()::text`, `org_id` from the pass, `token_hash = 'pass:' || passId`,
        `role_id` the role this first use chose, `scope` `{ "level": "language", "languageId":
        <the pass's> }`, `expires_at` the pass's `expiresAt`, `issued_by` the pass's `inviter`,
        and `max_uses = pass.maxUses`, with no label or email. Append `v1.InviteIssued` only if
        the insert happened, under reserved ids `invitemember:` and `inviteredeem:`. No SHA-256
        hex can equal that hash, so no token can reach the row, and `issue_invite_v3` refuses
        anything else as a hash, so nobody can squat it.
     5. Call `_redeem_invite_row(actor, invite id, role)`, the body of `redeem_invite_for`
        split out, with the chosen role in place of the row's, which already holds used,
        expired, retired and no longer granted. `redeem_invite_for` stays as a wrapper,
        with its null-actor 42501 first, so store builds see no change (decision 152). An
        invite id is no secret and new functions default open, so both new functions are
        revoked from every API role, and a smoke proves it.
   - **The session.** Proof of the key signs the person in only with a matching
     `chain_key`, `first_session_at` null, `revoked_at` null and a looked-after account
     (Carl's answer, 2026-11-06), so an ordinary account's certified key gets nothing,
     however it got its row. After that, a helper's code as for anyone. This amends
     decision 75. The route never writes `first_session_at`. `nearby_certificate_facts`
     does, on all of that person's rows, because it holds a bearer token, and
     `useFirstContact` calls the certificate route straight after adopting the session,
     whatever the flag says, and retries until it succeeds. `take_sign_in_code_v2` closes
     the same rows, so a helper's code on another phone ends it too. So a lost reply can
     be retried whenever the phone next gets a signal, and a repeat has no more power than
     a first try. A refusal returns no session, so nobody holds a session with no
     membership, the transport stays offline and the work stays `pending`.
   - **The starting copy goes.** With the cursor at 0 and the marker set, `pullNow` takes
     the first-download route, not only when there is no checkpoint, which would keep
     anything forged for good. The server's first download replaces the copy, by the path
     that already replaces a language (decision 143), and the marker clears in the same
     commit, with `nearbyClaimed` moved to the new cursor, since the copy's seq was only a
     teammate's word. Where the server has no snapshot, the copy is dropped first, and the stream
     pulled from 0. The organization stream never has one, so it pulls into a temporary
     client on a `MemoryStore`, as `reports.ts` does, and writes the result in one commit,
     so the person keeps a working organization on a poor link. `loadUnits` takes no
     checkpoint while the marker is set. The log's pending and nearby events fold on top.
     Push then works as always, so the author is the caller and decision 11 holds.
   - **After.** The overlay goes when `org.members[actorId]` has any entry, live or
     removed, not at the join, or the person falls to "What brings you here?" during the
     first download. A refusal keeps the person and the work, and says so on Me and Sync.
     Someone with Invite can let that same id in with an ordinary invite. Sign In is
     unreachable for a local person, so the refused state on Me and Sync offers the
     scanner, and the phone posts that token to the join route with its chain and proof of
     key. The token is the permission (decision 59), so the route calls `preview_invite`
     before `createUser`, requires the invite's organization to equal the chain's, and
     still requires the chain, so a token holder cannot pick someone else's id. The work
     then goes up.
   - **The record goes** (2026-12-16). Once the certificate route has answered (`done`), the
     record goes with the overlay, and sooner if the person's session leaves the phone first:
     they sign out, delete their account, or the server ends it (`recordLeftBehind`, checked
     at every start too). From `done` on, the person signs in as anyone does, so Sign In,
     password sign-in and the lock's way back count only a person from the grant until first
     contact is over (`holdsPhone`). Before this, a `done` record outlived its session: Sign In
     offered only "Go on joining", Join refused because the phone held someone's work, and
     a phone whose newcomer had deleted their account went between the two for good (Carl's
     test, 2026-12-16).

From then on it is a phone like any other, so `nearby`, the door, freeing space and
section 5.11 need nothing more. This is medium-sized by a reader's estimate: about 30
files and 500 to 700 lines of app code, leaving out the starting copy, the join route,
chain checking and carried builds. Nothing measured that.

### 14.2 What the earlier phases do for it

None of this shows to anyone until `nearby_join` is on. These parts would be costly or too
late to change afterwards, so they go in with the earlier phases:

| Phase | What it does | Why it cannot wait |
| --- | --- | --- |
| 1 | Hello gives a range of protocol versions, what the phone can do and its reducer versions (section 5.3). | "Update the app" is a dead end for someone with no internet. |
| 1 | The door asks one lookup what a person may do (section 5.4). | A newcomer is not in anyone's organization fold yet. |
| 1 | `NearbyLink` assumes nothing about any one radio, and the Open step takes `kSess` from any source (section 5.12). | A QR code has to be able to start a link that discovery did not. |
| 2 | Certificates are chains, and phones make their own keys (section 5.5). | Phones must be able to accept a newcomer. |
| 3 | The `carried` profile goes in `eas.json` (section 14.4). | Adding it later costs a second Android store build and an iPhone review. |
| 4 | The relay checks each batch's own chain and answers per event, so phase 6 can add authors with no account yet (section 6). | Otherwise a newcomer's lost phone loses their work. |

### 14.3 What could stop it

- **The app's version, the biggest risk.** A phone cannot read a checkpoint from another
  reducer version (decision 110), and `REDUCER_VERSION` reached 21 in about eight weeks. A
  store build holds only the JavaScript from when it was built, and later JavaScript comes
  by over-the-air update, which a phone that has never been online cannot get. So a
  newcomer would often run a different reducer from the team. The plan's answer is the
  carried build (section 14.4), which still fails when a file goes out of date.
  - **If that proves too common:** a phone could read a starting copy from another reducer
    version, which is only safe if older code tolerates newer state, or phones that may
    let someone in could keep their pruned events, so a newcomer can fold them itself.
    That is decision 110's own condition for reversing, and it costs storage.
  - **Turned down:** passing on a phone's running JavaScript update. Expo's only supported
    way to load an update from another address needs `disableAntiBrickingMeasures`, which
    Expo says not to enable in production, because it removes the built-in update and any
    rollback. Writing into `.expo-internal` would depend on a library's private format.
    Updates are also not code-signed today (`app.json`), so a newcomer could not check
    what a teammate's phone gave them, and signing needs a private key that decision 51
    keeps out of build systems.
- **A factory-fresh phone.** The link needs no Play services, which removes the old worry
  about their version, but this is untested, and the phone's date is often wrong.
- **Installing offline.** Play Console offers a signed universal APK for each store build,
  which Google says uses the Play signing key and may be distributed elsewhere. Someone
  still has to save the file while online and replace it when it goes out of date, and
  whether a phone installed that way takes Play updates later is untested. Sending the
  installed app instead is less certain: reports say Play's own "Share apps" feature has
  been removed, and production builds are app bundles, so a phone holds split APKs, and it
  is not known how Quick Share through Files by Google handles them. Android developer
  verification expands globally in 2027, and Google's page does not cover a phone that is
  offline at install.
- **Refused work.** If a pass stops before the newcomer reaches the server (section 14.1),
  the join route refuses, and their work has no account to go under until someone with
  Invite lets that same id in. Phones that have seen the inviter's loss or the inviter's
  revoked key also stop exchanging with that newcomer until then, so their new work stays on
  their own phone and on phones that have not synced. That matches what the server would do,
  since a phone cannot tell an honest early signature from a backdated one, but it narrows
  purpose 2 for that person, and the screen says their work is safe here. A phone marked lost
  strands newcomers let in on it the same way.
- **One newcomer to a phone with nobody on it.** A family sharing one phone cannot add someone
  offline (section 14.1).
- **Source audio and guides.** They are not in a starting copy (section 14.1). Without
  them, a translator may not be able to do much. Without publishers' documents and `study@2`,
  no study guide will open until first contact, not even a team's own, and an FIA key-word
  list will not show.
- **Trust and privacy.** A newcomer cannot verify an APK or a starting copy offline. A
  forged copy is replaced at first contact, but anything they did until then rested on it.
  A language and this organization's member names also go to someone the server has not
  approved, so only someone holding `invite_members` can let them in, after one tap and a
  comparison of pictures, for a role with no manage privilege, and other phones send a
  starting copy only after their read gate passes the chain. Teammates cannot count a pass's
  uses offline; the server does that at the join. The typed name can copy a member's, though
  only under a new id and the pass's role. The security review covers all of this.

### 14.4 The carried build

The carried APK holds the team's JavaScript, so no update has to travel (Carl's choice,
2026-11-06).

- **Also for phones with no Play Store.** Phones in China cannot get the app from Play at
  all, so this file is how they get it, online or not. Until the first one exists, the
  real-phone test's APK serves on those phones.
- **When.** A merge into main that changes `REDUCER_VERSION`, `LINES_VERSION`, the
  protocol range or the Android fingerprint also makes a carried build, about twice a week
  at the reducer's pace so far. The first three decide whether a starting copy can be read
  and whether two phones can talk. The fingerprint is there because over-the-air updates
  after a native change reach the old runtime only through `release/android`, and decision
  155 deletes that branch once the new build is public, so a phone with no Play Store
  would get nothing for good until a newer file exists. Other merges do not need one.
- **The check.** `scripts/carried-build.mjs --check` asks for the file by name, and a 404
  means make one, because EAS clones only the latest commit, so it cannot diff. This also
  retries a failed publish by itself.
- **Never promoted.** `scripts/play-review.mjs` sends the newest build on the internal
  track to production review, so a carried build goes on the `alpha` track with release
  status `draft`, which that script does not read. EAS documents only production, beta,
  alpha and internal, so a named track is not on offer. It is an exception to decision
  157. It uses up a version code, so later store builds simply number higher.
  `store-build-guard` treats the profile as it does `production`, and `server-calls` holds
  its calls, since it is in the field too.
- **Its own profile.** `carried` extends `production` and keeps its channel, as an app
  bundle, because `get_android_build` matches on profile and fingerprint: with the
  `production` profile, a carried build could satisfy that check when the store build
  failed, and the next merge would publish an update for a runtime no store build runs.
  Adding it moves `eas.json`, so it goes in the one merge (section 7). Its workflow jobs
  stand apart from the store build's, so a failure cannot stall `publish_android_update`.
- **Getting the file.** A job fetches the build's signed universal APK (Android Publisher
  `generatedapks`, `GET generatedApks/{versionCode}`, then its download) and puts it in a
  new R2 bucket, with a token limited to that bucket (Carl's answer, 2026-11-06), served
  by the Worker at `https://next.langquest.org/apk/*`, under a name holding only its
  versions, such as `r21-l1-p1-<first 8 of the fingerprint>.apk`, with the same name in
  `Content-Disposition`. A carrier holds this file in Downloads or on an SD card, where no
  disguise applies, so the name says nothing about the app. One function computes the name
  for the script, the route and the screen. That stops a casual look and does not hide the
  app: the `.apk` extension stays, the install prompt names the app, and the browser's
  download list and history keep `next.langquest.org` (from memory, section 11 checks). It
  is apart from teams' recordings and their auth, and public by design. It cannot be a
  static asset, since Cloudflare's per-file limit is reported as 25 MiB. `/apk/*` goes in
  `run_worker_first`. A person creates the bucket and applies the credential. Someone with
  `PLAY_REVIEW_KEY` tries `GET generatedApks` on an existing build first, and that key's
  reads must stay read-only. A carrier downloads the file with their browser while online.
  The app does not download it, which keeps clear of Play's rules on apps downloading
  APKs, which are not confirmed. Whether China can reach this is untested (section 11).
- **Checking before leaving town** (decision 246, amended three times 2026-11-09). Getting the
  file is done online before a trip, and letting someone in is done in the field, so each
  has a screen of its own (Carl's choice). The screen (`get_install_file`), titled Download the
  install file since 2026-11-19 (Get the install file before, which read like Give the app
  beside it), counts a file by those versions alone
  (`docs/decisions/2026-11-18-carried-file-matches-by-versions.md`). Until 2026-11-19 it showed
  the start a name must have (`r21-l1-p1-….apk`) and asked the person to compare names; now
  the app checks the chosen file, and the start is named only when a wrong one is chosen.
  Share nearby's A new person lists three numbered steps, each with its moment (2026-11-19):
  1. Download the install file, before you go offline; 2. Give the app, when you are with the
  new person; 3. Let someone in, once their app is installed, on the same terms (a pass held,
  joining on, Android). Offline with the file in hand, the first is no step, since nothing on
  its screen can be done then: a line in its place says "Install file for a new person: Ready to
  give to a new person.", as Ready for offline does, with no number and no press, and the other
  two are numbered 1 and 2 (`installFileRow`, Carl, 2026-11-24). Online, or with no file in hand,
  it stays the first step: offline that screen can still choose a file got another way. Let someone in opens the screen from a line at its top saying the new
  phone needs LangQuest installed first, only while no copy is kept, since downloading needs
  the internet the field lacks; and Sync and offline's Ready for offline list opens it from its
  install file item (below). Let someone in keeps only the field: the role, Show the code, the
  code, the pictures, the one tap and the words of a version refusal.
  - *Its permissions* (Carl, 2026-11-19, `letInPermit` in `letInModel.ts`). Let someone in used
    only to check the nearby permissions and say to open Share nearby, allow what Android asks
    and come back, with no way there; a carrier coming from Give the app, which asks only for
    its own Wi-Fi permission, was stuck. It now asks Android itself, as Give the app does:
    Share nearby's line for the Android version with Continue, which asks for what is missing,
    or, once Android will not ask again, its settings line with Open settings. A phone that
    wears a cover asks nothing here, since Share nearby's warning comes before any prompt
    (decision 231): a line in the cover's own words (`src/disguise/i18n`, `LetInCover`) says
    to go back to Share nearby, tap Start sharing, allow what Android asks and come back.
  - *Getting it.* While online, Download in the browser, that screen's main button until the
    browser has been opened, opens `<Worker>/apk/<name>` in the phone's browser
    (`Linking.openURL`; the address is built in `src/server/carriedApk.ts`), which downloads
    it. Before it is pressed, numbered steps say what follows (Carl, 2026-11-19): the browser
    opens and downloads the file; it may warn that the file may be harmful, and to download it
    anyway; come back to LangQuest when it has finished, without opening the file (on the
    carrier's phone that offers to install the carried build over their app); then Choose the
    downloaded file. Each step's other way on (Choose a file you already have, Download it again)
    sits under its main button in the footer. Check my file was renamed Choose a file you already
    have (2026-11-19): it is the way in for a file got from a teammate, a card or a cable, and it
    chooses and keeps the file as well as checking it. A line says how the file reaches the new phone: with Give the app (14.5), or by Quick
    Share (which needs Google Play services on both phones), SD card or USB. A phone that
    cannot give the app is told only those three, and that the new phone may ask to allow
    installs from this source. Offline the button is disabled, with a line saying it needs the
    internet. The app requests nothing there itself.
  - *Then choosing it* (Carl's choice, 2026-11-18). A carrier came back from the browser to a
    screen whose main button still said to get the file, with the step that checks and keeps
    it (Check my file) a small button below. So the main button follows the job (`apkStep` in
    `carriedApkModel.ts`): Download in the browser until the person has gone to get the file
    for this phone's versions (`carriedApkOpened`); then Choose the downloaded file, which opens
    the same picker as Check my file, with a line saying to tap it once the download has
    finished (usually first among recent files) and Download it again beside it; and none once
    the file is in hand, a copy kept for Give the app (14.5), or, on a phone that keeps no
    copy, a file found right by its name, remembered in a second meta row (`carriedApkRight`,
    2026-11-19; before, only for that visit). In hand, a green line says it is ready to take
    offline, with what was kept or why this phone keeps none: Android before 10, or an older
    build of the app (`cannotGive`). After a right choice the screen says only what keeping it
    came to; a wrong one is named, with the start the right file has. Nothing shows until what
    the step rests on is read, so the button never changes under a finger. The download stays in the browser (decision 246, Google Play's Device and Network
    Abuse policy). The screen is Android only (`src/nearby/GetInstallFileScreen.android.tsx`),
    so the web and an iPhone, which never open it, carry a stub of its header and intro.
  - *Handed over by the browser's Open* (Carl's choice, 2026-11-20). Getting the file still
    took the browser, its warning that the file may be harmful, finding the way back to
    LangQuest and the system picker: too many steps outside the app for someone not technical.
    So the Worker also serves the same file as `/apk/<versions>.carried`, under a type of the
    app's own, `application/x-carried-build` (core `carriedFileName`, `CARRIED_FILE_TYPE`), and
    the Android app opens that type (a filter in app.json, which `withAndroidAppIcons` copies
    onto each disguise's alias). When the download finishes, the browser's own Open hands the
    file to the app as a content address: `useIncoming` holds it (`src/nearby/handedFile.android.ts`)
    and opens Download the install file once routing is past signing in
    (`openForHandedFile`), and the screen takes it once. Native reads its name from the
    provider (`installFileName`), since the address holds only a number, and it is then
    checked and kept exactly as a file chosen in the picker, `.carried` read as the install
    file's own name (`chosenName`). The steps now say: the browser downloads the file; when it
    finishes, tap Open, and LangQuest opens and checks it; if Open has gone, come back and tap
    Choose the downloaded file, whose picker offers the type too. Choose the downloaded file's
    line says LangQuest does not have the file yet if Open was not tapped.
    - **What it spares:** Chrome 113 on Android 14 (an emulator, 2026-11-20) downloaded the
      `.carried` file with no question, and its Open sent `VIEW` with the type straight to the
      app, with no chooser. The same bytes as `.apk` asked "File might be harmful". Opening the
      file can no longer offer to install the carried build over the carrier's app, which is
      why the old steps said not to open it.
    - **Why that is fair:** the warning is for installing an app, and the carrier's phone never
      installs this file. The new phone still gets it as `.apk` from Give the app, with its
      browser's warnings (14.5).
    - **What stays:** the download stays in the browser, and the person hands the file over, as
      with the picker (decision 246, amended 2026-11-20). A build without `installFileName`,
      which ships with the filter, still downloads the `.apk` with the old steps, since Open
      would find nothing to hand it to.
  - *How old, and the newest* (Carl's choices, 2026-11-20). The ready line names the day the kept
    copy was built (`builtMs`). A kept copy from an older native build than this phone runs, by its
    name's fingerprint, counts as behind at once (`keptFromOlderBuild`), so the screens say a newer
    file is ready, until a copy is kept under this build (`carriedApkKeptUnder`). The two-day rule
    for JavaScript stays (docs/decisions/2026-11-19-carried-build-refreshed-daily.md, amended).
  - *Nothing to download with the file in hand* (Carl, 2026-11-24). From 2026-11-20 the ready
    state offered Download the newest file while online, whatever the phone held, so right after
    the browser's Open handed the newest file over the screen still offered it, which read as
    LangQuest not having it. Now what the screen offers is one rule (`apkOffer`): with no file in
    hand, the step's own buttons (`apkStep`); with one, Download in the browser as the main button
    while a newer file is known and online (`behind`), Choose the downloaded file with Download it
    again under it when the file handed over or chosen on this visit did not check or could not
    be kept (`checkFailed`), and otherwise nothing. While a handed file is being kept, the card
    says so; once kept, the green line names the new copy's day. Coming back to the front, as
    from the browser, the screen reads the phone's copy again (`reread`), and a read that ends
    after a copy was kept never puts back the one it replaced (`readKeptFile`).
  - *Too old.* The press keeps the name in one phone-wide meta row, `carriedApkOpened`,
    which holds no person, organization or time. While the name this phone needs differs
    from it, the screen says the install file is for an older version and to download the new
    one, and Share nearby says the same line while online, under A new person, above its rows
    (one line in all three places since 2026-11-19). The words go when the two match again;
    the row stays, so the next version is caught too.
  - *Reminded while online* (Carl's choice, 2026-11-09; one place since 2026-11-18,
    docs/decisions/2026-11-18-sync-and-offline-one-screen.md). The install file is an item
    of Sync and offline's Ready for offline list, a packing list for a trip, on Share
    nearby's terms for A new person (`joinRows`), online or not, by the screen's own step
    (`apkStep`): never got (no `carriedApkOpened`), got for an older version (`apkStale`),
    downloaded but not chosen yet, or ready, which it says only once the file is in hand.
    Until 2026-11-19 a press that only opened the browser read as "Got", even when the
    download failed. Nothing shows before what it rests on is read. Anything but ready turns
    the fold's line amber ("No install file for a new person yet", "Install file for a new
    person: for an older version", "…: not chosen yet"). The item links to the screen
    (`sync_status → get_install_file`): while online for never got and too old, which offline
    say that downloading needs the internet, and online or not for downloaded, since choosing
    a file needs none. Ready says when to delete the file only on a phone that keeps no copy
    (`installBlock` in `syncScreenModel.ts`). The rule is `installFileItem` in
    `carriedApkModel.ts`, read by `useInstallFile`; on an iPhone and the web its hooks are
    plain stubs, so the item never shows. The Share nearby row's
    amber line and the Ready for offline card's line it replaces said the same at the same
    moments (Carl, 2026-11-18).
  - *Check my file.* Opens Android's system file picker (`expo-document-picker`, which needs
    no permission; the file is not copied) and compares only the chosen file's name with the
    versions needed, whatever fingerprint ends it: a right one is remembered as got and as
    right, and a wrong one says "This file is for a different version: you need
    r21-l1-p1-….apk". `expo-file-system`'s picker was not enough: it gives the picked file's
    address, not its name.
  - *Refreshed daily* (Carl's choice, 2026-11-19,
    docs/decisions/2026-11-19-carried-build-refreshed-daily.md). A merge makes a file only when
    the versions or the fingerprint change, so a file kept its first JavaScript for weeks while
    OTA updates reached store phones. Once a day, `.eas/workflows/refresh-carried.yml` checks
    main's file by its recorded app code (`appHash`, R2 metadata `app-hash`) and, when main has
    moved on, builds, uploads and publishes one in its place under the same name. Native reads
    when a kept copy's JavaScript was built (expo-updates' `commitTime`, `builtMs`), and when it
    is more than two days older than the app the carrier runs (`keptBehind`), Download the
    install file, Ready for offline and Share nearby's A new person say, while online, that a
    newer file is ready. Since 2026-11-19 it is amber, on Sync's folded line too ("Install file
    for a new person: a newer one is ready"): the older copy still lets a new phone join, but
    the newer app may hold fixes the newcomer needs offline (Carl).
  - *Told the day a newer file lands* (Carl's choice, 2026-11-25). The two-day rule said nothing
    of a file refreshed the same day: a carrier who kept the morning's file never heard of one
    made at noon, by hand, with the fix they were to test. The publish now records when each
    file's JavaScript was built (R2 metadata `built-ms`, the same `commitTime` native reads in
    the kept copy), and the Worker gives it on `GET` and `HEAD /apk/<name>` as
    `x-carried-built-ms`. A phone keeping a copy asks with `HEAD` while online, at most once in
    ten minutes for its screens together (`builtOnServer`), and a file built after its copy is a
    newer one ready (`keptOutdated`). The same file is never newer, so a download never brings
    it back. With no answer (offline, a file published before the time was recorded, a copy
    whose time native could not read) the two-day rule decides as before, and a copy from an
    older native build still counts at once (`keptFromOlderBuild`).
  - *A phone whose build has no file.* Files are made only at merges into main, for main's
    fingerprint, so a phone on another build (a store build from before publishing worked, or
    a release branch's) asks for a name the bucket lacks. The Worker sends it, by a 302 that
    is never cached, to the newest file for the same versions, by the Play version code the
    publish records on each file, so the browser downloads that file under its own name. Any
    such file lets a new phone join this one: a join checks only the reducer and lines
    versions. Carried builds on release branches were turned down: each would take a version
    code above the store build in review, which a phone installed from it could then never
    take from Play.
  - On a phone that keeps no copy, a help line says: "When everyone you came for is in, delete
    this file. You need internet to get it again." It gives no reason, and does not mention a
    disguise (decision 171's amendment of 2026-10-29). A phone that keeps a copy is told
    instead that it can delete the one in Downloads: until 2026-11-19 it showed both lines,
    which disagreed on when, and "this file" did not say which of the two copies. A carrier whose own phone wears a disguise sees two more lines,
    only on their screen, through an `.android` stub: on Let someone in, that the new phone
    will show LangQuest until they choose another look under More settings, and on Get the
    install file, that the browser's history and download list show where the file came from. Nothing crosses the link about a disguise.
- **When they still differ.** A starting copy moves only between phones on the same
  reducer and lines versions. Hello compares them (`versionsDiffer` in the session report;
  the wire is unchanged), and both screens say so: the inviter's that their app is a
  different version and that they need this phone's file, by name; the newcomer's that its
  app is a different version from the teammate's, and to get the install file from them,
  install it and scan a new code. Teammates on other versions still exchange events as usual
  once the newcomer has a starting copy.
- **After install.** A carried build uses the `production` channel, so when the phone gets
  online it takes over-the-air updates like any other.
- **No automatic protection** (Carl's choice, 2026-11-18). Play's automatic protection adds an
  installer check to every APK Play makes, this one too: installed from a file, the app
  opens the Play Store and closes, which a phone with no Play Store or no internet cannot
  get past (carried build 56, 2026-11-17). Play can turn it off only for the whole app or,
  by hand, for one release, and its API's unprotected APKs are splits, so it is off for the
  whole app, a setting in Play Console with no API (`docs/environments.md`, "The carried
  build"). `carried-build.mjs` refuses an APK whose manifest, code or files name
  `com.pairip`, before writing anything
  (`docs/decisions/2026-11-18-play-protection-off-for-carried-builds.md`).

### 14.5 Handing the install file over Wi-Fi

Built 2026-11-18, not yet tried between two real phones (section 11). Carl's choice, after his
own offline install test worked but took too many steps for people who are not technical
(answers 29 to 31, docs/decisions/2026-11-18-give-the-app-over-wifi.md): the browser's warning on an app file, finding
the file in Downloads, sending it by Quick Share from a files app, and Quick Share needing
Google Play services on both phones, which phones in China do not have.

**The idea.** The carrier's phone hands the file over its own Wi-Fi. The new phone joins that
Wi-Fi from a QR code and downloads the file from a small page the carrier's phone serves, then
the person taps it to install. Neither phone needs the internet or Google services. The app
still never downloads or installs the file (decision 246): it serves a file the carrier got
with the browser and chose once. Google Play's Device and Network Abuse policy says an app "may
not download executable code (such as dex, JAR, .so files) from a source other than Google
Play", which is why the download stays in the browser. Quick Share, an SD card and a USB cable
stay as other ways.

**Why two codes.** A QR code holds either a Wi-Fi login or a web address, not both. The usual
way round it, the "Sign in to network" page a phone opens by itself on joining, needs a name
server on port 53, which an app cannot open without root. So the carrier's screen shows two
codes, one after the other, as Let someone in shows two pictures.

**The carrier's phone.**
1. **Before the trip, online.** Get the install file opens the browser as now. Check my file,
   or Choose the downloaded file, the main button once the browser has been opened (14.4),
   then also keeps the file: a right name is copied into the app's own folder
   (`filesDir/install-file/`, `keepInstallFile`), and native keeps the copy only if it is this
   app's own: the same package and the same signing certificates as the running app
   (`PackageManager.getPackageArchiveInfo`), and its runtime version, read as expo-updates reads
   it, must start with the fingerprint its name says, so a real but older build under today's
   name is refused. The module sends files only from the app's own folders, and that check needs
   a real path, so a copy (from the picker's content URI, at most 1 GiB), not a lasting grant on
   the chosen file.
   That settles section 13's old question on checking the signer. A file that fails is not
   kept, and the screen says it is not LangQuest's own; with too little room it says so (100 MB
   stays free). The copy stays until this phone needs other versions, then goes (answer 31,
   `keptStale`), and the screen says the one in Downloads may be deleted. An older binary under
   this update has the module without these functions, and says to update from the store; a
   phone on Android 9 or older is told that no update mends it, and to send the file another
   way (`cannotGive`, 2026-11-19: one line used to cover both, wrong for one of them).
2. **In the field: Give the app** (`give_app`, a new screen, from Let someone in's line that
   the new phone needs LangQuest first, and from Share nearby's A new person). Its first line
   says what is coming: this phone makes its own Wi-Fi network, and the new phone scans two
   codes with its camera. One main button, Show the first code (Start until 2026-11-19):
   - The phone forms a Wi-Fi Direct group (`WifiDirect` in `WifiLinks.kt`: a name in
     Android's `DIRECT-xx-` form with nothing in it that names the app, and a random
     passphrase) and starts the file server on the group's own address (`groupOwnerAddress`).
   - **Step 1, join:** a QR code of the Wi-Fi login (`WIFI:T:WPA;S:<name>;P:<passphrase>;;`,
     with `\ ; , : "` escaped), and a line saying the second code shows by itself once the new
     phone has joined, and to tap Next if it does not (2026-11-20). The status counts the
     group's clients (`joined`, `requestGroupInfo`), and a rise moves to code 2 (`stepAfterJoined`),
     so Back to the first code holds while that phone stays. A phone that joins as plain Wi-Fi
     is listed: the supplicant reports every authorized station, and the framework adds one with
     no Wi-Fi Direct address by its interface address (traced in AOSP, Android 10 to main). Under
     it, for a phone that cannot read the code, a line saying to choose this network in its Wi-Fi
     settings, then the name and password.
   - **Step 2, download:** after Next, a QR code of the page's address
     (`http://<group address>:<port>/`), with the address in text.
   - **While it sends:** "Sending: 120 of 212 MB", from the server's count of bytes sent.
   - **Step 3, install:** once a download reaches the file's end, "3. Install it": the file
     is sent, open it on the new phone and tap Install, and the way on to Let someone in.
     Where this phone can let people in and its build has the functions, Let them in hands the
     group to Let someone in instead of stopping it (`handsOver`, `giveHandOver.ts`), and the
     line says LangQuest on the new phone will find this phone by itself (2026-11-20, below).
     Both codes fold away under Give it to another phone. Back to the first code shows only
     before the file starts, since after that the stage follows the file, not the step.
   - Stop, leaving the screen, or 15 minutes with no phone downloading ends the group and the
     server. A failure says what to do and to try again; a busy Wi-Fi Direct says to wait a
     moment (it named Share nearby before, which is only one cause, and had no way to stop it).
     A phone holds one Wi-Fi Direct group at a time, so this and a Share nearby session never
     run together.
   - A carrier with no kept file, or a file for other versions, is sent to Download the
     install file first (online).
   - **Send with Quick Share** (2026-11-20): Android's share sheet with the kept file
     (`shareInstallFile`), read through a FileProvider of the module's own
     (`InstallFileProvider`, not exported, the kept file's folder alone). Not while a group runs,
     since the sheet sends the app to the background, which stops it.
   - **One of two ways** (Carl, 2026-11-20). Offered first as a second button under Show the
     first code, with one line of what the new phone does, Quick Share read neither as one of two
     ways nor as an order of steps. Before a group runs, the screen now asks "Choose one way to
     send it" with two radio rows, as Let someone in asks for a role: This phone's Wi-Fi (the
     new phone scans two codes; any Android phone), chosen first, and Quick Share (both phones
     need Google Play services). Under them, only the chosen way's steps, and its one main
     button in the footer: Show the first code, or Send with Quick Share. Quick Share's steps go
     in the order they are done, numbered right through, under who does them
     (`quickShareSteps`): first on the new phone, open Quick Share and choose Everyone; then on
     this phone, send; then on the new phone, accept, open, allow and install; last, where this
     phone can, tap Let them in, which opens Let someone in (no group runs to hand over). The
     line saying phones sold in China lack Google Play services is gone from the screen. A build
     whose module cannot share shows the Wi-Fi way alone.

**The new phone.**
1. The camera reads code 1 and offers to join (Android 10 and later, in the camera, Google
   Lens or Wi-Fi settings' QR button). An older phone types the name and password.
2. The camera reads code 2, and the browser opens the page: what this is ("Install
   LangQuest"), the size, one Download button, and three pictures of what follows on a phone:
   open the file, allow installs from this source, install. The words are in the carrier's
   app language; the pictures carry the meaning for someone who does not read it. After
   Download, Chrome warns twice: that the file can't be downloaded securely (the page is plain
   `http`), and that it may be harmful (an app file). The carrier's code 2 says to keep it and
   download it anyway (Carl's test, 2026-11-20). The page's first step says to tap the browser's
   Open when the download finishes and, since Open goes after a while, where the file is then: in
   Downloads, from the browser's menu or in the Files app, by its name. A page cannot open the
   file itself.
   Since 2026-11-20 the download starts by itself: the page's meta refresh asks for
   `/<file>?auto=1` a second after it opens, which is not script, so the CSP stands. The
   server answers that with 204 for a phone that has already asked for the file, since in
   Chrome 113 (an emulator) a Download tapped in that first second started a second download,
   whose "download multiple files?" question can block the address for good, and a reload or a
   restored tab downloaded again behind "Download file again?". The button stays for a browser
   that does not follow the refresh, and the page's steps say so. Chrome 113 showed only "File
   might be harmful" for both, and the same over an address it treats as not secure.
3. The download takes about a minute at 4 to 10 MB/s. The person taps the file, allows the
   browser once, and installs.
4. **Joining with no third code** (Carl's choice, 2026-11-20). The new phone is still on the
   carrier's Wi-Fi, so:
   - **The carrier's side.** Let someone in, given the group by Let them in, hosts its link on
     it (`hostOnGiveGroup`: a listener on the group's address, under its name and passphrase)
     and has Give the app's server answer `/join` with a 302 to the join link (`setGiveJoin`).
     The code is still shown, with a line saying the new phone finds this phone by itself, and
     it lives 15 minutes, Give the app's idle limit (`LET_IN_GIVE_CODE_MS`), not two. Let
     someone in then owns the session and stops it when its attempt ends or the screen is left
     before the press. The group stays up while the link lives (the starting copy runs over it),
     after the page has stopped.
   - **The new phone's side.** Newly installed LangQuest, on a phone with nobody on it
     (`guest`, and `phoneNotEmpty` finds nothing) and on a newcomer's screen, asks
     `findGiveJoin` every 4 seconds (`useGiveJoinFinder`). Native asks the gateway of each
     Wi-Fi network that is a candidate (`GiveJoin.candidates`): 192.168.49.1, Android's usual
     group owner, first, then any network with no internet (not `VALIDATED`) and a private
     gateway, since the first tethering module of Android 11 gives the owner a random
     `192.168.x.1`. A router with working internet is never asked. It asks port 8080 for `/join`
     through that network with a raw socket, so the app's cleartext policy is not involved, and
     takes only a 302 whose Location has a join link's shape. A `join` key goes the way a scanned
     code goes (`useIncoming`), once. Native's `join` then tries the same candidates' gateways on
     the link's port, within 3 seconds, before asking for a network, so no system dialog shows.
     It takes that shortcut only when the gateway's `/join` link names the same Wi-Fi as the join,
     so no other join, a teammate's sync included, is caught by a captive portal that accepts any
     port. The pin in the link makes it refuse any phone but the one whose link it holds. A
     server on some other network with no internet could hand it a link of its own and learn the
     name typed, but it can grant nothing without an inviter's chain to the root keys, so the
     finder opens one link a run and none behind a cover (review, 2026-11-20).
   - **Fallbacks.** The page's fourth step: open LangQuest, and if it does not find the
     teammate's phone, come back and tap Join (`/join`, which opens the app with the link). A
     Join tapped before the carrier shows the code comes back to the page at a note (`/#wait`,
     shown by CSS `:target`) saying to wait for Let them in and Show the code, then tap Join
     again, where it was a bare "Not found" (2026-12-02). And the code on the carrier's screen.
   - **What it costs.** Anyone on the group, which needs code 1, can read the join link, as
     anyone could photograph the code before. The inviter's one tap with the two pictures still
     decides (14.1, 3).
   - **Not tried on two real phones:** emulators have no Wi-Fi Direct.

**What exists already.**
- The Wi-Fi Direct group with a chosen name and passphrase, Android 10 and later
  (`WifiP2pConfig.Builder`, `WifiLinks.kt`), and its known address. An ordinary phone joins a
  group as plain Wi-Fi with its passphrase. The local-only hotspot is not used: no public API
  gives its address (`Hosted.kt`), and the second code needs it.
- A server socket bound to the group's address, tested over loopback (`Hosted.kt`).
- The permissions Share nearby already holds for Wi-Fi Direct: `NEARBY_WIFI_DEVICES`
  (`neverForLocation`), and fine location only up to Android 12.
- QR codes (`react-native-qrcode-svg`, the kit) and the system file picker
  (`expo-document-picker`, `ACTION_OPEN_DOCUMENT`).

**What is new.**
- **Native, in the nearby module (Kotlin):** a small HTTP/1.1 file server on the group's
  address. `GET /` gives the page (HTML handed over from JavaScript). `GET /<file name>`
  streams the kept file from its content URI with its length, type
  `application/vnd.android.package-archive` and its name in `Content-Disposition`, and
  honours `Range` with an ETag and `If-Range`, so a cut-off download resumes. Anything else is
  404. It serves that one file and nothing else from the phone, closes unanswered any caller
  outside the group's subnet, sends the page with a strict Content-Security-Policy, and holds
  four connections at once (a 503 past them), each at most 15 minutes and at least 16 KiB/s while
  the file goes. It reports bytes sent, and stops if the group goes and after 30 minutes in any
  case (security review, 2026-11-18). Pure Kotlin on `java.*` over a stream
  source, so JUnit runs it over loopback as it does `Hosted`. Also: keep a picked file's grant,
  and check a file's package, signer and versions.
- **JavaScript:** `giveAppModel.ts` (the Wi-Fi code's text and its escaping, the address code,
  the steps, the page's HTML from the words, the timeout); `useGiveApp.android.ts` with a
  plain stub elsewhere; the screen, lazy, beside Share nearby's; about 20 English lines in
  16 languages.
- **The flow:** `give_app` as an app-only screen, with edges from `let_someone_in` and
  `share_nearby` and their reasons in `specParity.test.ts`, and its contract.

**Privacy and disguise.** The Wi-Fi name says nothing about the app, the organization or
anyone. The page names LangQuest only to the person installing it, and holds nothing about the
team. The server answers only phones on the group, which know the passphrase from the code,
and serves only the install file, which is public anyway (decision 246). A disguised carrier's
screen says what Let someone in already says, and nothing on the carrier's phone changes.

**Store declarations and policy.** No new permission is expected, and none to install apps:
`REQUEST_INSTALL_PACKAGES` stays out, and the new phone installs through its own system dialog.
Nothing is sent to the server or anyone else, so Data safety does not change. To confirm while
building: whether Android 17's local network access asks anything of a server on a Wi-Fi Direct
group. The module's links already listen there without `ACCESS_LOCAL_NETWORK`.
`docs/play-store-declarations.md` is checked at the time.

**Tests.**
- JUnit for the server: its routes, `Range`, 404 for anything else, one file only, the count
  of bytes sent, and stop.
- Unit tests for the model: the Wi-Fi code's escaping, the address code, the steps and the
  timeout.
- Screen tests for each step, the stub on other platforms, and the parity edges.
- Two phones are the real-phone test's (section 11). Maestro drives one phone.

**Phases.** Each one is shippable alone.
1. Keep and check the file: the lasting grant and the signer check under Check my file.
2. The server, the group and Give the app.
3. The real-phone test across makers.

It is native code, so it reaches phones with a store build, not an update. A decision then
amends 246, which says the newcomer's file travels by Quick Share, SD card or USB.

**Rough size.** About 400 to 600 lines of Kotlin and TypeScript, with tests. Nobody has
measured that.

## 15. Sharing while the app is open

Drafted on 2026-11-23 for Carl Sauder: improvements to the experimental feature, so a team
shares without anyone remembering to open Share nearby. Its phases are 7 to 10 (15.10). Phases 7,
8 and 10 are built (2026-11-23), and 15.10 has phase 8's numbers. Carl chose to build phase 10
after them, since it can be turned off wherever battery life, security or anything else argues
against it; 15.14 has his answer and the defaults taken, and 15.13 is recorded as
`docs/decisions/2026-11-23-share-while-langquest-is-open.md`. Where what was built differs from
the draft, 15.6 says so under "As built". Nothing in it was run on a phone.

### 15.1 The goal

Today a team shares work without internet only when two people both open Share nearby and keep
it open until it says "Up to date" (decision 232, section 2). People
forget, so review and the protection against a lost phone wait on someone remembering.

Carl asked (2026-11-23) whether sharing could just happen when phones have no internet, so
nobody has to pay attention to it, and named three costs to weigh: battery, security, and how a
person sees how up to date they are with teammates who may or may not have been nearby lately.

This section proposes three things, in this order:

1. **Shows each teammate on Sync and offline**, with how recent the newest work held from them
   is, so a person can see where they stand without opening Share nearby (section 15.4).
2. **Reminds a person** when their recordings are on no teammate's phone, using no radio
   (section 15.5).
3. **Shares quietly while LangQuest is open**, in front, on a phone with no internet, for
   organizations staff turn it on for (section 15.6). Never in the background, and never on a
   phone that wears a disguise.

Items 1 and 2 change no decision and can be built at any time. Item 3 partly supersedes
decision 232 and widens the security bound in section 5.5, so it waits for
Carl's yes, a fleet scenario that shows it helps, battery numbers from the real-phone test, and
a security review (section 15.10).

### 15.2 What does not change

- **The protocol.** Find, the echo, Hello, the door, batches, manifests, claims, holdings,
  chains, generations and the revocation list are as section 5.12 says. Two
  phones in this mode speak to each other, and to a phone with Share nearby open, exactly as two
  phones on the screen do. No new event, no reducer change, no `REDUCER_VERSION` bump.
- **What a nearby phone may do** (decision 211). It is not a `Transport`; only the server
  confirms.
- **Share nearby itself.** Its screen, its permissions, Hold teammates' recordings, A new
  person, Give the app and Let someone in stay as they are.
- **What is kept** (decision 230). No meeting time, place or person is kept, here or in
  diagnostics, but one exception taken on 2026-11-24 (15.8): on a phone that may run the mode,
  the day it last met each teammate on Share nearby, for 14 days at most. Section 15.9 asks
  whether another is worth it; a second came on 2026-11-30, when each teammate's last session
  finished and a later try did not, for 14 days at most (15.20).
- **The disguise** (decision 171, answer 15). A phone that wears
  a cover still shares only after a press, for ten minutes at most.

### 15.3 Why not in the background

Sharing with the app closed was turned down in section 10. Looked
at again, it is mostly not possible, and where it is possible it costs more than it gives.

- **iPhones cannot do it with this design.** In the background iOS scans only for a fixed
  service UUID and moves an app's advert into an overflow area only other iPhones scanning for
  that UUID can read. Find's advert has nothing fixed in it on purpose (5.12, Find; decision
  171), so a backgrounded iPhone could neither find teammates nor be found. Joining an
  Android's Wi-Fi Direct group or hotspot also takes a system prompt each time (decision 256),
  which cannot happen in the background.
- **Android would have to announce itself.** An unfiltered scan stops when the screen goes off
  (5.8). Keeping radios on in the background needs a foreground service, which on Android 14
  and later needs a declared type (`connectedDevice`) and a Play Console declaration, and always
  shows a notification that names the application. On a disguised phone that notification gives
  the disguise away.
- **The phones the link was chosen for kill background work.** Xiaomi, OPPO, vivo and Huawei
  stop background services unless each person finds and changes a battery setting, and these are
  the phones without Play services that decision 224 built the link for.
- **Battery and exposure have no natural end.** In the background nothing bounds how long the
  radios run, and a phone in a pocket would broadcast through a market.

Since 2026-12-29 a phone that leaves the screen with a connection open has up to two seconds to
say goodbye on it (5.12, `stopAll`). It finds nobody and is found by nobody meanwhile.

While the app is open and in front, all four go away: an iPhone scans without a filter as it does
on Share nearby, Android needs no service or notification, nothing is killed, and the screen
going off ends it.

### 15.4 Teammates on Sync and offline

*Moved on 2026-11-30: Sync and offline has no Teammates fold, and each teammate is a row in
Share nearby's one Teammates list (15.19).*

Ready to carry already works out, for each teammate, whether the newest work this phone holds
from them is from today, since this phone was last online, or older, and when they made it
(`readyToCarryOf`, `apps/mobile/src/nearby/readyToCarryModel.ts`). It reads facts from the
language's store (`carryFactsOf`, `nearbyCarry.native.ts`), and only `inRange` comes from a
running room. Today only Share nearby shows it.

- **A Teammates fold on Sync and offline** (`apps/mobile/src/screens/sync.tsx`), shown where the
  organization has `nearby` on and this phone holds a certificate. Its line says the least recent
  teammate ("Furthest behind: Sam, nothing new since you were last online", or "This phone has
  today's work from every teammate"), and it opens to one row each: name, and the words Share nearby uses for
  what this phone holds of their work, up to when. Its help says it is not when the two last
  shared: a teammate who has not worked today shows an older time. It is computed with an empty
  `inRange`.
- **It lists teammates as Ready to carry does,** from the vector, holdings and the language's
  members, never from who met whom (decision 230), and counts work a third phone relayed.
- **It is read when the screen opens and after each exchange,** never ticking in `ctx`.
- **Offline, where this phone may share while LangQuest is open,** each row also says until when
  it shares with that teammate (2026-11-24, 15.8).
- **Words:** the existing `CarrySeen` keys, so all 16 catalogs and help mode reuse them; one new
  title and one new help line.
- **This amends** `docs/decisions/2026-11-18-sync-and-offline-one-screen.md` (a fold it does not
  list).

### 15.5 A reminder that uses no radio

Sync and offline's row on Me says first what needs noticing. It gains one case, after refused
and before waiting to send: offline, and some of this person's recordings waiting to upload are
named by no teammate's holdings. The line says "N recordings are only on this phone" and opens
Sync and offline, where a button opens Share nearby.

- **Holdings are what this phone was last told** (section 5.11), so the line
  says "as far as this phone knows" in help, and is wrong only towards reminding.
- **Shown only where Share nearby is offered** (`nearbyRowShown`), and never as a notification.
- It counts recordings, not events: a phone cannot know what events a teammate holds of its own
  without a meeting record (decision 230).

### 15.6 Sharing while the app is open

**When it runs.** One pure gate in `nearbyModel`, beside `radiosMayRun`
(`apps/mobile/src/nearby/nearbyModel.ts:385`):

`openMayRun({ feature, switchOn, granted, offered, worn, active, offline, busy, screenOpen })`

| Input | True when |
| --- | --- |
| `feature` | The organization has `nearby` on, as last heard, or the phone holds its certificate (15.15; before 2026-11-29, `nearby_open`, The flag, below). |
| `switchOn` | The Share nearby switch is on (15.15; before 2026-11-29, "Share while LangQuest is open", on until turned off). |
| `granted` | Every permission Share nearby needs was already granted. The mode never asks. |
| `offered` | `nearbyOffered`: a certificate for the organization and a discovery key for the language. |
| `worn` | The phone wears a cover (`useAppCovered`). The mode never runs then. |
| `active` | `AppState` is `active`, so LangQuest is in front with the screen on. |
| `offline` | `isOffline(ctx.language.online)` (`apps/mobile/src/sync/uploadsModel.ts:167`). Unknown is not offline. Since 2026-11-29 a room already running reads as offline for a minute after the phone comes online, and while in a session (`offlineForSharing`, 15.15). |
| `busy` | Recording (`isRecording`, `recording/recorderState.ts:76`) or playing (`subscribeNowPlaying`, `audio/nowPlaying.ts`). The mode pauses, as transfers already defer while recording. |
| `screenOpen` | Share nearby or Let someone in is open. They own the radios then, and the mode steps aside. |

It runs when `feature && switchOn && granted && offered && !worn && active && offline && !busy &&
!screenOpen`, for the open language only (decision 37), and asks again after every await, as
Share nearby's starts do.

**One owner for the radios.** The native module is one radio. The room moves out of
`useNearby.native.ts` into one owner per open language, mounted where `ctx.language` lives, with
two modes: `screen` (today's Share nearby) and `open` (this). Share nearby opening switches it to
`screen`, which starts a fresh run as today; closing it switches back. Progress stays in the
owner's own store, read by Share nearby alone, so nothing ticks in `ctx`.

**What the `open` mode does differently from the screen** (since 2026-12-04, on a phone with no cover, the
`screen` column is a meeting, turned on with its own switch, not the page; 15.23; since 2026-12-08 it is a
share a person tapped for on a card, mode `run`, and the `open` column offers taps, makes a hotspot for a
partner that tapped, and limits files and the screen by the battery: 15.24):

| | Share nearby (`screen`) | While open (`open`) |
| --- | --- | --- |
| Starts | On opening (on a disguised phone, on a press) | By itself, when the gate opens |
| Asks for permissions | Yes, after a line saying why | Never |
| Keeps the screen awake | From Find on; with no cover since 2026-12-04, through the meetup and while it shares (15.22); a meeting, the whole meeting (15.23) | While it shares with a teammate, up to ten minutes a session (since 2026-12-04, 15.22); else never, and the screen going off ends it |
| Taps ("A teammate may be nearby") | Yes | Never. Two iPhones, which only meet by a tap, wait for Share nearby |
| Hotspot | Hosts, and joins after a system dialog | Neither: Wi-Fi Direct only, or events over Bluetooth |
| An iPhone joins Wi-Fi | After a system prompt | Never an Android's: events over Bluetooth, audio waits (`radiosFor` gains `quiet`, as it has `worn`). Two iPhones use Apple's direct Wi-Fi once such a link came up on the phone (since 2026-12-04, 15.22) |
| When "Up to date" | Listening bursts, then stops at the idle limit (5 minutes); with no cover since 2026-12-04, the switch's timing and no idle stop (15.22); a meeting looks all the time until it ends (15.23) | Keeps advertising; scans in short bursts; no idle stop |
| What moves | Events, then needed files, open for review, backups | The same between two Androids on Wi-Fi Direct, and two iPhones on Apple's Wi-Fi once answered (15.22); otherwise events, and since 2026-12-29 a few short recordings (15.34). About 100 MB of files a session on battery, no limit on power (since 2026-12-04) |
| A starting copy (2026-11-24, review items 6 and 26) | Given on Android, to a teammate whose read gate passes; taken whenever this person's copy is missing, short or lost | The same: an Android gives one only to a phone that asks, and a person let in offline takes one whenever theirs is missing, short or lost |
| Shows | Progress, teammates, What was shared | Nothing while it runs; section 15.4's fold after |

- **No hotspot.** A local-only hotspot's server listens on every network the phone is on
  (decision 224, amended 2026-11-07), and joining one shows a dialog in the middle of someone's
  work. Between two Androids where Wi-Fi Direct will not come up, events go over Bluetooth and
  audio waits for Share nearby.
- **Between an iPhone and an Android**, an Android echoes the iPhone's salt, so they meet
  without a tap (decision 256), and events go over Bluetooth. Audio waits.
- **No idle stop, but a quieter wait.** At "Up to date" the room keeps advertising, since that is
  how a teammate who arrives finds it, and scans in bursts (a starting guess of 6 seconds a
  minute, an argument from JavaScript like every other tunable). The idle limit exists on the
  screen so a pocketed phone with its screen kept on stops broadcasting; here the screen is never
  kept on, so the screen going off is the limit. (Since 2026-12-04 it is kept on while a session
  runs, ten minutes at most, and Share nearby with no cover lets the screen sleep after its
  meetup in place of its idle limit: 15.22. A meeting, since later that day, keeps the screen on
  and ends ten minutes after the last transfer: 15.23. Since 2026-12-08 the switch keeps it on
  while it shares or a card waits, ten minutes from each and never below a fifth of the battery,
  and a tapped share for its whole run: 15.24.)
- **A session cut short resumes.** If the screen goes off during a transfer, the room stops as
  it does on `blur`, and the next run resumes from the vector. Needed files and files open for
  review go first, so what matters most moves in the shortest meetings.

**The switch.** "Share while LangQuest is open", a 48 pt switch row on Share nearby's With
teammates, beside Hold teammates' recordings, with a line: "When you have no internet, your phone
shares with teammates nearby while LangQuest is open." On by default where the organization has
`nearby_open` (Carl to confirm, section 15.14). On a disguised phone the row is not shown and the
mode does not run, whatever the switch says. A person who never opened Share nearby has granted
nothing, so the mode does nothing until they open it once; the reminder in 15.5 brings them there.

**What shows while it runs.** Nothing that ticks, no notification and no name on screen, since
a name popping up in front of others is its own exposure. Sync and offline's status sentence says
"Sharing with teammates nearby while LangQuest is open" while the gate is open, and the Teammates
fold (15.4) and What was shared on Share nearby show what moved.

Where the mode is on for the person (the organization's `nearby_open`, the switch, no cover), the
Share nearby row's line on Sync and offline says so even while the room does not run (Carl,
2026-11-25: a person let in offline saw only the row's jobs and could not tell it was on).
`nearbyRowWords` picks one of three: sharing now while the room runs; "On, but this phone needs
something allowed or turned on. Open Share nearby to see what." where a permission is missing
(online too, since it is granted once, before the person is where there is no internet) or,
offline, a radio is off; else "On: shares with teammates nearby while LangQuest is open without
internet". `useWhileOpenRow` reads the permissions and radios without a prompt, again on coming
back to Sync or to the front; what is not read yet counts as on.

**Why it waited (2026-11-25).** A phone let in offline shared nothing for about 21 minutes after
its join, and no record said why: the gate wrote nothing, nor did a rest after the room's pieces
were missing. Now a wait of a minute or more, with the mode wanted, the app in front, no screen
owning the radios and no room running, writes one `nearby` `wait` record as it ends
(`openWaitModel`, docs/diagnostics.md): how long, how long each gate input held it, how long the
gate stood open with no room yet, the rests that began by cause, and `no-key` or
`no-certificate` when the pieces were missing. A locked screen, the app lock (time behind it would say the person uses
it), Share nearby, online and a cover are no wait, and a wait a cover ended records nothing. `npm run diag` shows their totals, and a
signal says what held them.

**The flag.** A third feature, `nearby_open`, granted per organization by staff as `nearby_join`
is (decision 220), and only with `nearby` on. It needs the check in
`supabase/migrations/20261112010000_nearby_identity.sql` widened by a new migration, and
`npm run org-feature` to know the name. `get_user_state`'s `orgFeatures` carries it to the phone
with no new call. Turning it off reaches a phone the next time it is online, and only stops the
mode; Share nearby stays.

**Diagnostics** (decision 235). The room's record gains `mode: 'screen' | 'open'` and, for
`open`, the minutes the gate was open and the minutes spent scanning, with no teammate named.
That is what tells us in the field what the mode costs and whether it meets anyone.

From 2026-12-04 (decision 235 as amended) the mode also says what an audit found it left out.
Find failing natively writes a `find` record with its code and `mode` `open`, at most once an
hour for each code in a language (`findRecordDue`), since each failure rests the room a minute
and it tries again; the room it stopped carries the code. Its finished sessions' sums also hold
what a session's own record says beside what moved (`refused`, `overBudget`, `keyRefused`,
`farAhead`, `noRoom`, `clockOff`, `older`, `cutBackups`), so a full phone or a teammate's wrong
clock shows in this mode too, and the room keeps the last `upCode`, why Wi-Fi Direct did not
come up. A start that failed says `stop` `failed` with the module's code.

**As built** (phase 10, 2026-11-23). Where the code differs from the draft above:

- **The gate** (`openMayRun`, `apps/mobile/src/nearby/nearbyModel.ts`) also reads `radiosOn`
  (Bluetooth, Wi-Fi and where it counts Location on, since the mode never asks for them either),
  `locked` (the app lock shows), `resting` (below) and `ready` (the folds loaded). `offered` is `useNearbyOffered` with no reason
  not to, so a read-only session never runs it.
- **The flag is kept on the phone.** `get_user_state` is heard only online and the mode runs only
  offline, so `refreshNearbyIdentity` keeps the organizations with both `nearby` and `nearby_open`
  as `nearbyOpenOrgs:<profile>` each time the server says, and the mode reads that. A damaged value
  reads as none.
- **One owner, without moving Share nearby's room.** `nearbyOwner` (`apps/mobile/src/nearby/nearbyOwner.ts`)
  is the owner: a screen that runs the radios claims them while focused (`useRadioClaim`: Share
  nearby, Let someone in, Give the app, joining offline), a claim stops the quiet room at once, and
  every room's start and stop runs in its turn, one at a time. Share nearby's room stays in
  `useNearby.native.ts`; the quiet room is `useNearbyWhileOpen.native.ts`, mounted once beside the
  screens (`apps/mobile/src/shell/NearbyWhileOpen.native.tsx`) and reading the radios only where
  the cheap facts (the kept flag, the switch, no cover, offline) say it may be wanted.
- **The room** (`packages/sync/src/nearbyRoom.ts`) takes `taps: false`, which passes a phone that
  never echoed over for the run instead of offering a tap, `levelScan`, the bursts
  (`NEARBY_OPEN_SCAN`, six seconds of every sixty from the moment it is level), `levelPause`,
  the radios off a minute of every four at "Up to date" (`NEARBY_OPEN_PAUSE`, 2026-11-24, 15.8),
  and `mode`. Its idle limit is infinite, it has no run limit, and its wait limit stays 30
  minutes.
- **Rest.** After this phone turned away a phone whose chain did not check, a stop of the room's
  own (the wait limit, no key), or a radio error, the mode rests `NEARBY_OPEN_REST_MS` (a minute
  since 2026-11-24; ten at first), per language, before it starts again (15.8).
- **The security review's bounds** (15.8): the app lock closes both gates, Hello in the quiet mode
  takes only a certificate signed within 14 days, or a teammate this phone met on Share nearby
  within that long (2026-11-24), the other radio screens wait for the owner's turn before their
  first radio call, and the server refuses `nearby_open` without `nearby`.
- **What shows while it runs** is the Share nearby row's line on Sync and offline ("Sharing with
  teammates nearby while LangQuest is open"), not the status card's sentence, so the shared Sync
  screen carries none of it on the web. What was shared on Share nearby lists only that screen's
  own sessions; the Teammates fold shows what the quiet room moved. (Since 2026-12-21
  each teammate's row there shows both, 15.28.)
- **The switch's help** adds that it stops when the screen goes off and that recordings may wait
  for Share nearby. It is kept per phone (`nearbyOpen`), as Hold teammates' recordings is.
- **Diagnostics**: `mode` (`screen` or `open`) on every room record from these builds, and for
  `open` `openMin` and `scanMin`, each to a day; the ten-minute cap on `ms` stays.
- **The fleet** has an `open` option (`packages/sync/src/testing/fleet/nearby.ts`), which
  `villageDay`'s while-open runs use and `fiveInRoom --open=1` turns on.

### 15.7 Battery

Nothing here is measured. Section 11 already asks what an hour under
Find costs on a 2 GB phone, and its real-phone test has no results yet.

- **Waiting costs least.** Phones with equal summaries never connect (5.11), so when the team is
  up to date the cost is Bluetooth advertising and scan bursts.
- **Moving audio costs most.** Wi-Fi Direct coming up and every phone taking every teammate's
  recordings (decision 227) is the heavy part. It is work the team wants done, but the mode makes
  it happen more often in shorter meetings.
- **The screen is not kept on.** Today's Share nearby probably spends more on keeping the screen
  awake than on the radios. The mode adds radios to a screen that is already on.

What the real-phone test must add, on a 2 GB Android and an older iPhone, LangQuest open and
offline for an hour each:

| Case | Measure |
| --- | --- |
| Mode off | The baseline drain |
| Mode on, nobody in range | Drain from advertising and scan bursts |
| Mode on, one teammate already up to date | Drain with summaries compared and no connection |
| Mode on, a teammate with an hour of new recordings | Drain and time to move it, by band |

**A bar to accept** (a starting guess for Carl): with nobody to swap, the mode costs no more than
2 percentage points of battery an hour over the baseline. If it costs more, the scan burst
shortens before the mode ships.

**Measured in the field (2026-11-30).** Every room's record now says the battery as the run
started and stopped, and on battery at both, the percent it used and the seconds it ran
(`withBatteryOf`, read with `expo-battery`; docs/decisions/2026-11-30-share-nearby-records-the-battery.md).
`npm run diag`, its signals and the ops dashboard sum them to percent an hour, for runs while
LangQuest is open and on Share nearby apart, which is the number the bar above is checked against.
It is the phone's whole drain over the run, the screen and other apps included, so it is read
over many runs and phones, not one.

### 15.8 Security

(Since 2026-12-08 a tap on a card renews the 14-day window for the teammates it names, on the phone
that tapped, and an Android under the switch hosts a hotspot for a partner that tapped: 15.24 says
what holds them.)

What gets weaker, and what holds it:

1. **More time on the air.** The bound section 5.5 relies on, "the radios run
   only while the screen is open, for a limited time", becomes: only while LangQuest is in front,
   the screen on, the phone offline and the language open. The advert is unchanged, so what a
   scanner learns per minute is unchanged, but it gets more minutes: more chances to log a phone
   whose maker does not randomize its Wi-Fi address, to see `DIRECT-` group names, and to link
   adverts by timing in a small room.
2. **Consent moves from the moment to a setting.** Today a teammate's work reaches a phone only
   when both people chose to open the screen. With the mode on both, it reaches any certified
   teammate's phone nearby, including a lost or taken phone that is still signed in, until the
   revocation list reaches this phone (section 5.5). The mode makes that
   passive: whoever holds the taken phone only needs LangQuest open near a teammate.
3. **People who are most exposed stay out.** A disguised phone never runs the mode (section 15.2),
   and staff not granting `nearby_open` keeps a whole organization out.
4. **Less on the air than the screen in one way.** The mode never hosts or joins a hotspot, so
   the hotspot's server, which listens on every network, never runs in it.

**For the security review** before phase 10 merges: whether point 2 needs a narrower rule (for
example, the mode moves work only with teammates this phone has already finished an exchange
with on Share nearby since it was last online, from `nearbyPeers`, which keeps no time), and
whether a phone in the mode should stop for some minutes after a Hello that the door refused.

**The security review (2026-11-23).** An independent review of pull request 675, against 5.5,
5.12 and this section, found no high-severity vulnerability, one medium one, and three to check.
Carl asked for every change it recommended, made in the same pull request:

- **The app lock** (decision 253) keeps every screen running behind its face, and nothing in the
  gate read it, so a lost phone left on the lock offline near teammates shared quietly, and Share
  nearby, left open, started again behind it. Both gates now read it (`locked` in `openMayRun`,
  and the lock as a cover in `radiosMayRun`).
- **Point 2's narrower rule, in another form.** In the quiet mode Hello takes only a teammate
  whose certificate was signed within 14 days (`NEARBY_OPEN_FRESH_MS`), worked out from its
  `expiresAt` and the certificate's one-year life (`certificateSignedAt`, `NEARBY_CERTIFICATE_MS`
  in core) by the clock Hello reads, which setting the date back cannot move. Certificates renew
  daily online, so a lost or taken phone still signed in collects nothing quietly once 14 days
  have passed since it last reached the server, though the revocation list has not reached anyone.
  The rule keeps decision 230 (it is the certificate's own time, not a meeting's), and unlike the
  draft's rule it does not send the first meeting of every trip back to Share nearby. A team
  offline for longer shares on Share nearby, which has no such rule, since both people chose to
  open it, and each Share nearby resets the window for the pair that met (below).
- **The rest** after a refused Hello, a stop of the room's own or a radio error is kept per
  language, so a remount (a moment online, a language switch) does not end it. (Shortened, and no
  longer after every refusal, on 2026-11-24: below.) A teammate's `bye`
  can make another phone rest, which only denies the quiet mode; Share nearby is untouched.
- **Each run stops at 30 minutes** (`NEARBY_OPEN_RUN_MS`, replaced on 2026-11-24 by a pause at
  "Up to date": below) and rests, so a phone whose screen
  never sleeps does not broadcast without end.
- **The other radio screens** (Let someone in, Give the app, joining offline) wait for the
  owner's turn (`nearbyOwner.settled`) before their first radio call, so a quiet room still
  stopping never cuts it. No security effect was found; it is reliability.
- **The server** refuses to grant `nearby_open` while `nearby` is off (`needs_nearby`).
- **Diagnostics.** A record that says `mode: open` shows the phone wears no cover, which decision
  235 kept out; Carl accepted it there, as the only way to see the mode's cost. A quiet room
  stopped because a cover went on writes no record (`recordUnless`, `wornNow`), which would have
  dated the disguise.

What the review checked and found holding: every other input to the gate closes it, with no gap
on the first frame for a cover; no path leaves two rooms on the radio or the radios on after the
gate closes; the quiet mode adds nothing to the protocol (a replayed advert is passed over with no
tap, a stranger gets silence, no starting copy is served, and Hello reads the revocation list
fresh); nothing prompts, notifies or keeps the screen awake; a damaged stored list turns the mode
off; and the migrations only add (the allowlist's new fields, the feature's name), keeping their
grants.

**A Share nearby resets the window (2026-11-24).** Carl found 14 days too short: a team may be
out of reach for longer, with one person traveling now and then to carry the whole team's work
online. That person's certificate renews; the others' do not, and the check runs on the phone
that receives the Hello, so the trip helps nobody else. Nor can a phone reset its own date, since a
teammate's phone cannot take its word for it. So the meeting is recorded by the phone that will
check it:

- **Noting.** On a phone that may run the mode (`notesMetOf`: the organization's `nearby_open`,
  the switch, no cover), Share nearby's Hello notes the day it met each teammate, after their
  proof and read gate pass: `nearbyMet:<org>`, one line a teammate with the install key,
  `profileId` and the day by Hello's clock, nothing else (`noteMet`, `notesMetForMs`). A quiet
  meeting never notes one, so a taken phone cannot keep itself in. Let someone in's join notes
  one on both phones once the grant has gone or checked (2026-11-24, section 14.1, 3, A
  meeting), on the same terms, the newcomer's by the grant's `features`.
- **Checking.** Hello in the quiet mode takes a teammate whose certificate is older than the
  window if this phone met that key and person on Share nearby on a day that began within it
  (`recent`); a day counts from its start, so never longer. The revocation list still refuses
  first.
- **Greeting.** A gathering that is already up to date would otherwise open no session and reset
  nothing. So on such a phone Share nearby greets, once a run, a teammate not met on a day within
  half the window (seven days), or whose key it does not know yet, even with nothing to swap and
  even when the two finished unchanged, but never one the door refused or the list names
  (`greetDue`, `greet` in `choosePartner`). The whole team meeting on Share nearby once a
  fortnight keeps every pair in the mode.
- **Forgetting.** Days older than the window go as the row is read or written, all of them at any
  sign-out, at "Remove me from this phone", and the moment a cover is on (`useNoMetUnderCover`).
- **Saying until when.** Nothing else would tell a team the mode is about to stop taking someone,
  since a teammate turned away for it is only passed over. So offline, where this phone may run the mode, each
  row of Sync and offline's Teammates fold says until when it shares with that teammate, as far as
  it knows ("Shares while LangQuest is open until Dec 5"); from three days before, in amber, "Open
  Share nearby together before Dec 5 to keep sharing while LangQuest is open"; after, "Not sharing
  while LangQuest is open. Open Share nearby together." (`quietUntilOf`, `quietLineOf`,
  `apps/mobile/src/nearby/quietUntilModel.ts`; `quietFactsOf`; `useQuietUntil`). One Hello notes
  the same day on both phones, so a pair lasts until the later of the day met plus the window and
  the older certificate plus the window; a teammate's certificate is the one their newest holdings
  entry carries, so the date is never later than the one Hello holds to, and a teammate this phone
  knows nothing of gets no line. The switch's help says to meet on Share nearby at least every two
  weeks when out of reach for longer. It shows on screen roughly when the person last met each
  teammate, which is what the record holds; never under a cover, where the days are gone.

What it costs: a taken phone that some teammate meets on Share nearby (both screens open, in range)
shares quietly with that teammate, and only that one, for 14 days after; and a taken phone gives
up which teammates it met on Share nearby in the last 14 days, and on which day. Decision 230 is
amended to accept that. Not taken: a dated note each phone signs for the other and shows in
every quiet Hello (one meeting with anyone would let a taken phone in with the whole team, and
every quiet meeting would tell teammates who that person last met, and when); the traveler
bringing back renewed certificates for the team (the window would then run from the trip, and it
needs the Worker and the protocol to change); a longer window (a taken phone works that much
longer, and a Share nearby still resets nothing).

**Diagnostics enough to improve it (2026-11-24).** A review of the records found they could
answer one person's report but not how the mode works for a team. Sessions did not say their
mode; a refusal said `identity` whether the window or a lost phone caused it; nothing showed the
pause, the greetings, the rests or how long a teammate waited to be met; a phone syncing quietly
all day wrote a record each session, so weeks offline could drop the start of a trip from its
queue of 3,000; and the only reading was per install, with delivery left out. Now a session says
its `mode` and a `refusal` reason (`window`, `revoked`, `org`, `expired`, `other`, and from
2026-11-24 `pass-expired`, a newcomer whose pass or 90 days ran out, which was `other`,
`20261124232500_diag_nearby_pass_expired.sql`); a room says
`greets`, `maxMeetMs`, `stop` `rest`, and while open `pauseMin` and the sums of its finished
sessions, which write no record each (`packages/sync/src/nearbyDiag.ts`); the install summary
keeps the modes apart with refusals and delivery; and `diag.nearby_summary`, read by
`npm run diag -- nearby <org>`, shows each language's phones together
(`20261124090000_diag_nearby_quiet.sql`, decision 235 as amended). Battery is still read only in
the real-phone test (15.7): the field has minutes on, off, scanning and syncing to set against it.

**A pause in place of the cap, and a shorter rest (2026-11-24).** Carl found the ten-minute rest
long, and a run cut at 30 minutes wrong while the radios were doing useful work. Thirty minutes on
and ten off is a quarter of the time off the air; three on and one off is the same quarter, with a
burst of listening at the start of each on-time. So the room no longer stops at 30 minutes: at "Up
to date", with nothing to swap with anyone in range, its radios run three minutes of every four,
counted from the moment it was level, and are off the fourth, neither advertising nor scanning
(`levelPause`, `NEARBY_OPEN_PAUSE`); the run goes on, so a pause writes no record and costs no
start. While anything is to be done it never pauses, and a session is never cut. A teammate who
arrives while it is off is met within a minute or two instead of ten. The mode rests a minute
(`NEARBY_OPEN_REST_MS`), and only after this phone turned away a phone whose chain did not check
(`turnedAwayUnwelcome`), a stop of the room's own, or a radio error. A teammate turned away only
because their certificate and the day met are past the window, a person with no role in the
language, or being turned away, no longer rests the mode: the room passes that phone over for the
rest of its run, and before, one such teammate standing near the team made every phone that met
them stop sharing with everyone for ten minutes, again and again. A phone that turned away an
unwelcome one now gives it the air back after a minute, not ten; the rest never kept that phone
from hearing this one the rest of the time, so it bought little.

### 15.9 How up to date a person is

Section 15.4 shows each teammate as "today", "since you were last online" or "not since", with
the newest work held from them. That line keeps decision 230: it reads no meeting time. The line
under it while LangQuest is open (15.8) reads the days met on Share nearby, which the decision now
allows.

It has one blind spot. "Newest work from Sam: Tuesday" cannot tell "Sam has done nothing since
Tuesday" from "nobody has met Sam since Tuesday". With the mode on, people stop remembering when
they last shared, so the blind spot matters more.

Closing it needs each phone to sign, with each summary it hands on, the time on its own clock
that it last brought its own work up to date (`asOf`), which travels as holdings do. Then the
fold can say "Sam: up to date as of today, newest work Tuesday". It is Sam's clock, relayed, not
the time this phone met Sam, but on a taken phone it says roughly when each teammate was last in
touch with the team, which is close to what decision 230 keeps off the phone. It is Carl's call
(section 15.14), and nothing else in this section needs it.

### 15.10 Phases

Each merges on its own, unlike the first release (section 7).

- **Phase 7: the Teammates fold and the reminder** (15.4, 15.5). App only, no radio and no
  decision change beyond the amendment to the Sync and offline decision. Can merge at any time.
- **Phase 8: a fleet scenario first.** `villageDay`, beside `villageMonth`
  (`scripts/fleet/scenarios/villageMonth.ts`): five phones that each open LangQuest offline for
  a few short windows a day and meet only when windows overlap in range, run once with the mode
  and once with Share nearby each evening. It measures hours until a review reaches its
  translator, how many phones hold each recording by the trip to town, and radio megabytes. If
  the mode does not beat an evening of Share nearby clearly, stop here. Its result is below.
- **Phase 9: the real-phone test** of section 11, with section 15.7's four cases added.
- **Phase 10: the mode** (15.6), behind `nearby_open`, granted first to Carl's test
  organization. The decision in section 15.13 lands with it. Its gate is a security review of
  15.8 on its pull request, before it merges. Built on 2026-11-23 (15.6, "As built"; 15.8, "The
  review, as built"). With the fleet's rooms run as the mode runs them, `villageDay` gives the
  numbers below unchanged, and `fiveInRoom --open=1` reaches "Up to date" in a minute with every
  phone agreeing with the server after the trip to town.

**Phase 8's result** (2026-11-23, `npm run fleet -- villageDay`). Five phones offline for five
days, on one seed, three ways: sharing while open alone (each phone open four times a day for 20
minutes, near the team 60% of the time), Share nearby each evening, and both, which is what a team
with the mode would do. Seed 1, with what changes in the last two rows:

| Run | Reviews that reached their translator's phone before town | Hours to get there, p50 / p90 | Recordings on one phone only | Radio MB | Phone-minutes with the radios on |
| --- | --- | --- | --- | --- | --- |
| While open, alone | 40 of 129 | 5.1 / 31 | 0 of 218 | 105 | 1,146 |
| Each evening, everyone comes | 128 of 128 | 5.1 / 8.3 | 0 of 268 | 134 | 150 |
| Both | 132 of 132 | 3.8 / 7.5 | 0 of 270 | 136 | 1,290 |
| Each evening, each phone comes half the time | 0 of 68 | none arrived | 61 of 187 | 46 | 38 |
| Both, each phone comes half the time | 54 of 129 | 4.9 / 22 | 8 of 226 | 106 | 1,176 |

Seeds 2 and 3 agree: both beat the evening by about an hour at p50 (5.0 to 4.1, and 4.9 to 4.0
hours) and a little at p90, at about 8 times the phone-minutes, and while open alone reaches half
or a third of the reviews, at a p50 near 23 hours. Opening LangQuest eight times a day instead of
four brings while open alone to 136 of 144 reviews (p90 21 hours), and both to a p90 of 5.8.
Every run ended with every phone agreeing with the server and nothing left nearby.

What it says: when the team meets every evening, the mode takes about an hour off a review's trip
and costs about 8 times the minutes with the radios on, though those minutes are with the screen
already on, where Share nearby keeps it awake (15.7). Alone, short windows seldom overlap. When
people forget the evening, the mode recovers much of what is lost. So it does not clearly beat an
evening of Share nearby; it helps a team that forgets, and how often teams forget is not known.
Phase 10 waits for Carl (15.14). The fleet does not model a phone's battery, recording pausing
the mode, iPhones (which would move events only), or people being together more by day than at
random.

### 15.11 Tests

| Layer | What |
| --- | --- |
| Unit | `openMayRun` over every input, and that it never opens on a worn phone, with a screen open, or while busy. `radiosFor` with `quiet` never offers a hotspot or a Wi-Fi join. The owner switches from `open` to `screen` and back without two rooms at once. The fold's rows equal Ready to carry's for the same facts. The reminder counts only this person's recordings that no holdings name. |
| Room | In `open`, "Up to date" never halts the room, scans follow the burst tunables, no tap is ever offered, and a session stopped by the screen going off resumes from the vector. On Share nearby where the mode may run, each pair notes the day it met, and a pair up to date greets once a run only when its days are half gone; Hello in the mode takes a teammate met within the window whatever their certificate's age, and a quiet meeting notes nothing. |
| Fleet | `villageDay` (phase 8), and `fiveInRoom` with every phone in `open` agrees with the server after a trip to town. |
| UI | The fold and the reminder on Sync and offline, in the web build with a stubbed store; the switch row on Share nearby, absent on a worn phone. The fold's until-when line is phone-only: its dates are unit tests (`quietUntilModel.test.ts`). |
| Real phones | Section 15.7's four cases; two Androids and an iPhone meeting with nobody touching them; a recording made while a teammate is in range is not disturbed. |

### 15.12 Store declarations

No Play Console or App Store Connect answer changes: the permissions, the data and who receives
it are the same, nothing runs in the background, and nothing is asked outside Share nearby. The
docs' wording changes with phase 10 (done on 2026-11-23, with the diagnostics list in the Play
facts block gaining `mode`, `openMin` and `scanMin`):

- `docs/app-store-declarations.md`: `NSBluetoothAlwaysUsageDescription`'s row says "while its
  screen is open", and "No background modes: the radios run only while Share nearby is open"
  becomes "only while LangQuest is open and in front". App Review notes add one line saying the
  mode exists and is off for LangQuest Sample unless staff grant `nearby_open`.
- `docs/play-store-declarations.md`: "Nothing is asked until someone opens Share nearby" stays
  true; add that the radios may also run while LangQuest is open, offline, where the
  organization has `nearby_open` and the person has not turned it off.
- The purpose strings in `apps/mobile/app.json` stay true as written.

### 15.13 The decision to record

Lands as a new file in `docs/decisions/`, named for the day it is accepted, with phase 10. It sets
decision 232's status to `partly superseded by` it, and appends an amendment to decision 220.
Recorded on 2026-11-23 as `docs/decisions/2026-11-23-share-while-langquest-is-open.md`, with
what the security review settled; the draft below is kept as it was proposed.

> **Share nearby also runs quietly while LangQuest is open, in front and offline, where staff
> turned on `nearby_open` and the person has not turned it off; never in the background, never
> on a disguised phone, and never with a prompt, a tap or a hotspot**
>
> Date: (the day accepted) · By: Carl Sauder · Status: accepted
>
> Reason: teams forget to open Share nearby, so review and the protection against a lost phone
> waited on someone remembering (decision 232 ran the radios only while that screen was open,
> opened by both people). Sharing in the background was looked at again and turned down:
> iPhones cannot find or be found in the background with an advert that has nothing fixed in it,
> nor join Wi-Fi without a prompt; Android needs a foreground service whose notification names
> the app, which gives a disguise away; and the phones decision 224 chose the link for stop
> background work. While LangQuest is in front none of that applies. So one owner per open
> language runs the room in two modes, `screen` and `open`, and `openMayRun` opens the second
> only with the feature, the person's switch, permissions already granted, no cover, the app
> active, the language offline, nothing recording or playing (2026-11-24, review P2: once running,
> audio holds the room rather than stopping it, recording cuts its session, and it finds again after
> 15 seconds of quiet) and no nearby screen open. In
> `open` it never asks, taps, keeps the screen awake or touches a hotspot, an iPhone joins no
> Wi-Fi (events over Bluetooth, audio waiting), and at "Up to date" it keeps advertising and
> scans in bursts with no idle stop, because the screen going off is the limit. The bound in
> `docs/nearby-sync-plan.md` 5.5 becomes "while LangQuest is in front, offline", and the
> security review accepted what that costs. Supersedes in part 232; amends 220 with a third
> feature; keeps 171, 211 and 230.
>
> Reverse if: the field's diagnostics show the mode rarely meets anyone, or its battery cost is
> over the bar in `docs/nearby-sync-plan.md` 15.7; a lost or taken phone is found collecting a
> team's work through it; or people report sharing they did not expect (then the switch's
> default goes to off).

### 15.14 Open questions

| Question | Who | Draft answer |
| --- | --- | --- |
| Build the mode at all (phase 10), given section 15.8 and phase 8's result (15.10)? | Carl | Answered (2026-11-23): build it, since it can be turned off if battery life, security or another reason means it should not be used everywhere. The draft answer was to wait for phase 7. |
| Is the switch on by default where the organization has `nearby_open`? | Carl | Built on, the draft answer, since the point is that nobody has to remember. The organization grant is staff's choice, and the first opening of Share nearby is each person's consent to the permissions. `openSwitchOf` is the one place to change it. Superseded (2026-11-29): off until turned on, except on a phone let in offline (15.15). |
| May a disguised phone opt in? | Carl, with Caleb (decision 171 is his) | No. Answer 15's limits exist because a broadcasting calculator is a danger, and the mode removes the press. |
| Should phones sign an `asOf` with their summary (15.9)? | Carl | Not in the first release. Ship 15.4 as it is, and add `asOf` only if teams say they cannot tell a quiet teammate from an absent one. It would amend decision 230. |
| Is 2 percentage points an hour the right battery bar? | Carl | A starting guess for a 2 GB Android; the real-phone test can move it. |
| Is 14 days too short for a team out of reach for longer, with one person carrying its work online now and then? | Carl | Answered (2026-11-24): yes, and a Share nearby now resets it for each pair that meets (15.8), kept as the day per teammate on the phone; decision 230 is amended. The window stays 14 days, since the team then has only to meet on Share nearby once a fortnight. |
| Should the mode tell anyone it moved something? | Carl | No toast and no name on screen; the fold shows it. A name popping up in front of others is its own exposure. |
| Should two iPhones in the mode get a quiet hint that a teammate may be nearby? | Later | No: the echo exists so a played-back advert shows nobody, and the hint would need it. iPhones meet each other on Share nearby. |

### 15.15 One switch (2026-11-29)

Carl asked for one way to share in place of two (Share nearby, opened by both people, and the
quiet mode while LangQuest is open), controlled by an on/off switch that is easy to find, with
radio timing that saves the battery and still catches teammates, most of all at a meetup. The
decision is `docs/decisions/2026-11-29-one-switch-for-sharing-nearby.md`. What it changed:

- **One feature.** `nearby` turns everything on or off. The server refuses `nearby_join` and
  `nearby_open` by name (`one_feature`), grants and revokes `nearby_join` with `nearby` for older
  builds, and revoked every `nearby_open` once, so an older build never starts the quiet mode by
  itself (`supabase/migrations/20261129100000_one_nearby_feature.sql`). `_org_joins_on` reads
  `nearby` alone. The phone reads only `nearby` (`nearbyOpenOrgsOf`), and counts an organization
  whose certificate it holds, since a list kept before the change names only the organizations
  that had `nearby_open` (`nearbyOpenOrgs`). Amended 2026-11-30: joining offline is set apart
  again, `_org_joins_on` reads both, and staff grant and revoke `nearby_join` by name, never with
  `nearby`, which still takes it when revoked; rows the 2026-11-29 migration turned on stay on
  (`supabase/migrations/20261130140000_nearby_join_apart.sql`).
- **The switch.** The key `nearbyOpen` holds it, off until pressed on (`openSwitchOf`). A phone
  let in offline turns it on as it keeps the grant (`keepGrant`'s `switchOn`), unless it wears a
  cover. A phone with a cover has no switch: it shares from Share nearby after a press each time
  (decision 231).
- **Where it is.** `NearbySwitchRow` (`apps/mobile/src/shell/NearbySwitchRow.native.tsx`) on Work
  while offline (`NearbyWorkCard`, under the card Work leads with) and on Sync and offline always,
  above the row that opens Share nearby. Its line is `switchLineOf` (`shareNearbyModel.ts`): off,
  a permission to allow (asked online too), the phone's settings, online, radios to turn on,
  looking, sharing with a teammate, up to date. Allow asks for what is missing there, after the
  line says why (`useNearbySwitch.native.ts`). The quiet room tells the line what it sees through
  `useQuietRun`, the screen's reducer kept outside any screen; while Share nearby's own room runs,
  the line says what that room sees instead (`runShownOf`, `nearby/screenRunNow.ts`; since
  2026-12-04 there is one room, 15.23).
- **Only offline.** Online nothing starts. A room already running goes on for
  `NEARBY_ONLINE_GRACE_MS` (a minute) after the phone comes online, and while a session is under way
  (`offlineForSharing`), so one bar of signal at a meetup does not cut a session.
- **Share nearby.** It shows the switch at its top. Off, it says so with Turn on Share nearby;
  online, that it waits for no internet; on and offline, its own room runs while it is open, as
  before (the screen awake, Connect, the hotspot, no limit on files). Its stages put the switch
  first, then the phone's questions, then the internet, then the radios (`stageOf`).
- **Meetup, steady and sleep.** `NEARBY_OPEN_CADENCE` (`nearbyRunModel.ts`), sync's
  `NearbyCadence` (`packages/sync/src/nearbyRoom.ts`): for `NEARBY_MEETUP_MS` (ten minutes) from
  the room's start and from hearing a teammate's tag not heard within `NEARBY_SLEEP_AFTER_MS` (half
  an hour), the room scans all the time and never pauses; then steady, the timing of 15.6 at "Up to
  date"; after half an hour with nobody heard, asleep, a six-second scan every three minutes with
  the same pause. A meetup begins when the switch is turned on and when the phone goes offline.
  Since 2026-11-30 a room started again for any other reason (LangQuest back in front, the screen
  unlocked, a screen giving the radios back, a rest over) carries on from where the last run's
  timing stood, by the clock (`NearbyCadenceState`, `start`'s `from`, kept per language while the
  switch stays on and the language offline: `timingCarriesOn`), so a person who flips in and out of
  the app does not scan all the time each time they come back. An iPhone heard by its advert
  alone keeps a phone from sleep but does not start a meetup, since its tag changes with its salt.
  A session under way counts as hearing its teammate, so a long one over Bluetooth never ends in
  sleep, and its teammate heard again after starts no new meetup. `cadenceStep` says the step.
  All are starting guesses, to be tuned from the diagnostics' `openMin`, `scanMin` and `pauseMin`.

Left as they were: the 14-day window and Connect as the way to meet a teammate outside it (15.8),
the 100 MB limit on quiet sessions, the rest after a phone that did not check, and no prompt, tap
or hotspot from the quiet room.

### 15.16 Saving from a teammate's phone on the Map (2026-11-30)

Carl asked that the Map, while in contact with a nearby phone, offer to save the chapters and books
that phone has and this one lacks, move them in real time, and say how it goes and how it ended.
The decision is `docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md`. What it
added:

- **What a phone holds whole.** `units-held` (5.12): after `done`, each phone sends the passages
  whose own recordings are all here, at least one (`NearbyFileMoves.unitsHeld`, from the file
  plan's own recordings per passage), in parts of `NEARBY_UNITS_HELD_MESSAGE` (2,000), at most
  `NEARBY_UNITS_HELD_MAX` (20,000) in all. The other keeps it as `nearbyUnits:<org>/<language>`
  (`NearbyKeep.noteUnitsHeld`), one list a teammate, the newest in place of the one before, at most
  `NEARBY_UNITS_KEPT` (64) teammates, cleared at sign-out. The room's facts say whether a known
  teammate's list is kept (`unitsKnown`); one with none is worth a session once a run
  (`PartnerInRange.unitsUnknown`, after the `recent` rule). So is one whose library list is not kept,
  while a passage kept here lacks library files (`libraryKnown`, 2026-12-29, 15.35).
- **Who is in range.** The quiet room tells `nearbySave.native.ts` who echoed and who it met; a
  teammate heard in the last `NEARBY_IN_RANGE_MS` (two minutes) is in range, so a pause at "Up to
  date" does not hide one. The store reads the kept lists and this phone's own held passages when
  the room starts and after each session, and forgets them when it stops.
- **The offer.** `holdersOf` names, for each passage not held whole here, the teammate in range
  heard last who holds it. A book offers the teammate who holds most of its missing passages
  (`bookOfferOf`, `NearbySaveBar` under the book's download), and its tap saves the whole book, every
  passage kept and asked for, as the server's download keeps the whole book (2026-12-03: a save of
  only the passages that teammate held said Matthew was on the phone with most of its study files
  never asked for), and a chapter's tile and a passage's
  row show a button that saves it (`PassageSaveButton`) in place of the download button. None while
  the language fills in (decisions.md 147), none for a language other than the open one, none on
  the web.
- **The save.** A tap keeps the passages offline, after the book download's room check, and asks
  the room (`NearbyRoom.ask`): the asked teammate goes first in `choosePartner`, is worth a session
  whatever the two finished with and however recently, and this phone connects as soon as it has
  echoed; with a cadence, a meetup begins. `NearbyFilesPlatform.asked` gives the save's passages,
  whose files (`forScope`) a session asks for first, outside `fileBytes`. The ask ends when a
  session with that teammate ends done or moves a file; `NearbyRoom.letGo` ends it and that session.
  A session reads what the save names when it begins, so the room is asked only once every passage
  of the save is worked out (its guide looked up, its reference audio worked out, and the library
  files they lack known, `useLibraryNeedsWatch`), or 30 seconds after the tap (`saveAskDue`,
  `NEARBY_SAVE_SETTLE_MS`, 2026-12-02). A session that began before the ask ends the save only
  when every file came or room ran out; otherwise the save waits and asks the room again.
  A session also asks, before it ends, for the files of guides it brought (`files-after-docs`, 5.12).
- **What it says.** `nearbySaveModel.ts`: waiting, moving (the files here of what the teammate's phone
  can bring, every recording counted, sent to the server or not, and still checking while a passage is
  not worked out; `partsFromTeammate`, 2026-12-16), then
  done, partial (the teammate did not hold all of it),
  gone (two minutes waiting for a teammate not heard), or no room. Done and partial, offline, where
  a passage has reference audio that cannot come now, say the Bible audio comes once the phone is
  online, since Bible Brain audio never moves between phones (`bibleAudioLater`,
  `saveDownloadWords`, 2026-12-03). A session with the teammate that
  ends short of done, whatever it moved, puts the save back to waiting, and the room is asked again
  for that teammate, which a session that moved a recording had answered: a cut is no word on range
  (2026-12-02, Carl's offline save of Matthew read "went out of range" with the phones inches apart).
  Heard means heard: the room says its list of teammates again every `seenAgainMs` (30 s) while
  anyone is on it, though the list is the same, and the teammate of a session under way counts as
  heard now, since the room stops scanning for a session (`heardWithSession`). Before, the store
  heard a teammate only when the list changed or a session ended, so a save waiting on one in range
  read gone two minutes on, and offers left the Map after two minutes. A save tapped while a session
  with that teammate moves files begins moving (`meetingWith`). A save
  whose files all came is done whatever brought them. Stop lets go of the passages the save kept.
  An outcome stays ten minutes, or until closed.
- **What a book waiting for its files says** (2026-11-30,
  docs/decisions/2026-11-30-a-share-cut-partway-is-picked-up-again.md). The store also follows what
  the quiet room's sessions do for this phone's files (`TeammateTransfer`, `transferAfter`, fed
  each session's progress by `nearbySaveProgress`): a session under way is a meeting, with the
  files it brought and when the last came; one that ended short says how for ten minutes: `cut`
  (`cutPartway`), `capped` (its 100 MB while LangQuest is open, 2026-11-25) or `noRoom`. A book
  with kept passages not all here, and no save under way, shows it under its download
  (`TransferStatus` in `NearbySaveBar`), a session only once it has brought a file or gone on 20
  seconds without one (`transferShown`), so the quiet room's short meetings do not move the
  chapters: "Getting files from Sam's phone" with "Last file: 2 min ago", or "Stopped sharing with Sam's phone" (the room tries again by itself), or "The rest comes
  at the next meeting with Sam's phone". The last two offer Try again: a save of the book's
  passages still to come from that phone, as above. The book's header says "Coming from a
  teammate's phone" while a session has brought a file (`groupLook`'s `teammateMoving`, from
  `useTeammateMoving`, false on the web).

Not built from the plan: rows for a passage a member never filled, and library chapters in the
list (15.16's decision says why).

### 15.17 The switch and the sync status in every header (2026-11-30)

The decision is `docs/decisions/2026-11-30-share-nearby-in-every-header.md`. What changed:

- **Every header** (kit `Header`, through `HeaderExtraContext`, filled in `App.tsx`) ends, left to
  right, with the sync status (`SyncIndicator`), the Share nearby button
  (`nearby/HeaderNearby.native.tsx`, a plain stub on the web) wherever the organization has `nearby` as the
  phone keeps it (`useNearbyButton`, `nearbyButtonOf`): the switch where this phone can share the open language,
  else grey with a slash and a sheet that says why, never gone; the screen's own button (the bell on Work and
  Me), and the ?. Both open their screens
  from wherever they are with `openChrome`, as the tabs and a Global Viewer's link do. In a split,
  the list pane leaves them to the open screen's header. On a phone's screens with Back, the
  header's buttons count in the rule that puts the title on its own line (decisions.md 139).
- **The button** shows `nearbyButtonLookOf`, purple when it works now or soon and grey when it does
  not: off (grey, a slash), waiting while online (grey, a slash and a globe badge), resting (pale: on and offline
  with the radios off between their runs), on (filled: the radios finding), sharing (filled, a green
  dot) and attention (pale, an amber dot), each with its spoken name (`NEARBY_BUTTON_WORDS`). Whether
  the radios find comes from whichever room holds them, the quiet one or Share nearby's own
  (`NearbyRoom.radiosOn` and its `radios` event, kept in `nearby/radiosNow.ts`): off while paused at
  "Up to date", held for audio, resting or stopped. Sharing, too, is whichever room runs (`runShownOf`):
  Share nearby's own while it runs (`nearby/screenRunNow.ts`), else the quiet one (since 2026-12-04, the one
  sharing room, and a tap opens Share nearby with no sheet: 15.23). Before 2026-12-01 it
  read the quiet room alone, so a phone taking a teammate's files on Share nearby showed no green dot. A tap opens a sheet, Experimental beside its title: the switch's card
  (`shell/NearbySwitchCard.native.tsx`) with its line, or, when it needs something now
  (`switchNeedOf`), one paragraph of its line and why the phone will ask (`nearby.switchNeed.joined`;
  `SWITCH_PERMISSION_WORDS`, used only while LangQuest is open) and the button in the same card:
  Give permission, Open settings, or the radios to turn on. Under it, a card that opens Share nearby.
- **The bell** is on Work and on Me for someone with a My Work (`settings_home → inbox_home`).
- **Work** has no Share nearby card. **Sync and offline** has one row, Share nearby, whose line is
  the switch's (`switchWords`). Until 2026-12-10 it had a second, Give LangQuest to a new person,
  which is Share nearby's alone now (`joinRows`;
  docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md).
- **Holding teammates' recordings** follows the cover (`holdsTeammates`, `holdChoiceOf(worn)`): no
  row, and a `nearbyHold` pressed before is not read. A phone with a cover still shares from Share
  nearby after a press (decision 231) and holds what it needs.

### 15.18 iPhones send their scan response as their name (2026-11-30)

The decision is `docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md`, which
supersedes decision 256 in part. What changed:

- **On the air.** An iPhone's advert carries, besides its id, a local name: the 16 bytes an Android
  sends as its second UUID (`r` and the masked tag, summary and echo), in base64url, 22 characters
  (`FindCodec.nameOf`, `FindCodec.kt` and `Pure/FindCodec.swift`). Each new `r` puts a new name on
  the air: `BleFind.swift`'s `update` takes the advert off and on again under the same salt, and a
  start that is a rename is no rotation's. One start is asked of Core Bluetooth at a time
  (`starting`, since 2026-12-11; section 15.25): a new name or a rotation that comes due while
  one waits for its answer runs once that answer is in.
- **Heard.** `FindMatcher.hear` takes the record's name apart from its other data: one advert UUID
  under a key and a name that decodes to a version 4 UUID is a match `viaName`; any other name, or
  none, leaves the advert alone (section 7, phase 5); a second UUID and a name besides is not this
  form. Both scanners hand `viaName` up (`SeenPhone.viaName`).
- **Who connects** (`NearbyRoom`'s `connectsFirstTo`). An Android connects to an iPhone heard by
  name once its echo names the Android's salt; an iPhone leaves an Android to connect and connects
  itself after `waitForAndroidMs` (90 seconds since 2026-12-11, section 15.25; before, the 20 of
  `waitToConnectMs`); two iPhones heard by name, and two Androids, go by tag. An iPhone
  heard by its advert alone keeps 256's rules and the tap. An iPhone that wants an Android to
  connect now calls it with a marked summary (section 15.26, 2026-12-16).
- **Tests.** The room's simulation hears an iPhone by name unless its knob `noName` says the name
  does not come whole, or a listener's `noNameRead` says it cannot read one; the tests that use
  `IPHONE` hold the fallback, `NAMED` the name. Both codecs test a name from the shared vectors.

### 15.19 Teammates are one list on Share nearby (2026-11-30)

Sync and offline's Teammates fold (15.4) mostly repeated what Share nearby showed, and Share
nearby showed teammates twice: "Teammates nearby", for those heard this run, and Ready to carry's
rows. Carl asked for one view on Share nearby, and for the fold to go
(`docs/decisions/2026-11-30-teammates-on-share-nearby.md`).

- **One list,** titled Teammates (`teammateRowsOf`, `shareNearbyModel.ts`). Teammates heard
  this run come first, in the order `teammatesShown` gives them. Every other teammate Ready to
  carry lists follows, in its order. A person heard under two tags is one row, and "A teammate
  may be nearby" keeps its Connect.
- **Each row** shows the teammate's picture and name, and what this phone holds of their work
  (`teammateSub`). A teammate heard this run has a badge: Nearby (grey), Sharing now (the brand
  colour) or Up to date (green). "Did not finish. It will try again." is an amber line under the
  row. Offline, where the phone shares while LangQuest is open, a line says until when
  (`quietWords`, `useQuietUntil`, which has a plain stub on the web), amber from three days before.
- **Ready to carry** keeps its card, with no teammate rows. What was shared is unchanged (until
  2026-12-21, when it became lines on these rows, 15.28).
- **Sync and offline** keeps Share nearby's row.
  `useNearbyTeammates`, `teammatesFoldLine`, `FOLD_WORDS` and the fold's three lines go, and so
  does "Teammates nearby", from all 16 catalogs. No new words.
- **Tests.** `shareNearbyModel.test.ts` holds the list's order, one row per person and the single
  "A teammate may be nearby" on an iPhone. `carryWords.test.ts` holds the until-when words.

### 15.20 Each teammate's last session (2026-11-30)

Carl asked that each row of Share nearby's Teammates list (15.19) say when the two phones last
finished a session, and flag it when the latest try did not finish
(`docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md`, which amends
decision 230).

- **The record:** `nearbyLast:<org>/<language>`, one line per teammate, `{ profileId, okAt,
  failedAt }` (`lastSessionModel.ts`). Each room's `ended` report writes it (`noteLastSession`,
  `nearbyCarry.native.ts`): Share nearby's (`useNearby.native.ts`, which then reads it again)
  and the quiet room's (`useNearbyWhileOpen.native.ts`). A finished session sets `okAt` and
  clears `failedAt`; any other end with a known teammate sets `failedAt`, but not `busy`. Times
  older than 14 days are forgotten at each read and write, and 64 teammates are kept at most.
- **Where it goes:** the moment a cover is on (`useNoMetUnderCover`), at any sign-out
  (`nearbySignOut.ts`), and at "Remove me from this phone" (`removeLocalPerson`). A phone with a
  cover writes none.
- **The row:** under the name, "Last shared today at 3:10 PM", "Last shared Nov 28, 3:10 PM" or
  "Last shared: unknown" (`lastSharedWords`). An amber line follows for a try after that which did
  not finish (`lastFailedWords`), or this run's "Did not finish. It will try again." A session cut
  once all its work had gone across (`workDone`: every change and file either phone wanted, both
  ways, with none failed, capped, cut or short of room, or no file wanted) counts as finished, and
  this run's line says "Changes and recordings shared. The rest finishes next time." in grey
  (`nearby.state.shared`, teammate state `shared`; 2026-12-08, the decision amended), since the
  rest of the documents come after the recordings. What was shared says the same in place of how
  the connection ended. Then come
  what this phone holds of their work (`teammateSub`) and the until-when line. The row's help is
  `nearby.last.help`, and `nearby.carry.teamHelp` is gone. On a phone with a cover, the row says
  only what it holds.
- **What the phone holds, said of the phone.** "Nothing new from them since you were last online"
  claimed what a teammate did, which a phone that has not met them cannot know: beside "Last
  shared: unknown" it could be false. It now says "This phone has none of their work from after you
  were last online", in all 16 catalogs.
- **The view** carries the record as `last`, empty under a cover (`nearbyViewOf`); the web's stub
  has none. The screen reads the times as the hook trimmed them, so the model stays off the web.
- **Tests.** `lastSessionModel.test.ts` holds what counts, the 14 days, the order and the cap;
  `carryWords.test.ts` the words; `nearbyIdentity.test.ts` and `removeLocalPerson.test.ts` that
  sign-out and removal clear it.

### 15.21 Offline, what no teammate can bring is not waited for (2026-12-01)

The decision is `docs/decisions/2026-12-01-offline-a-phone-stops-waiting-for-files-no-teammate-can-bring.md`.
A newcomer let in offline asked for all of Matthew, took every library file its inviter's phone
held, and stayed at "Waiting for a teammate's phone · 0 of 28": each passage waited for its
reference chapter, which came from Bible Brain, and some for FIA study files their source refuses.

- **Bible Brain offline.** The sources' pass (`pass`, `sources/offline.ts`) calls a Bible Brain
  chapter not on the phone `unavailable` while the phone is offline (`language.online === false`,
  not while it records). The passage is ready without it and names it
  (`offline.referenceUnavailable`); online it is wanted again.
- **Refusals kept.** `study/studyFiles.ts` keeps each address its source refused and when
  (`study-files:refused`, newest 4,000), read before anything is fetched, so a phone restarted
  offline still leaves them out of its counts, and online asks one again only a day after.
- **Refusals passed on.** `links-refused` (`LINKS_REFUSED_ABILITY`): with `library-files`, the
  first `lib-held` carries `refused`, `[key, at]` pairs of the addresses this phone's documents
  name that its source refused (`NearbyStudyLinks.refused`), at most `NEARBY_LINKS_REFUSED_MAX`
  (2,000), newest first. The other keeps those its own documents name (`noteRefused`,
  `noteStudyRefused`) with the teammate's time, never later than its clock. An older phone ignores
  the field. A refused address is not in `neededMissing` or `neededLacking`, so it is no reason to
  meet and brings up no link.
- **Sizes passed on.** `lib-held-sizes` (`LIB_HELD_SIZES_ABILITY`, 2026-12-16): with
  `library-files`, each `lib-held` carries `sizes`, beside each of its `files` that file's size on
  this phone in bytes, 0 where it does not know it: a file by hash from the language's file index
  (`NearbyFileMoves.reference.sizes`), one by address from the study folder
  (`NearbyStudyLinks.sizeOf`). It is sent only where some size is known. The other keeps those its
  own documents name with the list (`NearbyLibraryHeld.sizes`, beside each start of a key, the
  larger where two share one). A download's list from that phone sizes by them the files their
  documents name without a size (`teammateListParts`): FIA's guides and key words name none, and a
  newcomer let in offline never asked the server. An older phone is sent none and keeps its list
  as before.
- **Tests.** `sourceDownload.test.ts` (Bible Brain offline), `studyFiles.test.ts` (kept across a
  restart, a teammate's word), `nearbyStudyFiles.test.ts` (no reason to meet), `nearbyWire.test.ts`
  (the field's checks) and `libraryFiles.test.ts` (between two phones, by key only, and the sizes
  beside each), `nearbyKeep.test.ts` (sizes kept) and `apps/mobile/test/teammateList.test.ts` (the
  list sized by them).

### 15.22 The switch and Share nearby differ less (2026-12-04)

The decision is `docs/decisions/2026-12-04-the-switch-and-share-nearby-differ-less.md`. An audit
that day listed how the switch's room and Share nearby's page differed (15.6's table), with
nothing telling a person. Four differences went, the words say what is left, and two untrue
statements were fixed.

- **Share nearby keeps the switch's timing.** `roomLimitsFor(false)` gives the page's room on a
  phone with no cover `NEARBY_OPEN_CADENCE` and no idle stop, with its taps. Keep-awake follows
  `screenKeptAwake(cadenceStep, sharing)`, read at each tick and at each session's start and end
  (`useNearby.native.ts`): on through the meetup and while a session runs, off once it is steady
  or asleep with nothing moving, so the phone's own screen timeout ends the room as the screen
  going off ends the switch's. A worn phone's limits are as they were (`runLimitMs`,
  `stopWhenLevel`, the idle limit, keep-awake from start to stop).
- **The switch keeps the screen on while it shares.** `useNearbyWhileOpen.native.ts` keeps the
  screen awake under its own tag from a room's `session` event to its `ended`, and for
  `NEARBY_OPEN_AWAKE_MS` (ten minutes) at most (`openKeptAwake`, read at each tick), and lets go
  at every stop.
- **No file limit on power.** `nearbyBattery.native.ts` keeps whether the phone was on power as
  last heard (`nearbyPluggedNow`), from each reading and from `expo-battery`'s state events; each
  of the switch's sessions takes `fileBytes` from `openFileBytesOf`, none on power. A phone that
  cannot say counts as on battery.
- **Apple's direct Wi-Fi under the switch.** Any session whose link was `awdl` writes the phone's
  `nearbyAwdl` flag (`noteAwdlLink`, in `nearbyRoomOf`'s report, so both rooms write it). The
  switch's room reads it as it starts and passes `radiosFor` `{ awdlAnswered }`: with it, an
  iPhone's `arrange` says `awdl`, so two iPhones that both have it move files over Apple's Wi-Fi.
  It never says `joinDirect` or a hotspot. The flag is the phone's own (no time, no teammate).
- **Words.** `nearby.switch.help` names the recordings that still wait for Share nearby and says
  the screen stays on while it shares. From 2026-12-08, with Meeting, Automatically's words name
  only what people know: changes, recordings, an iPhone or an Android phone, Meeting and the
  charger. They do not say Bluetooth, Wi-Fi or Wi-Fi Direct, which people cannot see, nor guides,
  their pictures and audio, or Bible audio, which people do not think of as the team's work.
  `nearby.auto.sub` names the case people meet most: recordings between an iPhone and an Android
  phone wait for a Meeting (an earlier "some files may wait" said nothing a person could act on,
  and "some recordings" read as if all the team's work were held back). `nearby.switch.help` says
  changes go between any two phones; recordings go by themselves between two Android phones most
  of the time (when Wi-Fi Direct connects) and between two iPhones once each has shared in a
  Meeting with another iPhone (`nearbyAwdl`); between an iPhone and an Android phone they wait for
  a Meeting; off the charger only so many go each time (`NEARBY_OPEN_FILE_BYTES`), and the rest
  next time or in a Meeting. Guide pictures and audio, backups and Bible audio wait in the same
  cases, and What was shared names them when they come. `nearby.meeting.help` says every
  recording comes across between any two phones, not that the phones join each other's Wi-Fi.
  `nearby.transfer.cappedSub` says the limit holds off the charger. All 16 catalogs.
- **The switches by name** (2026-12-08). People see two switches, Automatically and Meeting, and
  no switch called Share nearby, so a line that tells them what to turn on, or that speaks of
  either, names them as the screen does: "a teammate with Automatically or Meeting on" where
  "with Share nearby on" was (`nearby.looking`, `copy.lost`, `copy.short`, `letIn.end.droppedAfter`,
  `droppedDocs`, `copyShort`, `join.unfinishedLine`, `join.looking`), since either switch shares
  changes and a starting copy; "turn on Meeting with a teammate" where a line is about recordings
  (`carry.onlyHereHelp`, `letIn.guideFiles`, `join.guideFiles`), since only a Meeting moves them
  between any two phones; and "Automatically" and "Meeting" for the switches where a line said
  "sharing automatically" or "a meeting" (`carry.quiet*`, `transfer.cappedSub`, `button.help`,
  `button.inMeeting`, `connectHelpAll`). Share nearby stays the name of the page. Lines the phone's
  own settings or questions explain (permissions, a radio off, Give the app's Wi-Fi network) still
  say Bluetooth and Wi-Fi. All 16 catalogs.
- **Untrue statements.** Share nearby's permission banner uses `permissionWordsOf(worn)`: the
  switch's words on a phone with no cover, which reaches the question only with the switch on
  (`stageOf`), the page's own on a worn one. The privacy policy's Sharing nearby paragraph
  (`apps/mobile/public/privacy.html`) says iPhones share too, when the radios run, and what a
  phone keeps of its meetings, and no longer names Hold teammates' recordings.
- **Still different, on purpose:** the hotspot and an iPhone joining an Android's Wi-Fi only on
  the page, taps only on the page, and the 14-day window renewed only there (15.8).
  Since 2026-12-04 these are a meeting's, not the page's, and the page runs no room of its own on a
  phone with no cover (15.23). Since 2026-12-08 they are a tapped share's, and the switch offers
  taps (15.24).
- **Tests.** `nearbyRunModel.test.ts` holds the page's limits, both keep-awake rules, the file
  limit and `radiosFor` with and without the flag; `shareNearbyModel.test.ts` the banner's words;
  `savedKeysInventory.test.ts` the new key. Nothing was run on a phone.

### 15.23 Two switches, Automatically and Meeting, and Share nearby a view (2026-12-04)

(Since 2026-12-08 one switch again, Share nearby, with cards in place of Meeting: 15.24.)

The decision is `docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md`. Opening
Share nearby put the phone in another mode (15.22's page room); now full speed is a switch of its
own, and the page only shows. A phone with a cover is as it was (decision 231): no switch, no
meeting, the page's own room after a press.

- **One sharing room.** `useNearbyWhileOpen.native.ts` runs the open language's room while
  Automatically or a meeting is on (`switchOn: kept.on || meeting` in the gate), in one of two ways
  (`SharingMode`): `open`, Automatically's, as before (the cadence, the 100 MB limit off the
  charger, no taps, no hotspot, the screen on only while it shares, `openKeptAwake`), and
  `meeting`, built by `nearbyRoomOf` with mode `screen`: `roomLimitsFor(false, 'screen')` gives no
  cadence (it looks all the time), no idle stop, no stop at "Up to date", taps, the hotspot, an
  iPhone joining an Android's Wi-Fi and no file limit, and the screen is kept on for the whole
  meeting (`sharingKeptAwake`). The way changes only between sessions: a session under way keeps
  the room it began in. A meeting with Automatically on notes the days teammates were met
  (`notesMetOf`, 15.8); with it off, none.
- **The meeting.** `meetingModel.ts` (`NEARBY_MEETING_MS`, ten minutes; `meetingAfter`,
  `meetingOver`, `movedAnything`) and its store, `nearbyMeeting.ts`, in memory for the whole app.
  The room tells it each session's start and end and its own stop (`meetingHeard`); a session that
  moved events, recordings or the library's files pushes its end to ten minutes after, and nothing
  ends it during a session. It is checked at its time, at each tick of the room and as LangQuest
  comes back to the front. `shell/NearbyWhileOpen.native.tsx` ends it under a cover and for another
  person. Android's own questions and the hotspot's join, which take LangQuest to the back for a
  moment, do not stop the room (`askingForNearby`, `joiningHotspot`); since 2026-12-11 the app
  looks again once the join has ended, and a person who left meanwhile has left (section 15.25).
- **What the room sees** goes into `sharingRunNow.ts` through `nearbyRunReducer`, for the page,
  the header's button and Sync's row (`useSharingRun`, `useMeeting`, `useSharingNoted` in
  `useSharingRun.ts`). As the room stops, who is in range and the session under way go and the
  sessions it had stay; another language or person forgets them (`forgetSharingRun`). The page's
  Connect reaches the running room (`sharingTap`, `sharingTapper`); only a meeting's room has taps.
  `nearby/screenRunNow.ts`, `runShownOf` and `screenKeptAwake` are gone.
- **Share nearby's page** (`screens/nearby.tsx`). Its first card has the two switches, with no
  icon, which only narrowed their words (Carl): Automatically (`nearby.auto.row`,
  `nearby.auto.sub`, `nearby.switch.help`, `nearby-switch`) and Meeting (`nearby.meeting.row`,
  `nearby.meeting.help`, its line "On until {time}" while on, `nearby-meeting`). Experimental sits
  beside the "With teammates" heading above them, as it sat beside the sheet's title; on the
  Automatically row it pushed the word onto two lines on an iPhone. `useNearby.native.ts` runs a room only on a phone with a
  cover; with none it shows the sharing room (`run = worn ? own : sharing`), claims no radios, and
  `setMeeting` turns the meeting on and off. `stageOf` says off only with neither switch on. A
  phone with the organization's certificate but no key for the language says `no-key`, where the
  header's sheet said "not here yet".
- **The header's button** (`nearby/HeaderNearby.native.tsx`) opens Share nearby, with no sheet
  (`shell/NearbySwitchCard.native.tsx` is gone, and with it `switchNeedOf` and the sheet's words).
  Its look is `nearbyButtonLookOf(on || meeting, …)`; a meeting adds a badge at the disc's bottom left,
  the Meeting switch's people in the brand's purple, the size of the internet's badge at the bottom
  right, and its spoken name is `nearby.button.inMeeting`. Its handle is
  `{ on, meeting, line, radiosOn }` (`sameNearbyButton`).
- **Words**, in all 16 catalogs: the two switches; the switch's help, its off line, the header's
  help, the teammates' lines (`quietUntil`, `quietSoon`, `quietLapsed`: "Turn on Meeting
  together"), the file limit's lines and seven lines that said "with Share nearby open" now say
  "on". Names: Automatically and Meeting in English; Carl liked none offered and had no better one.
- **Diagnostics** record a meeting's room as `screen` and Automatically's as `open`, as they recorded
  the page's room and the switch's; nothing new is recorded, and a meeting is not kept on the phone.
- **Store answers.** The App Review notes and Play's App access instructions say to turn on Meeting
  (`docs/app-store-declarations.md`, `docs/play-store-declarations.md`); no data or permission answer
  changes.
- **Tests.** `meetingModel.test.ts` holds the meeting's ten minutes, a session's push, the store's
  timer and the sharing room's store; `nearbyRunModel.test.ts` the meeting's limits and
  `sharingKeptAwake`; `shareNearbyModel.test.ts` the stages with a meeting alone, the button's
  handle and the words that went; `carryWords.test.ts` the teammates' lines. Nothing was run on a
  phone.

### 15.24 One switch, Share nearby, and cards (2026-12-08)

The decision is `docs/decisions/2026-12-08-share-nearby-is-one-switch.md`. Automatically and Meeting
are one switch again, Share nearby, turned on once; after that the phone asks the person for something
only when a card says it must, and a card's button shares at full speed for a while and ends by itself.
The thresholds are starting guesses, tuned from the field records below. A phone with a cover is as it
was (decision 231): no switch, no card, the page's own room after a press.

- **The switch.** One row on Share nearby's page (`nearby.switch.row`, `nearby.switch.sub`,
  `nearby.switch.help`, `nearby-switch`); `stageOf` says off with it off. `useNearbyWhileOpen.native.ts`
  runs the one room while it is on, in mode `open`, or `run` while a share a person tapped for is under
  way (`SharingMode`); the way changes only between sessions. Turning it on asks the phone's questions
  and then, on an iPhone, Local Network (`askLocalNetwork`, `LocalNetwork.swift`): the phone advertises
  a one-time `_nlink._tcp` service and browses for it (since 2026-12-11 over Apple's direct Wi-Fi too,
  as a phone on no Wi-Fi network has nowhere else to look; section 15.25), a yes when it sees itself, a
  no when iOS refuses the browse, unknown after a minute. The answer is kept (`nearbyLocalNet`) and checked for five seconds
  as each room starts, so a change in Settings is seen; a yes lets two iPhones use Apple's Wi-Fi under
  the switch. Android answers `granted` and is never asked. Since 2026-12-22 not known does too, and the
  question is asked in more cases (section 15.30).
- **The cards** (`nearbyCardsModel.ts`, its store `nearbyCards.ts`, `useNearbyCards`):
  - *Recordings*: a session ended with recordings no link could carry (sync's `files.waiting`, below).
    Where this person's tap would bring a link up, "Recordings to share with Sam: 12" and Share
    recordings; where only the teammate's would, the card asks the person to ask them; where no tap
    alone would and one of the two is an iPhone, it says to check Wi-Fi on both phones, then tap on
    both (since 2026-12-21, section 15.27); an iPhone whose Local Network was refused is sent to its
    settings, since every Wi-Fi link needs it. It goes when a
    later session with them gets all the work across, or once they have been out of range ten minutes
    (`NEARBY_CARD_GONE_MS`).
  - *Keep sharing*: a teammate in range whose 14-day window ends within three days or has ended
    (`quietLineOf`), on their row under Teammates. Two or more: one card at the top, Keep sharing with
    everyone here.
  - *Connect*: a phone that never answered, on "A teammate may be nearby", once for all on an iPhone.
    A teammate that answered earlier in the run gets it only after five minutes with no echo
    (`tapAfterLapseMs`, 2026-12-10): its echo lapses each time this phone's salt turns, until it
    next listens.

  None for a teammate a share under way was tapped for. The cards sit under the switch, where the
  header's button sends the person: it shows `needs` (attention's amber dot) for any card but one that
  waits on the teammate's tap (`needsYouOf`).
- **A tapped share** (`shareRunModel.ts`, its store `shareRun.ts`). A card's button starts one for the
  teammates the card names (`keys`); another card's adds its teammates. It runs the room in mode `run`:
  no cadence and no idle stop, taps, the hotspot, an iPhone joining an Android's Wi-Fi, no limit on
  files, the screen kept on throughout (`sharingKeptAwake`), and Hello takes its teammates whatever
  their certificate's age and notes the day met (`tappedFor`), so a tap renews the window as a meeting
  did; the room greets only them. It ends itself two minutes after it is up to date with them
  (`NEARBY_RUN_LEVEL_MS`), ten minutes after the last session that moved anything, or after it began if
  none has (`NEARBY_RUN_QUIET_MS`), and at most 30 minutes after it began (`NEARBY_RUN_MAX_MS`), never
  during a session. Stop ends it, and so do the switch turned off, a cover, and another person,
  organization or language (`shell/NearbyWhileOpen.native.tsx`). It is kept in memory only. Share
  nearby shows "Sharing at full speed with Sam" and the time it ends by at the latest; the header's
  button wears the people badge and says so (`nearby.button.inShare`).
- **Under the switch, for a tap** (sync). `arrange`'s radios say `hostsForRun` (an Android that can host
  a hotspot) and `joinsInRun` (would join a partner's Wi-Fi once its own person taps), and a tapped side
  says `run`. `arrangePlan` adds a hotspot attempt when one side hosts for a run and the other is in one
  and can join a hotspot; an iPhone in a run already joins an Android's Wi-Fi Direct group by name. A
  session hosting such a hotspot ends at 15 minutes (`hostForRunMs`, `NEARBY_HOST_FOR_RUN_MS`) and says
  `hostedForRun`. Where no link could move files, `wants` carries a `count` (wanted files the other is
  known to hold, and files held here it is not), and the report says `files.waiting`
  `{ mine, theirs, tap }`, `tap` whose tap would bring a link up (`here`, `there`, `either`, none).
- **The battery** (`openFilesOf`, `openKeptAwake`, `nearbyBatteryLastHeard`). Under the switch a
  session asks for files with no limit on the charger or at half the battery and above, as a tapped
  share does; with the 100 MB limit from half down to a fifth; below a fifth, 25 MB of recordings
  alone (`files` without `reference`). The screen stays on while a session is under way or a card
  waits, ten minutes from each, and never below a fifth off the charger.
- **Words**, in all 16 catalogs: the switch's row, line and help; the cards and their buttons; the tapped
  share's lines and Stop; the header's `needs` and `inShare`; the teammates' lines ("Tap Keep sharing
  when you are together"); every line that said "Automatically or Meeting" says "Share nearby"; guide
  pictures and audio come "from a teammate's phone nearby". The `nearby.auto`, `nearby.meeting` and
  `nearby.button.inMeeting` keys are gone.
- **Diagnostics** (`docs/diagnostics.md`, migration `20261208120000_diag_nearby_one_switch.sql`): mode
  `run`; a room's `card`, `aim`, `localNet`, `cardsRecordings`, `cardsKeep`, `cardsConnect`,
  `cardsSettings` and `awakeWorkMin`; a session's `waitingMine`, `waitingTheirs`, `tap`, `limit` and
  `hostedForRun`. How often each card comes up, which tier limits files, and how long the screen is
  kept on are what the starting guesses are tuned from. A session also says where its time went and
  how much moved, `linkUpMs`, `docsMs`, `filesMs`, `ownMs`, `filesInKb`, `filesOutKb`, `textInKb` and
  `textOutKb` (`NearbySpent`, migration `20261223200000_diag_nearby_spent.sql`, 2026-12-23), and a room
  under the switch sums them.
- **Security** (15.8):
  - A tap exempts only the certificate's age, and only on the phone that tapped: the chain, revocation,
    proof, tag and membership checks stand (`checkHello`). A taken phone cannot renew itself, since the
    other side holds it to the window unless that side's own person taps for it. Keep sharing with
    everyone here takes every teammate the card names, which may include a phone whose removal this
    phone has not heard of yet; a meeting took them alike. Accepted.
  - The hotspot under the switch comes up only for a partner that passed Hello and says `run`. An app
    changed to say `run` always can make an Android it meets host a hotspot in each session, 15
    minutes at most each: battery, and the hotspot's server listening on every network (15.22) for
    that long. Accepted while sharing nearby is in test; if `hostedForRun` shows it, a phone could
    count the hotspots it made for one partner.
  - The Local Network check puts a random name of the app's Bonjour type on the local network for up
    to a minute at turn-on and five seconds as each room starts; its listener refuses every connection,
    and the name says nothing of the person.
- **Store answers.** The App Review notes and Play's App access instructions say to turn on Share
  nearby, and the App Review notes that recordings between an iPhone and an Android go by a card; the
  privacy policy says what a tapped share does and the hotspot made for one; the
  `NSLocalNetworkUsageDescription` and `NSBonjourServices` rows say the question comes at turn-on. No
  data, permission, content or audience answer changes.
- **Tests.** Sync: `nearbyWire.test.ts` (the new radios and `count`), `nearbySession.test.ts` (a
  hotspot only for a partner that tapped, a tapped teammate passing with an old certificate and its
  day noted, files waiting and whose tap), `nearbyDiag.test.ts`. App: `shareRunModel.test.ts`,
  `nearbyCardsModel.test.ts`, `nearbyRunModel.test.ts` (the battery tiers, the screen, the radios),
  `shareNearbyModel.test.ts`, `carryWords.test.ts`, and `nearbyNative.test.ts` for the new native
  function. `meetingModel.ts`, `nearbyMeeting.ts` and their test are gone. Not yet run on a phone:
  the Local Network check, the hotspot for a tap and the cards.
- **Found on a phone (2026-12-08).** An Android offline that turned the switch on and allowed nearby
  devices on Share nearby's page showed "Starting…" for good. The page asks, but holds no radios
  without a cover (since 15.23), and the room reads the permissions only on coming to the front, a
  change to the switch or a nearby screen letting the radios go; Android's question is no leaving
  (`askingForNearby`), nor an iPhone's. So the page saw the permission and the room never did. Each
  phone's ask now says it was answered (`nearbyPromptAnswered.ts`), and the room reads again
  (`nearbyPromptAnswered.test.ts`). A look for the same fault elsewhere found three more, now
  fixed: the header's button, shown on that page too, kept its "needs you" dot; and Share nearby's
  page and Let someone in kept saying Wi-Fi was off once it was turned on from Android's quick
  settings, which leave the app in front (the header and the room read again since 2026-12-01).
  `nearbyReadsAgain.test.ts` holds every nearby hook to it: one that keeps the permissions and asks
  none hears each answer, and one that keeps the radios reads them again while one is off.
- **Looking and starting (2026-12-08).** Looking for teammates under the switch lasts as long as the
  switch is on, so it shows the steady Share nearby mark, not a spinner, and says the phone shares by
  itself when a teammate comes close (docs/decisions/2026-12-08-a-spinner-is-for-a-wait-that-ends.md).
  "Starting…" keeps its spinner for a whole start; still up after `NEARBY_SLOW_START_MS` it says it is
  taking longer, or, where the room rests after a failed start (`useWhileOpenHeld`), that it stopped for
  a moment and tries again within a minute (`startingLookModel.ts`, `startingLookModel.test.ts`). The
  room's wait records already say what held it for a minute or more.

### 15.25 The audit of the iPhone links (2026-12-11)

The decision is `docs/decisions/2026-12-11-nearby-links-end-sooner-and-ask-less.md`. Carl asked for
an audit of Share nearby between two iPhones and between an iPhone and an Android, and then for
everything it found to be fixed. Nothing here was run on a phone: the Swift and Kotlin compile and
their unit tests pass, and section 11 has a question for each thing only two phones can show.

- **Find's starts on an iPhone** (`BleFind.swift`). A new name every two seconds takes the advert
  off and on again, and a rotation does the same under a new salt. One flag said which of the two
  an answer from Core Bluetooth was for, so two starts close together could each be read as the
  other's: a rotation left waiting for good (no `onSalt`, a name that never changed again), or
  `ADVERTISE_FAILED` for a start that worked. Now one start is asked for at a time and it carries
  what it is for (`starting`); a name or rotation that comes due meanwhile waits for its answer; an
  answer that has not come in ten seconds counts as a failure; Bluetooth going off drops the wait;
  and a rotation runs even after a name that would not start, so it is never left unscheduled.
- **A phone that went** ends a Wi-Fi link in about half a minute, not ten (`deadAfterMs`, section
  5.12). Where the link says nothing, the session's stall clock (`stallMs`, a minute with nothing
  moved; ten while a file moves) looks six times a minute, so it ends at about a minute and not up
  to two (2026-12-23).
- **Local Network.** The check looks over Apple's direct Wi-Fi too, and its service is named as
  an awdl host's is (`Awdl.oneTimeName`; it was `lq-` and eight hex digits, which marked the app
  to anyone browsing). A link attempt that iOS refuses for want of Local Network ends at once
  with `NO_PERMISSION`, on both the hosting and the joining iPhone, where it waited out its
  20 or 25 seconds.
- **"Wants to join Wi-Fi network".** An iPhone answers its person's Cancel as `NO_PERMISSION`
  (`WifiJoin.swift`), apart from a network that would not be joined (`JOIN_FAILED`). The radio
  adapter (`nearbyLink.native.ts`) then asks nothing more for ten minutes (`joinDeclinedMs`): a
  join that would ask ends at once the same way, so one Cancel is not followed by the question for
  the group on any band and then the hotspot, and the next session's. Their own tap on a card
  asks again (`forgetDeclined`). No new code: the diagnostics allowlist is unchanged, and a
  session's `upCode` reads `NO_PERMISSION` with the link kind beside it.
- **Leaving during a join.** The background during a join with a system dialog is still not
  leaving, but once every such join has ended, and two seconds for the dialog to go
  (`whenJoinsEnd`), the two hooks read whether LangQuest is still in the background, and stop the
  room if so. Before, a person who left then was never seen to leave until they came back.
- **Strangers.** The room holds at most eight connections whose opening has not checked
  (`strangersMax`) and closes a ninth unanswered; an awdl host brings up at most four connections
  at once (`Awdl.comingMax`), as many as it would hold as candidates.
- **Receiving a file on an iPhone** asks the disk for room once each 4 MB (`freeCheckBytes`,
  section 5.12), and a read copies each run of bytes once, not a byte at a time
  (`NetTransport.read`).
- **Already done by 2026-12-11:** the short connection interval on a pipe (`pipeLowLatency`).
- **An iPhone waits longer for an Android** (Carl's choice, 2026-12-11; the amendment to
  `docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md`). It connected to
  an Android itself after `waitToConnectMs` (20 seconds), whether the Android could not read its
  name or was only busy, which is the pairing that 15.18 moved away from. Now the room waits
  `waitForAndroidMs` (90 seconds, `NEARBY_ROOM_DEFAULTS`) for an Android that echoes it
  (`NearbyRoom.waitFor`): longer than the minute between the listening bursts of an Android with
  LangQuest open. Two iPhones, two Androids, and an Android the person tapped for that has not
  echoed, keep the 20 seconds. The time a phone began to wait (`waitingOn`) is forgotten when a
  session with that teammate ends, when it is no longer heard and at "Up to date": before, it was
  kept until this phone connected, so an iPhone that had once waited for an Android connected to
  it with no wait at every later meeting. An iPhone whose name does not come whole now also waits
  the 90 seconds for an Android, since it cannot know.
- **Tests.** `StreamsTests`/`PartWriterTests`/`TunablesTests` in Swift and their JUnit
  counterparts (the disk asked each so many bytes with the floor still held, the two new
  settings), `nearbyLink.test.ts` (a no remembered, an Android's missing permission not taken
  for one, joins ended), `nearbyRoom.test.ts` (connections held unopened, the longer wait for an Android, the
  shorter one for two iPhones, a wait begun afresh after the Android connected), and
  `nearbyNative.test.ts` (one start at a time, the check's name and parameters, a no told apart).

### 15.26 An iPhone calls an Android, and a save starts the full-speed share (2026-12-16)

The decision is `docs/decisions/2026-12-16-an-iphone-calls-an-android-and-a-save-starts-the-fast-share.md`.
In Carl's test of 2026-12-16 an iPhone's Share recordings and its "Download from U U's phone" both
ended with the iPhone connecting to an Android 16 KB1004S and the pairing request of 15.18. The
Android, up to date with the iPhone, had nothing new to connect for. What changed:

- **The call** (sync, `NearbyRoom`). An iPhone (`advertAlone`) calls an Android heard by its scan
  response when the room is asked to save from it (`ask`), or a full-speed share is for it
  (`NearbyRoomOptions.callFor`, the app's `tappedFor`) (`calls`). While it calls, the summary in its
  name is the real one XORed with `callMark`: 4 random bytes, the two high bits clear, never all
  zero, new each time the call begins (`onAir`, used by `startFind` and `refreshFind`). The
  Android's `choosePartner` finds the summary new (neither stale nor the finished one) and
  connects at once, its usual rule for an iPhone heard by name. After that session what it heard
  is stale, so it comes once a call. The room chooses with `summary` itself all along.
- **The ask waits for the call** (`PartnerInRange.called`). An asked partner that this phone calls
  does not make it connect at once. It waits `waitForAndroidMs` (15.25), then connects itself, for
  an Android that cannot read the name.
- **The save** (app, `nearbySaveModel`, `nearbySave.native.ts`). The room's `ended` carries the
  session's `files.waiting.tap`. With the save's teammate, files that waited (`here`, `either` or
  `there`) keep the save `waiting` with `tap` (`here` for the first two), never `partial`. A later
  session that left nothing waiting forgets it. `saveShareDue` (waiting or moving, `tap` `here`,
  not `shared`) starts `startShareRun('recordings', [key])` once (`shareWhenDue`). That happens
  after such a session, and at `nearbySaveStart` where Share nearby's cards already hold a
  `waiting` with that teammate. The quiet room restarts in `run`, the save asks the new room, and
  the run's `tappedFor` is the room's `callFor`. The Download tap calls the radio's
  `forgetDeclined` (`useNearbySaveStart`), as a card's button does. With `tap` `there` the sheet's
  line is `nearby.save.tapThereSub` (`saveDownloadWords`).
- **Tests.** `nearbyRoom.test.ts` (an asked iPhone calls and the Android connects within seconds,
  once; one that cannot read the name is connected to after the 90 seconds; a share calls only
  those it is for), `nearbyPartners.test.ts` (`called`), `nearbySaveModel.test.ts` and
  `nearbySaveStore.test.ts` (waiting not partial, the share started once, at the tap where a card
  said so, none for `there`).

### 15.27 Recordings that wait because Wi-Fi is off on an iPhone (2026-12-21)

The decision is the 2026-12-21 amendment to
`docs/decisions/2026-12-08-share-nearby-is-one-switch.md`. In Carl's test two iPhones with Wi-Fi off
shared their changes over Bluetooth, and a recording stayed behind with nothing to say why; it came
through the server once both were online. An iPhone always says `wifiOn` (`Radios.swift`), since an
app cannot read it. What changed:

- **The report says so** (sync, `NearbySession.wifiMayBeOff`). `files.waiting` carries `wifi: true`
  when `tap` is null and either phone's `arrange` said `directByName: false`, which is an iPhone.
  Never between two Androids: each reads whether its Wi-Fi is on, and shares nothing until it is.
  It goes in no record: `waitingMine`, `tap` `none` and `upCode` say as much.
- **The card** (`nearbyCardsModel`, `who: 'wifi'`, `nearby.cards.recordingsWifi`). It needs the
  person, so the header says "needs you", and its button is Share recordings. It counts as
  `cardsRecordings`. It asked for the tap on both phones because one whose Local Network answer was
  not known said `awdl` only in a tapped share; since 2026-12-22 one tap is enough (section 15.30). A
  refused Local Network still comes first.
- **A tapped share meets those it is for** (`PartnerInRange.shareDue`, `NearbyRoom.choose`). A
  session that leaves recordings behind records the pair as finished, and Wi-Fi coming on changes no
  summary, so the share's room said "Up to date" and met nobody, unless a greeting was due (15.8) or
  the teammate was an Android an iPhone calls (15.26). Each teammate `callFor` names is now worth a
  session until one ends `done` in that room. The tags say who connects, so two people tapping at
  once do not turn each other away.
- **What it does not do.** Under the switch alone the two do not try again when Wi-Fi comes on. A
  save from a teammate's phone on the Map (15.26) between two iPhones with Wi-Fi off still ends
  `partial`, which says that phone did not have all of it.
- **Tests.** `nearbyRoom.test.ts` (recordings that waited for Wi-Fi: a tap on either phone, on both,
  and with Wi-Fi still off), `nearbySession.test.ts` (`wifi` for which pairs),
  `nearbyPartners.test.ts` (`shareDue`) and `nearbyCardsModel.test.ts`. Not yet run on a phone.

### 15.28 One share that keeps trying, and one row per teammate (2026-12-21)

The decisions are the 2026-12-21 amendments to
`docs/decisions/2026-12-08-share-nearby-is-one-switch.md` and
`docs/decisions/2026-11-30-teammates-on-share-nearby.md`. In Carl's second test with two iPhones, both
sharing at full speed, a recording took a long time to come, nothing said it had been sent or received,
the other phone's numbers stood in three or four places, and the share's card stayed after both phones
were online. What changed:

- **The room tries again** (sync, `NearbyRoom`, `filesTryAgain`). A tapped share met each teammate it was
  for once (15.27), so one direct Wi-Fi link that did not come up within its 30 seconds left the
  recording until something else changed. While `callFor` names a teammate whose last session left
  `files.waiting` with `tap` null, `shareDue` comes back after `waitingRetryMs` (10 seconds), doubling to
  `waitingRetryMaxMs` (a minute). The room scans in bursts and does not say `level` meanwhile. A
  teammate who leaves holds nothing up.
- **The share ends online** (`runEndsOnline`, `useWhileOpenWanted`). It ends when the room stops counting
  as offline (`offlineForSharing`) and no session is under way. Share nearby and the header stop showing
  it as soon as the phone is online with no session (`runShown`), and show no card then.
- **One row per teammate** (`teammateRowsOf`, `cameOf`, `sessionsWith`). The run keeps one line for each
  teammate, summed, in place of one for each session. The row shows it with the session under way, and
  the last session's reasons under it. The stage's card is left with what no row can say: nobody here
  yet, or a phone not known yet. A phone that was connected to learns who it shares with at Hello, not
  only at the end, so its row says "Sharing now". `waiting` is a teammate state beside `done`. The
  "What was shared" cards, the "Up to date" banner and `nearby.came.failed` are gone from 16 catalogs.
- **A missed Wi-Fi attempt no longer loses a message** (`bringUp` in `nearbyArrange.ts`). The records of the
  same test showed what took so long. While a phone waits for a faster link it also reads the Bluetooth
  pipe. When the attempt failed, the phone that had hosted went back to the pipe with that read still open,
  and the session began a second one. The first took the teammate's next message and nobody heard it. Both
  phones then waited, until one stalled at two minutes and the other recorded a drop, so the session never
  ended `done` and the retry above never began. The attempt now reads through the session's own open read
  (`next`), which the next step carries on with. This held for any two phones whose Wi-Fi link did not come
  up, not only iPhones. The tests missed it because `memoryNearbyLink` let a second read replace the first;
  it now gives each waiting read one message, as a phone does.
- **Direct Wi-Fi between two offline iPhones still does not come up.** The way an iPhone joins
  (`Awdl.join`) is not changed here. Tests with an offline iPhone later the same day found the cause, and
  the change to it (15.29) needs a new iPhone version.
- **Tests.** `nearbyRoom.test.ts` (recordings that waited for Wi-Fi), `nearbySession.test.ts` and
  `libraryTopUp.test.ts` (direct Wi-Fi that never comes up), `shareRunModel.test.ts`,
  `nearbyRunModel.test.ts` and `shareNearbyModel.test.ts`. Not yet run on a phone.

### 15.29 A joining iPhone keeps looking for as long as the link lives (2026-12-21)

In Carl's tests two iPhones with Wi-Fi on never came to use Apple's direct Wi-Fi: every try ended
`JOIN_TIMEOUT` at the joining phone. Small test apps on an iPhone 17e (iOS 27.3), unplugged and on no
network, with a Mac as the other phone, showed why. On such a phone Apple's direct Wi-Fi stays up only
while the app browses or hosts. A connection alone does not keep it up.

| On the offline iPhone | Result |
| --- | --- |
| The shipped join, which never browses (6 seconds each) | 0 of 3 connected |
| Browse, stop, then connect, as Apple advises ([TN3213](https://developer.apple.com/documentation/technotes/tn3213-moving-from-multipeer-connectivity-to-network-framework.md)) | hung, except once just after another part of the test had been looking |
| Browse, and go on browsing until connected | every try connected, most in under a second |
| Browse ended once connected, then 3 or 8 quiet seconds | no answer, 3 of 3; two of the lost questions reached the Mac the moment the phone browsed or hosted again |
| Browse kept on, then 8 quiet seconds | answered in 0.35 seconds |
| The iPhone hosts, 12 quiet seconds | answered in 0.18 seconds |

- **The join** (`Awdl.join`). It browses for the host's one-time name, connects to what it found, and keeps
  the browse on until the link closes (`NetTransport`'s `onClose`). A connection that waits is kept, and
  told to try again each second (`NetLinks.connectHeld`, `restartMs`). After ten seconds with no connection
  (`connectMs`) it browses again. The deadline is as before, 25 seconds. Wi-Fi Direct and hotspot joins keep
  `connectBy`.
- **The host** is unchanged: its listener is on until the link ends, which keeps direct Wi-Fi up there.
- **Two codes in place of one.** `upCode` says `PEER_GONE` when the host's service was never seen and
  `JOIN_TIMEOUT` when it was seen and no connection came up.
- **Older builds.** The host and what the two phones say are unchanged, so a new build joins an old one and
  the other way round. Only the joining phone needs the new build.
- **Speed.** About 60 MB a second with the browse ended, and 11 in the one short run with it kept on, right
  after a quiet spell. Whether browsing slows a long transfer is not measured.
- **Not yet measured:** two iPhones, both on no network, and a link quiet for longer than 8 seconds with the
  iPhone joining. It is Swift, so it moves the iPhone's fingerprint and needs a store build.

### 15.30 Local Network is settled as Share nearby is turned on (2026-12-22)

The decision is the 2026-12-22 amendment to `docs/decisions/2026-12-08-share-nearby-is-one-switch.md`.
After LangQuest was installed again on one of two iPhones, both had to tap Share recordings before a
recording went across. Under the switch an iPhone offered direct Wi-Fi only with a Local Network answer of
yes, and three ways led to none: a reinstall forgets the answer; a look with Wi-Fi off hears nothing; and a
phone whose page never asked, such as one whose Bluetooth was allowed from the phone's settings, was not
asked by the room either. What changed:

- **When direct Wi-Fi may run** (`localNetModel.ts`, `directWifiMayRun`). `granted` and `unknown`, yes;
  `denied` and never asked, no. A link that came up over direct Wi-Fi writes `granted` (`noteAwdlLink`); the
  older `nearbyAwdl` flag is still read and no longer written.
- **When it is asked** (`settleLocalNetwork`, `nearbyAwdl.native.ts`). Share nearby's page asks as soon as the
  switch is on and Bluetooth is allowed, whichever came last, online too. The room asks as it starts where the
  page never did. The two share one question. Looks last five seconds each and go on for up to a minute while
  iOS's question is up; with no question up, a first look that hears nothing is followed by one more. The room
  waits for the answer, because a session begun without direct Wi-Fi leaves recordings behind that the switch
  alone does not try again (15.27).
- **What the person sees** (`setUpNeedOf`, `SetUp`, `nearby.setUp.*`). Refused: a card on Share nearby with
  Open settings, and the switch's line and the header's button say so (`local-net`), before any recording
  waits. Not known: a card on Share nearby alone that says to check Wi-Fi is on. Neither shows beside a
  recordings card that says the same. The line before the questions names both of them.
- **One tap, not two.** With both iPhones offering direct Wi-Fi under the switch, a tap on either is enough
  after Wi-Fi was off, so the `wifi` card says "on one of them". A partner on an older version whose answer is
  not known still needs its own tap.
- **What still needs a tap.** An iPhone with an Android, since iOS asks before each join of the Android's
  Wi-Fi; Keep sharing; and Connect.
- **Tests.** `localNetModel.test.ts`, `nearbyAwdl.test.ts`, `shareNearbyModel.test.ts`. Not yet run on two
  iPhones: read `localNet`, `cardsRecordings` and each session's `link` after a fresh install on both.

### 15.31 One connection for a book, and words that say who with (2026-12-23)

The decisions are `docs/decisions/2026-12-23-an-iphone-is-asked-to-join-one-network-a-session.md` and the
2026-12-23 amendments to `docs/decisions/2026-12-07-a-session-sends-the-work-first-and-the-library-last.md`
and `docs/decisions/2026-11-30-save-from-a-teammates-phone-on-the-map.md`. In Carl's test an Android that
held Exodus, an Android it had let in offline and an iPhone that held Genesis shared both books with no
internet. All three ended with what they needed, but the iPhone was asked to join an Android's Wi-Fi several
times, a book that was coming offered to be downloaded, one that was not downloaded offered nothing, and the
full-speed card named a teammate whose phone was busy with the other. What changed:

- **A guide's files come with it** (sync, `files-after-docs`, 5.12, The files of documents that came).
- **One Wi-Fi Direct question** (sync, `one-ask`, `arrangePlan`). Where an iPhone joins an Android's group,
  the plan has one Wi-Fi Direct attempt, at 5 GHz where both have it. If the Android cannot make that group it
  makes one on any band in the same attempt, before anyone is asked (`bringUp`). Then the hotspot, as before.
  So a session asks twice at most, where it asked three times.
- **A minute to answer.** An attempt that asks (`NearbyAttempt.asks`) has `askMs` (60 seconds) on both phones
  in place of `attemptMs`, and the iPhone's join `askMs` less the 10 seconds the host may take
  (`NearbyLinkRadio.join`'s `deadlineMs`). The session's stall clock waits `askMs` longer while a link is
  arranged (`askingMs`), since nothing moves while a person reads. What it costs: where nobody answers, the
  two phones go on over Bluetooth after two minutes, not a minute and a half; a join that fails is said at once
  (`no-link`, 15.32). A Cancel still ends the
  asking at once, for ten minutes (15.25).
- **It says so first.** On an iPhone the full-speed card, the cards whose tap brings an Android's Wi-Fi and the
  sheet of a save that waits for it say to tap Join, and that the phone asks each time (`nearby.share.joinLine`).
- **Who with** (`sharingNow`). The full-speed card names the teammate of the session under way, whoever it was
  tapped for. Tapped for one teammate with nothing across yet, it says it waits for their phone.
- **Busy.** A teammate that answers `busy` has the row "Sharing with someone else now. It will try again."
  (`TeammateState` `busy`), where it read "Did not finish". It is no session, so it leaves no line among them.
  A save's sheet says the same of its teammate (`NearbySave.busy`, `nearby.save.busySub`) until a session with
  them. A busy phone says so before Hello, so only its tag tells who it is.
- **A book that is coming is not offered** (`comingAlready`). While a session brings files and every passage of
  the book or chapter is kept, its progress shows, not "Download from Sam's phone": a session asks for all
  that kept passages lack. With a passage not kept the offer stays, since a download adds it.
- **A book not downloaded is offered** though its recordings are all here as backups (`useNearbyBringer`,
  `bestTeammateVia`). Only kept passages count what they lack, so nothing had said that a teammate held its
  guides' files. The Map now works out the book's list from up to three teammates in range, those who hold most
  library files first, and offers the one whose phone brings most (`teammateBrings`: not key words' recordings,
  which every book shares, nor text). Each reads the book's guides, so only a book's page does it: an outline's
  sections do not.
- **Both phones need the update** for the first three; with an older one a session goes as before. The rest is
  each phone's own. All of it is JavaScript.
- **Not done.** Giving the Android's group the same name each time might let an iPhone join again with no
  question. Apple's documentation does not promise it and no phone has shown it, so it waits for a test.
- **Tests.** `libraryFiles.test.ts` (the second round), `nearbySession.test.ts` (one network, time to answer),
  `nearbyLink.test.ts`, `nearbySaveModel.test.ts`, `nearbySaveStore.test.ts`, `nearbyRunModel.test.ts`,
  `shareNearbyModel.test.ts`, `teammateList.test.ts`. Not yet run on phones: read each session's `link`,
  `libGot` and how many sessions a book took.

### 15.32 A new person gets in, and a phone that cannot help is left alone (2026-12-23)

The decisions are `docs/decisions/2026-12-23-someone-new-can-join-on-a-phone-that-held-the-team-before.md` and
the amendment of the same day to `docs/decisions/2026-12-23-an-iphone-is-asked-to-join-one-network-a-session.md`.
In Carl's second test of the day a carrier let a new person in offline while an iPhone shared nearby, and the
new person was never whole. Their phone had held the team for an account since deleted, so it refused the copy,
from the inviter and from everyone it then met. It also asked the iPhone to join a network for a copy no iPhone
gives, and was turned away `busy` while the two others shared again and again. What changed:

- **A used phone joins** (sync, `adoptAsNewcomer` in `nearbyCopy.ts`, only from `newcomerClients`). Each stream is `kept`
  when it was downloaded here to the server's newest and is at least as new as the copy, and otherwise `taken`:
  the copy becomes the checkpoint with the cursor at 0, the confirmed log up to it is pruned, and all of the log
  when this phone's own checkpoint was past the copy or nothing says where the log begins. `takeStartingCopy`
  counts a kept stream as whole, and asks no passage rows for it. `adoptStartingCopy`, every other room's door,
  refuses as before, with `CopyNotKept`.
- **A failed join is said at once** (sync, `no-link`, `bringUp`). The phone whose side of an attempt is over
  begins the next at once when it hosts it, and otherwise says `no-link` with the attempt's number, and the other
  begins it. One about an attempt already left behind, or that crosses the move to Bluetooth, says nothing new.
  Simulated, a join that fails in 3 seconds twice took two minutes to reach Bluetooth, and takes under ten seconds.
- **Only phones that can help** (sync, `nothingForWifi`, `NearbyRoomOptions.copyOnly`). A session with nothing to
  do but finish this phone's own copy says no radios in `arrange` when the other gives none (its Hello lacks
  `starting-copy`, or the versions differ), so both work out Bluetooth alone, on any version. The room of Joining
  offline does not pick an iPhone, which it knows by how it advertises. One that connects by itself is answered.
  The screens of both people say that the teammate needs an Android phone.
- **Whoever waits goes next** (sync, `NearbyRoom`). A phone that was turned away tries again after `busyRetryMs`
  (8 seconds, then 16 at most), where the wait doubled from 15 seconds to five minutes. A phone that turned one
  away says so in `final` (`waiting`), and the two then leave each other alone for `yieldMs` (25 seconds), unless
  the person asked to save from that teammate. Meanwhile the room is not "Up to date" if they have more to share.
  In simulation, a phone the other two do not hear missed 24 rounds of theirs and never got in; now it is next.
  The waits are starting guesses.
- **What went wrong** (`copyNotKept`). A phone that cannot keep the copy (a full disk, say) records at which step,
  the error's class and its code, never its message: `copy:Error:sqlite13`. It ends `bye` `stopped` with `why`
  `not-kept`. Its screen stops looking and says to free space or reach the internet, and the inviter's says the
  same of that phone, where both had said that any teammate could finish it.
- **Both phones need the update** for `no-link` and `waiting`, and the inviter for its new words. An older one
  leaves out what it does not know. All of it is JavaScript, and nothing new is collected: `error` was a field.
- **Not done.** iOS's own number for a hotspot join that failed is dropped in `WifiJoin.swift`; recording it needs a
  store build.
- **Tests.** `startingCopy.test.ts` and `nearbyJoin.test.ts` (a used phone; a copy that is not kept),
  `nearbySession.test.ts` (`no-link`; no Wi-Fi for nothing), `nearbyRoom.test.ts` (who goes next; an iPhone passed
  by), `nearbyWire.test.ts`, `joinOffline.test.ts`, `letIn.test.ts`. Not yet run on phones.

### 15.33 Three phones and more take turns (2026-12-23)

The decision is `docs/decisions/2026-12-23-phones-that-share-nearby-take-turns.md`, and the test, the measures and the
results are in [nearby-stability-plan.md](./nearby-stability-plan.md). In Carl's third test (2026-12-24 UTC) three phones
moved 4.5 GB, and all of it arrived, but two of the three people at any moment saw nothing happen: one pair shares at a
time, and for as long as it has files. What changed, all of it JavaScript in sync unless it says otherwise:

- **A turn** (`turnMs`, 3 minutes; `NearbyFilesStep.turnOver`). A phone that turned another away `busy` says `waits` to the
  one it is in a session with, so both know. Once the session's files have had three minutes and somebody waits, each asks
  for no more, the session ends `done` with `files.turn`, and 15.32's `yieldMs` lets the phone that waited go next. With nobody
  waiting a session never ends for this. A join is never cut by a turn.
- **Looking up** (`lookUp`, 6 seconds of every 45). A phone dials a teammate only after hearing its own salt echoed
  (5.12), and a phone in a session scanned not at all, so one that arrived later was never echoed, could not be turned
  away, and so did not count as waiting. Now a phone whose session has moved to Wi-Fi scans now and then.
- **Who waits** (`NearbyRoom.someoneWaits`). One turned away, or another this phone hears in its looks that it would meet
  next, its summary being new. An iPhone leaves an Android to connect to it and is seldom turned away: in the test it was
  told `busy` by nobody in the 40 minutes it waited. An iPhone told `busy`, or whose turn ended with files to come, calls
  the Android with its name (15.26), with a new mark after each such session, or the Android does not come back.
- **Calling again** (`waitAgainMs`, 4 seconds). A phone told `busy` waited 20 seconds again each time for the other to
  connect, and so called every 36, while the pair steps aside for 25. Now it calls within that time.
- **A phone that only gives** (`movedAnything`). The room's idle clock started again only when something came to a phone,
  so one that gave all the files stopped as idle between its team's turns. Files given count too.
- **Waiting is not "Up to date"** (`busyAt`, `busyWaitMs`, 10 minutes from the last `busy`). A teammate that answered
  `busy` stays on the list while it is heard, though its echo lapses, and the room goes on looking. In the app a teammate
  whose session ended for a turn reads as sharing with someone else, and the Map's card says that the rest comes by itself.
- **Asking again** (`lookAgainMs`, 10 seconds; `askForMore`). A phone listed what it wanted once, as the files began, and
  again only if text came in that session. In the test one sat for 11 minutes with a teammate that held all 719 files it
  lacked, and took none. Now, while the other still takes files, it looks again for what it has come to want.
- **A file that goes nowhere** (`stallAfter`, `fileSlowest`, 100 KB/s). An Android that is sending to a phone that went out
  of range hears nothing of it from the system, and any file had 10 minutes before the session counted as stalled, all of
  them `busy` to everyone else. Now a file has a minute and the time its size needs, at most the same 10 minutes.
  It was 20 KB/s at first, which held a phone for nearly eight minutes over a file of 8 MB (emulators, 2026-12-24).
- **Each file costs the receiving phone less** (app). A file took an Android 0.46 to 0.7 seconds beside its bytes, and an
  iPhone 0.05. The Map now hears of files coming every 2 seconds (`NEARBY_SAVE_PROGRESS_MS`), the study files' listeners
  are told of a teammate's files together (`TEAMMATE_NEWS_MS`), a file's kind is read from its first bytes, and each
  file writes a short list, not the list of all (`study-files:nearby:newest`). What that saves on a phone is not measured.
- **An older app** skips `waits`, so it goes on asking: the newer phone's own asks end, and the session ends when the
  older one's do.
- **It asks an iPhone's owner more.** Each turn over Wi-Fi with an Android is a new network for an iPhone to join, and
  iOS asks each time: 9 questions against 4 in the replay of the test. Turns of five minutes make it 6, and every phone
  there then waits over five minutes at least once.
- **Tests.** `nearbySession.test.ts` (a turn, asking again, a file that goes nowhere), `nearbyRoom.test.ts` (a phone that
  waits while two others share a book), `nearbyWire.test.ts`, `nearbyRunModel.test.ts`, `nearbySaveModel.test.ts`, and
  `scripts/fleetRooms.test.ts`, which holds simulated rooms of 3 to 8 phones to limits. Not yet run on phones.

### 15.34 A few short recordings go over Bluetooth (2026-12-29)

The decision is `docs/decisions/2026-12-29-a-few-short-recordings-go-over-bluetooth.md`. An iPhone's owner is asked to join
an Android's network each time a Wi-Fi link comes up between the two, also for one recording of 5 seconds. Now such a
recording goes over the Bluetooth connection the two already have.

- **When** (`NearbySession.linkIfWanted`). Both phones have said in `wants` whether files should move, and one of them did.
  If the first link of the plan would ask an iPhone's owner (`NearbyAttempt.asks`), or the plan has none but Bluetooth, the
  two try the short way first. Two phones that make a Wi-Fi link with no question do so, and try the short way only where
  none came up, before anything counts as waiting (`files.waiting`), so no card asks for a tap.
- **What is said** (`NearbyFilesStep.runShort`, only between phones that both say `short-files`). `short-ask` names every
  recording this phone would take now, at most 100, with `more` when it also wants what only Wi-Fi carries: a guide's
  files, or text its person switched on. When neither says `more`, `short-held` answers with each one's size on this phone, 0
  for one that is not here. Both add up both answers, so both decide alike: at most `shortFilesBytes` (300 KB) in all, and
  the recordings are asked for and served as over Wi-Fi, both ways at once. Otherwise nothing has moved, and Wi-Fi comes up.
  When neither holds what the other wants, no Wi-Fi comes up either: it would bring nothing.
- **What it leaves out.** The lists of what each phone holds (`holdings`, `lib-held`) wait for a Wi-Fi link, as before
  (the library's comes over any link since, 15.35). So a
  phone that gave a recording is not told that it landed; if the two meet again they ask, hear 0, and are done.
- **A file over the pipe** (native, both platforms; `LinkTunables.overPipe`). It goes in pieces of 4 KB, and its sender stays
  at most 8 KB ahead of what the other phone said it has (`Frame.FILE_GOT`, type 7). A connecting phone's writes are
  acknowledged now and then, but an Android that was called sends by notification, and its radio takes 300 KB of those
  in 0.4 seconds, so a goodbye or a message stood behind all of it. No build before this one moved a file over the pipe, so
  none has to understand the new frame.
- **A file that goes nowhere** (`stallAfter`). Over the pipe a file gets a minute and its size at `pipeSlowest`, 4 KB/s.
- **Tests.** `nearbySession.test.ts` (both ways at once, the limit, an older phone, a recording nobody holds, no Wi-Fi link),
  `nearbyRoom.test.ts` (the two leave each other be afterwards), `libraryFiles.test.ts` (one network for a recording and a
  guide), `nearbyWire.test.ts`, and `LinkRegistryTest.kt` with `LinkRegistryTests.swift` (a goodbye in the middle of a
  file). On two emulators, whole and with either phone leaving. Not yet run on phones.

### 15.35 Phones say what they hold over Bluetooth too (2026-12-29)

The decision is `docs/decisions/2026-12-29-phones-say-what-they-hold-over-bluetooth-too.md`. In Carl's test of two Androids
and an iPhone, a book the iPhone had downloaded was asked for on an Android after the phones were up to date, and never came.
The iPhone had said nothing of it: `lib-held` went only over the link that moves files, which came up only when a phone
already wanted some. The Map said the iPhone did not have the book, and nothing made the two meet.

- **What is said** (`NearbyFilesStep.listStep`, only between phones that both say `lib-list`, never on a join). After the
  events and before `wants`, on any link, each says `lib-print`: a fingerprint of all the library files it holds with their
  sizes, and of the list it keeps of the other's. Only where the two differ does `lib-list` follow: the first 16 characters
  of each key and each size, packed over the pipe. Carl's Galatians is about 1 KB, and the fuller Android 12 KB. A phone
  that holds more than `NEARBY_LIBRARY_LIST_MAX` (10,000) files says `''` and no list, and the other keeps what it had.
- **What is kept.** All of it, under the teammate's install key as before (`nearbyLibHeld`, now with `print`), not only what
  this phone's documents name: documents that come later name more, and a list that stands is not said again. One said
  unchanged is noted again with the time, since a save counts on a list heard since it began.
- **Wi-Fi only for what can come** (`mayBring`). `wants` says files should move only where the other's list has one this
  phone lacks, so knowing sooner asks an iPhone's owner to join a network less, not more.
- **Who is met.** While a passage kept here lacks library files, a teammate in range that never said what it holds is met
  once a run (`libraryKnown`, `PartnerInRange.unitsUnknown`). An older phone, which cannot say it over Bluetooth, is met
  that once too.
- **A download is news.** The files a phone holds under an address (a guide's, FIA's) now count in its files fingerprint
  (`NearbyStudyLinks.fingerprint`), as those under a hash did, so a pair up to date meets once more after a book's
  download. A session that moved no file records the fingerprint from when the list was said, so a download that ends
  meanwhile is heard of too. Every pair meets once more after both phones have this version.
- **Everyone heard is echoed** (`NearbyRoom.choose`). At "Up to date" the count of whose turn it is to be echoed (5.12)
  began again every turn, so a phone echoed only the first teammate it heard. Of three phones, one whose salt had turned
  was echoed by nobody and could connect to nobody for five minutes, whatever it wanted, and its person was then asked to
  tap "A teammate may be nearby" for a phone met minutes before. Two phones never showed it.
- **The words.** A waiting book or passage says "Sam's phone is nearby but hasn't said what it has yet" where a teammate in
  range has not said (`nearestOf`), and "doesn't have these" only where all in range have. The card for files that wait for
  Wi-Fi says "Files to share with Sam" where no recording is among them, in place of "Recordings to share with Sam: 0".
- **Measured** in the room simulator (`laterBook`, docs/fleet-simulation.md), 60 rooms of Carl's three phones: before, 12 got
  the book within the hour; now all 60, 1.1 to 3.5 minutes after it was asked for. The other rooms finish within about 20
  seconds to a minute of what they did, either way.
- **Tests.** `nearbyLibraryList.test.ts`, `libraryFiles.test.ts`, `nearbyRoom.test.ts` (three phones each echoed),
  `fleet.test.ts` (five phones, and nobody asked to tap),
  `nearbyWire.test.ts`, `nearbyRoomFacts.test.ts`, `nearbySaveModel.test.ts`, `nearbySaveStore.test.ts`,
  `nearbyStudyFiles.test.ts` and `scripts/fleetRooms.test.ts`. Not yet run on phones.

## 16. Sources

- [Nearby Connections overview](https://developers.google.com/nearby/connections/overview), [strategies](https://developers.google.com/nearby/connections/strategies), [permissions](https://developers.google.com/nearby/connections/android/get-started), [payloads](https://developers.google.com/nearby/connections/android/exchange-data) and [authentication](https://developers.google.com/nearby/connections/android/manage-connections)
- [Nearby Connections: BLE between Android and iOS](https://github.com/google/nearby/issues/2465)
- [Apple TN3213: moving from Multipeer Connectivity to Network framework](https://developer.apple.com/documentation/technotes/tn3213-moving-from-multipeer-connectivity-to-network-framework.md)
- [Wi-Fi Aware between iOS 26 and Android](https://developer.apple.com/forums/thread/790195), [MacRumors on iOS 26](https://www.macrumors.com/2025/06/21/ios-26-adding-two-new-wi-fi-features/) and [heise on the EU requirement](https://heise.de/-10446649)
- BLE throughput reports: [Ditto](https://www.ditto.com/blog/introducing-v1-0-3-for-ios-now-faster), [Apple forums](https://developer.apple.com/forums/thread/770717), [Nordic DevZone](https://devzone.nordicsemi.com/f/nordic-q-a/61028/confusion-to-use-l2cap-vs-gatt-for-max-throughput-with-ios) and [Memfault](https://interrupt.memfault.com/blog/ble-throughput-primer)
- [NEHotspotConfiguration](https://developer.apple.com/documentation/networkextension/wi-fi-configuration.md)
- Installing offline: [`REQUEST_INSTALL_PACKAGES` policy](https://support.google.com/googleplay/android-developer/answer/12085295?hl=en), [Android Central](https://www.androidcentral.com/apps-software/google-ditches-share-apps-nearby-share-play-store) and [PhoneArena](https://www.phonearena.com/news/google-app-sharing-feature-play-store_id168341) on Play's "Share apps", [Quick Share help](https://support.google.com/googleplay/answer/9283534), [Android developer verification](https://support.google.com/android-developer-console/answer/16561738?hl=en) and [Android Authority on its timeline](https://www.androidauthority.com/android-sideloading-changes-timeline-3679204/)
- Working without Play services: [Android Wi-Fi Direct](https://developer.android.com/develop/connectivity/wifi/wifip2p), [`WifiP2pConfig.Builder`](https://developer.android.com/reference/android/net/wifi/p2p/WifiP2pConfig.Builder), [local-only hotspot](https://developer.android.com/develop/connectivity/wifi/localonlyhotspot), [Wi-Fi Aware](https://source.android.com/docs/core/connect/wifi-aware), [apps in China](https://appinchina.co/blog/google-play-store-in-china-everything-you-need-to-know/), [google/nearby](https://github.com/google/nearby), [HMS Core devices](https://consumer.huawei.com/en/support/content/en-us15841699/), [HarmonyOS NEXT and Android apps](https://m.gsmarena.com/huaweis_harmonyos_next_beta_launches_officially-news-63397.php), [Bridgefy pricing](https://bridgefy.notion.site/Bridgefy-SDK-Pricing-22cf443f5ef680039882cd88cedac706) and [its iPhone usage notes](https://docs.bridgefy.me/sdk/ios/usage)
- Reports on the same approach: [nativephp-wifi-direct](https://github.com/protendai/nativephp-wifi-direct) (Android hosts and joins, iPhone joining), [medXfer's notes](https://github.com/Medboy224/medXfer/pull/225) (speeds by band, iPhone approval), [the Mutual Transmission Alliance](https://www.slashgear.com/xiaomi-oppo-and-vivo-form-alliance-for-easy-wireless-file-transfer-02605050) and [SCMP on its growth](https://www.scmp.com/tech/article/3085428/chinas-airdrop-android-now-works-oneplus-and-more)
- Handing the file over Wi-Fi (14.5): [Device and Network Abuse policy](https://support.google.com/googleplay/android-developer/answer/16273414), [`WifiP2pConfig.Builder`](https://developer.android.com/reference/android/net/wifi/p2p/WifiP2pConfig.Builder), [`PackageManager.getPackageArchiveInfo`](https://developer.android.com/reference/android/content/pm/PackageManager#getPackageArchiveInfo(java.lang.String,%20android.content.pm.PackageManager.PackageInfoFlags)) and the [Wi-Fi QR code format](https://github.com/zxing/zxing/wiki/Barcode-Contents#wi-fi-network-config-android-ios-11)
- Carried APK and updates: [Play's signed universal APK](https://support.google.com/googleplay/android-developer/answer/9006925), [Android Publisher `generatedapks`](https://developers.google.com/android-publisher/api-ref/rest/v3/generatedapks), [Expo on overriding the update address](https://docs.expo.dev/eas-update/override/), [Expo code signing](https://docs.expo.dev/eas-update/code-signing/) and [`eas.json` tracks](https://docs.expo.dev/eas/json/)
- Android permissions and scanning: [local network permission](https://developer.android.com/privacy-and-security/local-network-permission), [location at run time](https://developer.android.com/develop/sensors-and-location/location/permissions/runtime), [`uses-feature`](https://developer.android.com/guide/topics/manifest/uses-feature-element), [Punch Through](https://punchthrough.com/android-ble-scan-errors/) and [ProAndroidDev](https://proandroiddev.com/to-find-a-beacon-without-losing-it-my-journey-into-a-realm-of-bluetooth-low-energy-on-android-aa3e2c2923aa) on scan limits, and [Apple on advertising from an iPhone](https://developer.apple.com/library/content/documentation/NetworkingInternetWeb/Conceptual/CoreBluetooth_concepts/BestPracticesForSettingUpYourIOSDeviceAsAPeripheral/BestPracticesForSettingUpYourIOSDeviceAsAPeripheral.html)

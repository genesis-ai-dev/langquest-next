# What we tell Apple's App Store

Kind: reference

The answers given in App Store Connect for LangQuest Next, bundle ID
`com.frontierrnd.langquestnext`, that Share nearby on iPhones touches
(`docs/nearby-sync-plan.md` section 7, phase 5; decisions.md 256). Google
Play's answers are in `docs/play-store-declarations.md`; this file is its
counterpart for Apple, and so far it records only what phase 5 changes. The
rest of App Store Connect (age rating, the listing, the other App Privacy
answers) is not recorded here yet: add each one as it is next looked at, from
what App Store Connect shows, never from memory.

**When the iPhone app changes what it collects, sends, asks permission for or
shows, update this file and the matching App Store Connect answer in the same
change**, as AGENTS.md asks for Play. A merge into main sends the iPhone build
to App Review by itself (decisions.md 157), so an answer a change needs goes
in App Store Connect before that change merges.

First filled in: 2026-11-16, Carl Sauder, with Claude.

## Open Bible Media

Before release, review **App Information → Age Ratings** for weapons,
violence and mature themes in the illustrations and discussions. Check
**Content Rights** for the published illustrations, adapted links and
localized ACAI names and descriptions under CC BY-SA 4.0. The phone
uses existing settings to request edition codes from LangQuest by default.
It sends no language choices
to the public media API.
Check [regional requirements for religious and AI content](https://developer.apple.com/help/app-store-connect/reference/app-information/app-and-compliance-information)
if distributing in China mainland. The library offers fixed AI-assisted
media. It adds no generator, advertising or account fields. Downloads use
existing storage and playback. A public picture fallback requests a file
by hash. The app sends no credentials or work to the public catalog.
No new permission or App Privacy data type is expected.

## Permissions the app asks for

The words iOS shows in each prompt are `ios.infoPlist` in `apps/mobile/app.json`.

| Key | Since | Why |
| --- | --- | --- |
| `NSMicrophoneUsageDescription` | the first build | Recording passages. |
| `NSBluetoothAlwaysUsageDescription` | phase 5 | Share nearby finds teammates' phones over Bluetooth while its screen is open, and, from phase 10, while LangQuest is open and offline; since 2026-11-29 only with the Share nearby switch on and only offline (`docs/nearby-sync-plan.md` 15.6, 15.15). Asked once, after a line saying why, on Share nearby or under the switch's row (`askPermission`); the quiet room never asks and runs only once it was allowed. |
| `NSLocalNetworkUsageDescription` | phase 5 | Share nearby moves work over Wi-Fi to the teammate's phone. iOS asks at the first such connection; since 2026-12-08 the app asks ahead, when the person turns Share nearby on (or, where that was missed, as sharing first starts), by looking for its own one-time Bonjour service (`LocalNetwork.swift`; `docs/nearby-sync-plan.md` 15.24). |
| `NSBonjourServices`: `_nlink._tcp` | phase 5 | Two iPhones meet over Apple's own direct Wi-Fi as a Bonjour service of this type, under a one-time name, only while a link comes up; since 2026-12-08 also for up to a minute when Share nearby is turned on, and five seconds as its room starts, to ask and read the Local Network answer (the listener refuses every connection). Since 2026-12-11 that check looks over Apple's direct Wi-Fi as well as the Wi-Fi network the phone is on, and its service has the same kind of random name as a link's (`docs/nearby-sync-plan.md` 15.25). |

No background modes (since 2026-12-29 a connection open as LangQuest leaves the
screen has up to two seconds to say goodbye, for which the app asks iOS not to
freeze it yet): the radios run only while LangQuest is open and in front and the phone is offline, with the Share nearby switch on (since
2026-11-29, off until the person turns it on): on Share nearby, or quietly
elsewhere (`docs/nearby-sync-plan.md` 15.6, 15.15). Since 2026-12-04 the
switch is named Automatically, and a second switch on Share nearby, Meeting,
runs at full speed until ten minutes after the last transfer, as Share nearby's
page did while open (15.23); a meeting runs only in front too, and its radios
stop when the screen goes off. Quietly, an iPhone joins no
Android's Wi-Fi and moves only the team's changes over Bluetooth with one (and,
since 2026-12-29, a few short recordings; 15.34), so
the hotspot join never comes up. Since 2026-12-04 two iPhones quietly use
Apple's own direct Wi-Fi once such a link has come up on the phone before
(15.22), so the local network question was already answered yes and does not
come up either. Since 2026-12-08 (docs/decisions/2026-12-08-share-nearby-is-one-switch.md, 15.24)
there is one switch, Share nearby, and no Meeting: iOS's local network question
comes up when the person turns it on, and a card on Share nearby starts a share
at full speed for a while (an iPhone joining an Android's Wi-Fi among it), which
ends by itself; it runs only in front too. No App Store Connect answer changes;
the App Review notes below change.

## Capabilities

| Capability | Since | Why |
| --- | --- | --- |
| Hotspot Configuration (`com.apple.developer.networking.HotspotConfiguration`) | phase 5 | An iPhone joins an Android teammate's Wi-Fi network by name and passphrase, with a system prompt each time. |

The App ID must have the capability on, and the App Store provisioning
profile EAS keeps must include it, before a build with the entitlement runs.
Store builds come only from the EAS workflow on main (decisions.md 156),
which signs with the profile EAS already holds and has no Apple sign-in, so
it cannot turn a capability on or make a new profile. The first build after
phase 5 merged failed this way (2026-11-17: the profile "doesn't include the
Hotspot capability"). So a person, signed in to the Apple developer team,
does it once for every new capability, before the change that adds it
merges:

1. Apple Developer > Certificates, Identifiers & Profiles > Identifiers >
   `com.frontierrnd.langquestnext`: tick the capability (here **Hotspot**)
   and Save. Apple marks the existing profiles invalid.
2. In `apps/mobile`, `npx eas credentials -p ios`, profile `production`,
   then Build Credentials > All: set up all the required credentials, and
   sign in to Apple when asked. EAS makes a new App Store profile. If it
   says the profile is valid, delete the provisioning profile from the same
   menu and run All again.
3. Run the failed `build_ios` job again from the workflow run on expo.dev,
   or let the next merge into main build it.

## App Privacy

The server keeps the caller's IP address for about an hour to limit password
resets and v2 sign-ins (the privacy policy says so since 2026-12-12,
LAN-433). It is never used to tell where someone is, so it is not Coarse
Location, and App Privacy has no other type for it: no answer changes.

Share nearby sends the team's work straight to teammates' phones, and a phone
that reaches the internet uploads teammates' unsent work for them (delivery,
phase 4), as the work the app already sends to our server. What phase 5 adds
for Apple is what phase 2 added for Google: each install makes a signing key,
and the server keeps its public half with the person's account and device
(decisions.md 217). Play declares it under "Device or other IDs". The
matching App Privacy answer is **Identifiers → Device ID: collected, linked
to the user, used for App Functionality, not for tracking**. Add it before
the first iPhone build with Share nearby goes to review. Nothing else in App
Privacy changes: no location is read on an iPhone, and Bluetooth and Wi-Fi
only carry the team's own work and the reference documents its language uses,
with the pictures and audio its guides, key-word lists and library sources name,
FIA's among them, which every member already reads (2026-11-24). The same day's
review added only more of what members already read: listener and review-link
reviews, releases and v2 imports the server wrote, names checked certificates
give, the names library items go by in the app's language, and the Bibles other
organizations share that the team reads. On 2026-11-30 a phone also began to
say which passages it holds whole, so a teammate's Map can offer to save them
from it: only passage ids the team already reads. No App Privacy answer changes.
Also from 2026-11-30, while Share nearby runs, an iPhone's Bluetooth name is 22
random-looking characters that change every few seconds: the masked tag,
summary and echo an Android sends in its scan response, which nobody reads
without the organization's key
(docs/decisions/2026-11-30-iphones-send-their-scan-response-as-their-name.md).
It is on the air between phones only, never sent to a server or kept, and
identifies nobody, so no App Privacy answer changes.

From 2026-11-30 Share nearby's room record in field diagnostics also says the
battery's whole percent as each run started and stopped and whether the phone
was on power (`expo-battery`, which asks no permission and is read on a device
only), to measure what sharing costs
(docs/decisions/2026-11-30-share-nearby-records-the-battery.md). Apple counts
energy use under **Diagnostics → Performance Data**. This file does not record
the app's general diagnostics answers, so check that App Privacy lists
Diagnostics → Performance Data as Play lists App info and performance →
Diagnostics (collected, used for App Functionality and Analytics, not for
tracking) before the first iPhone build with it goes to review. From 2026-12-23
a session's record also says how long its steps took and how many kilobytes
moved, which is Performance Data too, so no further answer changes.

From 2026-12-23 the server also keeps, beside an iPhone's push token, the
language the app shows there, so its alerts come in it, and deletes it with
the token
(docs/decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md).
It is part of the **Identifiers → Device ID** entry the push token has
(linked to the user, App Functionality, not for tracking): no App Privacy
answer changes.

From 2026-12-04 the account also keeps the languages a person says they know
(Me → Languages I know), so their reviews show helps and Bibles in those
languages first
(docs/decisions/2026-12-04-each-person-sees-their-languages-first.md). Play
lists it under App activity → Other user-generated content, which was already
declared. Apple counts it under **User Content → Other User Content**: check
that App Privacy lists it (collected, linked to the user, used for App
Functionality, not for tracking), as it does for reviews and notes, before the
first iPhone build with it goes to review.

From 2026-12-31 Claude, which helps the team find and fix problems, gets no
name, email address, phone number, screenshot, picture or voice note, and in
people's words each word we do not know is hidden first
(docs/decisions/2026-12-31-claude-gets-no-personal-data.md). App Privacy asks
what the app collects, and that stays the same: no answer changes.

Guideline 5.1.2(i) (since 2025-11-13) asks an app to name a third-party AI
that gets personal data, and to get explicit permission first. The first time
an account sends feedback from help mode, the sheet names Claude, from
Anthropic, says what it reads and does not get, and sends nothing before
Agree and send (LAN-642, `apps/mobile/src/feedback/aiAgreed.ts`). Terms &
Privacy in the app names it too, for the speed and error reports as well. The
App Review notes below say how to reach it.

Two more kinds of data were in the app before the privacy policy named them
(LAN-431; the policy names them from 2026-12-12). An organization's admin who
asks for a blue check types an email address at the organization's website
(decisions.md 173): Apple counts it under **Contact Info → Email Address**,
the type of the account's own email. Someone who asks to add a language the
language list lacks types its name, its other names and where people speak it
(docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md),
which the public language list shows at once without who asked: Apple counts
it under **User Content → Other User Content**, as for reviews and notes.
Neither adds a type: check that App Privacy lists both types (collected,
linked to the user, used for App Functionality, not for tracking).

## Encryption (export compliance)

`apps/mobile/app.json` says `ITSAppUsesNonExemptEncryption: false`, which was
true while iPhones carried only HTTPS and the sign-out lock. From phase 5 an
iPhone also has Share nearby's protocol between phones, as Android has had
since phase 3: X25519MLKEM768 key agreement (ML-KEM-768 and X25519 together,
on every link between phones, from 2026-12-10; X25519 alone before that), HKDF
and HMAC with SHA-256 and Ed25519 signatures in JavaScript (`@noble/curves`,
`@noble/hashes`, `@noble/post-quantum`), and AES-256-GCM for every frame and
file in the module (Apple's CryptoKit), all published standard algorithms
protecting the team's own data. Play's "Encryption"
section names the classification the developer must confirm (mass-market,
5D992.c). **Before the first iPhone build with phase 5 goes to review, the
developer decides Apple's export compliance answers from that
classification and sets `ITSAppUsesNonExemptEncryption` to match**; until
then it is left as it was, because the value is a declaration only the
developer can make.

Backups (2026-12-18, `docs/backups.md`) bring an iPhone one more use of the
same kind: a backup file the person saves is sealed with AES-256-GCM
(expo-crypto, on Apple's CryptoKit), its key wrapped with X25519MLKEM768 for
our server and with scrypt over the person's password (`@noble/curves`,
`@noble/post-quantum`, `@noble/hashes`, scrypt's mixing in the app's own code
since 2026-12-21, in JavaScript and in Swift). These are published standard
algorithms protecting the team's own data, as Share nearby's are, so the
export compliance answer the developer chooses covers them too; **check it
when the first iPhone build with backups goes to review**. The file goes only
to a place the person picks with the Files picker; a backup kept in a folder
there is updated when the person taps Update the backup, its key kept in the
Keychain for this device only. So no usage description and no App Privacy
answer changes: nothing new is collected or sent. Since 2026-12-21 a person can also
send a backup their phone cannot open to our server from Restore from a backup: the same
events and recordings a sync sends, so already declared, and deleted within 7 days. And
diagnostics' new `backup` kind is more of "Diagnostics → Other diagnostic
data", with no content.

## App Review notes

The notes say where the app asks before feedback goes to an AI: "To see the
permission for third-party AI, sign in, tap the ? at the top of any screen,
tap Send feedback, type a few words and tap Send. The sheet names Claude, an
AI service from Anthropic, and sends nothing until you tap Agree and send. It
asks one time for each account on a device."

Share nearby appears only for an organization LangQuest staff have turned
nearby sync on for, so "LangQuest Sample" must have it on before a build
with it goes to review (`npm run org-feature -- grant <its organization id>
nearby --hosted`). The notes add: "Share nearby passes
the team's work between phones with no internet, iPhone to iPhone or iPhone
to Android. Sign in as the test account on two phones and open the same
language on both. Turn the internet off on both (airplane mode, then
Bluetooth and Wi-Fi back on), tap the Share nearby button at the top of the screen on both and turn on
Share nearby: it shares only while a phone has no internet. On an iPhone, iOS asks for
Bluetooth first, then for the local network. Two iPhones find each other with no tap.
Between an iPhone and an Android phone, recordings wait for a tap: a card on Share
nearby says so, and Share recordings sends them." (Until 2026-12-04 it said "turn it
on", when the button opened a sheet with one switch; until 2026-12-08 "turn on Meeting",
when Share nearby had two switches, Automatically and Meeting,
docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md; it has one switch again,
docs/decisions/2026-12-08-share-nearby-is-one-switch.md.
Until 2026-11-30 it
added "between two iPhones, tap 'A teammate may be nearby' once"; an iPhone's
name now carries what a tap stood in for.) A
reviewer has one device, so attach a short video of two phones sharing.
Joining offline (Let someone in) is not on iPhones and is not described.
Sharing while LangQuest is open (phase 10) is the same switch since
2026-11-29, with no feature of its own, and is not described further: it
asks for nothing beyond what the switch asks, and shows nothing more a
reviewer must reach.

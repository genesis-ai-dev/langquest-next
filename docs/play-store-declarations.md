# What we have told Google Play

Kind: reference

The answers given in Play Console for LangQuest Next, Android package
`com.frontierrnd.langquestnext`, so the next person does not have to
reconstruct them, and so a change to the app that makes one of them untrue is
noticed (decisions.md 49).

**When the app changes what it collects, sends, asks permission for, shows or
who it is for, update this file and the matching Play Console answer in the
same change.** `scripts/playDeclarations.test.ts` fails when the Android
permissions, the Expo plugins, the mobile app's dependencies or the
diagnostics allowlist change and the facts block at the end of this file was
not updated with them. Agents tell the developer which Play Console answers to
revisit (AGENTS.md, "Store declarations").

First filled in: 2026-09-30, Caleb Koster, with Claude.

## App

| Field | Answer |
| --- | --- |
| App name | LangQuest Next |
| Package | `com.frontierrnd.langquestnext` (permanent) |
| Default language | English (United States), en-US |
| App or game | App |
| Free or paid | Free (cannot become paid later) |
| Declarations | Developer Program Policies; US export laws: the app complies. Besides HTTPS it has its own encryption, all standard algorithms: on Android, Share nearby's protocol between phones (AES-256-GCM under keys from X25519MLKEM768, ML-KEM-768 and X25519 with HKDF over both; HKDF and HMAC with SHA-256; Ed25519 signatures; `docs/nearby-sync-plan.md` 5.12), on any phone the sign-out lock (decisions.md 168), and backup files (AES-256-GCM, the key wrapped with X25519MLKEM768 and scrypt; `docs/backups.md`). See "Encryption" below |
| Developer account | The organization account (D-U-N-S) that publishes LangQuest v2; not subject to the 12-tester rule for new personal accounts |
| Track | Production: every new build that a merge to `main` makes goes to production review and is public once approved, with no staged rollout (decisions.md 157, which replaced decision 45's internal testing only). Carried builds (decisions.md 246) go to the alpha track as drafts, are never released there or sent to review, and their Play-signed universal APK is offered at `https://next.langquest.org/apk/<name>` for phones with no Play Store or no internet (Distribution, below) |
| Managed publishing | Off |
| Category | Productivity (a work tool for translation teams) |
| Tags | Up to five that fit from Google's list (team collaboration, voice recorder, translation, Bible) |
| Store contact email | contact@langquest.org (public) |
| Store contact phone | None |
| Website | https://langquest.org |
| External marketing | Off until the app is public |
| Upload key | EAS keeps it; Play App Signing holds the store's signing key |
| Upload robot | `play-console-service-account@langquest-458501.iam.gserviceaccount.com` (LangQuest v2's), key stored in EAS credentials |

## Policy addresses

These stay at `next.langquest.org` after the web app moved to
`app.langquest.org`: the host is an alias of the same Worker, so what they
serve is the same, and no Play Console answer changes (decisions.md 210).
Before `next.` ever redirects, change them here, in `apps/mobile/src/auth/legal.ts`
(the privacy policy's, which the app links to) and in Play Console.

| Field | Answer |
| --- | --- |
| Privacy policy | https://next.langquest.org/privacy (`apps/mobile/public/privacy.html`, served with the web app) |
| Account deletion | https://next.langquest.org/delete-account (`apps/mobile/public/delete-account.html`); in the app, on a phone or the web: Me → your name (Edit Account) → Delete account (decisions.md 46; Settings became Me, decision 71, and More settings was folded into Me, decision 71 amended 2026-12-01) |

## App access

All or some functionality is restricted. Instructions: a test account,
`playreview@frontierrnd.com` (password with Caleb Koster; never in this
repository), an **Organization Admin** of the sample organization
"LangQuest Sample" with the Dinka language. "Sign in details provide full
access to all features": **ticked** (Organization Admin; no paid content).

Google Play's pre-launch robot signs in with it on every new build and taps
every button, so the server sends no reset link or invite email for it and
answers as if it did (LAN-354,
`docs/decisions/2026-12-01-no-email-for-the-store-review-account.md`). A new
review account goes in `supabase/functions/_shared/storeReview.ts`.

Share nearby (Android, labelled experimental) appears only for an
organization that LangQuest staff have turned nearby sync on for, so
"LangQuest Sample" must have it on before a build with it goes to review
(`npm run org-feature -- grant <its organization id> nearby --hosted`), and
the instructions add: "Share nearby passes the team's work between two
Android phones with no internet. Sign in as the test account on two Android
10 or later phones and open the same language on both. Turn the internet off
on both (airplane mode, then Bluetooth and Wi-Fi back on), tap the Share
nearby button at the top of the screen on both and turn on Share nearby; Android
asks for Nearby devices (or, on Android 10 to 12, location) first. It shares
only while a phone has no internet." (Since 2026-11-30 the switch is a button in
every header, docs/decisions/2026-11-30-share-nearby-in-every-header.md; until
2026-12-04 the instructions said "turn it on", when the button opened a sheet
with one switch, and until 2026-12-08 "turn on Meeting", when Share nearby had two
switches, Automatically and Meeting,
docs/decisions/2026-12-04-a-meeting-switch-and-share-nearby-a-view.md. It has one switch
again, docs/decisions/2026-12-08-share-nearby-is-one-switch.md.) Without the flag the reviewer cannot
reach the feature behind the new permissions. `nearby_join` (joining
offline, phase 6) stays off for "LangQuest Sample" and is not described,
as before; it adds no permission. It has its own grant again since
2026-11-30, and works only with `nearby` on too
(docs/decisions/2026-11-30-joining-offline-is-set-apart-again.md). If the developer chooses to show it,
grant it too
(`npm run org-feature -- grant <its organization id> nearby_join --hosted`)
and add: "Let someone in (Share nearby → Let someone in) lets a new person
join from a second Android phone with no internet: open it on the test
account's phone, choose a role and Show the code; on the second phone, with
nobody signed in, tap Scan a code on Sign In and scan it."

## Ads, audience and other declarations

| Question | Answer |
| --- | --- |
| Contains ads | No |
| Target audience | 18 and over (Families policy avoided; add 13–17 here and in Play if teams include teenagers; never under 13) |
| News app | No |
| Health, financial features, government app | No |
| Uses advertising ID | No |

## Content rating questionnaire

| Question | Answer, and why |
| --- | --- |
| Category | All other app types |
| Primarily news or educational | No: a work tool for translation teams |
| Violence | Yes, mildest options: scripture narrates violence (Judges, the crucifixion), text and audio only, not graphic, no visual depiction |
| Sexual content | Nudity or explicit content: No. Sexual references: Yes, mild, text and audio only (Song of Songs, Genesis 19) |
| Users interact or exchange content | Yes (recordings, reviews and comments within an organization; on Android, Share nearby also passes them between the phones of members of the same organization, who could already see them, which changes no answer) |
| Reporting and blocking | In the app: anyone can report a version, review, note, join request or person, and block a person; moderators and LangQuest staff act on reports, and the Terms of Use forbid objectionable content (decisions.md 48) |
| Interactions limited to invited people | Yes: only members an organization's admin invited or approved. Anyone with an account can send an organization a join request with a short message, seen only by its admins |
| Online content not in the download | Yes. Source Bible audio, library templates, flows, reference material and each team's synced work. Open Bible Media includes previously published AI-assisted illustrations, transcripts, recorded discussions and localized ACAI names and descriptions. |
| Everything else (drugs, gambling, crude language, purchases, location sharing) | No |

Expected rating: about Teen / 12+ with "Users Interact".

Before release, review **App content → Content ratings** against the
illustrations, including any weapons or depictions of violence. The earlier
answers above describe text and audio. Check any question about AI content
against the published collection. People cannot generate content with this
feature. See [Google's guidance on existing AI content](https://support.google.com/googleplay/android-developer/answer/14094294).
The reader uses existing storage, playback and sharing. A missing picture
can load from the public media host by file hash. This adds no permission,
account field, playback history or advertising identifier.

## Data safety

| Question | Answer |
| --- | --- |
| Collects or shares required data types | Yes |
| Encrypted in transit | Yes: Supabase, the app's Cloudflare Worker (reports, decisions.md 44; recordings and guide media, kept in Cloudflare R2, decisions.md 69), Bible text and audio (Bible Brain's CDN, OpenBible) over HTTPS; no cleartext allowed. Phone to phone (Share nearby, Android), every message and file is encrypted with the app's own protocol, AES-256-GCM under keys from X25519MLKEM768 (ML-KEM-768 and X25519, HKDF over both), on every link a teammate or a QR-started join opens, that only phones holding the language's discovery key can open, over Bluetooth LE, Wi-Fi Direct or a local-only hotspot; nothing readable goes out before the other phone proves it holds that key |
| Account creation | Username, password and other authentication: an email and password (someone with a LangQuest v2 account signs in with that account's email and password, which our server checks with LangQuest v2, our own app, once; decisions.md 94); or, for someone joining by invite with no email, the invite itself (a one-time QR code) makes the account, and they get back in with a one-time code from someone who can invite them, or with their sign-in name and a password if they set one (docs/invites-and-accounts.md, decisions.md 59), until they add an email of their own on Edit Profile, which they then sign in with (LAN-304); or, on Android in an organization with joining offline on, for someone a teammate let in with no internet, an account made the first time their phone reaches our server, from the teammate's signed invitation, with an id that follows from a key their phone made, and signed in once by proof of that key, after which they get back in as other looked-after accounts do (decisions.md 243, 244); no OAuth. LangQuest's own Global Viewer accounts (support staff, decisions.md 158) also enter a code from an authenticator app; no user of the app is asked for one, and nothing new is collected from users |
| Account deletion URL | https://next.langquest.org/delete-account |
| Delete some data without deleting the account | No. Account data is deleted with the account; an organization's work belongs to it, and requests about it go to its admins |

Data types. **Shared: No for every type.** Our processors (Supabase,
Expo, Cloudflare, Backblaze for a second copy of the recordings and guide media, Google for push alerts to Android phones (Firebase Cloud Messaging), and Anthropic for the watch for user issues,
which reads diagnostics and the words of feedback, without who sent it, a screenshot, a picture or a voice note and with the words we do not know hidden, to
find and suggest fixes for problems for us, which the team tracks in its own database (docs/issues-plan.md); decisions.md 202) are service providers, not sharing in Play's terms.
Work an organization chooses to list publicly or release under an open
license is the organization's own action. So is connecting another app or an
AI agent with an access token (docs/agent-api.md, decisions.md 72): a person
approves it on the connect page, it reads only what that person can read, and
Play does not count a transfer the user starts and expects as sharing.
Feedback that app sends back is a review in the organization's log, already
collected as other user-generated content. Review links (`/r/<code>`) are a
web page outside the Android app: a person shares one, and whoever answers
on it gives a name, a comment and perhaps a voice note, which reach the app
as reviews (name, messages, voice recordings: types already declared).
Share nearby (Android, from phase 3) sends events, recordings, names in
signed certificates, install keys and, since 2026-11-30, which passages a
phone holds whole (so the Map can offer to save them from it) straight from
one member's phone to another's in the same organization, encrypted between the two phones, when
both people have opened Share nearby, and from phase 10, while LangQuest is open, in front and
offline on both with the Share nearby switch on (since 2026-11-29 that switch is the one way to
share, off until the person turns it on, and every sharing runs only offline)
(`docs/nearby-sync-plan.md` 15.6). Each recipient is a member who could
already read that work from our server, so it is the same data reaching the
same people another way: a transfer the users start and expect, not a third
party, so it is not sharing in Play's terms, and every type it carries is
already declared collected (the server gets it too). Whether a phone holds
teammates' recordings (on unless it wears a cover; a row until 2026-11-30)
changes how much it keeps, not who may read it, so it changes no answer. **Processed ephemerally: No** for every type.

The server keeps the caller's IP address, with the time and the typed email
(only its hash for a password reset), for about an hour, to limit password
resets and v2 sign-ins (`public.password_reset_tries`,
`v2_import.sign_in_failures`; the privacy policy says so since 2026-12-12,
LAN-433). It is never used to tell where someone is, so Play counts it under
no data type (an IP address is declared only as Approximate location when it
is used for that), and the typed email falls under Email address, already
declared. It changes no answer.

| Category | Data type | Collected | Shared | Required or optional | Purposes |
| --- | --- | --- | --- | --- | --- |
| Personal info | Email address (an account's; and the work address at its website that an organization's admin types to ask for a blue check, decisions.md 173) | Yes | No | Optional (someone joining by invite may have none) | App functionality, Account management |
| Personal info | User IDs (the sign-in name of an account made by invite) | Yes | No | Optional | App functionality, Account management |
| Personal info | Name | Yes | No | Required | App functionality, Account management |
| Personal info | Phone number (a guest reviewer's contact, typed in by a user; since 2026-12-26 the app makes a review link instead and asks for no number, and this row goes once no supported build still asks: docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md) | Yes | No | Optional | App functionality |
| Messages | Other in-app messages (review comments, join request messages, feedback sent from help mode) | Yes | No | Optional | App functionality |
| Audio | Voice or sound recordings | Yes | No | Required | App functionality |
| App activity | Other user-generated content (reviews, notes, answers, reports of content or people, blocked people, which Bibles and guides were used for a version or review, the languages a person says they know, from 2026-12-04; a request to add a language the language list lacks, with its name, other names and where people speak it, from 2026-12-08, which the public language list shows at once without who asked, so it is not sharing in Play's terms) | Yes | No | Required | App functionality |
| Photos and videos | Photos (pictures and maps an admin adds to a study guide; a screenshot of the app, or a picture of their own, someone chooses to add to feedback) | Yes | No | Optional | App functionality |
| Photos and videos | Videos (films an admin adds to a study guide) | Yes | No | Optional | App functionality |
| Audio | Other audio files (step and glossary audio an admin uploads to a study guide) | Yes | No | Optional | App functionality |
| App info and performance | Crash logs | Yes | No | Optional (Send diagnostics switch on Me) | App functionality, Analytics |
| App info and performance | Diagnostics | Yes | No | Optional (Send diagnostics switch on Me) | App functionality, Analytics |
| Device or other IDs | Device or other IDs (random install ID, push token; the nearby install key, a public key each install makes for nearby sync and the server keeps with the account) | Yes | No | Required | App functionality |

The Reports section's map and country names (`d3-geo`, `topojson-client`,
`world-atlas`, `i18n-iso-countries`) are code and data inside the app: they
make no network calls and collect nothing.

The app's own words come in the person's language (LAN-42, decisions.md 81,
`docs/localization.md`). `expo-localization` reads the phone's language list
on the phone to choose one; `i18next` and `react-i18next` are code inside the
app, and every language's words ship in the app. With notifications on, the
app tells our server the language it shows on that phone, so its alerts come
in it
(docs/decisions/2026-12-23-an-alert-comes-in-the-language-the-app-shows.md).
It is kept beside the push token, which the Device or other IDs answer
already covers, used only to write that phone's alerts, and deleted with the
token when notifications go off, the person signs out or deletes the account.
With notifications off it stays on the device, except in the request for an
invitation or password email, which is written in it. No new data type,
purpose or permission, so no Play Console answer changes.

`expo-network` (LAN-47) tells the app when the phone's network comes back,
so it syncs then instead of polling every few minutes with no signal. It
reads the connection state on the phone; nothing is collected or sent, so
no data type changes. Its Android permission, `ACCESS_NETWORK_STATE`, was
already in the app's merged manifest (from `expo-updates`) and is a normal
permission the person is never asked for, so no Play Console answer
changes.

`expo-video` (docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md)
plays the Video Bible Dictionary's films on the phone, from the copy kept on
the phone or streamed from LangQuest's file store, as recordings stream
already. It adds no permission (its config plugin is not used, so no
background playback or picture in picture), collects nothing and sends
nothing, so no data type and no Play Console answer changes.

`expo-keep-awake` (decisions.md 106) keeps the screen on while the
microphone is recording, so a hands-free session is not ended by the
screen timeout. Share nearby uses it too: its page while it looks for
teammates and shares, and the switch while it shares with a teammate, ten
minutes at most (`docs/nearby-sync-plan.md` 15.22); since 2026-12-04, on a
phone with no cover, a meeting for as long as it lasts, which ends ten minutes
after the last transfer, and the switch as before (15.23); since 2026-12-08 a
share a person tapped for on a card, which ends itself within 30 minutes, and
the switch while it shares or a card waits, ten minutes at most and never below
a fifth of the battery off the charger (15.24). It sets a flag on the
app's window; it needs no Android permission and collects or sends nothing,
so no Play Console answer changes.

`expo-secure-store` (decisions.md 60, amended 2026-10-15) keeps the
signed-in session, and sessions kept for a shared phone's hand-overs, in the
Keychain (iOS) and the Keystore (Android) instead of plain app storage. It is
the same data on the same device, now encrypted and left out of Android
backups (`configureAndroidBackup`); nothing new is collected or sent, it adds
no Android permission and no biometrics (`faceIDPermission` is off), so no
Play Console answer changes. "Encrypted in transit" and the data types are
unchanged.

Signing out of a phone locks the person's sign-in on it (decisions.md 168) so
they can sign back in with no connection: their session is encrypted on the
phone under their password or a pattern they draw, using `@noble/hashes` and
`@noble/ciphers` (code inside the app, no network), and kept in the Keychain
or Keystore with the session itself. The password and pattern are checked on
the phone and never stored or sent; an email or sign-in name is kept only as
a hash salted per phone. Nothing new leaves the phone, so no data type
changes, and account creation and sign-in methods are unchanged.

The app lock (decisions.md 253), a switch on Me that is off until
the person turns it on, asks for that same pattern each time the app opens or
is come back to. The pattern is checked on the phone against the sign-out
lock above; the app keeps only which people on the phone turned it on (their
account ids, in the app's own storage), and nothing is sent. No data type,
permission or sign-in method changes, so no Play Console answer changes.

Recordings (decisions.md 106) are kept and uploaded as AAC (`.m4a`) on a
phone instead of WAV: the same voice recordings in a smaller file, so the
"Voice or sound recordings" answer is unchanged.

The speech model (decisions.md 135) tells speech from noise while
recording: Silero VAD, a 1.3 MB file in the app, run by ONNX Runtime on the
phone (`onnxruntime-android` and `onnxruntime-objc` from the microphone
module, `onnxruntime-web` on the web). It scores the sound as it is heard and
keeps nothing of its own; it reads no files, sends nothing and needs no
permission, so no Play Console answer changes. The phones' runtime is held
at 1.22.0 on purpose: from 1.29.0 ONNX Runtime starts Microsoft's telemetry
when the app launches (a content provider that reads the device's Android
ID, with the INTERNET and ACCESS_NETWORK_STATE permissions), which would
add "Device or other IDs", collected and shared with Microsoft. Check for it
before raising the version.
Since 2026-11-21 an iPhone build takes the same 1.22.0 from Microsoft's
NuGet package and the module's `vendor` folder
(`./plugins/withOnnxRuntimePods`), because Microsoft's pod download stopped:
the same code, so no answer changes.

Clean up (decisions.md 179) takes background noise out of a part on the
phone, when the person asks for it: DeepFilterNet 3, an 8.6 MB file in the
app beside the speech model, run by the same ONNX Runtime (1.22.0, so the
telemetry above stays out). It removes noise from the person's own
recording. It makes no new content. The cleaned part is uploaded like any other part, as the same
kind of voice recording, so the "Voice or sound recordings" answer is
unchanged. It needs no permission and sends nothing of its own, so no Play
Console answer changes.

The noise warning (decisions.md 181) measures how loud a part is and how
loud the room is between its words, on the device that recorded or plays
it. The numbers stay on that device and are never sent, so no Play Console
answer changes.

Even loudness (decisions.md 182) plays each recording people make in the
app (parts, voice notes, spoken feedback) from a copy turned up or down to
one level, made on the device the first time it plays and kept in that
device's cache (on the web, in the page's memory). The recording itself is
never changed, the copy is never uploaded, and nothing new is sent or
collected, so no Play Console answer changes.

Bible text and audio (docs/reference-material.md, decisions.md 62) come
from Faith Comes By Hearing's Bible Brain through our Worker, which holds the
key and sends Bible Brain no user data; phones then download the audio from
Bible Brain's CDN or openbible.com by plain links, as a browser fetches a
file. That is content coming in, not data going out, so it adds no data
type and no sharing.

Those sites, and the ones study pictures, recordings and films come from,
see what any website sees: the phone's IP address and which file it asked
for. The privacy policy names them since 2027-01-01 (LAN-666; "The outside
sources of Bible audio and study files"). What the app sends did not change,
so no Play Console or App Store Connect answer changes.

Open Bible Media starts on. The phone asks LangQuest for edition codes
from existing language choices. The public media API receives no language
choices. A language change reuses the same
pictures. It adds no permission or data type to **Data safety**.

UBS's pictures on verses
(docs/decisions/2026-12-03-ubs-pictures-are-a-set-on-verses.md) load from
Bible Aquifer's server (`cdn.aquifer.bible`, over HTTPS) by plain links when
someone opens a passage's pictures, as FIA's guide pictures do. That is
content coming in, not data going out, so no Play Console answer changes.

The open Bibles from Bible Aquifer
(docs/decisions/2026-12-03-open-bibles-come-from-aquifer.md) are library
documents on our server, like LangQuest's other sources; the two with
recordings name MP3 files on Bible Aquifer's server (`cdn.aquifer.bible`),
which a phone downloads by plain links and a browser through our Worker, as
openbible.com's. That is content coming in, not data going out, so no Play
Console answer changes.

The Digital Bible Library's Bibles
(docs/decisions/2026-12-04-an-organization-brings-in-dbl-bibles-with-its-own-key.md)
come in with an organization's own DBL key, which an admin types once. The
key is the organization's credential for DBL, not information about a
person: it goes over HTTPS to our Worker, which checks it with DBL and keeps
it encrypted in Supabase Vault; no app, answer or log gets it back. Our
Worker sends DBL only the key's signature and which Bibles to list or fetch,
no user data, and the Bibles become library documents on our server. That
is content coming in, not data going out, so no Play Console or App Store
Connect answer changes.

The pictures and audio FIA's study guides name
(docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md)
come from LangQuest's own copy in our storage, through our Worker, as a
team's own guide files do; FIA's server is asked only when that copy cannot
come. That is content coming in, from our own server instead of FIA's, not
data going out, so no Play Console or App Store Connect answer changes.

Feedback from help mode (decisions.md 145): while help is on, Send feedback
opens a sheet where someone types or says (a voice note) what is wrong or what
would help. It goes to
the LangQuest team only (`diag.feedback`, read by support), never to the
organization, and carries the random install ID diagnostics use. Two switches,
both off until the person turns them on, add a screenshot of the app's own
screen and their name and email (or sign-in name), which the server reads from
the account itself. On Android and the web, "Add a picture" sends one
picture they choose (a photo, or a screenshot of something else) through the
phone's own file picker, as a JPEG of at most 1 MB (iPhones do not offer it:
Apple's App Privacy answers would need Photos or Videos, decisions.md 145); the app sees only that file and asks for no permission
(no `READ_MEDIA_IMAGES`). These are types already declared: the words are "Other
in-app messages", the voice note "Voice or sound recordings", the screenshot
and the chosen picture "Photos", the name, email and install ID
their own rows, all optional and for app functionality; nothing is shared. If
the team ever emails someone back about their feedback, "Developer
communications" must be added to Email address's purposes first.
`react-native-view-shot` takes the screenshot on a phone: it draws the app's
own window, needs no permission, reads no other app or file and sends nothing
itself. On the web `html-to-image` draws the page instead, loaded only when
feedback is sent. No Play Console answer changes.

From 2026-12-31 Claude gets less of what people send: no name, email address,
phone number, screenshot, picture or voice note, and in their words each word
we do not know is hidden first
(docs/decisions/2026-12-31-claude-gets-no-personal-data.md). The app collects
and sends what it did, for the same purposes, and Anthropic stays a service
provider, so no Play Console or App Store Connect answer changes. The privacy
policy says it under What Claude gets.

The number on the app icon
(docs/decisions/2026-12-16-the-app-icon-shows-the-bells-number.md): an
iPhone keeps the bell's number (how many Inbox items are new) beside its push
token on our server, so the next alert can show it. It is a count from the
Inbox the server already holds for the account, kept with the push token that
the Device or other IDs answer already covers, and used only to show that
number. No new data type, purpose or permission: iOS asks for the icon's
number with the alerts. No Play Console or App Store Connect answer changes.

Telling people to update (decisions.md 154): `expo-application` reads the
app's own version on the phone, so the app can compare it with the newest
version in the store and the lowest version that may still sync, which it
reads from our server (`app_versions()`). The version is compared on the
phone and is not sent anywhere. `expo-application` was already in every
build (`expo-notifications` depends on it), so no native code changes. The
Update button opens the App Store or Google Play page as a link. The server
learns which version is live, and the oldest iOS or Android it runs on, from
Apple's public lookup and Google Play's public app page, which send no user
data. The lowest version that may still sync rises by itself 21 days after a
version goes live, and the app says the day to update by from the same
answer (docs/decisions/2026-12-10-the-minimum-version-rises-by-itself.md);
the Worker's `/api/version-floor` gives the same store versions to anyone.
Nothing is collected or sent, and no Play Console answer changes.

A phone's disguise (decisions.md 171): under Me → App icon,
someone may give the app one of ten icons, five calculators and five
notepads, and a code of 4 to 12 digits. From then on the app opens on a
working calculator or notepad, and the code typed there opens LangQuest.
`expo-alternate-app-icons` changes the icon: on Android it turns one of ten
`<activity-alias>` launcher entries on and LangQuest's own entry off (made by
`./plugins/withAndroidAppIcons`, which runs only the package's Android steps,
labels each "Calculator" or "Notes" in the phone's language and leaves
every link with the app's own activity, which stays on; since 2026-11-05 it
holds the icon list itself, so the iPhone build's embedded settings carry
none). Since 2026-12-09 a small Android module (`modules/disguise-launcher`)
puts right, as an update lands, the entries an older build left on a
disguised phone, so LangQuest's icon does not show beside the disguise's
(on an app that was force-stopped, until it is next opened; decisions.md
171, amended 2026-12-09); it listens only for the system's
own "this app was updated" broadcast. It needs no permission,
and only the person changes it, from inside the app, and can change it back
there (Deceptive Behavior: changes to the home screen with the user's
knowledge and consent, easily reversed). The code is kept on the phone as a
salted hash in the Keystore (`expo-secure-store`, `expo-crypto`), the
notepad's text in app storage; neither is sent. Turning it on disconnects
the phone's notifications through the existing call, since each would say
LangQuest. Nothing new is collected or sent, so no Play Console answer
changes. On Android a disguised phone can also share nearby after a press
(decisions.md 171, amended 2026-11-07), so Android's permission prompts
would name the app in front of whoever is there; the app warns first, and
never joins a hotspot there, whose dialog names it too. iPhone builds have
none of it (decisions.md 171, amended
2026-11-03): Apple refused iPhone build 48 twice under App Review Guideline
2.5.19 for the icons, so the iPhone app has no App icon row, no other icons
and not the package's native module, and the App Review notes in App Store
Connect leave it out. The Android build is the same as before
(`expo prebuild` writes the same Android project), so no Play Console answer
changes.

Nearby sync, phase 2 (`docs/nearby-sync-plan.md` sections 5.5, 5.10 and 9;
decisions.md 217 to 223): on Android, the first time someone on a phone
belongs to an organization that LangQuest staff turned nearby sync on for,
the app makes one Ed25519 key for that install (`@noble/curves`, code inside
the app with no network, its randomness from `expo-crypto`) and keeps it in
the Keystore. Its public half goes to our Worker with the person's sign-in,
once a day or when their membership changes, and the server keeps it in
`install_keys` beside the account and the install ID diagnostics already
use; the Worker signs a certificate binding that key to the person and the
organization, and hands back each opened language's discovery key and the
organization's revocation list. That is a new identifier kept on the server,
so it sits under "Device or other IDs", which was already declared
collected, not shared, required and for app functionality. Required stays
true: everyone in an organization that has it on gets a key, so the answer
cannot say each user chooses. Someone in an organization that is off makes
no new call and gets no key. Deleting the account deletes the keys
(`install_keys` and `install_key_revocations` cascade from `auth.users`,
decisions.md 46). A certificate and a revocation list name install keys and
profile ids of the same organization's members, and from phase 3 they pass
between those members' phones, as the team's work does; nothing goes to
anyone else. Discovery-key generations are about a language, not a person,
and the counters on `install_keys` are about a key, so neither changes an
answer. No screen shows any of this until phase 3, and no permission or SDK
that collects data is added, so the other answers are unchanged.

Nearby sync, phase 3: the link and the screen (`docs/nearby-sync-plan.md` sections 4, 5.6,
5.8, 5.9 and 9; decisions.md 224 to 235). On Android, an organization that LangQuest staff
turned nearby on for sees Share nearby under Sync, labelled experimental. While someone has it
open, the phone finds teammates who also have it open on the same language and passes the
team's unsent work between the two phones, with no internet.

- **The link.** `apps/mobile/modules/nearby-link`, a local Expo module on Android's own
  Bluetooth LE, Wi-Fi Direct and local-only hotspot APIs, with no Google Play services and no
  new SDK (no new entry in `mobileDependencies`). It logs nothing and sends nothing to us or
  anyone else; it reads no location.
- **Permissions and features** (the facts block's `modulePermissions` and `moduleFeatures`,
  from the module's own `AndroidManifest.xml`, merged into every build whoever has the
  feature, decision 157):

  | Permission | Limit | Android | Asked at run time |
  | --- | --- | --- | --- |
  | `BLUETOOTH`, `BLUETOOTH_ADMIN` | `maxSdkVersion` 30 | 10 and 11 | No (normal) |
  | `BLUETOOTH_SCAN` | `neverForLocation` | 12 and later | Yes, "Nearby devices" |
  | `BLUETOOTH_ADVERTISE`, `BLUETOOTH_CONNECT` | | 12 and later | Yes, "Nearby devices" |
  | `ACCESS_FINE_LOCATION`, `ACCESS_COARSE_LOCATION` | `maxSdkVersion` 32 | 10 to 12L, where Bluetooth scans and Wi-Fi Direct require them | Yes, "Location" |
  | `ACCESS_WIFI_STATE`, `CHANGE_WIFI_STATE`, `CHANGE_NETWORK_STATE`, `ACCESS_NETWORK_STATE` | | all | No (normal) |
  | `NEARBY_WIFI_DEVICES` | `neverForLocation` | 13 and later | Yes, "Nearby devices" |

  `android.hardware.bluetooth`, `bluetooth_le` and `wifi.direct` are features with
  `required="false"`, so no phone is hidden from the listing. No background location,
  `FOREGROUND_SERVICE`, `ACCESS_LOCAL_NETWORK` or `REQUEST_INSTALL_PACKAGES`. Nothing is
  asked until someone opens Share nearby, and the screen says why before Android's prompt,
  because on Android 10 to 12L the prompt names location although none is read or kept.
  From phase 10 the radios may also run while LangQuest is open and in front, offline; since
  2026-11-29 that is what the Share nearby switch turns on (off until the person turns it on),
  and the switch says why before Android's prompt: on Work and Sync until 2026-11-30, then in
  the sheet the header's Share nearby button opens, where the switch's card says it is used only
  while LangQuest is open, above Give permission, which brings the prompt. Since 2026-12-04 the
  button opens Share nearby itself, which asks only once Automatically or Meeting is on, with the
  switch's words, before Android's prompt (15.23); since 2026-12-08 once its one switch is on
  (15.24). The
  quiet room itself asks for nothing, runs only once these were granted, and stops when the
  screen goes off, so it needs no `FOREGROUND_SERVICE` either.
  None of these needs a Play Console declaration form (only background location does), but
  they show in the release's permission list.
- **What stays on the phone.** Teammates' events and recordings, until the server confirms
  them (a backup goes as soon as it does, on every phone), with whether it wears a cover
  deciding how many of the recordings a phone keeps (a row until 2026-11-30); holdings, the batch vector, the names in
  certificates it checked, and the partners it last finished with, with no time, place or
  meeting record; from 2026-11-24, on a phone that may share while LangQuest is open, the day
  it last met each teammate on Share nearby, never older than two weeks, gone at sign-out and
  under a disguise (decision 230 as amended); from 2026-11-30, when it last finished a session
  with each teammate and a later try that did not, never older than two weeks, gone at sign-out
  and under a disguise, which Share nearby shows on each teammate's row and which never leaves
  the phone, so no Data safety answer changes
  (docs/decisions/2026-11-30-a-phone-keeps-its-last-session-with-each-teammate.md); from 2026-11-24 also, on a phone that let people
  in, the ids of those it let in under each of its last few passes, so it stops at a pass's
  count, gone at sign-out, and the hashes of library documents this build cannot read, until the app updates.
  From 2026-11-24 also (review items 13, 17 and 18): the confirmed work of its language that its
  own checkpoints dropped, at most 10,000 rows and 16 MB a language, which it already held and
  keeps, only while it holds a certificate, so a teammate a little behind can be given it; the hashes of the library documents
  its language's earlier lists named, at most 2,000; and a mark that some of the names library
  items go by in the app's language came from a teammate.
  None of it reaches our server or any third party: phones exchange the rest only with each
  other, the hashes of documents earlier lists named among it, and the days, the ids let in and
  the hashes of documents this build cannot read not at all.
- **What goes to teammates.** The language's unsent events and recordings with their
  authors' names, signed batches, holdings, the revocation list, a newer discovery key, and
  each phone's certificate (install key, profile id, device id, organization and role
  privileges), only to members of the same organization whose certificate checks and who may
  read that language. From 2026-11-24 also the library documents that language uses which the
  other phone lacks (templates, flows, key-word lists, study guides, sources), and which of
  them this phone holds, and over Wi-Fi the files a team's guides and key-word lists and FIA's
  guides name (pictures, maps and audio; from 2026-12-11 also a film's small copy and still picture, a picture on verses, and the recordings of the organization's shared key words) and a library source's chapter audio for
  passages the phone keeps (never Bible Brain's), with which of them this phone holds, FIA's by
  a hash of their web address: reference material the organization chose, which every member already reads in the app and which the
  app already declares (guide media). Never a recording as such a file. From 2026-11-24 also
  (review items 12, 13, 16 and 17): the reviews listeners and review links gave, releases and work
  imported from LangQuest v2, which the server wrote and every member reads from it, with the
  server's signed word for each; the names checked certificates give people a member let in
  offline, passed on as the certificates already were; the names other organizations give the
  library items the language uses, in the app's language; older versions of those
  documents; and (review item 9) the list of Bibles other organizations share that the team
  reads, with those Bibles, which every member already sees from our server. Data safety,
  above: not sharing, no new type.
- **Data safety, Location** stays "not collected": the location permissions exist only because
  Android 10 to 12L require them to scan and use Wi-Fi Direct, and the scan is marked
  `neverForLocation` from Android 12.
- **Device or other IDs** is unchanged from phase 2: certificates and install keys now also
  pass between members' phones, which is neither collection by us nor sharing.
- **Diagnostics**: below.
- **A disguised phone** (decision 171) is offered Share nearby too, with limits: opening the
  screen does nothing until a press, it stops after ten minutes or at "Up to date", leaving
  the app stops it, it never joins a hotspot, and one warning comes first that Android's
  prompts will show the app's real name. No permission is added for it and no answer changes.
- **Content and audience** are unchanged: the same organization's work between the same
  members.

Nearby sync, phase 6: joining offline (`docs/nearby-sync-plan.md` sections 9, 14;
decisions.md 240 to 246). On Android, in an organization that LangQuest staff turned both
`nearby` and `nearby_join` on for, a member who may invite can let a new person in with no
internet, from Let someone in; the new phone scans a code, the person types their name, and the
member taps once after both compare two pictures.

- **What goes phone to phone before our server has approved the person.** From the new phone to
  the member's: the name typed, a new install key and proof of it. From the member's phone, or a
  teammate's, to the new phone: a signed invitation (the member's certificate and a link naming
  the new person, their key, role and organization), a discovery key, and a starting copy of the
  language: its work, this organization's member names, and the library documents the language
  uses, every kind since 2026-11-24 (a publisher's study guides and key words, sources), with no
  source audio or guide media and nothing of other languages (guide media come later over Wi-Fi
  from any teammate, as above), plus whether the organization
  shares while LangQuest is open. The documents are reference material the organization chose,
  which every member already reads in the app. Only a member who
  holds Invite can start it, after the one tap, for a role with no manage privilege, so the new
  person is someone that member chose to bring into the organization, which already sees this
  work. It is the same data reaching the person a member invited, a transfer the users start and
  expect, and every type is already declared collected: **Data shared stays No.** The developer
  should confirm that reading in Play Console, since the new person has no account yet.
- **What the new phone sends us at first contact** (`POST /api/nearby/join`): the signed
  invitation, proof of the key, the id it derived from that key, the name, the install id and a
  request id. That makes an account (Account creation, above): Name, User IDs, and Device or other
  IDs (the install key), all already declared collected, required where they were, for app
  functionality and account management. Until then nothing about the new person is on our
  server, and their work reaches it only as theirs.
- **Account deletion.** Deleting an account now also keeps its bare random id
  (`deleted_profile_ids`), so no copy of a newcomer's invitation can bring the account back; the
  id names nobody once the account is gone, and nothing else is kept. Someone with no account yet
  has nothing on our server to delete: their data is only on phones. "Remove me from this
  phone", on Me in place of Sign out and Delete account, erases them from it: the
  person, the install key, the chains and passes it signed, their discovery keys and who was
  nearby. Work they made stays in the phone's copy of the team's work, as anyone's does, and is
  never sent from it as them. Uninstalling the app or clearing its storage erases everything.
- **Distribution.** The app is also offered as an APK file at
  `https://next.langquest.org/apk/<name>`, the Play-signed universal APK of a carried build,
  which Play Console offers for each build and Google says may be distributed elsewhere, under a
  name that holds only version numbers. A carrier downloads it with a browser while online and
  passes it on by Quick Share, SD card, USB or Give the app (below); the app never downloads or
  installs an APK, and `REQUEST_INSTALL_PACKAGES` stays out of it. Carried builds use the alpha
  track, as drafts.
- **Finding and checking the file** (decision 246, amended 2026-11-09 and 2026-11-19). Download
  the install file (Get the install file until 2026-11-19), a screen opened from Share nearby,
  Let someone in and Sync, opens that address in the phone's own browser. Since 2026-11-25 a
  phone keeping a copy also asks that address, by a HEAD request while online, when the file
  there was built, and compares it on the phone with its copy's, to say a newer one is ready:
  the request names only the versions this phone runs, nothing is downloaded, and the Worker
  keeps nothing of it but its route's count. It remembers two names, each in one row on the phone holding only that name
  (no person, organization or time): the file last opened, to say when it is for an older
  version, and since 2026-11-19 the file last found right, to say when one is in hand. Neither
  leaves the phone. Choosing a file opens Android's system file picker through
  `expo-document-picker`, Expo's module for it, and checks the chosen file's name. Since 2026-11-18 (docs/nearby-sync-plan.md 14.5), a
  right one is also copied into the app's own storage and read on the phone, to keep it only if
  it is this app's own: its package name and signing certificates are compared with the running
  app's (`PackageManager.getPackageArchiveInfo`). Since 2026-11-19 the phone also reads, from that
  copy, when its JavaScript was built, to say when a newer file is ready
  (docs/decisions/2026-11-19-carried-build-refreshed-daily.md). Nothing about the file is sent to our server or
  anyone else. The picker needs no permission (the module adds only a `<queries>` entry for the
  `OPEN_DOCUMENT` intent, which is not a permission) and has no config plugin; it is linked on
  Android only (`expo.autolinking.ios.exclude`). It collects nothing: Data safety "Files and docs"
  stays not collected, since the file is the app's own installer, not the person's data, and
  nothing is sent to us.
- **Give the app** (docs/nearby-sync-plan.md 14.5,
  docs/decisions/2026-11-18-give-the-app-over-wifi.md), a screen from Share nearby and Let someone
  in: the member's phone forms a Wi-Fi Direct group (the permissions Share nearby already declares)
  and serves the kept copy of the app's own install file, with a small page, to the phone that
  joins it from a QR code, while the screen is open. The new phone installs it through its own
  system dialog after its person taps the file; the app installs nothing. It carries the app's
  public install file, no personal data, and is a transfer the person starts and sees, so no
  Data safety answer changes, and no permission is added.
- **Permissions, content and audience** are unchanged: no permission or diagnostic is added,
  only that SDK, which sends nothing, and the new person joins the same organization's work by
  invitation, as before.

Nearby sync, phase 10: sharing while LangQuest is open (`docs/nearby-sync-plan.md` 15.6 to
15.13). Where staff turned `nearby_open` on for an organization (`npm run org-feature`), a
phone with no internet shares with teammates nearby while LangQuest is open and in front,
unless the person turned "Share while LangQuest is open" off on Share nearby. Since 2026-11-29
(docs/nearby-sync-plan.md 15.15) the one feature `nearby` covers it, and it runs where the person
turned the Share nearby switch on (off until then, except on a phone let in offline). It uses only the
permissions Share nearby was already granted and never asks, keeps the screen awake only while
it shares with a teammate, ten minutes at most (since 2026-12-04, 15.22), runs no
service and shows no notification, stops when the screen goes off, never hosts or joins a
hotspot, and never runs on a phone that wears a disguise or behind the app lock; it shares only
with teammates whose certificate was renewed within the last two weeks, or whom this phone met
on Share nearby, or let in or was let in by on Let someone in (2026-11-24), within that time, for
which the phone keeps the day of each such meeting on the phone alone. It sends the same data to the same members as Share nearby, and the days never leave
the phone, so no Data safety, permission, content or audience answer changes. From 2026-11-24 it
also gives a starting copy on Android to a teammate let in offline whose copy is short or lost,
and such a person takes one, as on Share nearby: the same data between the same members, so
again no answer changes. Since 2026-12-04 (15.23) the switch is named Automatically, and a
second switch on Share nearby, Meeting, runs what Share nearby's page ran while open (the
screen kept on, Connect, the hotspot, no limit on files) until ten minutes after the last
transfer, in front and offline only; the page runs nothing by being opened. The same data
between the same members, and a meeting is kept in memory alone, so no answer changes. Since
2026-12-08 (15.24, docs/decisions/2026-12-08-share-nearby-is-one-switch.md) there is one switch
again, Share nearby, and no Meeting: a card on Share nearby starts a share at full speed for a
while, which ends by itself, and under the switch an Android phone makes a local-only hotspot
for a teammate whose person tapped such a card, for 15 minutes at most, with the permissions
it already had. The same data between the same members, a tapped share is kept in memory
alone, and the privacy policy says so, so no Data safety, permission, content or audience
answer changes; the App access instructions above change.

Share nearby's diagnostics (`docs/diagnostics.md`, the `nearby` kind in the facts block):
on Android, a record when a room stops, when a session ends, when Find fails and when the
screen cannot run, with counts, durations and the nearby module's fixed codes; from phase 10
a room's record also says whether it ran on Share nearby or while LangQuest was open, and
then the minutes it ran and scanned; from 2026-11-24 the minutes its radios paused and
synced, the sums of the sessions it finished while open (which no longer write a record
each), how many sessions Share nearby began only to note a teammate's day, the longest wait
from hearing a teammate to meeting them, a stop to rest, and, when the phone turned another
away, a reason from a fixed list (past the two weeks, revoked, another organization, expired,
other); and how many library documents a session took from a teammate, refused, could not get
or left for a cap, and how many library files it held, could use of the teammate's, got and
served, summed in the room's record while LangQuest was open; and, from 2026-11-24 too, a join on Let someone in records a session on both phones, whether the grant went, whether the newest work followed the copy on the same link and, when it did not, which of three fixed reasons (an older app, the phone's own language not opening, the person leaving), and any session that moved a starting copy says whether it came whole, how many passages it filled, how many of its documents were kept, not given or refused, how many parts the giver sent or refused, and a fixed word for why a teammate gave no more (from 2026-11-24 also `moved`, its checkpoint moved meanwhile), whether the link went during the documents after a whole copy, and how many documents came whole but in a format this build cannot read, which a member's documents and a quiet room's sums count too; the newcomer's record waits on the phone until it is someone's and online; and, from 2026-11-25, a record when sharing while LangQuest is open waited a minute or more with the app in front: how long, how long each of its fixed conditions held it, how many rests began for each of five fixed causes, and a fixed word when the phone's own certificate or key was missing; and how often a session while LangQuest is open stopped at its limit of file bytes; and, from 2026-11-30, a room's record says the battery's whole percent as the run started and stopped, whether the phone was on power at either, and, on battery at both, the percent it used and the seconds it ran (`expo-battery`, which reads the level and the charging state and asks no permission); and, from 2026-12-08, whether a room was the switch's or a share a person tapped for, which card began it and whether for one teammate or all, how many cards it showed of four fixed kinds and the minutes it kept the screen on for one, an iPhone's Local Network answer, and for a session about how many recordings no Wi-Fi link could carry each way, a fixed word for whose tap would bring one up, the battery tier of its file limit, and whether this phone made a hotspot for a teammate who tapped; and, from 2026-12-23, how long a session spent bringing its link up, on documents, on files and on the phone's own work, and how many kilobytes of files and of everything else came and went. They name no
teammate's phone (no tag, salt, key, install key, profile or device id), say nothing of a
disguise, carry no content, and go only to our own database with the person's other
diagnostics, under the same Send diagnostics switch on Me and 90 days. That is more of "App info and
performance → Diagnostics", already declared collected, optional, not shared, for app
functionality and analytics, so no Play Console answer changes.

Backups (`docs/backups.md`, which lists their decisions): for an
organization LangQuest staff turned backups on for, the app saves the work the
server does not have yet to a file in a folder the person picks through the
system's picker (an SD card, a USB stick), and on Android can keep a folder up
to date; it restores such a file onto the person's own phone. The picker
grants access to that one folder, so there is no new permission, and the file
stays on storage the person chose: saving and restoring send nothing. Someone may send a
backup the phone cannot open, a teammate's or one whose password is forgotten, from Restore from a
backup in the app (2026-12-21), or upload one, a file or a kept folder, through the web app. That
sends the same events and recordings a sync sends, already declared, only when the person taps
Send, to our own Worker and storage over HTTPS, deleted within 7 days; the record of the upload
(who uploaded it and counts of whose work it delivered) goes after the same 7
days, and within minutes of its uploader deleting their account (from
2026-12-21, LAN-563; the privacy policy says so). That keeps "Data is
deleted" and the account deletion answers true, so no Play Console answer
changes. The screen stays on while a backup is written, restored
or sent (`expo-keep-awake`). A backup is sealed with
AES-256-GCM under a random key, wrapped for our server with X25519MLKEM768 and
for the person's password with scrypt (see "Encryption"). A person with no
password sets one for it, which becomes their account password when next
online, as Account creation already says a password may be. Diagnostics gain a
`backup` kind: how long a save, folder update or restore took, its sizes and
counts, and how it ended, and from 2026-12-22 how many changes it could not
sign and why, with no name, password, key or content, under the
same Send diagnostics switch. That is more of "App info and performance →
Diagnostics", and no new data type, so no Play Console answer changes.

Not used, on purpose: Google Play's In-App Updates library (Play Core). It
would tell an Android phone itself when a newer version is live, but Google's own
data safety section for it (developer.android.com/guide/playcore/in-app-updates,
"Data safety") says that it sends Google the device's metadata, the app's
version and its installed modules, whether diagnostics is on or off, and
leaves the Data safety answers to the developer. That may change the "App
info and performance" and "Device or other IDs" answers, so it waits for the
developer's decision.

Not collected: location, financial info, health, files, calendar, contacts,
web browsing, app interactions beyond diagnostics, other personal info.

## Encryption

Play Console's "US export laws" is a declaration that the app complies, not a
questionnaire, so its wording does not change; what it covers does. From
phase 3 the Android app has its own encrypted protocol between phones,
besides HTTPS: X25519MLKEM768 key agreement (ML-KEM-768 and X25519 together,
on every link between phones, a QR-started join's too, from 2026-12-10;
X25519 alone before that), HKDF and HMAC with SHA-256 and Ed25519 signatures
(`@noble/curves`, `@noble/hashes` and `@noble/post-quantum`, code inside the
app), and AES-256-GCM for every frame and file (the module, on Android's own
`javax.crypto`), all published standard algorithms, used to protect the
team's own data. That is mass-market encryption of the kind the US Export Administration
Regulations treat under 5D992.c; the developer must confirm that
classification, and whether a self-classification report is due, before the
build with it goes to review. From phase 5 iPhones carry the same protocol;
Apple's side of it is in `docs/app-store-declarations.md`, "Encryption".
Backups (2026-12-18, `docs/backups.md`) add a seal for a file the person saves:
AES-256-GCM (expo-crypto, Android's own `javax.crypto` and Apple's CryptoKit),
its key wrapped with X25519MLKEM768 and with scrypt over the person's password
(`@noble/curves`, `@noble/post-quantum`, `@noble/hashes`, scrypt's mixing in the
app's own code since 2026-12-21, in JavaScript, Kotlin and Swift), the same kind of
published standard algorithms protecting the team's own data, so the
classification above covers them too.

## Store listing

- Short description: "Record, review and check oral Bible translations with
  your team, even offline."
- Full description: voice recording with voice detection; review and checks
  (community checks, back translations); passage status and per-language
  progress; offline with sync; invites by link or QR code; roles (translator,
  reviewer, coordinator).
- Icon and feature graphic: the app's own icon (white bars and check on
  black, `apps/mobile/assets/logo.svg`, decisions.md 52), on a black ground.
- Screenshots: six framed phone screens on black (record, study, chapters,
  next step, checks, reviews) from the test account, showing the app's own
  purple theme unaltered.

## Facts the check holds

The test compares this block with the code. When it fails, find the Play
Console answer the change affects (permissions → Data safety and content;
dependencies → Data safety, ads, advertising ID; diagnostics → Data safety,
"App info and performance"), update it and the tables above, then update
this block.

```json play-store-facts
{
  "package": "com.frontierrnd.langquestnext",
  "appName": "LangQuest Next",
  "androidPermissions": ["android.permission.MODIFY_AUDIO_SETTINGS", "android.permission.RECORD_AUDIO"],
  "blockedPermissions": [],
  "modulePermissions": [
    "android.permission.ACCESS_COARSE_LOCATION maxSdkVersion=32", "android.permission.ACCESS_FINE_LOCATION maxSdkVersion=32",
    "android.permission.ACCESS_NETWORK_STATE", "android.permission.ACCESS_WIFI_STATE",
    "android.permission.BLUETOOTH maxSdkVersion=30", "android.permission.BLUETOOTH_ADMIN maxSdkVersion=30",
    "android.permission.BLUETOOTH_ADVERTISE", "android.permission.BLUETOOTH_CONNECT",
    "android.permission.BLUETOOTH_SCAN usesPermissionFlags=neverForLocation", "android.permission.CHANGE_NETWORK_STATE",
    "android.permission.CHANGE_WIFI_STATE", "android.permission.NEARBY_WIFI_DEVICES usesPermissionFlags=neverForLocation"
  ],
  "moduleFeatures": ["android.hardware.bluetooth required=false", "android.hardware.bluetooth_le required=false", "android.hardware.wifi.direct required=false"],
  "plugins": [
    "./plugins/withAndroidAppIcons",
    "./plugins/withOnnxRuntimePods",
    "expo-audio {\"enableBackgroundPlayback\":false,\"microphonePermission\":\"LangQuest records your voice to translate passages.\"}",
    "expo-camera {\"cameraPermission\":\"LangQuest uses the camera to scan invite QR codes.\"}",
    "expo-localization {\"supportedLocales\":[\"en\",\"es\",\"pt-BR\",\"fr\",\"ar\",\"sw\",\"ha\",\"am\",\"hi\",\"bn\",\"ne\",\"id\",\"zh-Hans\",\"th\",\"my\",\"fil\"]}",
    "expo-notifications {\"color\":\"#6B48C8\",\"icon\":\"./assets/notification-icon.png\"}",
    "expo-secure-store {\"configureAndroidBackup\":true,\"faceIDPermission\":false}",
    "expo-sqlite"
  ],
  "mobileDependencies": [
    "@expo/metro-runtime", "@langquest-next/core", "@langquest-next/own-content", "@langquest-next/sync", "@mediabunny/aac-encoder", "@noble/ciphers", "@noble/curves", "@noble/hashes", "@noble/post-quantum",
    "@react-native-async-storage/async-storage", "@react-navigation/native",
    "@react-navigation/native-stack", "@supabase/supabase-js", "d3-geo", "expo", "expo-audio",
    "expo-alternate-app-icons", "expo-application", "expo-battery", "expo-camera", "expo-crypto", "expo-dev-client", "expo-document-picker", "expo-file-system", "expo-keep-awake", "expo-localization", "expo-network",
    "expo-notifications", "expo-screen-orientation", "expo-secure-store", "expo-sqlite", "expo-status-bar", "expo-updates", "expo-video",
    "html-to-image", "i18n-iso-countries", "i18next", "lucide-react-native", "mediabunny", "onnxruntime-web", "pdfjs-dist", "react", "react-dom", "react-i18next", "react-native", "react-native-qrcode-svg",
    "react-native-safe-area-context", "react-native-screens", "react-native-svg",
    "react-native-url-polyfill", "react-native-view-shot", "react-native-web", "topojson-client", "world-atlas"
  ],
  "diagnostics": {
    "context": ["appVersion", "channel", "embedded", "installId", "model", "os", "osVersion", "protocolVersion", "reducerVersion", "runtimeVersion", "updateId"],
    "kinds": {
      "audio": ["encodeFail", "interrupted", "maxWaitBusyMs", "maxWaitCopyMs", "maxWaitLinkMs", "maxWaitLoadMs", "maxWaitMs", "maxWaitStreamed", "micRefused", "playFail", "playNotHere", "plays", "saveFail", "startFail", "stopFail", "streamFail", "streamWaitMs", "streamWaits", "takeMs", "takes", "tooShort", "waitMs", "waits", "wavKept"],
      "auth": ["accountLeft", "action", "ageH", "attempt", "code", "eventsLeft", "eventsRefused", "ms", "op", "outcome", "pending", "sinceOkMs", "status", "uploadsLeft"],
      "backup": ["already", "bytes", "changes", "damaged", "error", "event", "files", "filesAlready", "kdfMs", "kept", "ms", "outcome", "own", "parts", "people", "pieces", "recordings", "refused", "rejected", "removed", "signing", "teammates", "unsigned", "waiting", "wrote"],
      "checkpoint": ["kb", "ms", "path", "pruned", "seq"],
      "device": ["blobCacheMb", "blobsWanted", "dbMb", "diagDropped", "diagQueued", "freeDiskMb", "journalFailed", "journalPending", "localEvents", "lostFiles", "lostRecordings", "oldestUnsentMin", "streams", "totalDiskMb", "uploadsWaiting", "wantedStuckMin"],
      "error": ["code", "errorId", "fatal", "name", "where"],
      "expected": ["code", "count", "name", "where"],
      "fill": ["event", "headKb", "ms", "msToMap", "passages", "reason", "rows", "why"],
      "nearby": ["adv", "aim", "alone", "awakeWorkMin", "batteryEnd", "batterySec", "batteryStart", "batteryUsed", "busy", "bye", "card", "cardsConnect", "cardsKeep", "cardsRecordings", "cardsSettings", "clockOff", "code", "copyDocsCut", "copyDocsKept", "copyDocsMissing", "copyDocsRefused", "copyDocsUnreadable", "copyFilled", "copyNo", "copyNos", "copyParts", "copyWhole", "cutBackups", "direct", "docsCapped", "docsKept", "docsMissing", "docsMs", "docsRefused", "docsUnreadable", "done", "echoed", "end", "error", "event", "events", "exchangeLeft", "exchangeNoPieces", "exchangeOlder", "exchanged", "fallbacks", "farAhead", "fileFails", "files", "filesCapped", "filesInKb", "filesMs", "filesOutKb", "granted", "greets", "heard", "heldAllowMs", "heldAudioMs", "heldFeatureMs", "heldOfferedMs", "heldRadiosMs", "heldReadyMs", "heldRestMs", "heldSwitchMs", "hostedForRun", "hotspot", "keyRefused", "levelMs", "libGot", "libHeld", "libServed", "libTheirs", "limit", "link", "linkUpMs", "localNet", "maxMeetMs", "maxUnmatched", "maybe", "mode", "ms", "newerApp", "noAnswer", "noRoom", "older", "openMin", "overBudget", "ownMs", "pauseMin", "pipeFails", "plugged", "refusal", "refused", "restPieces", "restRadio", "restStart", "restStopped", "restUnwelcome", "role", "scanMin", "sent", "served", "sessions", "startingMs", "stop", "strangers", "syncMin", "tap", "taps", "textInKb", "textOutKb", "upCode", "viaDirect", "waitMs", "waitingMine", "waitingTheirs", "why"],
      "load": ["checkpoint", "events", "foldMs", "fromSnapshot", "ms", "readMs", "reason", "staleCheckpointSeq"],
      "open": ["cold", "loadMs", "ms", "pulled", "sessions", "snapshotMs", "syncs"],
      "snapshot": ["bytes", "chunks", "ms", "outcome", "repeats", "resumedChunks", "savedChunks", "seq", "why", "writeMs"],
      "sync": ["applyMs", "awayMs", "code", "error", "more", "ms", "offlineMs", "outcome", "pages", "pending", "phase", "pullNetMs", "pulled", "pushNetMs", "pushed", "rejClockAhead", "rejInvalid", "rejNotAllowed", "rejNotListed", "rejNotMember", "rejOther", "rejected", "repeats", "requeued"],
      "transfer": ["bytes", "count", "dir", "failAuth", "failBadDigest", "failDisk", "failGone", "failHash", "failHttp4xx", "failHttp5xx", "failNotFound", "failOffline", "failOther", "failTooLarge", "failUnrenewed", "fetchMs", "maxMs", "ms", "signMs", "src", "verifyMs"]
    }
  }
}
```

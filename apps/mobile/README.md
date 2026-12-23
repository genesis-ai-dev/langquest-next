# apps/mobile

Expo 58 app, run as a development build (the native recorder module does not load in Expo Go). Its main parts, beside
`src/server/`, which holds every call to Supabase and the Worker
(its README, decisions.md 105):

1. `src/storage/store.ts`: the expo-sqlite driver behind `SqliteStore` from
   `@langquest-next/sync` (a phone's in `phoneDriver.ts`). The store logic itself lives in the sync
   package and is contract-tested there against node:sqlite.
2. `src/sync/useLanguage.ts`: opens the open language's stream, a
   `LanguageSession` from `@langquest-next/sync` (its `SyncClient`,
   transfers and scheduler, decisions.md 104), with the phone's store, files
   and transport, and follows it into React state.
   `src/sync/useOrg.ts`: the same for the organization stream (`_org`), an
   `OrgSession`. An organization holds its languages directly and is
   what you switch between; each language is its own stream, listed in
   `_org`, and a phone pulls the ones it opens (decisions.md 63 and 37,
   `src/shell/languages.ts`; `src/org/newLanguage.ts` starts a new one).
   `src/org/createOrg.ts` starts an organization; `src/shell/session.ts` derives privileges from both folds
   (`can(privilege)`, `adminScope`), and Home follows the admin scope.
3. Screens, one file per UX demo domain under `src/screens/`, every demo
   screen id present (`src/shell/flow.ts` is the registry, generated from the
   demo's flow; `test/flow.test.ts` proves every screen exists and is
   reachable from `sign_in`):
   - `entry.tsx`: sign in, create account, terms, vision, intent chooser,
     create org, explore, request access, scan QR. `onboarding.tsx`: welcome.
   - `work.tsx`: My Work. `map.tsx`: all languages, passage map, book chapters.
   - `passage.tsx`: passage record, version, review, ask someone (the record's
     other pages, sheets and grid, what a finished recording does there, and one
     review's page, in `src/passage/`).
   - `translate.tsx`: the recording workspace and back translation
     (`src/recording/`: `useWorkspace.ts` and `useBackTranslation.ts` hold what each
     does, one hook for each job beside them). `review.tsx`: review it (its state,
     steps and footer in `src/reviewing/`), already happened, review by link.
   - `study.tsx`: study guide and step (`src/study/`, `src/passage/scripture.ts`).
   - `org.tsx`: org and language homes; members; invites; teams (parts in
     `src/org/`, a cluster's page in `src/clusters/`, the invite form, Invite by
     QR and sign-in help in `src/invites/`).
   - `config.tsx`: roles, reference, key terms, review flows (each screen's
     body in its feature folder: `src/flows/`, `src/library/`, `src/reference/`,
     `src/keyTerms/`).
     `content.tsx`: content templates and dividing a book.
   - `account.tsx`: inbox, Me and settings, org switcher, sign out.
     `profileEdit.tsx`: Edit Account (name, email and password, and Delete account).
   - `getReady.tsx`: Get ‹language› ready. `checks.tsx`: a language's checks.
   - App-only, not in the demo: `sync.tsx` (Sync and offline),
     `reference.tsx` (reference material by level), `sources.tsx` (More
     Bibles), `guideEditor.tsx` (write a guide), `reports.tsx` (Reports),
     `globalViewer.tsx` (Global Viewers) and `nearby.tsx` (Share nearby, on
     Android phones and iPhones, never the web).
   Shared: `src/ui/kit.tsx` (the demo's UI primitives, each part in a `src/ui/kit*.tsx` file it re-exports), `src/ui/theme.ts`,
   `src/passage/passageView.ts`, `src/recording/voiceNote.tsx`; `docs/ux/demo-parity.md`.
   Navigation is `src/shell/nav.ts` (stack) driven by `ctx.go`, which only follows
   edges declared in `src/shell/flow.ts`; undeclared transitions log `[flow] BLOCKED`,
   and so do gated edges the session's role cannot take (`edgeAllowed`).
   `test/specParity.test.ts` holds `src/shell/flow.ts` to the UX spec's machine
   (`test/spec-flow.json`, regenerated with
   `npx tsx scripts/extractSpecFlow.ts <path to ng-langquest-ux>`).
   Session facets and the home screen per role come from `src/shell/session.ts`.
   `src/shell/DevMenu.tsx` (from Settings or the sign-in screen) switches persona by
   really signing in as a seeded account, seeds the demo team as owner, and in
   a dev build can jump to any screen. Personas work only against a local
   Supabase and only when `EXPO_PUBLIC_DEV_PASSWORD` is set (there is no
   built-in password: `EXPO_PUBLIC_*` values are public); seeding also needs a
   dev build. The testers named in `src/session/dev.ts` (`EXPO_PUBLIC_PERSONA_EMAILS`)
   may use it in a release build pointed at a local server.
   `src/invites/invites.ts` holds the invite writes, including those a
   non-member may make, through `src/server/invites.ts`: `issue_invite_v3`
   (or `_v4` with checks), `redeem_invite_v2` and the `join_requests` table.
   They end in the ordinary `v1.MemberAdded`, recorded
   alongside `v1.InviteIssued`, `v1.InviteRedeemed` and `v1.JoinDecided`.

No sync logic lives here. Screens read `state` through core derivations
(`derivePassage`, `highlightsFor`, `languageProgress` and the rest in
`packages/core/src/passage.ts`) and write through core `commands()`, and
the organization's stream through core's `orgCommands.ts`, which the admin
API and the library seed use too. The few organization events the app still
builds itself (founding an organization, roles, membership with its Undo,
shared words' recordings and rows) are listed in `docs/ux/demo-parity.md`.

Run: the app's env files are committed and plain (they hold only public
`EXPO_PUBLIC_*` settings, `docs/environments.md`), so there is nothing to copy
and no key to get. Build the dev client once with
`LANG=en_US.UTF-8 npm run ios` (the native `modules/microphone-energy` module
cannot run in Expo Go) and afterwards `npm start -- --dev-client`. Use the npm
scripts, not `npx expo` directly: they load `.env.development` and turn off
Expo's own `.env` loading. Your
own dev login goes in `.env.development.local` (git ignores it).
Recording lives in `src/recording/useRecorder.ts` (native VAD plus expo-audio; the
held take, a session's parts, the microphone's upkeep and what saves a finished
part are hooks beside it, such as `useTakeDelivery.ts`),
`src/sync/blobs.ts` (content-addressed store), `src/server/blobTransport.ts` (through
the app's Worker into Cloudflare R2, decisions.md 69), and `src/screens/translate.tsx` with `src/recording/`. `EXPO_PUBLIC_DEV_EMAIL`
and `EXPO_PUBLIC_DEV_PASSWORD` prefill the auth screen in dev builds only.
Event ids come from expo-crypto because Hermes has no `crypto.randomUUID`.

## A full build on an Android phone

A release build with the JavaScript bundled in, pointed at the preview
database (the `preview` env, `docs/environments.md`), so it runs without
Metro or a local Supabase.
Two ways, both from `apps/mobile`:

- **On EAS** (a shareable APK): `npm run android:build`. The `preview`
  profile builds an APK rather than a Play Store bundle. The first run asks
  EAS to generate the Android keystore; say yes, EAS keeps it. When it
  finishes, open the link or scan the QR code on the phone and allow installs
  from the browser. With the phone plugged in over USB (USB debugging on),
  `npm run android:install` installs the latest one instead. The build is on
  the `preview` channel, so `npm run ship` updates it over the air until the
  native fingerprint changes.
- **On this machine** (no EAS build, needs Android Studio's SDK and JDK 17):
  plug the phone in with USB debugging on, then `npm run android:release`.
  It prebuilds `android/` (git ignores it), signs with the debug keystore and
  installs. It has no update channel, so it runs only the bundle it was built
  with; rebuild to pick up changes.

## Shipping a change

**Merging to `main` ships to people** on both platforms, through the EAS
workflow in `.eas/workflows/deploy-to-testers.yml`, on Expo's servers: it
checks that GitHub's merge queue passed the commit's typecheck and unit
tests, or runs them itself when GitHub cannot say
(`scripts/deploy-tested.mjs`), then, per platform, a change whose native
fingerprint matches an existing production build goes out as an
over-the-air update on the `production` channel (installed builds take it on
next launch), and any other change builds a new binary and sends it to
production review (decisions.md 157). A new build waits while an older
one is in review, on both stores. On Android the build goes to internal
testing, and then to the production track with a full rollout when nothing
is in review on Google Play (`scripts/play-review.mjs`). On iOS the build
goes to TestFlight, and then to App Review when no review is open
(`scripts/app-store-review.mjs`). `.eas/workflows/app-store-review.yml`
runs both every hour and sends the newest waiting build once a review
ends; after Apple rejects a version, a newer build takes its place. A pull
request labelled `store: replace review` skips the wait: its builds
replace the ones in review on both stores (`docs/environments.md`,
Replacing a build in review). The steps need the App Store key and the
Play key in EAS, once (`docs/environments.md`, The App Store key and The
Play key). Apple and Google release a
build as soon as they approve it. Each store build's version
number is the time of its merge (`app.config.js`). It needs the GitHub repository connected to the EAS project
once, with its base directory set to `apps/mobile` (expo.dev, project
settings, GitHub). The manual commands below remain for other channels and
for shipping by hand.

### Google Play, once

The app is published from the organization's Play developer account (the
one LangQuest v2 uses), so Play's 12-testers-for-14-days rule for new
personal accounts does not apply. Internal testing takes up to 100 testers
by email, has no review, and is invisible to everyone else; the listing
stays unpublished until someone promotes a release to production in Play
Console.

1. The privacy policy and the account deletion page are static pages served
   with the web app (`public/privacy.html`, `public/delete-account.html`):
   `https://next.langquest.org/privacy` and
   `https://next.langquest.org/delete-account` (`src/auth/legal.ts`; decisions.md
   46, amended). They must be live before Play review.
2. In Play Console, create the app with package
   `com.frontierrnd.langquestnext` and fill in the App content
   declarations: the privacy policy URL above, app access with a reviewer
   sign-in, ads (none), content rating, target audience, and data safety.
   Play asks for them before it takes a release on any track. For data
   safety, from the privacy policy: collected are email, name, voice
   recordings, other user content (reviews, notes, typed contacts of guest
   reviewers), app interactions and diagnostics (crash logs, performance),
   and device or other IDs (a random install id, the push token); none is
   shared with third parties as Play defines it (service providers are not
   sharing), none is for ads or tracking, all is encrypted in transit, and
   people can delete their account in the app, or request it at the
   delete-account address above. Staff answer an emailed request with
   `select public.delete_account_for_email('…');` in the Supabase SQL
   editor.
3. Give EAS a Google service account key with release permission on this
   app: expo.dev, project, Credentials, Android,
   `com.frontierrnd.langquestnext`, Service Credentials. The key lives in
   EAS, never in this repository. If LangQuest v2's EAS project already
   has one, that Google service account can be given access to this app
   too (Play Console, Users and permissions).
4. The next merge to `main` builds the production AAB and submits it to
   internal testing. Store builds come only from that workflow (decisions.md
   150). If Play
   refuses it because the app is still a draft, upload that one AAB by hand
   in Play Console (Testing, Internal testing, Create release) and roll it
   out; every later release goes through EAS.
5. In Internal testing, Testers: add an email list or Google Group, then
   share the opt-in link. Testers open it on the phone signed in to that
   Google account, accept, and install from Play.

The upload key is the keystore EAS keeps for this package (the one
`android:build` made); Play App Signing holds the key the store signs with.

The hosted database and Edge Functions follow the same merge: Supabase's
GitHub integration applies new migrations and deploys the functions
(decisions.md 42; settings in `server/README.md`, Deploying). `npm run
db:apply` remains for applying by hand.

`runtimeVersion` is the `fingerprint` policy and updates point at this EAS
project, so which changes need a new binary is decided for you rather than
guessed:

- **JavaScript only** (screens, hooks, `src/invites/invites.ts`, the packages):
  `npm run ship -- -m "what changed"`. Typechecks, runs the P0 web UI
  tests on the local stack (`docs/testing.md`; `SHIP_UNTESTED=1` skips
  them, loudly), then publishes to the `preview` channel; the fingerprint is unchanged, so installed builds take it
  on next launch.
- **Anything native** (a new Expo module, `app.json` plugins or permissions,
  an SDK bump, `modules/microphone-energy`): the fingerprint changes, the
  update no longer matches any installed binary, so `npm run ship -- --native`.
  Pushing an update with a changed fingerprint is not dangerous, it simply
  reaches nobody until a matching build exists.
- **Not sure which** you are looking at: `npm run ship -- --check`
  (`eas fingerprint:compare`) says whether this working tree still matches
  the last build. `npm run ship -- --status` lists the recent updates on `preview`
  with the runtime version each landed on, which is where a push that seems
  to have reached nobody shows itself.

There is no `--prod`: production builds and OTA updates come only from
merges into `main`, through `.eas/workflows/deploy-to-testers.yml`, and an EAS
build hook (`scripts/store-build-guard.mjs`) stops a production build that
the workflow did not start from `main` (decisions.md 156).
They run from `apps/mobile` (`scripts/ship.mjs`), and the repository root
forwards `npm run ship` with its arguments.

Build profiles map to channels of the same name: `development`, `preview`,
`production` (`eas.json`), and each profile and `ship` script names the EAS
environment of the same name. `EXPO_PUBLIC_*` values are inlined into the
bundle at publish time, so changing one ships as an ordinary update: set it in
the plain file with `npm run env:update -- preview KEY 'value'` from the
repository root. It commits the file and copies it to EAS, where
builds and updates read it. Change values this way, never in the EAS
dashboard; `npm run env:eas -- diff preview` shows any drift. Merging to
`develop` ships to the preview channel (`.eas/workflows/deploy-preview.yml`),
merging to `main` to testers.

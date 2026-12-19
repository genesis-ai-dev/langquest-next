# Environments

Kind: reference

Three environments, one git branch each (decisions.md 50). Public settings are
plain, in each platform's own file. Secrets are encrypted in one file per
hosted environment, and a person applies them with one command when they
change; deploys never carry them, so no build system holds a key
(decisions.md 51).

| Environment | Git branch | Supabase | Cloudflare Workers | App (EAS) |
| --- | --- | --- | --- | --- |
| development | your branch | local (`npm run db:start`) | `npm run web:dev` (the Worker, local); `npm run dev` starts both | `npm run app`, development channel |
| preview | `develop` | persistent branch `develop` of the hosted project | `langquest-next-preview`, `langquest-next-invite-email-preview` | `preview` channel and profile |
| production | `main` | the hosted project `xymxnebdwtbkfxlbylch` | `langquest-next`, `langquest-next-invite-email` | `production` channel, TestFlight and Play internal |

Pull requests target `develop`. Merging one deploys preview. A release is a
pull request from `develop` to `main`, merged with a merge commit (not
squash, so the branches stay in step), and deploys production. A hotfix
branches from `main`, merges to `main`, then `main` is merged back into
`develop`.

Each platform deploys code through its own git integration. GitHub holds no
deploy token and no key; guardrails runs on pull requests and on pushes to
both branches.

| Platform | On a push to `develop` | On a push to `main` |
| --- | --- | --- |
| Supabase (GitHub integration) | migrations and functions to the `develop` branch | the same to production (`server/README.md`) |
| Cloudflare (Workers Builds) | `npm run web:deploy:preview`, `npm run email:deploy:preview` | `npm run web:deploy`, `npm run email:deploy` (`docs/cloudflare.md`) |
| EAS workflows | `.eas/workflows/deploy-preview.yml`: update or internal build | `.eas/workflows/deploy-to-testers.yml`: update or store build |

Per-pull-request Supabase branches still open automatically for database
changes. They have their own URL and no secrets, so they test migrations,
not the app.

## Addresses

| Environment | The app | Links it makes, and machines |
| --- | --- | --- |
| production | `https://app.langquest.org`, with `https://next.langquest.org` as an alias | `https://next.langquest.org`, until the later steps in `docs/cloudflare.md` |
| preview | `https://next-preview.langquest.org` | the same |

Both production hosts are one Worker, so a browser at either has the page and
API of its own origin (decisions.md 210). A browser's storage belongs to its
origin, so work and sign-in do not carry from one to the other.

## Where settings live

| Setting | File | Reaches the platform by |
| --- | --- | --- |
| The app's public config (`EXPO_PUBLIC_*`), plain | `apps/mobile/.env.<env>` | `npm run env:eas -- push <env>` (EAS builds and updates); the web build (`npm run export:web`) reads it too |
| Worker public config, plain | `vars` in each `wrangler.jsonc` (top level is production, `env.preview` is preview) | every deploy |
| Hosted Supabase project refs, plain | `[remotes.<env>] project_id` in `supabase/config.toml` | read by scripts; the app Worker's `SUPABASE_URL` var must match (a test checks) |
| Secrets, encrypted | `.env.preview`, `.env.production` at the repository root | `npm run secrets -- <env>` |
| Hosted Auth settings (`[auth*]`, such as `[auth.mfa.totp]`; a project's site URL and redirect list in `[remotes.<env>.auth]`), plain | `supabase/config.toml` | `npx supabase config push` by hand, below; merging does not apply them |

The secrets file holds `INVITE_RELAY_SECRET` and `PUSH_DELIVERY_SECRET`,
and production also `DIAG_DATABASE_URL` (read on a laptop by
`npm run diag -- --hosted`, and by the admin page's Worker through the
Hyperdrive config `npm run secrets` makes from it). Production may
also hold the ops dashboard's `ADMIN_*` keys: one read-only token per
provider, each optional (`docs/admin.md`), `APP_STORE_REVIEW_KEY`,
the key that sends new iPhone builds to App Review (The App Store key,
below), and `PLAY_REVIEW_KEY`, the key that moves new Android builds from
internal testing to production review (The Play key, below), and
`APK_R2_ACCESS_KEY_ID` with `APK_R2_SECRET_ACCESS_KEY`, the carried builds'
bucket token (The carried build, below). It may also hold `BIBLE_BRAIN_ACCESS_KEY`, Faith Comes By
Hearing's key for the Worker's Bible routes (`docs/reference-material.md`). That one is optional: it is not
in the Worker's `secrets.required`, so a deploy never waits for it, and
until a person sets it (`npm run env:update -- <env> BIBLE_BRAIN_ACCESS_KEY`,
then `npm run secrets -- <env>`) the Bible routes answer 503.
`WEBHOOK_POKE_SECRET` is optional the same way: with it, the database pokes
the Worker within seconds of a push to an organization that has webhooks
(decisions.md 101); without it, webhooks wait for the Worker's ten-minute
cron. `scripts/webhook-poke-secret.sh` makes a random one for each
environment that has none (preview, then production; `--rotate` replaces
it), commits it through `env:update` and applies it with `npm run secrets`.
`NEARBY_SIGNING_KEY` is optional the same way: the app Worker's Ed25519 key
for nearby sync's certificates and attestations (The nearby signing key,
below); without it `/api/nearby/*` answers 503. `BACKUP_SERVER_KEYS` is
optional too: the server's backup keys (The backup key, below); without it the
job that opens an uploaded backup refuses each one, and phones whose build
carries no `EXPO_PUBLIC_BACKUP_KEYS` offer no backup.
`npm run secrets` puts each where it is used, as `scripts/secrets.mjs`
declares:

| Destination | Gets |
| --- | --- |
| app's Worker | `SUPABASE_SERVICE_ROLE_KEY`, read from Supabase each run, never stored in the repo; `BIBLE_BRAIN_ACCESS_KEY`, `WEBHOOK_POKE_SECRET`, `V2_SUPABASE_ANON_KEY` and `V2_DATABASE_URL` when the file has them, `YOUTUBE_CLIENT_ID` with `YOUTUBE_CLIENT_SECRET` when it has both, `LINEAR_API_KEY` when it has it, `NEARBY_SIGNING_KEY` and `BACKUP_SERVER_KEYS` when it has them, and, in production, `OPS_RUN_GITHUB_TOKEN` when it has it (a message to Claude from the ops dashboard starts its workflow at once, `apps/web/worker/startRun.ts`). Its job containers get them from the Worker at each start: the projection pass the database's, the v2 import v2's too, the tutorial publish job the YouTube client's, the comments job the YouTube client's and Linear's, the job that opens an uploaded backup the backup keys (`docs/server-jobs.md`) |
| invite-email Worker | `INVITE_RELAY_SECRET` |
| admin Worker (production only) | each provider token or key (`ADMIN_*`) when the file has them (`docs/admin.md`); `CLAUDE_READ_TOKEN_SHA256`, the SHA-256 of `CLAUDE_READ_TOKEN`, when the file has the token (`docs/production-reads.md`). Never the service-role key |
| Hyperdrive `langquest-next-diag` (production only) | `DIAG_DATABASE_URL`, as the config's connection; the first run makes the config and writes its id into `apps/admin/wrangler.jsonc` to commit (`docs/admin.md`) |
| Hyperdrive `langquest-next-read-claude` and `langquest-next-read-agent` (production only) | `CLAUDE_READ_DATABASE_URL` and `AGENT_READ_DATABASE_URL`, the read gate's logins, made the same way (bindings `READ_CLAUDE` and `READ_AGENT`, `docs/production-reads.md`) |
| GitHub Actions secrets of this repository (production only) | `GEMINI_API_KEY` when the file has it, for the nightly filming of the tutorial videos (`.github/workflows/tutorials.yml`, `docs/tutorial-videos.md`); `CLAUDE_CODE_OAUTH_TOKEN` when it has it, a Claude plan's sign-in for the nightly look at the videos' feedback (`.github/workflows/tutorial-review.yml`, `docs/tutorial-videos.md` "Feedback") and the watch for user issues (`.github/workflows/user-issues.yml`, `docs/diagnostics.md`). `LINEAR_API_KEY` when it has it, the app's Worker's key, for every workflow that reads or changes Linear (`linear-sync.yml`, the watch, `card-questions.yml`, `phone-tests.yml`, `tutorials.yml` and the nightly test runs that file their failures): until the file has one, the secret set there by hand stays; once it has one, applying replaces it, and the workflows act in Linear as that key's account (`docs/decisions/2026-12-02-one-linear-key-from-the-production-file.md`). Never a production key (`scripts/workflows.test.ts`); needs `gh` signed in |
| EAS's `production` environment (production only) | `APP_STORE_REVIEW_KEY`, `PLAY_REVIEW_KEY`, `APK_R2_ACCESS_KEY_ID` and `APK_R2_SECRET_ACCESS_KEY` when the file has them, as variables with secret visibility, which only EAS's jobs and builds can read: the App Review and Play review steps of the EAS workflows, and the carried build's (The App Store key, The Play key and The carried build, below). Needs `eas` signed in (`npx eas login`) |
| Edge Function secrets | `INVITE_RELAY_SECRET`, `PUSH_DELIVERY_SECRET` (once `PROJECTION_WORKER_SECRET`, which this unsets), `INVITE_RELAY_URL` (public, derived from the Worker's name) |
| Vault | `langquest_project_url`, `langquest_push_delivery_secret`; with `WEBHOOK_POKE_SECRET`, also `langquest_webhook_poke_secret` and `langquest_dashboard_url` (public, the app's Worker's route) |
| pg_cron | the push-delivery job: its migration (`20261026170400_push_delivery_when_waiting.sql`) schedules it, calling the function only when something is waiting, only where Vault already has the secrets, and leaves the projection pass to the Worker's job container, so this runs that migration again |

Worker secrets stay on the Worker across deploys, and wrangler refuses a
deploy while one in `secrets.required` is missing, so a forgotten secret
stops the deploy instead of breaking the Worker. `env:check` (run by
`npm test`) refuses a plain secret, a secret in the app's files, and a public
setting in the secrets file.

## Keys

Two private keys, `DOTENV_PRIVATE_KEY_PREVIEW` and
`DOTENV_PRIVATE_KEY_PRODUCTION`, each in its own password-manager entry and in
the `.env.keys` of whoever changes or applies that environment's secrets.
Nothing else holds a key: not GitHub, Cloudflare, Supabase or EAS. Running the
app or its Worker locally needs none. The Bible routes locally need the
Bible Brain key in your shell when `npm run web:dev` starts
(`scripts/web-dev-vars.ts` copies it into the ignored `apps/web/.dev.vars`
without printing it); without it they answer 503. `npm run db:start` and
`npm run db:reset` also schedule push delivery locally, every minute, with a
local secret of its own, and seed the library (`server/README.md`). Plain
`supabase start` or `supabase db reset` skip both. The projection pass runs
in the Worker's job container while `npm run web:dev` runs (Docker needed),
as on a hosted project (decision 148).

Workers Builds still keeps branch builds off on every Worker, so a branch
never deploys over preview or production.

## Commands

| Task | Command |
| --- | --- |
| Set one value | `npm run env:update -- <env> KEY ['value']`: `EXPO_PUBLIC_*` goes plain into the app's file and on to EAS; anything else is encrypted into `.env.<env>` (asks for the value, hidden, when it is left out). Pipe a secret in (`jq -c . key.json \| npm run --silent env:update -- production KEY`), never pass it as an argument: npm prints a script's arguments, so it would land in the terminal and any agent's log (the Play key, 2026-11-05) |
| Apply secrets | `npm run secrets -- <env>` (shows what differs, asks); `--check` only compares; `--only eas` does either for EAS's secrets alone, with no Supabase or Cloudflare sign-in |
| Push the app's file to EAS | `npm run env:eas -- push <env>` |
| Deploy a Worker by hand | `npm run web:deploy[:preview]`, `npm run email:deploy[:preview]` |
| Create the R2 buckets the Worker binds | `npm run r2:buckets -- <env>` |
| Check this machine | `npm run env:doctor` |

### Auth settings

Merging applies migrations but not `supabase/config.toml`'s Auth settings,
so a change under `[auth*]` reaches a hosted project only when someone runs
`config push` by hand (decided 2026-10-20, decisions.md 158). After such a
change is on `main`, for preview and then production:

```bash
npx supabase link --project-ref <ref from [remotes.<env>]>
npx supabase config push
```

It shows what it would change and asks. Say yes only when the diff is the
change on `main`: anything more means the hosted project was changed in its
dashboard, and the repository file is put right first (`infrastructure-as-code`).
The first push turns on authenticator codes (`[auth.mfa.totp]`), which
Global Viewers need (docs/global-viewers.md).

The first push with Supabase CLI 3 (from 2026-12-09) may also show phone
confirmations (`[auth.sms] enable_confirmations`) turning off: CLI 2 pushed
that setting the wrong way round. Sign-in by SMS is off (`[auth.sms]
enabled = false`), so that change touches nobody. CLI 3 also lets a shell
variable named for a setting (`SUPABASE_AUTH_SITE_URL` and the like) win
over `config.toml`, and pushes it: check `env | grep ^SUPABASE_` shows
nothing but `SUPABASE_ACCESS_TOKEN` before you push.

`npm run secrets` compares Supabase values by digest. Worker secrets cannot be
read back, so it only checks that they exist, and sets them again on every
apply.

It runs wrangler with the `langquest-email` auth profile
(`scripts/cloudflare-deploy.mjs`), not the one a plain `npx wrangler login`
signs in. Make it once, signed in to the account the Workers name
(`account_id` in each `wrangler.jsonc`):

```
npx wrangler auth create langquest-email
```

When wrangler cannot list a Worker's secrets or find the Hyperdrive config,
signed out or offline, the script stops before comparing and says why, with
wrangler's own words. Until 2026-11-13 it read such a failure as an empty
list, so every Worker secret and the Hyperdrive config showed as missing, and
a yes would have set them all again and made a second config. Only a Worker
that does not exist counts as having no secrets; it gets a line of its own,
since every Worker of a deployed environment exists and a missing one most
often means the wrong account.

## The nearby signing key

`NEARBY_SIGNING_KEY` is the app Worker's Ed25519 private key for nearby sync
(`apps/web/worker/nearby.ts`, `docs/nearby-sync-plan.md` 5.12): it signs each
phone's certificate, each organization's revocation list and the attestations
of pulled work. It is one compact JWK with its `kid`, a secret of its own, never
derived from the service-role key, since rotating that would strand phones
that are offline for months. Its public half is a public setting in two places
that must be equal (`scripts/nearbyCertKeys.test.ts`): `NEARBY_CERT_KEYS` in the
app Worker's `vars` (top level for production, `env.preview` for preview) and
`EXPO_PUBLIC_NEARBY_CERT_KEYS` in `apps/mobile/.env.<env>`, each a list of
`kid:base64url` so that a key can rotate. Both are empty until someone makes
the key: the Worker answers 503 and phones refuse every chain.

To make it, once per environment, before the first update or build that
carries nearby sync (production at the merge, `docs/nearby-sync-plan.md` 7):

```
scripts/nearby-signing-key.sh production
npm run secrets -- production
npm run env:eas -- push production     # if the script's own EAS push was declined
```

The script makes the pair with Node's crypto and pipes the private JWK into
`env:update`, so it is encrypted into `.env.production` and committed without
being printed or written in plain text. It appends the public `kid:key` to
`NEARBY_CERT_KEYS` in `apps/web/wrangler.jsonc` and commits that, then sets
`EXPO_PUBLIC_NEARBY_CERT_KEYS` with `env:update`, which commits the app's file
and offers to push it to EAS. Merging the commits deploys the Worker with the
list. The Worker signs only while `NEARBY_CERT_KEYS` lists its key's `kid`
with that very public key, so a key that phones would not trust is never used.

To rotate, `--rotate` makes a new key and appends its public half; the old
`kid` stays listed, so phones built before the rotation keep trusting what
the old key signed (batches are carried for months). An environment that
already has the key keeps it without `--rotate`. Locally, `npm run web:dev`
passes `NEARBY_SIGNING_KEY` and `NEARBY_CERT_KEYS` from your shell to the
Worker when they are set (`scripts/web-dev-vars.ts`), never a hosted key.

## The backup key

`BACKUP_SERVER_KEYS` is the server's backup keys (`docs/backups.md`): each is
an X25519 secret and an ML-KEM-768 seed, the hybrid nearby sessions use, so a
backup on a card kept for years stays sealed against later quantum attacks.
Phones seal each backup's data key to the public halves,
`EXPO_PUBLIC_BACKUP_KEYS` in `apps/mobile/.env.<env>`, and the job that opens
an uploaded backup (`backup_open`, `docs/server-jobs.md`) holds the private
halves, passed by the app Worker at each start and held nowhere else. Both are
lists of `kid:base64url`, so a key can rotate: a rotation appends, phones seal
to the newest, and a retired `kid` stays in both lists while backups made under
it may exist. Both are empty until someone makes the key, and until then
phones offer no backup.

To make it, once per environment, before the first update or build that
carries backups:

```
scripts/backup-key.sh production
npm run secrets -- production
npm run env:eas -- push production     # if the script's own EAS push was declined
```

The script makes the pair with Node's crypto and pipes the private halves into
`env:update`, so they are encrypted into `.env.production` and committed
without being printed or written in plain text; `--rotate` reads the old list
through a pipe (`dotenvx get`) and appends. It then sets
`EXPO_PUBLIC_BACKUP_KEYS` with `env:update`, which commits the app's file and
offers to push it to EAS. `scripts/backupKeys.test.ts` holds the script to
this. Development has no backup key, as it has no nearby key: to try backups
locally, make a pair with `node scripts/backup-keys.mjs make` (the public entry
lands in the file `BACKUP_PUBLIC_OUT` names) and set both in your shell, never
a hosted key.

## The App Store key

`APP_STORE_REVIEW_KEY` is how `scripts/app-store-review.mjs` sends each new
iPhone build to App Review (decisions.md 157): an App Store Connect API team
key with the App Manager role, the least role that can submit for review.
It is one JSON value, `{"issuerId", "keyId", "privateKey"}`, the last being
the text of the key's `.p8` file, the same shape as the ops dashboard's
`ADMIN_APP_STORE_KEY` (`docs/admin.md`). It lives encrypted in
`.env.production`, and `npm run secrets` puts it in EAS's production
environment, the only place that reads it: the hourly
`.eas/workflows/app-store-review.yml` and the `review_ios` job of
`deploy-to-testers.yml`. It never goes to GitHub, which holds no production
key (decisions.md 141, `scripts/workflows.test.ts`). Without it the step
says "no App Store Connect key yet" and succeeds, and iPhone builds wait in
TestFlight for a person to send them.

To make it, once, as an Admin or the Account Holder of the Apple developer
team that owns the app (team `GW63HDZ4G9`, app `6812492008`):

1. App Store Connect > Users and Access > Integrations > App Store Connect
   API > Team Keys. If it shows Request Access instead, the Account Holder
   clicks it once.
2. Generate API Key (the + button): Name `LangQuest App Review`, Access
   App Manager. Generate.
3. Download API Key. Apple offers the file once:
   `~/Downloads/AuthKey_<key id>.p8`. The Key ID is in the key's row, the
   Issuer ID above the list.
4. Store the three together, put them in EAS (signed in with
   `npx eas login`), then delete the file:

   ```
   jq -cn --arg i <issuer id> --arg k <key id> --rawfile p ~/Downloads/AuthKey_<key id>.p8 '{issuerId: $i, keyId: $k, privateKey: $p}' | npm run --silent env:update -- production APP_STORE_REVIEW_KEY
   npm run secrets -- production --only eas
   rm ~/Downloads/AuthKey_<key id>.p8
   ```

5. See what the step would do, without sending anything:
   `npx dotenvx run -f .env.production -fk .env.keys --quiet -- node scripts/app-store-review.mjs --dry-run`.

Each run prints a line that starts with what it found:

| Line | Means |
| --- | --- |
| `submit:` | no review was open, so the newest build Apple has processed went to App Review, on its own App Store version, released as soon as Apple approves it |
| `wait:` | a review is waiting or under way, or an approved version is not out yet; the newest build waits in TestFlight and goes on a later run |
| `cancel:` | a review is waiting or under way with an older build, and the newest build's pull request was labelled `store: replace review` (Replacing a build in review, below): the review is cancelled and the newest build goes to review on that version. When Apple finishes cancelling a moment late, the next run sends it |
| `replace:` | Apple rejected a version, and a newer build is processed: the rejected version leaves its rejected submission and goes to review with the newer build and its version number (decisions.md 157, amended 2026-11-03). When Apple closes the submission a moment late, the next run sends it |
| `held:` | Apple rejected the newest build itself, or a rejected or draft submission in App Store Connect holds something else. Someone reads Apple's message in App Store Connect (App Review), answers it there, and resubmits or removes the version, or the next store build takes its place; after that the step goes on by itself |
| `stuck:` | the newest build's version number belongs to a version already out, which Apple takes only once, so the run fails. Two store builds of merges in the same minute, or a second build of one merge, share a number; the next store build brings a new one |
| `none:` | nothing newer than the public build, or nothing processed yet |

It never deletes anything, and cancels or changes a review only for a
build whose pull request asked to replace it. The only thing it removes is
a rejected version from its rejected submission, when a newer build takes
its place, as the Remove button on App Store Connect's App Review page
does. To
replace the key, make a new one the same way, store and apply it, then
revoke the old one in the same list.

When the Integrations page will not open (in October and November 2026
it said "An error has occurred, try again later" and went back to Apps
for an Admin, as [other Admins report](https://developer.apple.com/forums/thread/811711)),
try Safari in a private window first. Failing that, an individual key does
the same job: your name (top right) > Edit Profile > Individual API Key >
Generate, then download it (`~/Downloads/ApiKey_<key id>.p8`). It has no
Issuer ID, so leave `issuerId` out, and the step signs as that user
(`"sub": "user"`):

```
jq -cn --arg k <key id> --rawfile p ~/Downloads/ApiKey_<key id>.p8 '{keyId: $k, privateKey: $p}' | npm run --silent env:update -- production APP_STORE_REVIEW_KEY
```

An individual key acts with its user's role and apps, and stops working
if that user leaves the team or loses the role, so replace it with a team
key once the Integrations page opens.

## The Play key

`PLAY_REVIEW_KEY` is how `scripts/play-review.mjs` moves each new Android
build from Play's internal testing track to production review when nothing
is in review there (decisions.md 157, amended 2026-11-04): the JSON key
file of a Google Cloud service account that Play Console lets release to
production. It lives encrypted in `.env.production`, and `npm run secrets`
puts it in EAS's production environment, the only place that reads it: the
hourly `.eas/workflows/app-store-review.yml` and the `review_android` job
of `deploy-to-testers.yml`. Without it the step says "no Google Play key
yet" and succeeds, and Android builds wait in internal testing for a
person to promote them in Play Console (Test and release > Internal
testing > Promote release > Production).

To make it, once, as a Play Console admin. It is a service account of its
own, `play-review`, in a Google Cloud project the team can open
(`langquest-next-play`): the one EAS submits with,
`play-console-service-account@langquest-458501.iam.gserviceaccount.com`,
lives in the project `langquest-458501`, which not every admin's Google
account can open (Caleb's could not, 2026-11-04).

1. Google Cloud console: create the project `langquest-next-play`, and
   in it enable the Google Play Android Developer API (APIs & Services >
   Library).
2. IAM & Admin > Service accounts > Create service account: `play-review`,
   no roles. Open it > Keys > Add key > Create new key > JSON. The file
   downloads once.
3. Play Console > Users and permissions > Invite new users: the service
   account's address (it ends in `.iam.gserviceaccount.com`), app
   permissions for LangQuest Next only: "Release to production, exclude
   devices, and use Play App Signing". It can do nothing else.
4. Store it, put it in EAS (signed in with `npx eas login`), then delete
   the file:

   ```
   jq -c . ~/Downloads/<file>.json | npm run --silent env:update -- production PLAY_REVIEW_KEY
   npm run secrets -- production --only eas
   rm ~/Downloads/<file>.json
   ```

5. See what the step would do, without sending anything:
   `npx dotenvx run -f .env.production -fk .env.keys --quiet -- node scripts/play-review.mjs --dry-run`.

Each run prints a line that starts with what it found:

| Line | Means |
| --- | --- |
| `promote:` | nothing is in review on Google Play, so the newest build in internal testing went to production review, released to everyone once Google approves it |
| `wait:` | a production release is newer than the version Google Play's page shows people, so it is in review (or Google rejected it), or the page could not be read; the newest build waits in internal testing and goes on a later run |
| `none:` | nothing in internal testing is newer than production |

Google's API cannot say whether a release is in review
(issuetracker.google.com/208842993), so the step compares the newest
production release's version with the one Play's public page shows. A
release Google rejected looks the same as one in review: someone fixes it
in Play Console, or a merge labelled `store: replace review` sends its
build in its place.

## The carried build

A carried build is the APK a teammate carries to a phone with no internet
or no Play Store (docs/nearby-sync-plan.md 14.4). The EAS workflow on main
makes one when the APK bucket has no file named for that merge's reducer,
lines and protocol versions and Android fingerprint
(`.eas/workflows/deploy-to-testers.yml`, the `carried_*` jobs), and once a
day in place of main's file when main's app code has moved on
(`.eas/workflows/refresh-carried.yml`, 08:30 GMT,
docs/decisions/2026-11-19-carried-build-refreshed-daily.md), uploads it
to Play's alpha track as a draft, and `scripts/carried-build.mjs` fetches
its Play-signed universal APK from Google (`generatedApks`) and puts it in
the bucket, where the app's Worker serves it at
`https://next.langquest.org/apk/<name>`. Until all of the below is done, the
check fails with "the APK bucket is not configured" and nothing else
happens; the store build and its updates go on as before.

Once, as a person (agents may not do these):

1. Before the merge, with the Play key, try `GET generatedApks` on a build
   already in Play, to see that the key may read it and that Play gives one
   universal APK for it. This only reads:

   ```
   npx dotenvx run -f .env.production -fk .env.keys --quiet -- node --input-type=module -e "
   import { client, playKey } from './scripts/play-review.mjs';
   const api = await client(playKey(process.env));
   const a = await api('GET', '/generatedApks/<version code>');
   console.log(JSON.stringify(a.generatedApks?.map((k) => ({ universal: Boolean(k.generatedUniversalApk?.downloadId) }))));"
   ```

   It should print `[{"universal":true}]`. A 403 means the service account
   needs a further Play Console permission for app bundle downloads; more
   than one entry means more than one signing key, which the script refuses.
2. Create the buckets the Worker binds, before the merge, because a deploy
   with a binding to a bucket that does not exist fails:
   `npm run r2:buckets -- production` (and `preview`), which makes
   `langquest-next-apks` (`langquest-next-apks-preview`) beside the
   recordings bucket, private, with no r2.dev address.
3. Cloudflare dashboard > R2 > Manage API tokens > Create Account API
   token: Object Read & Write, applied to `langquest-next-apks` only. It
   shows an Access Key ID and a Secret Access Key once. Enter each when
   `env:update` asks (hidden), never as an argument, then apply them to EAS:

   ```
   npm run --silent env:update -- production APK_R2_ACCESS_KEY_ID
   npm run --silent env:update -- production APK_R2_SECRET_ACCESS_KEY
   npm run secrets -- production --only eas
   ```

   The token can read and write that one bucket and nothing else: not the
   recordings, not the account.
4. See what a publish would do, writing nothing, for the build of step 1
   (it names the file with this checkout's versions):
   `npx dotenvx run -f .env.production -fk .env.keys --quiet -- npx tsx
   scripts/carried-build.mjs --publish --dry-run --version-code <code>
   --fingerprint <its runtime version> --build-fingerprint <the same>`.
5. Keep Play's automatic protection off for the app: Play Console > the
   app > Protected with Play (also Test and release > App integrity) >
   Automatic protection, turned off and saved. Its installer check sends an
   app installed from a file to the Play Store and closes it, so a carried
   build would never open on a phone with no Play Store or no internet
   (`docs/decisions/2026-11-18-play-protection-off-for-carried-builds.md`).
   Play has no API for it, so this line is its record. With it on, the
   publish refuses the APK ("has Play's automatic protection in it") and
   writes nothing.

A carried file that reached the bucket while protection was on (version
codes 54 and 56, `r21-l1-p1-3f882a53.apk` and `r21-l1-p1-401de22e.apk`,
2026-11-17) is deleted by a person, signed in to Cloudflare. The next merge
then makes the file for main's fingerprint again; a phone still on an older
fingerprint finds no file until it updates, which is better than a file that
will not open:

```
npx wrangler r2 object delete langquest-next-apks/r21-l1-p1-401de22e.apk --remote
npx wrangler r2 object delete langquest-next-apks/r21-l1-p1-3f882a53.apk --remote
```

`current.json` stays: it is never served, and the next publish replaces it,
since its version code is higher.

Each run prints a line that starts with what it found:

| Line | Means |
| --- | --- |
| `due:` | no file of this build's name is in the bucket, so the carried build runs |
| `none:` | the file is there; nothing to build |
| `no carried build:` | a setting or key is missing, Google or the bucket answered something unexpected, or Play's automatic protection is in the APK (step 5); the job failed and changed nothing. The next merge that changes the app checks again |

### Refreshing the file by hand

When testers need a merge that landed after 08:30 GMT the same day, a person
signed in with `npx eas-cli login` (or an agent the developer asked) starts
the refresh on main's newest commit. From a clean checkout of that commit,
such as a detached worktree, in `apps/mobile`:

```
npx eas-cli workflow:run .eas/workflows/refresh-carried.yml --git-branch main --git-commit-hash <full SHA of origin/main>
```

This uploads the checkout, so `git status` must be clean and `git rev-parse
HEAD` must be `origin/main`. The upload holds the tracked source, about 70 MB:
`.easignore` leaves out everything a `.gitignore` keeps out of git
(`scripts/easUpload.test.ts`). Before 2026-12-16 it did not, and a working
checkout's local Worker state and UI test results made it over EAS's 2 GB.
Not these:

- `--ref main`: eas-cli turns it into a commit with `git rev-parse` on the
  laptop, so a local `main` that is behind builds old code, and EAS lists
  the run with no branch. On 2026-11-25 it started on a commit three days
  old and was cancelled.
- Re-run on an earlier run: it builds that run's commit under a new, higher
  version code, and a publish keeps the file with the higher version code.

The publish step's log names what it replaced ("replaced: it held version
code 72 … version code 74"), and `curl -I
https://next.langquest.org/apk/<name>` shows the new size.

## Replacing a build in review

By default a new store build waits while an older one is in review, on
both stores, so a review is never restarted. To replace the build in
review instead (an urgent fix, say), add the label `store: replace review`
to the pull request before it merges (`scripts/store-choice.mjs`). Its
Android build then goes straight to production review, which Play reviews
in place of the release that waited, and its iPhone build cancels the App
Review that is waiting or under way and goes to review on that version,
at the back of Apple's line. An approved version on its way out is never
touched. The label is read from GitHub's public API when the merge's build
is sent; if it cannot be read, the build waits. The label itself is kept in
`.github/labels.json`, and `npm run github:rules -- --apply` makes it on
GitHub.

## Setting up preview (once)

1. **Git.** Create `develop` from `main`, make it the default branch (so pull
   requests target it), and protect both branches (pull request required,
   guardrails `checks` passing):
   `git push origin main:develop && gh repo edit --default-branch develop`.
2. **Supabase.** Create the persistent branch:
   `npx supabase branches create develop --persistent --git-branch develop --remote=xymxnebdwtbkfxlbylch`
   (its compute is billed). It starts with the migrations and no data.
3. **Public settings,** with the branch's ref and anon key
   (`npx supabase projects api-keys --remote=<ref>`):
   - `[remotes.preview]` with `project_id = "<ref>"` in `supabase/config.toml`
   - `"vars": { "SUPABASE_URL": "https://<ref>.supabase.co" }` in `env.preview`
     of `apps/web/wrangler.jsonc`
   - `npm run env:update -- preview EXPO_PUBLIC_SUPABASE_URL https://<ref>.supabase.co`
     and `npm run env:update -- preview EXPO_PUBLIC_SUPABASE_ANON_KEY <anon key>`
4. **Secrets.**
   `openssl rand -hex 32 | npm run --silent env:update -- preview INVITE_RELAY_SECRET`,
   `openssl rand -hex 32 | npm run --silent env:update -- preview PUSH_DELIVERY_SECRET`,
   then `npm run secrets -- preview`. That also creates the two `-preview`
   Workers, so their first deploy finds its secrets.
5. **Cloudflare.** Connect each `-preview` Worker to the repository in Workers
   Builds as `docs/cloudflare.md` lists, and create its R2 bucket:
   `npm run r2:buckets -- preview`.
6. **EAS.** Nothing to set: `deploy-preview.yml` runs on the first push to
   `develop` that touches the app. iOS internal builds install only on
   registered devices (`npx eas device:create`).

## Rotating

A leaked secret: set a new value with `env:update`, then `npm run secrets`.
Both ends of the relay and of the projection secret change together, so
nothing is left mismatched. The service-role key is rotated in Supabase; then
run `npm run secrets` for that environment.

A leaked private key: decrypt that environment's `.env.<env>`, delete its
`DOTENV_PUBLIC_KEY_<ENV>` line and the private key, encrypt again (a new pair
is made), share the new key, and rotate every secret in the file as above.
Git history still holds the old ciphertext, which the old key can read.

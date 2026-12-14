# Cloudflare

Kind: reference

Cloudflare Workers Builds deploys the invite-email Worker and the app's
Worker, `langquest-next`, which serves the app's web export, the reports
API, every recording and guide file the app moves, the access-token API,
and runs the server's jobs in containers (decisions.md 43, 58, 69, 70,
141). Until 2026-10-20 it was `langquest-next-dashboard`, from when it
served only the reports dashboard (decision 144; "Renaming the app's
Worker" below says how it moved). Workers Builds also deploys the staff
ops dashboard, `langquest-next-admin` (`docs/admin.md`, decisions.md 160),
which has no address of its own: the app's Worker hands it `/ops-dashboard`
and `/ops/api/*` through a service binding.
Merging to `main` deploys the production Workers, and merging to
`develop` deploys their `-preview` copies (decisions.md 50,
`docs/environments.md`); the admin page has none. There is no GitHub Actions workflow and no API token
in GitHub. Cloudflare generates the build token. Builds have no secrets at
all: a deploy carries code and public `vars`, and the Worker keeps the
secrets `npm run secrets` set on it (decisions.md 51).

| | Invite email | App | Invite email preview | App preview | Admin |
| --- | --- | --- | --- | --- | --- |
| Worker name | `langquest-next-invite-email` | `langquest-next` | `langquest-next-invite-email-preview` | `langquest-next-preview` | `langquest-next-admin` |
| Root directory | repository root | repository root | repository root | repository root | repository root |
| Production branch | `main` | `main` | `develop` | `develop` | `main` |
| Non-production branch builds | off | off | off | off | off |
| Build command | | | | | |
| Deploy command | `npm run email:deploy` | `npm run web:deploy` | `npm run email:deploy:preview` | `npm run web:deploy:preview` | `npm run admin:deploy` |
| Build variables and secrets | none | none | none | none | none |
| Include paths | `apps/invite-email/*`, `package.json`, `package-lock.json`, `scripts/cloudflare-deploy.mjs` | `apps/web/*`, `apps/mobile/*`, `packages/core/*`, `packages/sync/*`, `server/*`, `package.json`, `package-lock.json`, `scripts/cloudflare-deploy.mjs`, `scripts/build-jobs.mjs`, `scripts/watch-model.mjs`, `scripts/linear-client.mjs` | as invite email | as app | `apps/admin/*`, `server/diagSignals.ts`, `scripts/card-words.mjs`, `packages/core/*`, `package.json`, `package-lock.json`, `scripts/cloudflare-deploy.mjs` |

The app Worker's include paths cover `server/*` and `scripts/build-jobs.mjs`
because the job image (The job runner, below) is built from them: without
them a change to the pass alone would not rebuild the image. They cover
`scripts/watch-model.mjs` and `scripts/linear-client.mjs` because `server/`
imports them: the rules and the call to Linear that the watches' plain-Node
scripts share with the server. The admin Worker's cover
`server/diagSignals.ts` and `scripts/card-words.mjs`, the two files outside
`apps/admin` and core that it imports. Set on
2026-10-16 with decision 141; check it in the Cloudflare dashboard if a
pass change does not reach the container. The ops dashboard reads the same
list (`apps/admin/src/sources/github.ts` `APP_BUILD_PATHS`, held to this
table by a test): a merge that changes none of these leaves the web app on
an older commit, which is not a failed deploy. Change both together.

Leave the default dependency install on. It is `npm clean-install` on the
Node in `.node-version`, with the npm that `packageManager` in
`package.json` names (decisions.md 247), the only setting that chooses
Cloudflare's npm. Before that pin it used the build image's npm, 10.9.2
since Cloudflare's 2026-10-14 image update, which refuses a lockfile with a
peer it would resolve differently: every build failed from 2026-10-16 to
2026-10-19 on `Missing: typescript@5.9.3 from lock file`, because eas-cli's
`@expo/require-utils` asks for TypeScript 5. The `overrides` entry in
`package.json` still gives eas-cli our TypeScript, so npm 10 accepts the
lockfile too (`npx npm@10 ci --dry-run --ignore-scripts`), should the pin
ever be lost. The web app's deploy command builds
the Expo web export first (`npm run export:web`, a few minutes), reading
`apps/mobile/.env.<env>` and the commit from `WORKERS_CI_COMMIT_SHA`; it fails
if the JavaScript is over its budget. Its custom domains,
`app.langquest.org`, its alias `next.langquest.org` and
`next-preview.langquest.org`, are `routes` in
`apps/web/wrangler.jsonc` on the `langquest.org` zone in this account; a
deploy attaches them, and takes the name in DNS without asking. Branch builds stay off so a branch
never deploys over preview or production.

The preview Workers are the `env.preview` section of each wrangler file
(vars, bindings and `secrets.required` are not inherited, so they are
repeated there). `npm run secrets -- preview` creates each one if it does not
exist yet, so its first deploy finds its secrets. If Workers Builds refuses
a deploy because the wrangler file's top-level `name` is not the connected
Worker's, add `"name": "langquest-next-preview"` (or the invite-email
one) to `env.preview`; it is the name `--env=preview` already deploys.

The token Cloudflare creates has Workers Scripts edit but no email
permission. If an invite-email deploy is refused for its `send_email`
binding, add Email Sending edit to that token (My Profile > API Tokens).

| Worker | Public `vars` (wrangler file) | Secrets (`npm run secrets`) |
| --- | --- | --- |
| invite email | `INVITE_FROM` | `INVITE_RELAY_SECRET` |
| app | `SUPABASE_URL` | `SUPABASE_SERVICE_ROLE_KEY` |
| admin | `SUPABASE_URL`, `SUPABASE_ANON_KEY`, which account, projects, team and app each section reads | optional provider tokens and keys (`ADMIN_*`); the database through the Hyperdrive binding `DIAG`, made from `DIAG_DATABASE_URL` |

## The job runner (containers)

The app's Worker also runs the server jobs too big for an Edge
Function (`docs/server-jobs.md`, decisions.md 141): the projection pass
for every language (`server/projections.ts`) and the v2 import
(`server/v2.ts`). `apps/web/jobs/Dockerfile` is the image: Node 24 and one
bundle per job from `scripts/build-jobs.mjs` (`npm run build:jobs`, run by
the Worker's build and by `npm run web:dev`), and psql and ffmpeg for the import. No
npm package is installed, so the dependency tree is never beside the
service key. `wrangler deploy` builds the image with Docker and pushes it
to Cloudflare's registry, on Workers Builds as on a laptop. The Worker goes
live before the image rolls out, so a tick in between may find the old
image; the next tick finds the new one.

The job tick, the Worker's `*/5 * * * *` cron, starts the pass every time
and the import every 15 minutes, with its whole read at 03:15 UTC
(`worker/jobsModel.ts`). One `JobRunner` Durable Object per job
(`worker/jobs.ts`) starts that job's container, one instance each
(`standard-1`, 4 GiB; containers need the Workers Paid plan), and starts
nothing while a run is going. A container gets `SUPABASE_URL` and
`SUPABASE_SERVICE_ROLE_KEY` from the Worker's own env; the import also
gets the Worker's `API_URL` and the optional secrets `V2_SUPABASE_ANON_KEY`
and `V2_DATABASE_URL` (`npm run secrets`), and runs only while the var
`V2_IMPORT_ENABLED` is "true" (production; preview is "false"). A run
that is killed or reaches its limit (45 minutes for the pass, 340 for the
import) leaves a job run with `sigterm`, `killed:137` or `stopped` as
its error class, and each tick a `job_starts` run (`npm run diag -- jobs`).
While a run lasts, an alarm wakes its object every minute to renew the
container's keep-alive and to record the run's end: an object is held only
about a minute after a call, and a restarted one holds no keep-alive until
it sets it again. The containers are pinned to ENAM (`constraints.regions`),
beside the database and R2. Their own output, including the pass's
`progress:` lines, is in the Worker's logs in the dashboard
(Observability), since `wrangler` has no command for container logs.

Locally, `npm run web:dev` needs Docker Desktop running: `wrangler dev`
builds the image, the container reaches the local database through
`host.docker.internal` (`JOBS_SUPABASE_URL` and `JOBS_API_URL`, vars
`scripts/web-dev-vars.ts` adds to the local config copy; unset in
production), the import is off (no v2 keys locally; `npm run v2` imports by
hand), and `scripts/job-tick.mjs` fires the job tick every minute at
wrangler's `/__scheduled`, which the copy sends to the Worker ahead of the
page. That is the local stack's projection pass (decision 148): nothing
else runs it locally. `e2e/ui-web.sh` does the same for the UI tests. To
fire it once more by hand:

```bash
curl 'http://localhost:8787/__scheduled?cron=*/5+*+*+*+*'
```

## Recordings and guide media (R2)

The app's Worker binds one private R2 bucket as `BLOBS`
(`apps/web/wrangler.jsonc`, decisions.md 69): `langquest-next-blobs` for
production, `langquest-next-blobs-preview` for preview, both with the
location hint Eastern North America (`enam`), beside the Supabase project.
`npm run r2:buckets -- <environment>` creates whichever does not exist yet
and leaves the rest alone; run it before the first deploy that binds one.
Public access and the `r2.dev` address stay off: everything goes through
`/api/blobs` (`apps/web/worker/blobs.ts`). Read links are signed with a key
derived from `SUPABASE_SERVICE_ROLE_KEY`, so the bucket adds no secret; a
rotated service-role key only ends the links already handed out (ten
minutes at most). `wrangler dev` keeps a local bucket in
`apps/web/.wrangler/state`, so `npm run web:dev` needs nothing from
Cloudflare.

A guide's files are `<org>/_org/<hash>.<ext>`, and a phone asks for a
followed guide's file under its own organization. A person who asks for one
where none is stored is given LangQuest's copy (`langquest/_org/…`), which
keeps the files of the FIA guides it publishes, when they may read that
name too: a guide or key-word list one of their organizations may read
names the hash (`library_document_files`,
`docs/decisions/2026-12-02-langquest-keeps-the-files-its-fia-guides-name.md`).
The service always gets the name it asked for.

The Supabase Storage bucket that held the files before was copied once,
then emptied and deleted (decisions.md 69); the script that did it is in
git history (`server/copyBlobsToR2.ts`).

A deploy fails while a secret in `secrets.required` is missing on the
Worker; run `npm run secrets -- <environment>`. The web app reads
`EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` from the
plain `apps/mobile/.env.<environment>` at build time.

Guardrails still typecheck (both Workers included) and test every pull
request and every push to `develop` and `main`. Workers Builds does not wait
for that job.

## What each Worker uploads, and where it runs

- **Minified.** The app's and the admin Worker set `minify`, so a new isolate
  has about half as much to read before its first answer. With observability
  on, a deploy uploads the source maps too, and a stack trace in the logs
  still names our lines.
- **Where.** A Worker runs in the data center nearest the person, but the
  admin Worker runs in us-east-2 (`placement` in `apps/admin/wrangler.jsonc`),
  beside the database it reads some seventy times a load
  (`docs/decisions/2026-12-11-the-ops-dashboard-runs-beside-the-database.md`).

## Answers the edge keeps (`worker/edgeCache.ts`)

`cache-control: public` on a Worker's answer makes the browser keep it, but
not Cloudflare: each person's first request ran the Worker and read R2 or the
database. `/videos`, `/api/tutorial-links` and the help audio's lists now go
through `edgeCached`, which keeps a 200 that says `public` in the data
center's Cache API for as long as it says, under a name with no query in it.
An answer made without its data (a list that could not be read) says
`no-store` and is not kept. `/roadmap` is not kept, because staff edit it and
look.

## Caches in a Worker isolate (`worker/isolateCache.ts`)

A phone downloading a language's audio sends thousands of file requests, and
each needed two serial round trips before R2 answered: the token check and
the `blob_access` call. An isolate now remembers both for a short time. The
caches are per isolate, bounded (5,000 entries, oldest dropped), and lost
with the isolate, so they are an optimization, not state.

- **Token to person.** Keyed by the SHA-256 of the token (the raw token is
  not kept). Only successful checks are kept, until the sooner of the
  token's own expiry and 60 s.
- **File access.** Keyed by person, organization, stream and read or write
  (library media in an organization's own stream, `<org>/_org/<hash>`, is
  keyed per file because the database decides it per file). A yes is kept
  60 s, a no 10 s, an error not at all. A member who is removed may keep
  opening files for up to 60 s from an isolate that already answered for
  them; the developer accepted this.
- **Service client.** One per isolate, reused by every call.

Not done yet, and separate from the above: the hosted Supabase project still
signs with the legacy shared (HS256) secret, so `auth.getClaims` makes
supabase-js call Auth for each token that is not cached. Moving the project
to asymmetric JWT signing keys lets the Worker verify tokens locally against
cached public keys. As with every hosted setting (`infrastructure-as-code`)
this is done through the repo's Supabase config and the CLI
(`supabase/config.toml` `signing_keys_path`, `supabase gen signing-key`,
then the repo's way of applying Supabase config), never the dashboard. Switching
rotates the keys, so existing sessions get new tokens on their next refresh;
rotate the legacy secret out only after clients have refreshed.

## Moving the web app to app.langquest.org

Target (decisions.md 210, LAN-219):

| Host | Serves | Where it is set |
| --- | --- | --- |
| `app.langquest.org` | the web app, the Worker `langquest-next` | `routes` in `apps/web/wrangler.jsonc` |
| `next.langquest.org` | the same Worker, an alias for now | the same `routes` |
| `next-preview.langquest.org` | the preview Worker; the name stays | `env.preview.routes` |
| `langquest.org` | the new landing page, and the old website's other paths, Vercel project `langquest-website` | Vercel |
| `legacy.langquest.org` | the old website with its old home page, the same Vercel project | Vercel |
| `legacy-app.langquest.org` | the legacy web app, Vercel project `langquest` | Vercel |

The order matters, because **merging is the switch**: the first production
deploy after the merge attaches `app.langquest.org`, and a deploy that is not
interactive answers yes to wrangler's question about DNS records in the way.
So everything the legacy app needs comes first.

Facts about the zone (`runbook-dns-migration-vercel-to-cloudflare.md` in
`langquest-dev-docs`, checked against DNS and Vercel on 2026-11-06). A wildcard
`*` record, DNS only, sends every name with no record of its own to Vercel.
`app` has no record of its own, so `preview.app` works only through that
wildcard, and the record the custom domain makes ends that. Vercel's sites are
DNS only, never proxied: the proxy conflicts with Vercel's certificates.

The legacy app's sign-in emails do not go through `app.`: its web bundle links
to `https://www.langquest.org/`, and its Supabase site URL in its repository is
`https://langquest.org`, which its phones' links use too. So its site URL stays
as it is, and the website keeps the pages they land on.

Before the merge:

1. In Vercel, add `legacy-app.langquest.org` to the project `langquest`, and
   `legacy.langquest.org` to the project `langquest-website`. They need no
   Cloudflare change: the wildcard already sends them to Vercel.
2. Open `https://legacy-app.langquest.org`, sign in by email, and use Forgot
   password. Open `https://legacy.langquest.org` and log in to its portal. In
   the legacy project's Supabase, add either host to the redirect allow-list
   only if this check shows a redirect refused. Leave its site URL.
3. In Cloudflare, add a CNAME `preview.app` to `cname.vercel-dns-016.com`,
   DNS only, and check that `https://preview.app.langquest.org` still answers.

The merge:

4. Merge the pull request, then wait for the Workers Build of `langquest-next`.
   If the build cannot attach the domain, add `app.langquest.org` to
   `langquest-next` under Settings, Domains & Routes: it is what the file says.
5. Check: `https://app.langquest.org/version.json` names the merged commit;
   `/.well-known/assetlinks.json` is the app's; sign in on
   `https://app.langquest.org`; Forgot password's link works; `/ops-dashboard`
   opens. On `https://next.langquest.org`: `/api/v1`, `/connect`, a `/r/` review
   link and the app itself still work.
6. From `main`, push the Auth settings (`docs/environments.md`, Auth settings).
   Say yes only when the diff is the site URL and the redirect list. The app's
   sign-in sends no redirect, so nothing waits on this step.
7. Remove `app.langquest.org` from the Vercel project `langquest`. Until then,
   going back is reverting the merge, deleting the custom domain, and adding
   `app` as a CNAME to `cname.vercel-dns-016.com`, DNS only.

The website (`langquest-website`), any time after step 5:

8. Put the new landing page at `langquest.org` (LAN-153), with Log in pointing
   at `https://app.langquest.org/signin`. Only the home page changes: at
   `legacy.langquest.org` the same project still shows the old one. Keep these
   paths on `langquest.org`, which legacy phones and emails open:
   `/reset-password`, `/registration-confirmation`, `/notifications`,
   `/privacy`, `/terms`, `/account-deletion`, `/api/export` and
   `/.well-known/*`. Link the old website to `legacy-app.langquest.org`.
9. On `/en/next/delete-account`, add a line at the top that links to the
   legacy page. `/en/next/privacy` now redirects to the app's own
   `next.langquest.org/privacy` (website pull request 167). The paths stay, so
   Play Console needs no change.

Later, in this order:

10. When the store builds that declare `app.` are at the minimum version
    (decision 154), a pull request moves what links are made at to `app.`:
    `EXPO_PUBLIC_APP_URL`, the invite email's `APP_URL`. Older builds refuse
    a scanned link at a host they do not know, which is why this waits.
11. Move what names `next.` as a machine: `app.` first in `routes`, with
    `API_URL` (a test holds them together), production's secrets applied again
    for the webhook poke (`docs/environments.md`), the YouTube callback in
    Google's console, the scripts that call `/api/user-issues`,
    `/api/tutorial-review` and `/api/tutorial-filmed`, and the policy addresses
    in `src/auth/legal.ts` and Play Console. Tell the EveryBible bridge and MCP
    users. The OIDC audiences are names, not addresses: they stay until both
    ends change together.
12. Only then may `next.` redirect (301) to `app.`. A redirect drops a bearer
    token's POST, and work a browser has not uploaded stays in the `next.`
    origin (decision 58), so first check that browsers there have drained
    (`npm run diag`).

## Renaming the app's Worker

A Worker's name is its identity: a deploy under a new name makes a new
Worker, with its own empty Durable Objects, its own secrets, its own
container application and its own Workers Builds connection. The app's
Worker moved from `langquest-next-dashboard` to `langquest-next` this way
on 2026-10-20 (decision 144). What starts over: each organization's object
(its report cache rebuilds on first use; stored report inputs make that
quick) and its webhook state, the change feed's numbering, each webhook's
position, the outbox and the delivery history (decision 101). The webhooks
themselves are rows in Supabase and carry on. The R2 bucket, the domain,
the Vault values and the database are the same.

The cutover, in order:

1. The change that stops calling it the dashboard in code and docs
   (decision 144) merges first, so the rename's pull request changes only
   the name.
2. Tell whoever runs the change feed's consumers to start over after the
   cutover: drop the saved cursor and list the passages again. On
   2026-10-20 that was EveryBible's prototype site, the only webhook.
3. From the branch that renames, put the secrets on the new Worker; the
   script creates the Worker when it does not exist yet:
   `npm run secrets -- production`, then
   `npm run secrets -- production --check`.
4. In the Cloudflare console, connect Workers Builds to `langquest-next`
   with the settings in the table above (production branch `main`,
   deploy command `npm run web:deploy`, the same include paths,
   non-production branch builds off), and disconnect it from the old
   Worker. Until the merge, a build of `main` for the new Worker refuses,
   because `main`'s config still names the old one.
5. Merge. Workers Builds deploys `langquest-next`; a deploy that is not
   interactive moves the custom domain to it in the same call, so
   `next.langquest.org` never points nowhere. The first deploy also creates
   the container application `langquest-next-jobrunner`.
6. Check the new Worker answers and runs its jobs:
   `curl -s -o /dev/null -w '%{http_code}\n' https://next.langquest.org/api/v1`
   (200), `npx wrangler deployments list --name langquest-next`,
   `npx wrangler containers list` (the new application), then within ten
   minutes `npm run diag -- --hosted jobs`: `job_starts` and `projection`
   from the new Worker, `v2_import` at the next quarter hour.
7. Stop the old Worker, which still ticks its crons and would start a
   second pass beside the new one: delete its container application
   (`npx wrangler containers list`, then
   `npx wrangler containers delete <its id>`), then the Worker
   (`npx wrangler delete langquest-next-dashboard`). Both are permanent:
   its logs, its objects and their webhook history go with it.

Until step 7, going back is a redeploy of the old name from the commit
before the rename (`npm run web:deploy`, which asks before moving the
domain back). After it, fix forward.

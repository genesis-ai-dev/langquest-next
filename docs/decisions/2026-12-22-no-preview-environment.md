# There is no preview environment: production is the only hosted one, and `main` deploys it

Date: 2026-12-22 · By: Carl Sauder · Status: accepted

Reason: the team now merges directly to `main`, which deploys production, so no
step is left for a preview environment to serve.

Supersedes 50. That stack was not running when this was decided (checked
2026-12-22): there is no git branch `develop` and no `-preview` Worker,
`supabase/config.toml` never named a preview project, and
`next-preview.langquest.org` does not reach our Workers. What did exist was the
EAS `preview` profile for test phones, which used production's database and was
last published to in October, and one empty recordings bucket.

- **One hosted environment.** `HOSTED` in `scripts/env-files.mjs` names
  production alone. No wrangler file has an `env`, `eas.json` has no `preview`
  profile, and one encrypted file, `.env.production`, holds the secrets with one
  key (51). `scripts/cloudflare-deploy.test.ts` holds this. Commands still take
  the environment by name (`npm run secrets -- production`).
- **No test-phone builds.** `npm run ship`, `android:build` and
  `android:install` are gone. A change is tried on the local stack, or as a
  release build made on a developer's machine (`npm run android:release`),
  which reads production's settings, as `npm run start:remote` does.
- **EAS makes only builds for the field.** The `development` and `simulator`
  profiles and `npm run sim:build` and `sim:install` are gone too: no workflow
  used them, and EAS lists one build from them, of 2026-09-29. A development
  build is made on a developer's machine (`npm run ios`, `npm run android`).
- **New store builds.** The app no longer claims `next-preview.langquest.org`
  (`app.json`), and that file, `eas.json` and the app's `package.json` scripts
  are part of the native fingerprint, so the merge that carries this makes new
  store builds.

`docs/environments.md` says how it works now.
Reverse if: changes stop going directly to `main`, or the team wants a hosted
place to try a change before people get it. Write a new decision then, rather
than going back to 50.

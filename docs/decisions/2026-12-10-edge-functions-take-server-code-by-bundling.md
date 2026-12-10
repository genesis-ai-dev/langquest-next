# Edge Functions take shared server code by bundling it from server/, and import supabase-js from npm at the repo's version

Date: 2026-12-10 · By: Carl Sauder · Status: accepted

Amends decision 148.

Reason: two ways of getting `server/` code into an Edge Function had each
gone wrong. The email functions (`send-invite`, `verify-org-email`,
`password-reset`) wrote their job runs with
`supabase/functions/_shared/jobRun.ts`, a hand copy of `server/jobRuns.ts`,
and the copy drifted. It never got the cap on `p_ms` that keeps a wrong
duration from making Postgres refuse the whole row (the overflow that cost
about 35 Worker runs an hour until 2026-10-26, `apps/web/worker/requestTally.ts`),
nor `numbersOnly` on `p_n`, nor the wider set of codes an error's class may
keep, and it kept its own list of job names beside `JobName`. The other way,
bundling, kept `push-delivery` in step with its source, but the bundle
carried supabase-js whole: 21,311 lines, all but about 240 of them the
library, so each supabase-js upgrade rewrote the file and a review could not
see our own lines in it. The hand-written functions imported supabase-js
2.119.0 from npm while the bundle carried 2.120.0.

Carl chose (2026-12-10) to generate rather than hold a copy to its source
with a parity test, and to import supabase-js rather than bundle it:
- An Edge Function takes code from `server/` only as `npm run build:edge`
  (`scripts/build-edge.mjs`, which was `build:push-delivery`) bundles it,
  never as a hand copy. It writes `push-delivery/index.ts` from
  `server/pushDeliveryEdge.ts`, as before, and
  `_shared/server/jobRuns.js` from `server/jobRuns.ts`, with its types beside
  it in `jobRuns.d.ts` (TypeScript's `transpileDeclaration`; Deno finds them
  through `@ts-self-types`). What is the Edge's own stays hand-written:
  `_shared/jobRun.ts` only hands the write to `EdgeRuntime.waitUntil`, or
  waits for it at most two seconds. `emailFailureClass` and `relayRefusal`
  moved into `server/jobRuns.ts`, and an email run is written with
  `postJobRun`, the plain fetch every other job uses, not supabase-js's
  `rpc`.
- supabase-js is never bundled. Every function imports
  `npm:@supabase/supabase-js@<version>`, the version `package-lock.json`
  installs (2.120.0 today): the build writes it into the bundle, and stops,
  naming the files, when a hand-written function names another. The bundle
  is now 295 lines.
- The git hooks rebuild when `server/`, the build script or the lockfile
  changes, and the guardrails `checks` job and the pre-push hook fail on any
  difference, a generated file git does not have yet included.

Cost: an upgrade of supabase-js fails `checks` until someone runs
`npm run build:edge` and changes the hand-written imports it names, as the
old bundle failed on every upgrade. The types are written from
`server/jobRuns.ts` alone, so the build stops if that file starts importing
another; the build then has to bundle the types too.

Reverse if: Supabase's runtime fails to load or deploy an `npm:` import of
supabase-js, or a function's cold start is measurably slower than with the
library bundled; then bundle supabase-js again, through the same build, with
the version still taken from the lockfile. Or if an Edge Function needs a
`server/` file that cannot run under Deno; then that part is written for the
Edge and a parity test holds it to `server/`, the choice turned down here.

Amended (2026-12-10, Carl Sauder): the build takes code from core too, the
same way: `packages/core/src/accounts.ts`, the looked-after accounts' domain
and sign-in name and the words a refused invite is answered with, bundled
into `_shared/server/accounts.js` with its types. `_shared/accounts.ts`
stays hand-written and only hands it on, so `join`, `change-email` and
`apps/mobile/test/accountsParity.test.ts` import it where they did. The rule
had lived in `_shared/accounts.ts`, which the Web Worker imported by a path
into `supabase/functions`, and the refusal words were mapped twice, in
`join` and in the Worker's offline join; both now read core's one map, and
the Worker imports core. Like `server/jobRuns.ts`, the file imports nothing,
so its types are written from it alone. Cost: the git hooks rebuild only
when `server/`, the build script or the lockfile changes, so a change to
`accounts.ts` alone is not rebuilt at commit; the pre-push hook and the
guardrails `checks` job still fail until `npm run build:edge` is run and
committed.

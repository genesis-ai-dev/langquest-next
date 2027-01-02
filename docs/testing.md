# Testing strategy

Kind: reference

How this repo is tested, which layer a new test belongs in, and what runs
where. Decision 102 records why. The UI test suite's own manual is
[ui-test-suite/README.md](./ui-test-suite/README.md); this page is the
strategy above it.

## The shape

Tests sit in five layers. Each layer is cheaper and more precise than the one
below it, so a check goes in the lowest-numbered layer that can hold it.

| Layer | What it proves | Framework | Where | Runs |
| --- | --- | --- | --- | --- |
| 1. Unit and property | Core folds and commands, client sync, mobile models, scripts. The PLAN.md invariants as property tests. | Vitest, with fast-check for the property tests | `packages/*/test`, `apps/*/test`, `scripts/*.test.ts` | every `npm test`, pre-push, CI on every PR |
| 2. Server | SQL smokes, SQL-to-core parity (`validate_payload`, `event_privilege`), the sync integration test, a fleet scenario on simulated time | Plain SQL run by `psql` from a Node script (`scripts/db-test.mjs`); the parity check and the fleet are `tsx` scripts; the integration test is Vitest | `server/*.sql`, `scripts/db-test.mjs`, `packages/sync/test/integration.test.ts`, `scripts/fleet` | CI on every PR (fleet nightly) |
| 3. Screen models | What a screen shows for a state and a role: main button, path steps, team rows, tabs. Pure functions in `apps/mobile/src/<feature>/model.ts` and `*Model.ts`, tested with the core fixtures and `test/sessions.ts`. | Vitest | `apps/mobile/test` | every `npm test` |
| 4. End-to-end, web | A person does a job in the real app, signed in, against the local server: the release web export served by the Worker. | Playwright (Chromium) | `e2e/ui` | `@p0` on every PR; the whole suite nightly and before a store release |
| 5. End-to-end, phones | What only a phone shows: recording, permissions, backgrounding, airplane mode, hand-over, the P0 smoke set. On a Release test build. | Maestro (YAML flows) | `apps/mobile/test/maestro` | nightly on an Android emulator and an iPhone simulator (`.github/workflows/phone-tests.yml`, decision 208); before a store release, and after a change to the recorder, sync or sign-in |

Beside them:

- **Web smoke** (`e2e/web-smoke`): the release export in Chromium,
  Firefox and WebKit, checking the platform itself (storage, tabs, headers,
  sign-out). CI on every PR.
- **Lint** (`npm run lint`): what may import what (`eslint.config.mjs`,
  decisions.md 104 and 105): core imports nothing, sync only core and
  supabase-js, only `src/server` reaches Supabase, models stay pure,
  screens keep storage out, and nothing but `App.tsx` imports a screen.
  CI, pre-push.
- **Coverage** (`npm run test:coverage`): V8 coverage of layers 1 to 3 with
  thresholds for `packages/core` and `packages/sync`, which are pure and
  must stay near fully covered. The mobile screen models (`apps/mobile/src/**/model.ts`,
  `*Model.ts`) have a threshold of 88% lines (90% measured on 2026-10-15). CI fails under the threshold. On 2026-10-15 core was at 97% lines (85% branches) and sync at 97% (87%); thresholds are 95 and 95 lines, 83 and 85 branches, about two points under what is measured, so a gain is kept. Raise them when coverage rises.
- **Mutation testing** (`npm run test:mutation`): Stryker over `packages/core` and `packages/sync`,
  nightly. Coverage says a line ran; mutation says a test would notice it
  changing. Core holds the invariants, so it gets both. Baseline on 2026-10-14: 52.5%
  over all of `packages/core/src` (5,598 killed, 2,124 survived, 2,937 with no test reaching them), 7 minutes on
  7 workers; `reducer.ts` 77.2%, `passage.ts` 60.8%. By 2026-10-23 core had 20,158 mutants, hours of work
  on a CI runner, so the nightly runs it in four shards of core's files, dealt by what each costs, each with
  four workers and its own incremental file, and merges their reports into one score
  (`scripts/mutation-shards.mjs`, decision 167). On a laptop on 2026-10-26 the whole run took 31 minutes,
  `passage.ts` and `validate.ts` about ten each, and scored 56.6%. `npm run test:mutation` still runs all of core at once, on a laptop.
  From 2026-11-11 to 2026-12-04 every night scored 0% and passed: a shim in `vitest.stryker.config.ts` that
  Stryker's vitest runner 10.0 needed made 10.1's test filters match nothing, so no mutant ran a test. The
  shim is gone, and the merged score now fails the night when no mutant was killed or when it is under
  `thresholds.break` in `stryker.config.json` (68%). On 2026-12-04 a whole run on a laptop scored 71.86%
  (13,269 of 18,540 mutants killed, 3,647 survived, 1,570 with no test reaching them) in 42 minutes;
  `reducer.ts` 78.8%, `validate.ts` 73.1%, `passage.ts` 68.5%. Raise the floor when the score rises.
  From 2026-12-15 (2026-12-15-mutation-runs-over-sync-and-says-its-score) core's floor is 72% (nights had
  scored 73.3% to 74.2%), and `packages/sync` runs too (`npm run test:mutation:sync`,
  `stryker.sync.config.json`): sync's own tests, less those that need the local stack or child processes and
  the fleet, over `packages/sync/src`. A whole run on a laptop scored 72.4% (15,429 of 22,176 mutants killed,
  5,166 survived, 873 with no test reaching them) in 2 h 32 min; its floor is 68%, and it runs at night in
  eight shards, `syncClient.ts` alone in one. The ops dashboard's line for the night says each package's
  score, its change since the last night that scored it, its floor, and the files that fell 5 points or more
  (`Detail:`). Core code tested only from sync or the apps shows as a gap here: give it a core test. A mutant
  no test can kill (it means the same, or it cannot be reached) is marked on the line above it with
  `// Stryker disable next-line <mutators>: <why>`, but only when a run without the mark shows every mutant
  of those kinds on the line surviving, since the mark covers them all; one that is only slower, not wrong,
  is not marked.
- **Manual and device tests**: the specs in `docs/ui-test-suite` marked
  `Manual` or `Device`. A release candidate gets a run sheet
  (`docs/ui-test-suite/run-sheets/`), committed with its results.
- **Spec traceability** (`scripts/uiSuite.test.ts`): every spec marked
  `Auto` has a test carrying its ID in layer 3, 4 or 5, and every P0 spec is
  automated somewhere. Known gaps are listed in that test with a reason, so
  the list can only shrink on purpose.

Not used, and why:

- **Jev** (model-driven journeys judged by outcome). It drove only the web,
  its runs varied, and it could not say what a screen showed. It was shelved on
  2026-10-14 (decision 102); history keeps the harness. Agents that use the app
  as people do came back on 2026-12-31 as a weekly signal beside the tests, never
  as a gate ([app-agents.md](./app-agents.md)).
- **Detox**. Steadier than Maestro on React Native but needs native build
  configuration. Reconsidered only if Maestro's flake rate stays above a few
  percent after the fixes below.
- **Rendered component tests** (Jest with React Native Testing Library). A
  second runner. Screens here hold little logic of their own: the models do,
  and layer 3 tests them. Added only if that stops being true.
- **Screenshot comparison**. Later, once the suite is stable on the export.

## Which layer a test belongs in

Ask, in order:

1. Is it a rule about events, folds, commands or sync? Layer 1. If it holds
   "in any order" or "applied twice", it is a property test.
2. Is it about what the server accepts, refuses or derives? Layer 2.
3. Is it "role R on passage in state S sees X"? Layer 3. The role-by-passage
   matrices (PASS, NAV, MAP) live here, titled with their spec ID. One
   end-to-end test per screen then proves the model reaches the glass.
4. Does a person have to tap through it, or does it cross sync, two devices,
   the browser, or the Worker? Layer 4.
5. Does only a phone show it? Layer 5.

A test that could be in a lower layer is moved there in review.

A phone's start-up is one that looks like layer 5 and is not. A phone opens
its three databases, its file store and its first language at once, on two
connections to each database file. The web build never shows how those
connections wait on each other, because its driver runs one statement at a
time. `apps/mobile/test/phoneStart.test.ts` runs the app's own start-up code
on SQLite files in node, so a lock one connection holds against another fails
there in seconds, not on the nightly phones (the sign-in hang of 2026-12-04).

## End-to-end rules (layers 4 and 5)

These keep the suite fast enough to run and stable enough to trust.

- **The export, not Metro.** The web suite runs against `npm run export:web`
  served by the Worker (`e2e/ui-web.sh`), the build people get.
  `UI_TARGET=dev` runs it on Metro for working on a test against live code.
- **A browser, unless the test says a phone.** The web app offers nothing to
  keep for offline
  (`docs/decisions/2026-12-23-a-browser-offers-nothing-to-keep-for-offline.md`),
  so a web test of downloads, "On this device" or Ready for offline calls
  `asPhone` (`e2e/asPhone.ts`) before the page loads, and a film for phones
  does too. Only a test build answers it. A test of what people get on the web
  never does.
- **Signals, not sleeps.** A test waits on something it can observe: a
  locator, the device log, or the test-state probe the app exposes in test
  builds (`__langquestTestState`: sync idle, pending count, writes the
  screen shows that are still being saved, last pull). "Nothing left to
  send" (`expectSent`) waits for both: a tap redraws before its write is in
  the log, and a page closed then loses the write (LAN-434).
  `page.waitForTimeout` is forbidden; the hygiene test fails on one unless
  the line carries `// sleep: <why nothing observable exists>`.
- **Ask for the pass, do not wait for the clock.** A test that needs what
  the server's projection pass writes (the public listing behind Explore and
  Find your organization, Reports' stored inputs, server snapshots and their
  cuts) calls `projectionPass()` (`e2e/ui/pass-helpers.ts`) and then expects
  with the default timeout. It fires the Worker's job tick
  (`/__scheduled`) and returns when a `diag.job_runs` row for a 'projection'
  run that started after the call exists, sending the tick again every few
  seconds because a tick during a running pass starts nothing; any number of
  Playwright workers may call at once and share the run. A file calls it once
  in `beforeAll`, not in every test (each call waits for a fresh run). Do not
  call it for what the pass does not write: Inbox updates are the phone's
  own fold, and join requests and reports reach the Inbox through database
  triggers and `join_requests`, so those wait for the phone's sync, not the
  pass. `UI_PASS=direct` runs `server/projections.ts` in the test process
  instead (one at a time, locked under `e2e/results`): for a local run
  without the job container, where another checkout may share the stack and
  its Worker. Never use it in CI or beside a Worker that runs passes.
- **Audio is real time, so assert structure.** Chromium's fake microphone
  speaks in wall-clock time, and a loaded runner stretches it. A test checks
  that a length is shown (`\d+:\d\d`), how many parts there are, and that
  each part is at least a second, not that three parts last `0:1x`. Where
  the clock is the point (a note stamped about 5 s into playback), the window
  is wide enough for a slow runner and a comment says so. A setup step that
  uploads a file (`e2e/ui/blob-upload.ts`) retries a transient 5xx; an
  assertion never retries. On the phones, a shared input step may type again
  what the screen shows it lost, twice at most, and checks nothing again
  (the phone flows' item below).
- **One test, one role.** A spec that names several roles becomes one test
  per role, titled `ID role`, so each stays under about a minute, failures
  isolate, and files shard. The default timeout (`ui.config.ts`) is the
  ceiling; a test that raises it says why.
- **Enter directly.** A test that only reads a screen opens it directly,
  not by tapping through the Map: sections by their address
  (`pathTo`, `openAs(page, world, who, { path })`), and a passage record,
  which has no address (decision 58), through the entry pushed
  notifications use, exposed in test builds (`enterPassage`). Navigation
  itself is tested once per edge.
- **IDs for structure, words for copy.** Path steps, team rows, list rows,
  sheets, the search field, toggles and the tabs carry `testID`s; tests find
  them by ID and read their words. Assertions on words are for tests about
  the words, and take them from the i18n catalog, not literals.
- **Zero retries, quarantine instead.** `retries: 0` stays. A test that
  fails without a product cause is tagged `@quarantine`, runs in its own job,
  and has an owner and an issue (for a test the nightly run caught, the
  issue it opened). `scripts/ui-flakes.mjs` reads kept reports and lists
  pass rates per test. The nightly does this itself
  (`scripts/ui-flake-report.mjs`, job `nightly-flakes`): it downloads the
  `ui-web-p0-results-*` artifacts of the last 40 pull request and push runs,
  prints the tests under 95% of their runs (seen in at least 5) and keeps
  one Linear issue for them, `Nightly: the web UI tests that do not pass
  every run`, commenting when the list changes. Runs on `release/*` and `copy/*` branches are left out: they run the older code the public build was cut from, so a race main already fixed still fails there (LAN-242). A pull request that broke a
  test and fixed it later counts as failures there, so read the failing runs
  before quarantining. Run it by hand with `--dry-run` (it uses the `gh`
  sign-in). A report in which more than 15 tests failed is left out: that is
  the stack being down, not 15 flakes.
- **A red run may be the runner.** Before filing a UI failure as a product
  bug, read the job's `load/` files in the results artifact
  (`ui-web-p0-results-N`): `vmstat.log` (run queue `r` above the 4 vCPUs for
  long, `wa` disk wait, `st` steal, `si`/`so` swap), `busiest.log` (the
  busiest processes every 30 s) and `machine.txt`. A job that failed in
  "Start the local stack" with `toomanyrequests` is a registry limit, not
  the code (see "CI infrastructure" below).
- **Own world per file, no order between files.** Inside a file, tests may
  build on earlier ones only when the spec says so under "Resets".
- **Phones run the P0 smoke set and phone-only behaviour.** A test that can
  run on the web runs on the web. Maestro runs sharded across simulators
  (`--shards N`) and on a Release test build (`npm run test:ui:build`).
  The runner skips the flows a run cannot hold and prints which: flows
  tagged `voice` without `--voice` or `--mic`, `android-only` flows on iOS,
  `wrapped` flows without `--wrapped`, and `quarantine` flows (the phones'
  quarantine, with the issue beside the tag) without `--quarantine`. A
  skipped flow is not a finding; the night's report lists it as not run.
- **A driver that stops costs no flow its result.** Maestro drives a phone
  through a driver it starts there, and one start of Maestro never starts a
  second driver: when the driver stops, the flow it stopped at and every
  flow after it end with `Device became unreachable`, which says nothing
  about the app. The runner then starts Maestro again for those flows, in
  the order they first ran, at most three times, and puts their results in
  `report.xml` (`scripts/maestro-plan.mjs` `withNewDrivers`; `driver.json`
  and the run's page say where the driver stopped). This is not a retry: a
  flow that got a result, pass or fail, never runs again. A flow the driver
  stops at twice keeps "no result", so the flows after it get theirs. The
  flow the driver stopped at starts again on what its first run did on the
  test server, and its Linear issue says so when it then fails.
- **One hand answers the iPhone's notifications prompt.** When a flow (or
  Maestro's start of the app) sets notifications to `allow` or `deny`,
  Maestro's driver presses that button by itself each time it reads the screen
  with the prompt up. A press from the flow as well can land just after the
  prompt closed, on the row behind it. So a flow that answers the prompt sets
  `notifications: unset` first, and one that leaves it to the driver presses
  nothing (`apps/mobile/test/notificationPromptFlow.test.ts`, LAN-640).
- **A phone flow taps what is in the middle of the screen, once it is
  still.** While a page longer than the screen is at its top, the down arrow
  (`MoreBelow.tsx`) sits over the foot of it (off the choices, which are
  `Chip`s, but over rows and wide buttons), and a tap on the middle of a
  row there lands on the arrow, which scrolls the page instead. Maestro taps
  an element's middle, so a flow brings up a row before tapping it
  (`scrollUntilVisible` with `centerElement: true`). A page's last row can
  never reach the middle, and a centring scroll gives up on it with the row
  in plain view (Sign out on the iPhone, 2026-12-10), so for that row a flow
  scrolls to what is under it instead (`running-build`), or, with nothing
  under it, scrolls until the row is in sight and then once more (`scroll`),
  to the page's foot (`apps/mobile/test/lastRowFlow.test.ts`, LAN-744). A tap aimed at a screen that
  is still coming in can be lost, so after opening a screen a flow waits
  (`waitForAnimationToEnd`) before it taps there. A flow checks what lasts,
  not what shows for a moment: a tap can wait out a whole 9-second clip, so
  Pause may be gone before the flow looks. The first link a new
  iPhone simulator opens raises an Open box, and after Open iOS can hold the
  link for seconds or longer before the app has it, while Maestro reading the
  screen keeps SpringBoard busy. So `common/open-link.yaml` is told what the
  link's screen shows (`SHOWS`) and looks for it up to 20 times, with 5
  seconds between that do not read the screen: the phones' one fixed wait,
  with its reason on the line, as decision 102 asks. The iPhone
  reaches its test server through a public tunnel, where a request can drop, so
  `common/sign-in.yaml` presses Sign In again, twice at most, when sign-in
  says it is not connected. On the iPhone, Maestro types without checking
  that the field took the cursor, so a lost tap leaves a field empty with no
  error: Sign In then stays off, and `common/sign-in-retype.yaml` types again,
  twice at most, before the flow presses it (LAN-494). A tap on a field that
  holds text puts the cursor where it lands, and `eraseText` takes only what
  is before the cursor, so the name is typed again only when its field does
  not show it. A shared input step types again only this way (decision 102,
  amended 2026-12-17): at most twice, and only when the screen shows the
  typing was lost (the field does not hold the text, or the button that
  needs it stays off). It never runs a check, a wait for a result or a flow
  again, so a slow or wrong app still fails.

## What runs where

| When | What | Budget |
| --- | --- | --- |
| Pre-push hook | typecheck, lint, `npm test`, Edge Function bundle parity (`npm run build:edge`); none of it when `npm run guardrails` passed on the commit's files (`scripts/guardrails-passed.mjs`) | about 3 min, or under a second after guardrails |
| `npm run guardrails` | the CI `checks` job here; `--web` adds the export and its budget, `--all` the server and `ui-web` jobs | |
| PR (CI `checks`) | typecheck, lint, server calls, Edge Function bundle parity | under 10 min |
| PR (CI `unit`, `coverage`) | `npm test` in three shards dealt by weight (`scripts/unit-shards.ts`), then the coverage thresholds on the merged report | under 10 min |
| PR (CI `server`) | `db:test`, `library:seed`, `test:integration` (the sync client's, the v2 import's, and the name filter's: `scripts/wordsOut.integration.test.ts`; it fails when the stack does not answer, where `npm test` skips them) | under 15 min |
| PR (CI `web-smoke`) | the export in three engines | under 20 min |
| PR (CI `ui-web`) | `@p0` web tests on the export, in four shards of two browsers, cut by recorded duration | under 20 min |
| Nightly (CI) | the whole web suite, `@quarantine` apart; the fleet guard (`normalDay`, `membership`, `orgWeek` held to `scripts/fleet/expected.json`); Stryker on core and sync | not blocking; failures filed as issues, unassigned (`scripts/nightly-report.mjs`); the ops dashboard's Nightly tests part shows last night (decision 209) |
| Nightly (CI, `phone-tests`) | every Maestro flow but `voice`, on an Android emulator and an iPhone simulator; a PR that changes the workflow or its scripts runs the `smoke` flows | not blocking; each failure filed in Linear under LAN-210 with its screen (`scripts/phone-tests.mjs`); the ops dashboard's Nightly tests part shows the night (decisions 208, 209) |
| By hand (CI, `phone-uploads`) | a pile of waiting recordings on an Android emulator ("Thousands of waiting recordings" below); a PR that changes that test runs it | not blocking; its results are the run's artifact |
| Store release | full web suite, every Maestro flow on both phones, the run sheet | |

The PR jobs start together, so a PR waits for the slowest of them, not for
`checks` and then the rest (decision 163).
A job that needs the local stack starts it in the background, the cached
images loaded first, while it builds the web export and installs the
browsers (`scripts/ci-background.sh`, `e2e/export-web.sh`).

### CI infrastructure (decision 102, amended 2026-10-20)

- **Sharding.** `ui-web` runs four shards with `UI_WORKERS=2` each. Playwright's
  `--shard` splits by test count, which is not time, so
  `scripts/ui-shards.mjs <n> 4 --tag @p0` deals spec files largest first by
  their seconds in `scripts/ui-shard-weights.json` and the job passes those
  files to Playwright. A file not in the table weighs the median. Refresh the
  table when the suite has changed a lot: download the `ui-web-p0-results-N`
  artifacts of a few runs into one folder per artifact named `<run>-<n>` and
  run `node scripts/ui-shards.mjs weights <folder> > scripts/ui-shard-weights.json`.
  `uiShards.test.ts` holds that every file is in exactly one shard and the
  four are within a fifth of each other.
- **Registries.** ECR Public (the Supabase CLI's images) and Docker Hub (the
  job container's base image, wrangler's egress image) ration anonymous
  pulls per IP address, which a hosted runner shares. A start the registry
  turned away is retried (`scripts/ci-retry-pull.sh`), and the Supabase CLI
  falls back to the same images on `ghcr.io`. `server` and the nightly jobs
  also restore the images from `actions/cache`, and on main save them when
  the cache was not an exact hit (`.github/actions/docker-images`,
  `scripts/ci-docker-images.sh`; the key is the Supabase CLI version and
  `supabase/config.toml`); the browser jobs pull, which was faster than
  loading the archive (decision 164). The
  repository secrets `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`, when set,
  sign in to Docker Hub for a higher limit; nothing requires them. Every job
  that pulls Docker Hub's images first points the runner's Docker at
  Google's copy of Docker Hub, `mirror.gcr.io`, and restarts it, so that
  wrangler's build reads it too (`scripts/ci-docker-images.sh mirror`;
  `ui-web` runs it as its own step, before anything starts a container).
- **The job container.** `wrangler dev` builds the job container's image when
  Playwright starts it. Every shard waited 51 s for that (the median,
  2026-12-10), most of it for system packages to install. `ui-web` builds
  that part ahead, in the background beside the stack
  (`scripts/ci-docker-images.sh layers`); Docker keeps the layers, so
  wrangler finds them done.
- **Downloads.** The browsers come from a cache, of another runner image when
  this one's has none yet, and from the network when those do not start
  (`.github/actions/playwright`). A Gradle plugin or the Android NDK that did
  not come is asked for again (`scripts/ci-retry-download.sh`). A page that
  lost a file of the app's code because the runner's network changed under it
  is loaded again (`loadApp`, `e2e/ui/support.ts`).
- **Cache space.** A repository's caches may take 10 GB; past that GitHub
  drops the oldest. One that a pull request saves is read by that pull request
  alone, so the big ones (images, browsers, Gradle's, Xcode's) are saved on
  main only. `android-native` reads the Gradle cache that the nightly phone
  tests save, and `ios-native` what Xcode compiled in the nightly run.
- **Copies.** A copy onto a release branch runs `checks`, `unit`, `coverage`
  and, when its files need it, `ui-web`: that branch ships only the phone
  app's JavaScript (decision 155, amended 2026-12-11).
- **Ports.** The stack's ports (54420 to 54429) lie in the range Linux hands
  out to outbound connections, and a start pulling a dozen images could
  find one taken ("address already in use", run 39490187431). Each job
  reserves them before the stack starts (`scripts/ci-reserve-ports.sh`), and
  the retry script retries that error too.
- **Load.** Each UI job logs `nproc` and `free -m` and samples `vmstat` and the
  busiest processes (`scripts/ci-load.sh`) into its results artifact.
- **The bundle budget fails one job.** Only `web-smoke`'s production export
  holds the JavaScript budget in CI; the `ui-web` shards build the smaller
  development export with `NO_WEB_BUDGET=1`, so a bundle over it fails one
  job, and the shards still say whether the tests pass (decision 150,
  amended 2026-12-04).
- **Concurrency.** A pull request or push run is cancelled by a newer one for
  the same ref; the scheduled and manual runs are a group of their own and
  neither cancel nor are cancelled.

## Running each layer here

| Layer | Command |
| --- | --- |
| 1 and 3 | `npm test` (about 10 s); `npm run test:coverage` with the thresholds |
| 2 | `npm run db:test`, `npm run test:integration` (Docker, local stack); `npm run fleet:guard` (no stack) |
| 4 | `npm run db:start`, then `npm run test:ui:web`; one file: `npm run test:ui:web -- e2e/ui/<file>` |
| 5 | `npm run test:ui:build -- --platform ios --device <simulator udid>` (Android: `--platform android --device <AVD name>`), then `npm run test:ui:phone` (`-- --platform android`) |
| Beside them | `npm run lint`, `npm run test:web-smoke` (web smoke), `npm run test:mutation`, `npm run test:mutation:sync` |

Two things these leave behind can pass for current:

- **The phone build.** `test:ui:phone` runs the build installed on the
  device, with its JavaScript inside, not this checkout's code. Rebuild with
  `test:ui:build` after pulling or changing app code, or the flows test old
  code and fail on what changed since.
- **The local stack.** It serves the Edge Functions of the checkout that
  started it. Started from a worktree that is later removed, every function
  call fails (`failed to determine entrypoint` in the edge runtime's log).
  `npm run db:stop`, then `npm run db:start` from the checkout you are in.

From a worktree, the local stack is shared with every other checkout on
the machine, and two parts of it belong to the checkout that started them:

- **Push delivery's secret.** Each checkout makes its own, in its
  git-ignored `supabase/functions/.env`. The Edge runtime reads the one of
  the checkout that started the stack, and `npm run db:start` writes this
  checkout's into the database's Vault (`scripts/local-db.mjs`). So after a
  `db:start` from another checkout, the push job's calls are refused until
  the stack is stopped and started from one checkout. A worktree with no
  secret yet restarts the stack itself, under any other session using it.
  Push delivery only: the projection pass runs in the job container under
  `web:dev` (decision 148) and reads no Edge secret.
- **The Worker on :8787.** It serves the export of the checkout that
  started it, and `db:start`, `dev` and the UI suite reuse whatever
  already answers there. Run the UI suite on your own port, so Playwright
  exports and serves this checkout:
  `EXPO_PUBLIC_API_URL=http://localhost:8797 UI_PORT=8797 npm run test:ui:web -- --grep @p0`.
  Never stop another session's Worker.

## Thousands of waiting recordings

A translator can come back from weeks with no signal with tens of thousands
of recordings that wait to upload (LAN-58). Three tests play it, each closer
to life and slower than the one before:

| Command | What is real | What is not |
| --- | --- | --- |
| `npm run bench:uploads -- 50000` | the language session on SQLite | the server, the connection, the files, the time |
| `npm run bench:uploads:server -- 500` | also the server, the Worker, the files, the time | the phone; the connection is made slow (`e2e/uploads/slowLink.ts`) |
| `npm run test:uploads:phone -- 20000` | also the app as built, on an Android emulator | the phone's hardware; the connection, as above |

The recordings are dated 500 a day, day after day until yesterday, as weeks of
work are: the server takes at most 20,000 events an account dates any one day
(decision 169), and refuses the rest.

The last one signs the app in, puts the recordings where the app keeps them,
and lets the signal come back. The connection goes away every 5 minutes for
30 seconds, in the middle of files, and the app is closed and opened every 15.
It passes when the server's own log has every recording once and the app never
stopped by itself, and keeps a timeline of the files, the app's memory and its
processor time. Its report says which events the phone still holds back, and
the server's reason. It ends when nothing arrives for 15 minutes. It runs on GitHub: the workflow `phone-uploads`, by hand, with
the number of recordings.

## Adding a test

- Layer 1 to 3: beside the code's existing tests, titled with the spec ID
  when it implements one. They run in UTC on every machine
  (`vitest.config.ts` sets `TZ`), as on CI and in cloud threads. A test of
  a local date or time is a test of UTC's.
- Layer 4: a `test('ID title @p0', …)` in the area's spec file, using the
  helpers in `e2e/ui/support.ts`. Run the file alone first:
  `npm run test:ui:web -- e2e/ui/<file>`.
- Layer 5: one flow per ID in `apps/mobile/test/maestro/flows`, tagged.
- Every automated spec keeps its line in `docs/ui-test-suite` and its `Run`
  value says which layer holds it (`Auto`, `Auto (model)`, `Device`,
  `Manual`).

## Where it stands

Measured on 2026-10-14, after decision 102 landed, on a MacBook with the
local stack (4 Playwright workers):

| | Before | After |
| --- | --- | --- |
| Unit, property and model tests (`npm test`) | 1,406 in 4.6 s | 1,365 in about 5 s (the matrices moved down are fewer, broader tests; the fast-check properties replaced fixed shuffles) |
| Web UI tests | 537, no automatic run, 18.8 min for the passage-record file alone | 666 (one role per test), 654 passed, 5 open, 7 skipped, 12.9 min for the whole suite; median test 1.2 s, 90th percentile 6.4 s |
| Fixed waits in the web suite | 86 sleeps, 121 raised ceilings | 31 sleeps, each with its reason; 8 ceilings, each with its reason |
| `testID`s in the app | 13 | 33: path steps, team rows, rows, sheets, search, toggles, tiles, menus |
| Coverage | not measured | core 95% lines (threshold 93), client 90% (threshold 88) |
| Mutation score, core | not measured | 52.5%, 7 min |
| CI | unit, server, web smoke | plus `@p0` web UI tests on every PR; whole suite, fleet and Stryker nightly |

The five open tests were test bugs, fixed after that run (a response read
after navigation, three reads before a draw, a book past the first page of
a list, a join request that only the once-a-minute Inbox count fetches).
MOD-016 and MOD-020 failed once each in later runs under load and are the
first candidates for a look, with `scripts/ui-flakes.mjs` over the kept
reports.

Phone flows were not re-run on devices that day: the runner's sharding and
microphone options were checked for their arguments only. The CI jobs were
written but had not run on GitHub yet. Those are the first things to do
before trusting either.

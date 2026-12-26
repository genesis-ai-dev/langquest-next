// The research team's topics (docs/research-team.md). Plain data, no packages.
//
// Each topic has its own team (scripts/research-run.mjs): a lead (Opus) plans the topic's day, the topic's
// scouts work side by side, one on each part, and the lead checks their notes and writes the topic's
// report. The topic's model is its scouts' model.
//
// `every`: 'sun' to 'sat' once a week; '<day>-even' and '<day>-odd' every two weeks, on that day of even or odd
// ISO weeks; 'asked' only when a person starts it. The research runs each Sunday, and only for lost work, privacy
// and security (Caleb Koster, 2026-12-26: docs/decisions/2026-12-26-teams-first-and-less-work-for-a-person.md). Haiku
// reads and sorts long lists (release notes, rules); Sonnet
// judges (does a hole reach our code, can work be lost). `minutes` is a scout's time at most. `parts` are
// what the scouts split: one scout for each part, unless the lead's plan joins or skips parts.
// apps/admin/src/researchTeam.ts draws the same list; scripts/researchTeam.test.ts holds the two together.

/**
 * What may become an issue, for every topic that runs by itself and for the search for the same mistake in other places
 * (`every` other than 'asked'): each issue costs a fix, its checks and often a person's time.
 */
export const MAY_FILE = 'Recommend an item only when it can make a person lose work, show private data to someone who must not see it, or open a security hole. Give each other thing you find the decision "watch": the team keeps it, and files no issue.';

export const BEATS = {
  security: {
    title: 'Security holes', every: 'sun', model: 'sonnet', effort: 'high', minutes: 22,
    asks: 'Which known holes (CVE, GHSA, OSV) touch a package or tool that we ship or build with, and does each one reach our code?',
    parts: [
      'The holes in facts.md in packages that ship: in the app (phones and web), in the Worker (apps/web/worker) and in the server jobs (server, supabase/functions).',
      'The holes in facts.md in packages that run only in the build, the tests or GitHub Actions; and new advisories of the last 8 days for our main stack that OSV may not have yet.'
    ],
    brief: `1. Read "Known holes" in facts.md. For each one, find how the package gets in (its "via" path) and where it runs: in the app (phones and web), in the Worker (apps/web/worker), in the server jobs (server, supabase/functions), only in the build or the tests, or only in GitHub Actions.
2. Judge whether our code can reach the hole: read the advisory (WebFetch), then grep our code for the function or option it names. A hole in a test tool that runs only in GitHub Actions and that nothing outside can call is low. A malicious package (an OSV id MAL-...) is critical: say it first.
3. Find the fix: the first fixed version, and whether it is on the same major version or needs a major step. A package change is always action "ask". Several advisories with one fix are one item, tagged with the worst advisory's id.
4. Search the GitHub Advisory Database for holes of the last 8 days in our main stack that OSV may not have yet: Expo, React Native, React, @supabase/supabase-js, Supabase Auth and Storage, PostgreSQL, Cloudflare Workers (wrangler, workerd).`
  },
  versions: {
    title: 'New versions', every: 'asked', model: 'haiku', effort: 'medium', minutes: 18,
    asks: 'Which packages and tools that we use have a new version, what changed in it, and should we take it now, later or never?',
    parts: [
      'Packages with a new version on the same major version: read the release notes of each.',
      'New major versions (one item for each family), and GitHub Actions and tools that are far behind.'
    ],
    brief: `1. Read "Packages with a new version" in facts.md. For each one on the same major version, read its release notes (its GitHub releases page or changelog). Look for security fixes, fixes to what we use (grep our code for the package) and breaking changes.
2. Recommend a step on the same major version only when it fixes something that touches us. Say "reject" when nothing in it is for us. A package change is always action "ask".
3. For a new major version (the Expo SDK, React Native, TypeScript, vitest, wrangler and others), write one "ask" item for each family: what it brings us, what it costs (breaking changes, a new store build) and when to do it.
4. Read "GitHub Actions" and "Tools" in facts.md: an Action or tool far behind is an "ask" item, because workflows wait for a developer.`
  },
  packages: {
    title: 'Package health', every: 'asked', model: 'haiku', effort: 'medium', minutes: 18,
    asks: 'Is each package that we depend on still kept up? Look for deprecated, abandoned, far-behind, unused, doubled and heavy packages.',
    parts: [
      'Deprecated, abandoned (no change in 18 months) and far-behind (2 or more major versions) packages.',
      'Unused, doubled and heavy packages: grep the code for each import.'
    ],
    brief: `1. Read "Direct dependencies" in facts.md. For each package, check: deprecated (the registry says so), not changed for 18 months or more, 2 or more major versions behind, not used any more (grep the code for its import), or heavy for the web build when a small import would do.
2. Write one item for each real problem, with the fix: remove it (unused), replace it, or step it up. A package change is always action "ask".`
  },
  offline: {
    title: 'Offline and sync safety', every: 'sun', model: 'sonnet', effort: 'high', minutes: 24,
    asks: 'Where can a person lose work, or the app hang, after months offline, on a 2 GB phone, or with a big language?',
    parts: [
      'The phone side of sync: packages/sync/src (the outbox, uploads, downloads, the event store) and apps/mobile/src/storage and apps/mobile/src/sync.',
      'The server side of sync: apps/web/worker and validate_payload and event_privilege in supabase/migrations.',
      'Big languages and small phones: memory and disk on a 2 GB phone, a full disk, months offline, an app update in the middle of an upload.'
    ],
    brief: `1. Read PLAN.md section 4 (the invariants) and .agents/skills/event-sourced-sync/SKILL.md. Never recommend what breaks an invariant or a decision in docs/decisions.
2. Read the code of your part where failures hurt most.
3. Look for concrete risks: a network call with no time limit, an error caught and dropped, an upload that can repeat or be lost halfway, a read of a whole language into memory, a step that leaves the phone stuck when the disk is full.
4. Write an item only for what you can show with the exact lines and why it fails. A defect you proved is action "fix" when the change is small and outside sync and the server; anything in sync, the server or an event's shape is action "ask".`
  },
  'code-security': {
    title: 'Code security', every: 'sun-even', model: 'sonnet', effort: 'high', minutes: 22,
    asks: 'Did the code of the last 2 weeks open a hole, or send what a person wrote where it must not go?',
    parts: [
      'Database functions, grants and tables changed in the last 15 days (supabase/migrations).',
      'Worker routes, edge functions, server jobs and the ops dashboard changed in the last 15 days (apps/web/worker, supabase/functions, server, apps/admin/src).'
    ],
    brief: `1. Read "Changed in the last 15 days" in facts.md, then each changed file of your part.
2. For each database function: is it security definer with search_path = ''; does it check the caller; is execute revoked from public and anon and granted only where it must be; does each new table have row level security?
3. For each route of the Worker: does it check who calls; does it put a key, a token or what a person wrote in a log, a reply or GitHub; does it check the size of what it reads?
4. Diagnostics (packages/sync/src/diagnostics.ts) record counts and codes only, never content: check that no change breaks this.
5. Write an item for each hole, with the lines. A clear, small fix in apps/admin/src or apps/mobile/src is action "fix"; a change of who may see or do what is action "ask". Never write a working attack: say what is wrong and where.`
  },
  speed: {
    title: 'Performance', every: 'asked', model: 'sonnet', effort: 'high', minutes: 22,
    asks: 'What makes the app, the sync or the server slower, bigger or more costly than it needs to be, and which change makes the biggest difference?',
    parts: [
      'The phone and the web app: slow screens, renders that redo heavy work, long lists, heavy imports, the web build budget (scripts/web-budget*), app start time.',
      'Sync and the database: the functions each screen and the sync call most, queries that read whole tables, run once for each row or miss an index, the first download of a big language.',
      'The Worker, the server jobs and GitHub Actions: slow routes, jobs that run when nothing they test changed, missing caches, and the limits and bills of Supabase, Cloudflare (Workers, R2) and EAS.'
    ],
    brief: `1. Read the code of your part. Start from what people use each day: recording, the map, review, sync.
2. For each slow or costly path, show the exact lines and say why it is slow (work done again, a read of everything, a wait in a loop, a big import).
3. Give an estimate for each saving: seconds, MB, minutes or dollars a month. A saving with no estimate is "watch".
4. A small, clear change in our own code that tests cover is action "fix". A change to sync, the server, an event's shape, the database or a package is action "ask".`
  },
  platform: {
    title: 'Store and platform rules', every: 'asked', model: 'haiku', effort: 'medium', minutes: 18,
    asks: 'Which rule, deadline or end of support from Apple, Google Play, Expo, Supabase, Cloudflare or GitHub touches the app in the next 6 months?',
    parts: [
      'Google Play and Apple: rules and deadlines in the next 6 months, and the answers in docs/play-store-declarations.md and docs/app-store-declarations.md.',
      'Expo, Supabase, Cloudflare and GitHub Actions: ends of support, deprecations and price changes in the next 6 months.'
    ],
    brief: `Search the official pages (WebSearch, WebFetch) for rules, deadlines and ends of support in the next 6 months:
- Google Play: the target API level deadline, policies on data safety and on content.
- Apple: the Xcode and SDK version that uploads need, privacy manifests, account deletion.
- Expo: the support window of the SDK the app is on (the version of expo in apps/mobile/package.json), deprecations in the newest SDK.
- Supabase: Postgres version, Auth and Storage deprecations, price changes. Cloudflare: Workers and R2 changes.
- GitHub Actions: runner images, the Node version actions run on.
Read docs/play-store-declarations.md and docs/app-store-declarations.md: say when a new rule makes an answer there untrue.
Write an item for each one with its date ("deadline") and what we must do. Say "reject" in one line for a rule that does not touch us.`
  },
  alternatives: {
    title: 'Better packages', every: 'asked', model: 'sonnet', effort: 'medium', minutes: 20,
    asks: 'Is there a more reliable, safer or lighter package for something that we use, and is the move worth its cost?',
    parts: [
      'The app\'s packages: audio, storage, navigation, translations (apps/mobile/package.json).',
      'The Worker\'s, the server\'s and the tests\' packages (the root package.json, apps/web, server).'
    ],
    brief: `1. Take the main jobs a package of your part does for us.
2. For each one, search for a newer, more reliable, safer or lighter package that many people use now. Compare maintenance, size, security record, and how much of our code a move touches.
3. Most moves are not worth it: say "reject" with the reason. Recommend (always action "ask") only a move with a clear gain over its cost.`
  },
  'supply-chain': {
    title: 'Supply chain and licenses', every: 'asked', model: 'haiku', effort: 'medium', minutes: 18,
    asks: 'Can a package or a GitHub Action that we use change under us or be taken over, and does each license fit?',
    parts: [
      'Install scripts and licenses: "Install scripts" and "Licenses" in facts.md.',
      'GitHub Actions pins, and changes of maintainers of the 15 packages that matter most to the app.'
    ],
    brief: `1. Read "Install scripts" in facts.md: each package there runs code when it is installed. Is each one known and needed?
2. Read "GitHub Actions": each Action should be pinned to a commit. A third-party Action pinned by a tag is an "ask" item.
3. For the 15 packages that matter most to the app (expo, react-native, @supabase/supabase-js and the others in apps/mobile/package.json), check on the registry page that the maintainers did not change in the last 90 days.
4. Read "Licenses": a package in the app with a license that does not fit an app in the stores (GPL, AGPL, none) is high.`
  },
  // Caleb, 2026-12-11: "add a performance improvement scout, a test coverage scout, and a Separation of
  // Concerns/Dead code scout ... each topic should really have its own agentic team similar to prayer
  // robin." Performance is the topic `speed` above (its id stays, so earlier items keep their topic).
  // The topics after these two come from prayer-robin's research team.
  tests: {
    title: 'Test coverage', every: 'asked', model: 'sonnet', effort: 'medium', minutes: 22,
    asks: 'Which code that people depend on has no test, or tests that would not catch a real mistake, and which test should come first?',
    parts: [
      'packages/core and packages/sync: the reducer, validation, sync and storage.',
      'apps/mobile/src and apps/admin/src: logic and screens with no test.',
      'server, apps/web/worker and supabase/migrations: routes, jobs and database functions with no test or smoke check (server/*Smoke.sql).'
    ],
    brief: `1. Read "Source files that no test names" in facts.md (a hint, not proof: a test can reach a file through another file), then the tests of your part (packages/*/test, apps/*/test, scripts/**/*.test.ts, e2e) and vitest.config.ts.
2. Rank by risk: code that can lose a person's work, give the wrong access, or break sync comes first; a screen with no logic comes last.
3. For each gap, name the exact function and the case that no test covers (an empty list, a failed upload, a second try, an old event), and say what mistake would go through today.
4. Also look for tests that cannot fail: a test that asserts nothing, or mocks the thing it tests.
5. A test the fix team can write in one file with the tools we have is action "fix": describe the test in "found". A change to how tests run (a new tool, a new job) is action "ask".`
  },
  cleanup: {
    title: 'Separation of concerns and dead code', every: 'asked', model: 'sonnet', effort: 'medium', minutes: 22,
    asks: 'Which code is dead, copied, or does the job of another part, and which cleanup is worth it with no change in what the app does?',
    parts: [
      'Dead code: files, exports and branches that nothing uses. Start from "Source files that no other file imports" in facts.md.',
      'Separation of concerns: a module that does the job of another part, or imports what apps/mobile/AGENTS.md and the package READMEs forbid; screens that hold logic that belongs in packages/core or packages/sync.',
      'Copies of the same logic in two or more places, and very long functions that do several jobs. Start from "Biggest source files" in facts.md.'
    ],
    brief: `1. Read README.md, apps/mobile/AGENTS.md and the README of each package your part touches: they say what each folder owns and what it may import.
2. Prove each item: grep for every use of a thing before you call it dead (an entry point, a script that a workflow runs, a dynamic import or a test can be its only use). Show copies side by side with their lines.
3. For each item, check which tests cover the code (grep the tests for its name).
4. Action "fix" only when the change is small (about 200 lines at most), changes nothing that people see, touches no migration, no event's shape, no sync and no public name, and tests cover the code. Say "No change in what the app does." in "found". A bigger move is action "ask"; a cleanup not worth its risk now is "watch".`
  },
  react: {
    title: 'React patterns', every: 'asked', model: 'sonnet', effort: 'high', minutes: 22,
    asks: 'Where does the app\'s React code use a pattern that causes bugs or slow screens: effects with wrong dependencies, state that copies props, missing keys, updates after a screen closes, renders that redo heavy work?',
    parts: [
      'Files changed in the last 15 days under apps/mobile/src (see facts.md).',
      'The screens people use most: recording (apps/mobile/src/recording), the map (map), review (reviewing) and the passage (passage).'
    ],
    brief: `1. Read apps/mobile/AGENTS.md and .agents/skills/react-native-best-practices/SKILL.md, then the files of your part.
2. Look for: a useEffect with missing or wrong dependencies; state that copies a prop and goes stale; a list item with no key or an index key in a list that changes order; a state update after the screen closed or after an await with no check; a timer, listener or subscription with no cleanup; heavy work in render with no useMemo where it matters; a new object or function in a prop that makes a big list render again; a hook inside a condition.
3. Prove each one with the exact lines and say what a person sees (old data, a flicker, a slow scroll, lost input). Do not report style that changes nothing.
4. A pattern that causes a bug you can show is kind "bug", action "fix" when the change is small. A pattern with no bug yet is "watch". A change of how the app is built (a new state library, a new list) is "ask".`
  },
  'pen-auth': {
    title: 'Pen test: sign-in and access', every: 'sun-even', model: 'sonnet', effort: 'high', minutes: 24,
    asks: 'Can a person sign in as someone else, keep access after it should end, or see or change what another person, organization or language owns?',
    parts: [
      'Sign-in, sessions, account deletion and invites: supabase/functions (sign-in-code, join, send-invite, password-reset, change-email, v2-sign-in), supabase/config.toml, apps/web/worker.',
      'Access in the database: row level security, security definer functions, event_privilege and validate_payload in supabase/migrations (the newest definition of each function wins). Can a member act as an admin, or read another organization\'s or language\'s work?'
    ],
    brief: `This is a pen test that you do by reading the code. Never call the live app, the database or a web address of LangQuest.
1. Read PLAN.md section 4 and the files of your part.
2. Sign-in: can a person get a session for another person's account (codes: length, expiry, tries, reuse)? Does deleting an account or leaving an organization end the access?
3. Access: for each table, is row level security on, and does each policy check the caller? For each security definer function that anon or authenticated can execute: does it check the caller and the caller's role? Can a member act as a coordinator or an admin?
4. Invites: can an invite code or link be guessed, used twice, used after it ends, or used to join another organization?
5. Write an item for each hole with the exact lines. Say what is wrong and where; never write the steps of an attack. Severity "critical" when a stranger can read or change a person's work now. A small, clear fix outside the database is action "fix"; a change of who may see or do what, or any database change, is "ask".`
  },
  'pen-server': {
    title: 'Pen test: Worker and server', every: 'sun-odd', model: 'sonnet', effort: 'high', minutes: 24,
    asks: 'Can a person send the Worker, the edge functions or the server jobs input that they do not expect: injection, too-large bodies, too many calls, forged calls, a fetch of an address they choose?',
    parts: [
      'The Worker\'s routes (apps/web/worker): who may call, input checks and size limits, the OIDC door of the agents, uploads of blobs.',
      'Edge functions and server jobs (supabase/functions, server): injection into SQL, a shell or HTML; a server-side fetch of a chosen address; calls that send email or cost money with no limit.'
    ],
    brief: `This is a pen test that you do by reading the code. Never call the live app, the database or a web address of LangQuest.
1. Read the files of your part, with the shared code each one uses.
2. Input: does each route check the size and the shape of its body, and the type of each field? Is any text put into SQL, a shell command, an HTML email or a URL with no escape?
3. Callers: does each route that needs a caller check one, and compare tokens in constant time? Does a route trust an id or a role that the phone sends?
4. Abuse: which calls can a person make many times to send emails, fill storage or cost money? Is there a limit?
5. Write an item for each hole with the exact lines. Never write the steps of an attack. A small, clear fix is action "fix"; a change to who may call, or to the server's behavior for people, is "ask".`
  },
  'pen-web': {
    title: 'Pen test: website and ops dashboard', every: 'sun-odd', model: 'sonnet', effort: 'high', minutes: 22,
    asks: 'Can a web page, a link or a stored text attack the web app, the website or the ops dashboard: script injection, open redirects, deep links, public files, missing security headers?',
    parts: [
      'The ops dashboard (apps/admin/src): does every value go through an escape before it goes into the page; does every link from data start with https; does the server check who may see each page?',
      'The web app and the website (apps/web/worker pages, the web build of apps/mobile): headers (Content-Security-Policy, frame-ancestors, Strict-Transport-Security), deep links and redirects after sign-in, public storage files.'
    ],
    brief: `This is a pen test that you do by reading the code. Never call the live app, the database or a web address of LangQuest.
1. Read the files of your part.
2. Script injection: does a page put text from people, the database, a URL or an agent into the page with no escape?
3. Links: can a link or a deep link send a person to another site, or run an action that they did not choose?
4. Headers and storage: what headers does each page send; which storage buckets are public, and can a person list or guess another person's files?
5. Write an item for each hole with the exact lines. Never write the steps of an attack. A small, clear fix is action "fix"; a change that people see is "ask".`
  },
  'data-safety': {
    title: 'Data safety', every: 'sun-even', model: 'sonnet', effort: 'high', minutes: 22,
    asks: 'Where can production data, backups, keys or what a person recorded be lost, leaked or damaged: migrations that drop data, deletes with no limit, words in logs, no tested backup, jobs with too much access?',
    parts: [
      'Migrations and the scripts that run them: drop, truncate, a delete or an update with no where, a change of type that can cut data; and what the repository says about backups and a tested restore.',
      'Jobs, agents and logs: which workflows, scripts and agents can write to production; do logs, diagnostics, Linear issues or GitHub keep what a person wrote or recorded, an email or a token?'
    ],
    brief: `Read; never call the live database or a web address of LangQuest, and never read keys or environment variables.
1. Read docs/production-reads.md, .agents/skills/infrastructure-as-code/SKILL.md and the files of your part (supabase/migrations of the last 15 days first, .github/workflows, scripts).
2. For each risk, show the exact lines and what can go wrong, and for whom.
3. Event-sourced data is never deleted by design (PLAN.md section 4): a change that deletes or rewrites events is critical.
4. Severity "critical" for data that can be lost or leaked now. A small, clear fix is action "fix"; a change that costs money, needs a hosted setting or changes the database is "ask".`
  },
  privacy: {
    title: 'Privacy promises', every: 'sun-odd', model: 'sonnet', effort: 'high', minutes: 22,
    asks: 'Which data does the app collect now (code, database, services that get it) that the privacy policy or the store answers do not list, or list wrongly?',
    parts: [
      'What the app collects and sends: the tables and columns about a person (supabase/migrations), what diagnostics and crash reports send (packages/sync/src/diagnostics.ts), the permissions and SDKs in apps/mobile/app.json or app.config, and each outside service that gets data.',
      'What the promises say: docs/play-store-declarations.md, docs/app-store-declarations.md and the privacy page (https://next.langquest.org/privacy, in apps/web/worker). Look also the other way: a promise the code does not keep.'
    ],
    brief: `Read; never call the live app or the database, and never read keys or environment variables.
1. Read "Changed in the last 15 days" in facts.md first: new data comes with new code. Then the files of your part.
2. Compare: for each piece of data, is it in the policy (what and why) and in each store answer, with the right type and purpose? Does the policy say how long we keep it and how a person deletes it, and does the code do that?
3. Write one item for each gap, with the exact lines of the code and of the promise. Kind "risk". Severity "high" when we collect or share data that a promise says we do not; "medium" for data missing from a list; "low" for wording.
4. A store answer is changed by a person in a console: action "ask", with the exact Play Console or App Store Connect field and value. A wrong line in docs/*-declarations.md that names data the code already collects is action "fix".`
  },
  'plain-words': {
    title: 'Plain words', every: 'asked', model: 'sonnet', effort: 'medium', minutes: 20,
    asks: 'Which dashboard cards, app words or emails use an inside word with no plain words, or leave the reader with no clear next step (wait, or do what)?',
    parts: [
      'The ops dashboard and its agents\' words: docs/card-words.md, scripts/card-words.mjs, the prompts and skills that write cards (.agents/skills), and apps/admin/src.',
      'App words and emails: apps/mobile/src/i18n/en.json, apps/web/worker/i18n/en.json and apps/invite-email/src/i18n/en.json. The app has no explanatory text by design: look for wrong, unclear or inside words, not for missing help text.'
    ],
    brief: `1. Read docs/card-words.md (the rules for dashboard words) and the files of your part.
2. Find words that a reader cannot understand without inside knowledge, two names for one thing, and places that do not say whether the reader must wait or act.
3. The cause of a bad card is almost never the card: it is the rule an agent was told, or the code that writes default lines. Name the exact rule or line.
4. Write one item for each cause, not for each word, with the exact lines. Action "fix" for a word change that keeps the meaning (in the app: en.json only; translations follow) and for a rule in an agent's prompt; "ask" when the fix changes what a screen does.`
  }
};

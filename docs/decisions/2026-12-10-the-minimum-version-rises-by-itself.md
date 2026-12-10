# The lowest version that may still sync rises by itself, 21 days after a store version goes live, and waits at a build that needs a newer iOS or Android

Date: 2026-12-10 · By: Carl Sauder · Status: accepted

Reason: decision 151 said the release pipeline raises the minimum app
version every three weeks, and decision 204 sized an old reducer's
snapshot copies (45 days) on that cycle, but nothing raised it:
`server_config.min_version_ios` and `min_version_android` stayed '0'
(154, "raised only on purpose"). So nothing ever asked people to take a
store update, `npm run server-calls` kept every build from the numbers
set by hand in `apps/mobile/store-builds.json`, and no old server call
could be removed. Carl chose (2026-12-10) to build 151's rule, worked out
in the database rather than written by a job: `public.version_floor()`
(migration `20261210200000_version_floor.sql`) gives each platform's floor
as the newest version in `app_releases` that has been live for
`server_config.min_version_after_days` (21) days, or the floor set by
hand when that is higher. `app_versions()` returns it as `min_version`,
so every build that has 154's gate already obeys it. Nothing has to run
on time, and the floor only rises. It is per platform, not "on both
stores" as 151 put it: each platform's build takes the time of its own
rebuild as its version (157), so the two stores never share one.

- The days count from no earlier than `min_version_days_from`, the time
  the migration ran, so a build live for months when this began becomes
  the floor three weeks later, not at once.
- The app gives the date first, from the first time it hears of it.
  `app_versions()` also returns the version that becomes the floor next,
  and when. Once that floor passes a phone's version, the "New version
  available" bar says "Update by <date> to keep getting your team's work",
  so a phone that reaches the server only now and then still learns the
  day three weeks ahead. In the last week the bar has no close button
  (`src/appVersion/appVersionModel.ts`, `due`). The phone saves the
  server's answer, so it shows the bar offline too; but only the server's
  answer moves a phone below the floor, never the phone's own clock.
- Below the floor, downloads stop on the third day the phone has reached
  the server since it was told (`GRACE_DAYS`, counted by the phone's own
  date and kept on the phone, `app-versions:below-days`). Until then a bar
  says "Update now to keep getting your team's work", with Update and no
  close button, and downloads go on (`grace`). Carl chose (2026-12-10) to
  count days with a connection, not days on the calendar, for phones at
  the edge of coverage: one short connection, or a week offline, is not
  what stops a phone, and one that was offline for all three weeks gets
  the bar before it is stopped. Once stopped, nothing changes from 154:
  the phone sends its own work and delivers its teammates', and only
  downloads stop.
- The floor never rises to a build that needs a newer iOS or Android than
  a build below it: a phone on the older OS could not install it, and would
  never receive its team's work again. The store check records the oldest
  OS each live version runs on (`app_releases.min_os`, from Apple's lookup
  or App Store page and from Play's page, `apps/web/worker/storeReleases.ts`).
  Every build recorded before needs iOS 16.4 and Android 7.0 (Expo SDK 57
  and 58, React Native 0.86 and 0.88). At such a build the floor waits, the
  ops dashboard says so (`version-floor-held`, from
  `diag.ops_version_floor()`), and a person raises the platform's
  `min_version_*` past it in a migration once few phones run the older OS.
  From there it rises by itself again. The dashboard also counts the phones
  heard from this week that the floor passes within a week
  (`version-floor-soon`).
- `npm run server-calls` reads each platform's floor from production's
  Worker (`GET /api/version-floor`, public, since store versions are) and
  each build's version from EAS. A build below its floor no longer counts
  as supported, so a call that only such builds make may go (151). When the
  route cannot be read, every build counts, as before.
- Turned down: a scheduled job writing `min_version_*` (it can miss a run,
  and it would be a second writer of a setting people also set by hand);
  Google Play's In-App Updates immediate flow (154: it sends device details
  whatever the person chose, and iPhones have nothing like it); and waiting
  at every build that raises the OS with no way past (the floor would never
  rise past an Expo upgrade).

Partly supersedes 154 ("'0' today, raised only on purpose"), and amends
151. Caleb should see this, since 154 is his entry.

Reverse if: people below the floor stay there for weeks after it passes
them (then give more days with a connection, or more than 21 days); a store stops showing
the oldest OS a version runs on, so versions are recorded without it (then
the floor could pass an OS raise unseen: read it from EAS or the build's
commit instead); or the floor has to come down after server calls that only
builds below it made were removed (then 21 days is too short).

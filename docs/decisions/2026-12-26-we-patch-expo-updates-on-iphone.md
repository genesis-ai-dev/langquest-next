# We patch expo-updates on iPhone, so that an update's percentage is true

Date: 2026-12-26 · By: Caleb Koster · Status: accepted

Reason: the line that says an app update is downloading went to 97% at once
and stayed there. expo-updates counts files, and the one file left, the
app's code, is 99% of the bytes and comes without its size. On Android that
file is on the disk as it comes, and its header holds its full size, so the
app reads a true share (`updateDownloadModel.ts`). On an iPhone expo-updates
keeps the file in memory, so no JavaScript can know it. Caleb asked for the
iPhone too, with a new store build if it needs one (2026-12-26).
- `patches/expo-updates+58.0.23.patch` makes the iPhone also write the code
  file to `<its name>.tmp` while it comes, as Android does. What is checked
  and installed is still the file in memory, so a failure to write costs the
  number and never the update. Both platforms then share one reader.
- `patch-package` applies `patches/` after each `npm ci` (`postinstall`), on
  laptops, GitHub and EAS alike, and stops the install when a patch no longer
  fits. It is a dependency, not a dev one, so an install without dev packages
  has it.
- The native fingerprint knows a package by its version, so a patch alone
  would make no new build. `apps/mobile/fingerprint.config.js` adds each
  patch to the fingerprint of the platform that compiles it: this one makes a
  new iPhone build and leaves Android's builds and updates as they are.
  `scripts/nativePatches.test.ts` holds both.
Rejected: a fork of expo-updates (every upgrade is a merge), a module of our
own that downloads updates (it would redo the checks that keep a broken update
off a phone), and `patches/` in `apps/mobile`, which the fingerprint counts
for both platforms.
When expo-updates is upgraded, the install stops: make the same change in the
new version's `FileDownloader.swift`, run `npx patch-package expo-updates`,
and delete the old patch. `apps/mobile/scripts/slow-update-server.mjs` sends
a slow update to a release build on a simulator, to see the number move. Or
delete the patch: the iPhone's line then has no number, and nothing else
changes.
Reverse if: expo-updates reports bytes of the code file itself, or EAS sends
that file's size.

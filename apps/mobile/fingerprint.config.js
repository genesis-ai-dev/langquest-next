// What the native fingerprint (runtimeVersion's `fingerprint` policy) counts.
//
// Left out: the store version, which changes with every store build
// (app.config.js, decisions.md 157) and is not native code, so it must not
// make an OTA update miss the builds that can run it.
//
// Added: our patches to packages' native code (`patches/` at the root,
// docs/decisions/2026-12-26-we-patch-expo-updates-on-iphone.md). The
// fingerprint knows a package by its version only, so a new patch alone
// would reach no phone: the pipeline would find the build it already has.
// Each platform counts only the patched files it compiles, so a patch to a
// package's Swift makes a new iPhone build and no Android build.
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const { SourceSkips } = require('@expo/fingerprint');

const PATCHES = join(__dirname, '../../patches');

/** The parts of our patches, one for each file, that this platform compiles: all but those in the other's folder. */
function patchesFor(platform) {
  const other = platform === 'ios' ? 'android' : 'ios';
  return readdirSync(PATCHES).filter((name) => name.endsWith('.patch')).sort()
    .flatMap((name) => readFileSync(join(PATCHES, name), 'utf8').split(/^(?=diff --git )/m))
    .filter((part) => !new RegExp(`^diff --git a/node_modules/(@[^/]+/)?[^/]+/${other}/`).test(part))
    .join('');
}

/** Adds them to the platform's list of native modules, which only that platform's fingerprint holds. */
function fileHookTransform(source, chunk) {
  const platform = source.type === 'contents' && /^expoAutolinkingConfig:(ios|android)$/.exec(source.id)?.[1];
  return platform ? chunk + patchesFor(platform) : chunk;
}

/** @type {import('@expo/fingerprint').Config} */
module.exports = { sourceSkips: SourceSkips.ExpoConfigVersions, fileHookTransform };

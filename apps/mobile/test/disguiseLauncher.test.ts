import { existsSync, readdirSync, readFileSync } from 'node:fs';

/**
 * Text guards over the disguise-launcher module (decisions.md 171, amended 2026-12-09). Gradle
 * compiles it and runs its JUnit tests (the rule for what to turn on and off) only in the
 * `android-native` job, when the module changes. What makes it run at all is held here on every
 * run: autolinking links a package only from a file named `…Package.kt` that imports Expo's
 * Package; Android starts the app after an update only for a receiver of MY_PACKAGE_REPLACED in
 * the manifest; and the module is Android's alone, so an iPhone build carries none of the disguise.
 */

const MODULE = 'apps/mobile/modules/disguise-launcher';
const KOTLIN = `${MODULE}/android/src/main/java/expo/modules/disguiselauncher`;
const read = (file: string) => readFileSync(`${KOTLIN}/${file}`, 'utf8');
/** The manifest without its comments. */
const manifest = readFileSync(`${MODULE}/android/src/main/AndroidManifest.xml`, 'utf8').replace(/<!--[\s\S]*?-->/g, '');

describe('disguise-launcher', () => {
  it('is linked on Android only', () => {
    expect(JSON.parse(readFileSync(`${MODULE}/expo-module.config.json`, 'utf8'))).toEqual({ platforms: ['android'] });
    expect(existsSync(`${MODULE}/ios`)).toBe(false);
    expect(readdirSync(MODULE).filter((f) => f.endsWith('.podspec'))).toEqual([]);
  });

  it("is found by autolinking: a Package in a file of its name, importing Expo's Package", () => {
    const pkg = read('DisguiseLauncherPackage.kt');
    expect(pkg).toMatch(/^package expo\.modules\.disguiselauncher$/m);
    // expo-modules-autolinking's own check (build/platforms/android/android.js).
    expect(pkg).toMatch(/\bimport\s+expo\.modules\.core\.interfaces\.Package\b/);
    expect(pkg).toMatch(/^class DisguiseLauncherPackage : Package \{$/m);
  });

  it('puts the entries right as the app starts and as an update lands', () => {
    expect(read('DisguiseLauncherPackage.kt')).toMatch(/override fun onCreate\(application: Application\) \{\s*repair\(application\)/);
    expect(read('AppUpdatedReceiver.kt')).toContain('if (intent.action == Intent.ACTION_MY_PACKAGE_REPLACED) repair(context)');
    // The broadcast comes from the system to this app alone, so the receiver is not exported.
    const receivers = [...manifest.matchAll(/<receiver\b([^>]*)>([\s\S]*?)<\/receiver>/g)];
    expect(receivers).toHaveLength(1);
    expect(receivers[0]![1]).toContain('android:name="expo.modules.disguiselauncher.AppUpdatedReceiver"');
    expect(receivers[0]![1]).toContain('android:exported="false"');
    expect([...receivers[0]![2]!.matchAll(/<action android:name="([^"]+)"/g)].map((m) => m[1])).toEqual(['android.intent.action.MY_PACKAGE_REPLACED']);
    expect(manifest).not.toMatch(/<(activity|activity-alias|service|provider)\b/);
  });

  it("changes only what version 8's disguise left, keeps the app's own process, and never stops it starting", () => {
    const entries = read('LauncherEntries.kt');
    // The entries plugins/withAndroidAppIcons.js and expo-alternate-app-icons make.
    expect(entries).toMatch(/^const val MAIN = "MainActivity"$/m);
    expect(entries).toMatch(/^const val OWN_ICON = "MainActivityDefault"$/m);
    expect(entries).toContain('if (states[MAIN] != OFF) return emptyList()');
    expect(entries).toContain('PackageManager.DONT_KILL_APP');
    expect(entries).toMatch(/\} catch \(e: Exception\) \{/);
  });

  it('asks for no permission', () => {
    expect(manifest).not.toMatch(/<uses-permission/);
  });
});

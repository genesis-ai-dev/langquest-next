import { existsSync, readdirSync, readFileSync } from 'node:fs';

/**
 * Text guards over the http-pings module (decision 2026-12-02-android-requests-ping-their-connection).
 * Gradle compiles it and runs its JUnit tests only in the `android-native` job, when the module
 * changes. What makes it run at all is held here on every run: autolinking links a package only
 * from a file named `…Package.kt` that imports Expo's Package, and the module is Android's alone,
 * so an iPhone build and its fingerprint never change for it.
 */

const MODULE = 'apps/mobile/modules/http-pings';
const KOTLIN = `${MODULE}/android/src/main/java/expo/modules/httppings`;
const kotlin = readFileSync(`${KOTLIN}/HttpPingsPackage.kt`, 'utf8');

describe('http-pings', () => {
  it('is linked on Android only', () => {
    expect(JSON.parse(readFileSync(`${MODULE}/expo-module.config.json`, 'utf8'))).toEqual({ platforms: ['android'] });
    expect(existsSync(`${MODULE}/ios`)).toBe(false);
    expect(readdirSync(MODULE).filter((f) => f.endsWith('.podspec'))).toEqual([]);
  });

  it('is found by autolinking: a Package in a file of its name, importing Expo\'s Package', () => {
    expect(readdirSync(KOTLIN)).toEqual(['HttpPingsPackage.kt']);
    expect(kotlin).toMatch(/^package expo\.modules\.httppings$/m);
    // expo-modules-autolinking's own check (build/platforms/android/android.js).
    expect(kotlin).toMatch(/\bimport\s+expo\.modules\.core\.interfaces\.Package\b/);
    expect(kotlin).toMatch(/^class HttpPingsPackage : Package \{$/m);
  });

  it('sets React Native\'s client factory when the app starts, from React Native\'s own builder', () => {
    expect(kotlin).toMatch(/override fun onCreate\(application: Application\) \{\s*OkHttpClientProvider\.setOkHttpClientFactory \{/);
    // Its builder keeps the cookie jar the networking module needs and the 10 MB cache.
    expect(kotlin).toContain('withPings(OkHttpClientProvider.createClientBuilder(application)).build()');
    expect(kotlin).toMatch(/^const val PING_SECONDS = 15L$/m);
    expect(kotlin).toContain('builder.pingInterval(PING_SECONDS, TimeUnit.SECONDS)');
    // No time limit of OkHttp's: the app's own (limitedFetch) stay the only ones.
    expect(kotlin).not.toMatch(/\b(connect|read|write|call)Timeout\(/);
  });

  it('asks for no permission', () => {
    expect(existsSync(`${MODULE}/android/src/main/AndroidManifest.xml`)).toBe(false);
  });
});

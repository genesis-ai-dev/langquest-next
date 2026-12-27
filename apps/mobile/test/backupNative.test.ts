import { BACKUP_SCRYPT, BACKUP_SCRYPT_LIMITS, BACKUP_SCRYPT_NATIVE } from '@langquest-next/core/backup';
import { existsSync, readdirSync, readFileSync } from 'node:fs';

/**
 * Text guards over the backup-native module (docs/backups.md). Gradle and Swift compile it and run its
 * tests only in the `android-native` and `ios-native` jobs, when it changes; what every other change
 * could break is held here: that both platforms link it, that JavaScript goes on without it (an older
 * build under a newer update), and that a backup made with it still opens on a build that has none.
 */

const MODULE = 'apps/mobile/modules/backup-native';
const read = (file: string) => readFileSync(`${MODULE}/${file}`, 'utf8');
const kotlin = read('android/src/main/java/expo/modules/backupnative/BackupNativeModule.kt');
const swift = read('ios/BackupNativeModule.swift');

describe('backup-native', () => {
  it('is linked on both platforms, by the names its code has', () => {
    const config = JSON.parse(read('expo-module.config.json')) as { ios: { modules: string[]; podspecPath: string }; android: { modules: string[] } };
    expect(config.android.modules).toEqual(['expo.modules.backupnative.BackupNativeModule']);
    expect(kotlin).toMatch(/^package expo\.modules\.backupnative$/m);
    expect(kotlin).toMatch(/^class BackupNativeModule : Module\(\) \{$/m);
    expect(config.ios.modules).toEqual(['BackupNativeModule']);
    expect(swift).toMatch(/^public class BackupNativeModule: Module \{$/m);
    expect(existsSync(`${MODULE}/${config.ios.podspecPath}`)).toBe(true);
  });

  it('has the same functions in Kotlin, Swift and JavaScript, the stick\'s only on an iPhone, and JavaScript goes on without it', () => {
    const js = read('src/BackupNativeModule.ts');
    for (const code of [kotlin, swift]) {
      expect(code).toContain('Name("BackupNative")');
      expect([...code.matchAll(/Function\("(\w+)"\)/g)].map((m) => m[1])).toEqual(code === swift ? ['mix', 'force', 'sticks', 'keepWay', 'takeWay'] : ['mix', 'force']);
    }
    for (const only of ['sticks', 'keepWay', 'takeWay']) expect(js).toContain(`  ${only}?(`);
    expect(js).toContain("requireOptionalNativeModule<BackupNative>('BackupNative')");
    // Every use of it in the app allows for its absence.
    const users = readdirSync('apps/mobile/src/backup').filter((f) => /\.tsx?$/.test(f) && readFileSync(`apps/mobile/src/backup/${f}`, 'utf8').includes("from '../../modules/backup-native'"));
    expect(users).toEqual(['backupPhone.native.ts']);
    const phone = readFileSync('apps/mobile/src/backup/backupPhone.native.ts', 'utf8');
    expect(phone).toContain('await backupNative?.force(file.uri)');
    for (const only of ['sticks', 'keepWay', 'takeWay']) expect(phone).toContain(`backupNative?.${only}?.(`);
    expect(phone).toMatch(/backupNative \? \{ mix: [^\n]+ cost: BACKUP_SCRYPT_NATIVE \} : null/);
  });

  it('asks for no permission', () => {
    expect(existsSync(`${MODULE}/android/src/main/AndroidManifest.xml`)).toBe(false);
  });

  it('gives a cost that a build without it still opens, in the same memory', () => {
    const { n, r, p } = BACKUP_SCRYPT_NATIVE;
    expect([n, r]).toEqual([BACKUP_SCRYPT.n, BACKUP_SCRYPT.r]);
    expect(p).toBeGreaterThan(BACKUP_SCRYPT.p);
    expect(p).toBeLessThanOrEqual(BACKUP_SCRYPT_LIMITS.maxP);
  });
});

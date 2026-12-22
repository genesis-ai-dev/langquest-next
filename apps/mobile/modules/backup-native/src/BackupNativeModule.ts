import { requireOptionalNativeModule, type NativeModule } from 'expo';

/**
 * What a backup needs of the phone itself (docs/backups.md), in Kotlin and Swift. Null wherever the module
 * is not in the build (an older app under a newer update, a development client made before it), and then
 * the app mixes in JavaScript (src/backup/scryptModel.ts) and leaves a file to the system to write out.
 */
interface BackupNative extends NativeModule {
  /** scrypt's mixing (RFC 7914's scryptROMix) of one block of 128 * r bytes; it takes 128 * r * n bytes of memory. */
  mix(block: Uint8Array, n: number, r: number): Promise<Uint8Array>;
  /** A closed file forced onto the card or stick; false where its folder's app cannot say, and thrown when the storage failed or is gone. */
  force(uri: string): Promise<boolean>;
}

export const backupNative: BackupNative | null = requireOptionalNativeModule<BackupNative>('BackupNative');

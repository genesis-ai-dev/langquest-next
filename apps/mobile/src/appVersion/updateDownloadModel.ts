/**
 * How much of an over-the-air update has come, for the line that says so
 * (updateStatus.ts). expo-updates' own `downloadProgress` counts files, each
 * the same: an update has about 29 on Android, the phone has all but one
 * from the update before, and the one left is the app's code, 99% of the
 * bytes. The server sends that file without its size, so expo-updates hears
 * nothing until it is whole, and its number went to 97% at once and stayed
 * there for the whole download.
 *
 * The code file is written to the disk as it comes, and it starts with a
 * Hermes header that holds its full size, so its share is known to the byte.
 * On Android expo-updates does that itself. On an iPhone it keeps the file in
 * memory, so our patch writes it to the disk too
 * (docs/decisions/2026-12-26-we-patch-expo-updates-on-iphone.md). An iPhone
 * build from before the patch has no such file, and its line says only that
 * the update is downloading.
 */

/** The first bytes of the code file: a magic number (8), the bytecode version (4), a hash (20), the file's size (4). */
export const CODE_HEADER_BYTES = 36;
const HERMES_MAGIC = [0xc6, 0x1f, 0xbc, 0x03, 0xc1, 0x03, 0x19, 0x1f];
const SIZE_AT = 32;

/** The code file's full size, from its header; null when this is not one, or too little of it has come. */
export function codeFileSize(head: Uint8Array): number | null {
  if (head.length < CODE_HEADER_BYTES || HERMES_MAGIC.some((byte, i) => head[i] !== byte)) return null;
  return new DataView(head.buffer, head.byteOffset, head.byteLength).getUint32(SIZE_AT, true) || null;
}

/**
 * Where the code file is while it comes, from the app's documents folder:
 * `.tmp` after the asset's key on Android (`verifySHA256AndWriteToFile`), and
 * after its whole name on an iPhone (patches/expo-updates), which keeps its
 * updates in Application Support. Null when the manifest names no plain key,
 * and on the web.
 */
export function codeFileInProgress(manifest: unknown, os: string): string | null {
  const key = (manifest as { launchAsset?: { key?: unknown } } | null | undefined)?.launchAsset?.key;
  if (typeof key !== 'string' || !/^[\w-]+$/.test(key)) return null;
  if (os === 'android') return `.expo-internal/${key}.tmp`;
  // i18n-ignore: a folder on the phone
  return os === 'ios' ? `../Library/Application Support/.expo-internal/${key}.bundle.tmp` : null;
}

/** What one look at the file found: its size now, and its size when whole. */
export type CodeFileLook = { here: number; whole: number };

/**
 * The share that has come, 0 to 1, from the looks at one download in order;
 * null while it is not known. A file left by a download the phone killed has
 * its old size until the new one starts over it, so a size counts only once
 * it has changed.
 */
export function downloadShare(first: CodeFileLook | null, now: CodeFileLook | null): number | null {
  if (!first || !now || now.here === first.here) return null;
  return Math.min(1, now.here / now.whole);
}

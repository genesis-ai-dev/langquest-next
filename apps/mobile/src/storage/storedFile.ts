import * as Crypto from 'expo-crypto';

// What a stored file is called and how it is told: its formats, its media type and its hash.
// Here, below the server calls that move files, so they need not import the store that keeps them
// (sync/blobs.ts).

export { isStoredFormat, mimeOf, type StoredFile, type StoredFormat } from './storedFormat';

/** SHA-256 hex of bytes: the name a file must have to be trusted. */
export async function hashOf(bytes: Uint8Array): Promise<string> {
  // expo-crypto wants a plain ArrayBuffer-backed view.
  const view = new Uint8Array(bytes.byteLength);
  view.set(bytes);
  return Crypto.digest(Crypto.CryptoDigestAlgorithm.SHA256, view).then(toHex);
}

function toHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

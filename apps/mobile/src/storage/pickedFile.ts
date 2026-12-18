// Picking a file in the browser, as the guide editor and a key word's pictures
// do (guides/files.ts, keyTerms/pictureWrites.ts): the picker, the stored
// format a file is kept in, a picture's smaller copy drawn on a canvas, and
// an audio file's length. Web only: a phone records audio with the recorder
// and leaves big uploads to the web app (decision 145: an iPhone has no
// picture picker). Here, under both, so neither feature's chunk carries the
// other's code.
import { Platform } from 'react-native';
import { isStoredFormat, type StoredFormat } from './storedFile';

/** Supabase Storage's limit for one file (supabase/config.toml). */
export const MAX_PICKED_BYTES = 50 * 1024 * 1024;
/** The phone copy's longest side, in pixels (core MediaRef: "pictures 500px"). */
export const LOW_SIDE = 500;

export const canPickFiles = Platform.OS === 'web';

export type PickKind = 'image' | 'video' | 'audio';
const ACCEPT: Record<PickKind, string> = { image: 'image/jpeg,image/png,image/webp,image/gif', video: 'video/mp4,video/webm', audio: 'audio/*' };

const BY_TYPE: Record<string, StoredFormat> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'video/mp4': 'mp4', 'video/webm': 'webm',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/ogg': 'ogg', 'audio/wav': 'wav',
  'audio/x-wav': 'wav', 'audio/wave': 'wav', 'audio/webm': 'webm'
};

/** The stored format of a picked file, from its media type or else its extension; null when the store cannot keep it. */
export function formatOfFile(type: string, name: string): StoredFormat | null {
  const byType = BY_TYPE[type.toLowerCase()];
  if (byType) return byType;
  const ext = name.toLowerCase().split('.').pop()?.replace(/^jpeg$/, 'jpg');
  return isStoredFormat(ext) ? ext : null;
}

/** Ask the browser for one file. Null when the person closes the picker. */
export function pickFile(kind: PickKind): Promise<File | null> {
  if (!canPickFiles) return Promise.reject(new Error('Add files in the web app.'));
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = ACCEPT[kind];
    input.style.display = 'none';
    input.addEventListener('change', () => { resolve(input.files?.[0] ?? null); input.remove(); });
    input.addEventListener('cancel', () => { resolve(null); input.remove(); });
    document.body.appendChild(input);
    input.click();
  });
}

export const bytesOf = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

/** A picture's size and its scale to fit the phone copy (never enlarged). */
function lowSize(width: number, height: number, side = LOW_SIDE): { width: number; height: number } {
  const scale = Math.min(1, side / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** The phone copy of a picture: drawn on a canvas at most LOW_SIDE on its longest side, as JPEG. */
export async function lowCopy(file: File, side = LOW_SIDE): Promise<Uint8Array<ArrayBuffer>> {
  const bitmap = await createImageBitmap(file);
  const size = lowSize(bitmap.width, bitmap.height, side);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('This browser cannot make a smaller copy of the picture.');
  // JPEG has no transparency: a white ground, not black, under transparent PNGs.
  g.fillStyle = '#FFFFFF';
  g.fillRect(0, 0, size.width, size.height);
  g.drawImage(bitmap, 0, 0, size.width, size.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
  if (!blob) throw new Error('This browser cannot make a smaller copy of the picture.');
  return bytesOf(blob);
}

/** How long an audio file plays, read by the browser; undefined if it cannot tell. */
export function audioSeconds(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const a = new Audio();
    const done = (s?: number) => { URL.revokeObjectURL(url); resolve(s); };
    a.preload = 'metadata';
    a.onloadedmetadata = () => done(Number.isFinite(a.duration) ? a.duration : undefined);
    a.onerror = () => done(undefined);
    a.src = url;
  });
}

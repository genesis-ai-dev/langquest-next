// The formats the blob store keeps, and the media type each is uploaded and played as. Apart
// from storedFile.ts, which hashes with expo-crypto, so that what only asks whether a format is
// kept (studyFiles.ts, which addresses to take along) needs no crypto.

/**
 * Every kind of file the store keeps: recordings (wav, m4a), and the audio,
 * pictures and films of guides an organization writes (study@2, the guide
 * editor). The extension is part of the name, as for recordings.
 */
const STORED_FORMATS = ['wav', 'm4a', 'mp3', 'ogg', 'aac', 'jpg', 'png', 'webp', 'gif', 'mp4', 'webm'] as const;
export type StoredFormat = (typeof STORED_FORMATS)[number];
export type StoredFile = { hash: string; format: StoredFormat };

export function isStoredFormat(v: unknown): v is StoredFormat {
  return typeof v === 'string' && (STORED_FORMATS as readonly string[]).includes(v);
}

const MIME: Record<StoredFormat, string> = {
  wav: 'audio/wav', m4a: 'audio/mp4', mp3: 'audio/mpeg', ogg: 'audio/ogg', aac: 'audio/aac',
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', mp4: 'video/mp4', webm: 'video/webm'
};

/** The media type a stored file is uploaded and played as. */
export function mimeOf(format: StoredFormat): string {
  return MIME[format];
}

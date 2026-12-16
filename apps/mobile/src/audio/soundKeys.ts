/** The saved keys of what this device worked out about recordings' sound: their bars (barsStore.ts) and loudness (loudnessStore.ts). */
const STARTS = ['bars:v1:', 'loudness:v1:'];

export function isSoundKey(key: string): boolean {
  return STARTS.some((start) => key.startsWith(start));
}

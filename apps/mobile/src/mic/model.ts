// What the microphone heard (LAN-82), read back from what the device kept:
// the room, the voice and the pause the splitter learned. Pure, so it is
// tested (test/simpleModel.test.ts); heardLevels.ts reads and keeps it.

/** What the splitter heard, as kept on the device (heardLevels.ts); null when unreadable or out of range. */
export interface HeardLevels { room: number; voice: number; pause: number }
export function parseHeardLevels(raw: string | null): HeardLevels | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<HeardLevels>;
    if (typeof v.room !== 'number' || typeof v.voice !== 'number' || typeof v.pause !== 'number') return null;
    if (!(v.room >= -60 && v.room <= 0) || !(v.voice >= v.room && v.voice <= 0) || !(v.pause >= 200 && v.pause <= 5000)) return null;
    return { room: v.room, voice: v.voice, pause: Math.round(v.pause) };
  } catch {
    return null;
  }
}

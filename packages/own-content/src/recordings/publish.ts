/**
 * The events that put a passage's files on its record (docs/own-content.md,
 * Recordings): the same events the recorder writes, so what was brought in
 * is a team's recording like any other and goes through its checks.
 */
import { BROUGHT_IN, type Card, type EventSpec } from '@langquest-next/core';
import type { PassagePlan } from './plan';

/** A sound file as it is stored: AAC in M4A, as a phone keeps a recording. `source` is the SHA-256 of the file as it was given. */
export interface StoredSound { hash: string; format: 'wav' | 'm4a'; durationMs: number; source: string }

/** Named by the file and its passage, so the same upload again names the same recording. */
export const recordingId = (unitId: string, s: StoredSound): string => `${BROUGHT_IN}${s.source.slice(0, 24)}:${unitId}`;

/**
 * One passage's events, its versions the oldest first. `parent`: the version
 * the passage has now, which these come after. `made` makes a string into an
 * id, the same for the same string.
 */
export function recordingSpecs(p: PassagePlan, sounds: ReadonlyMap<string, StoredSound>, parent: string | null, made: (key: string) => string): EventSpec[] {
  const out: EventSpec[] = [];
  const { unitId } = p;
  const said = new Set<string>();
  let before = parent;
  p.versions.forEach((v) => {
    const parts = v.parts.map((x) => ({ ...x, sound: sounds.get(x.path)! }));
    const key = `${unitId}:${parts.map((x) => x.sound.source.slice(0, 16)).join(',')}`;
    for (const { sound, mark, verses } of parts) {
      const id = recordingId(unitId, sound);
      if (said.has(id)) continue;
      said.add(id);
      const card: Card = { hash: sound.hash, durationMs: sound.durationMs, format: sound.format };
      out.push({ id: made(id), type: 'v1.RecordingAdded', payload: { recordingId: id, unitId, kind: 'target', cards: [card] } });
      if (mark === 'join') out.push({ id: made(`${id}:verse`), type: 'v1.CardVerseSet', payload: { unitId, hash: sound.hash, mark } });
      else if (mark && verses) out.push({ id: made(`${id}:verse`), type: 'v1.CardVerseSet', payload: { unitId, hash: sound.hash, mark, from: verses.from, to: verses.to } });
    }
    const takeId = `take:${made(key)}`;
    const cardHashes = [...new Set(parts.map((x) => x.sound.hash))];
    out.push({ id: made(`${key}:made`), type: 'v1.TakeComposed', payload: { takeId, unitId, cardHashes, parentTakeId: before } });
    out.push({ id: made(`${key}:published`), type: 'v1.TakeSubmitted', payload: { takeId, questionSetIds: [] } });
    before = takeId;
  });
  return out;
}

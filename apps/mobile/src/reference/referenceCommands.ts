// The language-stream events that change what a team's reference material
// is: what it is offered (`v1.ReferenceSet`, decision 172), the languages
// it reads (`v1.ReferenceLanguageSet`, `v1.ReferenceLanguageAdded`, decision
// 130) and whether phones download its videos (`v1.VideoDownloadsSet`,
// docs/decisions/2026-12-08-an-admin-chooses-whether-phones-download-videos.md).
// Screens and hooks hand them to `ctx.act` as one step.
import { newCommandId, type EventSpec, type VideoDownloads } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import type { ReferenceSay } from './guideSets';

/** One change to a language's reference material, as its event carries it. */
export interface ReferenceWrite { type: 'v1.ReferenceSet' | 'v1.ReferenceLanguageSet' | 'v1.ReferenceLanguageAdded' | 'v1.VideoDownloadsSet'; payload: object }

/** The events for these changes, in order, each under a new command id. */
export function referenceEvents(actorId: string, writes: readonly ReferenceWrite[]): EventSpec[] {
  return writes.map((w) => ({ id: newCommandId(actorId, Crypto.randomUUID()), type: w.type, payload: w.payload } as EventSpec));
}

/** A `v1.ReferenceSet` for each say: what the team is offered, or no longer. */
export function referenceSetEvents(actorId: string, says: readonly ReferenceSay[]): EventSpec[] {
  return referenceEvents(actorId, says.map((payload) => ({ type: 'v1.ReferenceSet' as const, payload })));
}

/** Whether the team's phones download videos: always, never, or as each person chooses. */
export function videoDownloadsEvents(actorId: string, downloads: VideoDownloads): EventSpec[] {
  return referenceEvents(actorId, [{ type: 'v1.VideoDownloadsSet', payload: { downloads } }]);
}

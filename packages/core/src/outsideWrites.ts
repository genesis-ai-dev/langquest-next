import type { Card, EventPayloads, EventType } from './events';

/**
 * Language events written for someone outside the app: a review given by
 * link or through a token, a version released on a channel, a third-party
 * app's value (decisions.md 77 and 79). Only the Worker writes these
 * (apps/web/worker/agent/viewWrites.ts, externalValues.ts, reviewLinks.ts),
 * but what each says is decided here, beside the commands the app uses.
 *
 * Pure: the Worker checks who may, names each event's id (so a retry makes
 * the same one) and stamps it; these say only what the event holds.
 */
export type WriteSpec<T extends EventType = EventType> = { [K in T]: { type: K; payload: EventPayloads[K] } }[T];

/**
 * A review from outside: given by link, by one person, who is named. Its
 * voice notes are its artifacts, in the order of the moments they are
 * about (one about the whole version first), each with its own format so
 * phones play WAV and m4a alike. The comment is kept as it was sent.
 */
export function outsideReview(c: {
  reviewId: string; takeId: string; kindId: string; outcome: 'looks_good' | 'needs_changes'; givenBy: string;
  comment?: string; voiceNotes?: readonly (Pick<Card, 'hash' | 'durationMs' | 'atMs'> & { format: NonNullable<Card['format']> })[];
}): WriteSpec<'v1.ReviewRecorded'> {
  const artifacts = (c.voiceNotes ?? [])
    .map((n) => ({ hash: n.hash, durationMs: n.durationMs, format: n.format, ...(n.atMs !== undefined ? { atMs: n.atMs } : {}) }))
    .sort((a, b) => (a.atMs ?? -1) - (b.atMs ?? -1));
  return {
    type: 'v1.ReviewRecorded',
    payload: {
      reviewId: c.reviewId, takeId: c.takeId, kindId: c.kindId, outcome: c.outcome, via: 'link', people: 1, givenBy: c.givenBy,
      ...(c.comment !== undefined ? { comment: c.comment } : {}),
      ...(artifacts.length ? { artifacts } : {})
    }
  };
}

/** A version live, or taken down, on a channel, with a link to it there when there is one. */
export function versionRelease(c: { takeId: string; channel: string; live: boolean; url?: string }): WriteSpec<'v1.VersionReleased'> {
  return { type: 'v1.VersionReleased', payload: { takeId: c.takeId, channel: c.channel, live: c.live, ...(c.url !== undefined ? { url: c.url } : {}) } };
}

/** A third-party app's value under a key, or the key deleted (null). */
export function externalValue(key: string, data: Record<string, unknown> | null): WriteSpec<'v1.ExternalValueSet'> {
  return { type: 'v1.ExternalValueSet', payload: { key, data } };
}

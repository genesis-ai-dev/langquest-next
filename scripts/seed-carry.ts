/**
 * Published FIA guides the seed keeps when FIA's material no longer gives their passage
 * (docs/decisions/2026-12-03-the-seed-keeps-a-published-fia-guide-fias-api-cannot-give.md).
 *
 * FIA's API answers some passages with an error now and then (Numbers 5:5-10, 5:11-31 and 20:1-13
 * in every language, December 2026), so the material fetched from it lacks them. Publishing that
 * would take a working guide away from every organization that follows FIA's guides. A published
 * guide stays, unless a passage of FIA's material covers any of its verses: FIA divided those
 * verses anew, and its own passage takes their place.
 */
import { parseRef, type CollectionDoc } from '@langquest-next/core';

const at = (p: { chapter: number; verse: number }) => p.chapter * 1000 + p.verse;

/** Whether two passages share a verse: the same book, and ranges that meet. A verse split into portions counts whole. */
export function refsOverlap(a: string, b: string): boolean {
  const [x, y] = [parseRef(a), parseRef(b)];
  if (!x || !y || x.book !== y.book) return false;
  return at(x.start) <= at(y.end) && at(y.start) <= at(x.end);
}

/** The published collection's entries to keep: those no passage of FIA's material (`built`) covers any verse of. */
export function guidesToKeep(published: Pick<CollectionDoc, 'entries'>, built: readonly string[]): CollectionDoc['entries'] {
  return published.entries.filter((e) => !built.some((ref) => refsOverlap(e.ref, ref)));
}

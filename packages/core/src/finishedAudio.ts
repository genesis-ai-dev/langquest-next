import { forScope, type BlobRef, type FilePlan } from './blobs';
import type { PassageLine, PassageLines } from './passageLines';

/**
 * A person's own finished passages: what a phone short of room may clear of
 * them, and only once the server has it
 * (docs/decisions/2026-12-26-a-phone-short-of-room-clears-finished-passages.md).
 */

/**
 * Is nothing left to do on this passage: every step of its flow done, whatever
 * the flow, and no draft, open request or unanswered feedback on it?
 */
export function isFinished(line: Pick<PassageLine, 'done' | 'drafting' | 'openRequests' | 'awaitingResponse' | 'madeFeedback'>): boolean {
  return line.done && !line.drafting && line.openRequests.length === 0 && line.awaitingResponse.length === 0 && line.madeFeedback.length === 0;
}

/** The finished ones of these passages, the one whose latest version is oldest first: the order they are cleared in. */
export function finishedOf(lines: Pick<PassageLines, 'get'>, unitIds: Iterable<string>): string[] {
  const out: { unitId: string; at: string }[] = [];
  for (const unitId of new Set(unitIds)) {
    const line = lines.get(unitId);
    if (isFinished(line)) out.push({ unitId, at: line.latest?.hlc ?? '' });
  }
  return out.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.unitId < b.unitId ? -1 : 1)).map((x) => x.unitId);
}

/**
 * The files of `finished` passages this phone may delete, a passage at a time
 * in the order given. Stricter than `evictableOf`, since these are the
 * person's own recordings: the server's word on the file must be here and name
 * exactly the size the file has on this phone (a size not known yet is a no),
 * and a passage with any file here that the server has not confirmed so keeps
 * all of them. A file another passage of `scope` needs stays.
 */
export function finishedEvictableOf(
  plan: FilePlan, present: ReadonlySet<string>, scope: ReadonlySet<string>, finished: readonly string[], sizes: ReadonlyMap<string, number>
): BlobRef[] {
  if (finished.length === 0) return [];
  const byUnit = new Map<string, BlobRef[]>(finished.map((u) => [u, []]));
  const waiting = new Set<string>();
  for (const hash of present) {
    const ref = plan.refs.get(hash);
    const files = ref && byUnit.get(ref.unitId);
    if (!files) continue;
    const verdict = plan.verdict(hash);
    if (verdict?.stored === true && verdict.size === sizes.get(hash)) files.push(ref);
    else waiting.add(ref.unitId);
  }
  const needed = neededBeside(plan, scope, finished);
  return finished.flatMap((u) => (waiting.has(u) ? [] : byUnit.get(u)!.filter((ref) => !needed.has(ref.hash))));
}

/** What the passages of `scope` other than `finished` need. */
export function neededBeside(plan: FilePlan, scope: ReadonlySet<string>, finished: readonly string[]): ReadonlySet<string> {
  const others = new Set(scope);
  for (const u of finished) others.delete(u);
  return others.size === 0 ? others : forScope(plan, others).needed;
}

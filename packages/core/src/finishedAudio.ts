import { filesHereOf, forScope, type BlobRef, type FilePlan } from './blobs';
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
 * The files on this phone of the passages asked about that the server is sure to have, by passage, and the passages with
 * a file here it is not sure of. Stricter than `evictableOf`, since these may be the person's own recordings: the
 * server's word on the file must be here and name exactly the size the file has on this phone (a size not known yet is
 * a no). A caller that deletes keeps every file of a passage in `waiting`.
 */
function confirmedOf(plan: FilePlan, present: ReadonlySet<string>, asked: (unitId: string) => boolean, sizes: ReadonlyMap<string, number>): { byUnit: Map<string, BlobRef[]>; waiting: Set<string> } {
  const byUnit = new Map<string, BlobRef[]>();
  const waiting = new Set<string>();
  for (const hash of present) {
    const ref = plan.refs.get(hash);
    if (!ref || !asked(ref.unitId)) continue;
    const verdict = plan.verdict(hash);
    if (verdict?.stored !== true || verdict.size !== sizes.get(hash)) { waiting.add(ref.unitId); continue; }
    const files = byUnit.get(ref.unitId);
    if (files) files.push(ref);
    else byUnit.set(ref.unitId, [ref]);
  }
  return { byUnit, waiting };
}

/**
 * The files of `finished` passages this phone may delete, a passage at a time
 * in the order given: those the server is sure to have (`confirmedOf`). A
 * passage with any file here that the server has not confirmed keeps all of
 * them. A file another passage of `scope` needs stays.
 */
export function finishedEvictableOf(
  plan: FilePlan, present: ReadonlySet<string>, scope: ReadonlySet<string>, finished: readonly string[], sizes: ReadonlyMap<string, number>
): BlobRef[] {
  if (finished.length === 0) return [];
  const asked = new Set(finished);
  const { byUnit, waiting } = confirmedOf(plan, present, (u) => asked.has(u), sizes);
  const needed = neededBeside(plan, scope, finished);
  return finished.flatMap((u) => (waiting.has(u) ? [] : (byUnit.get(u) ?? []).filter((ref) => !needed.has(ref.hash))));
}

/** What a person's removal of passages from this phone may delete, and which passages stay whole. */
export interface Removable {
  files: BlobRef[];
  /** Passages asked about with a file here that the server has not confirmed: nothing of theirs goes. */
  waiting: string[];
}

/**
 * What this phone may delete when a person removes these passages from it, or the whole language (`all`): only files
 * the server is sure to have, and none of a passage with work still to upload
 * (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md). `scope`: the passages kept offline. What
 * another passage plays, kept or merely here, stays; so does what a passage that stays plays. With `all`, the
 * language's files that belong to no passage go too, each only when the server has it.
 */
export function removableOf(
  plan: FilePlan, present: ReadonlySet<string>, scope: ReadonlySet<string>, units: readonly string[] | 'all', sizes: ReadonlyMap<string, number>
): Removable {
  const target = units === 'all' ? null : new Set(units);
  const { byUnit, waiting } = confirmedOf(plan, present, () => true, sizes);
  // The passages whose files stay: those not asked about, and those asked about that still have work to send.
  const stays = new Set<string>();
  for (const u of [...byUnit.keys(), ...waiting, ...scope]) if (u && (target ? !target.has(u) || waiting.has(u) : waiting.has(u))) stays.add(u);
  const needed = stays.size === 0 ? stays : forScope(plan, stays).needed;
  const files = new Map<string, BlobRef>();
  const take = (ref: BlobRef | undefined) => { if (ref && !needed.has(ref.hash) && !(ref.unitId && stays.has(ref.unitId))) files.set(ref.hash, ref); };
  if (target) {
    const sure = new Set([...byUnit.values()].flatMap((refs) => refs.map((r) => r.hash)));
    const going = [...target].filter((u) => !waiting.has(u));
    for (const u of going) for (const ref of byUnit.get(u) ?? []) take(ref);
    // What they play that lives above them: a book's or the language's reference audio.
    for (const hashes of filesHereOf(plan, going, present).values()) for (const hash of hashes) if (sure.has(hash)) take(plan.refs.get(hash));
  } else {
    for (const refs of byUnit.values()) for (const ref of refs) take(ref);
  }
  return { files: [...files.values()], waiting: [...waiting].filter((u) => u !== '' && (!target || target.has(u))) };
}

/** What the passages of `scope` other than `finished` need. */
export function neededBeside(plan: FilePlan, scope: ReadonlySet<string>, finished: readonly string[]): ReadonlySet<string> {
  const others = new Set(scope);
  for (const u of finished) others.delete(u);
  return others.size === 0 ? others : forScope(plan, others).needed;
}

// Where the next part goes on the recording workspace (LAN-83,
// useWorkspace.ts): the end, a gap, or over a part, and what that means for
// the list, its rows and the next part's number and verses. Pure.
import { derivePartVerses, skippedVerses, type PartLabel, type PartMark } from '@langquest-next/core';
import { labelAt, slotRows, targetNumber, workingCards, type RecordTarget, type SlotRow } from './workspaceModel';

/**
 * Where what is said next goes, by card (LAN-83): the end, before a part (a
 * gap), or over a part. `insert`: a place opened on the line between two
 * parts, where what is said has no verses yet.
 */
export type Aim = { kind: 'end' } | { kind: 'gap'; before: string; mark?: PartMark; insert?: true } | { kind: 'over'; hash: string; n: number; mark?: PartMark };

/** A deleted part's place, kept open as a gap until something is recorded into it. */
export interface Hole { before: string; mark?: PartMark }

/** The parts in order: the draft's (or what it started from), with those just said at the end or in the place chosen for them. */
export function partsInPlace(c: Parameters<typeof workingCards>[0], aim: Aim): string[] {
  const base = workingCards(c);
  const insertBefore = placeOf(aim);
  if (!insertBefore || !base.includes(insertBefore)) return base;
  const fresh = new Set(c.pending.filter((h) => !c.draftCards?.includes(h)));
  const rest = base.filter((h) => !fresh.has(h));
  const at = rest.indexOf(insertBefore);
  const said = base.filter((h) => fresh.has(h));
  // Over a part: what was said takes its place, once something was said.
  const over = aim.kind === 'over' && said.length > 0 ? 1 : 0;
  return [...rest.slice(0, at), ...said, ...rest.slice(at + over)];
}

/** The part what is said next goes before, or over; null at the end. */
export const placeOf = (aim: Aim): string | null => (aim.kind === 'gap' ? aim.before : aim.kind === 'over' ? aim.hash : null);

/** The parts card's rows (parts, and gaps a part can be recorded into), where the next part goes, and the number and verses it takes. */
export function recordPlaces(c: { list: readonly string[]; marks: readonly PartMark[]; verses: number; aim: Aim; hole: Hole | null }): {
  rows: SlotRow[]; target: RecordTarget; targetN: number; targetLabel: PartLabel | null;
} {
  const { list, marks, verses, aim, hole } = c;
  const verseLabels = verses > 0 ? derivePartVerses(marks, verses).labels : [];
  const dataGaps = skippedVerses(verseLabels).map((g) => ({ before: g.before, label: { s: g.s, e: g.e, kind: 'set' as const } }));
  const holeAt = hole ? list.indexOf(hole.before) : -1;
  const openAt = aim.kind === 'gap' && aim.insert ? list.indexOf(aim.before) : -1;
  const rows = slotRows(list.length, dataGaps, holeAt >= 0 ? { before: holeAt, label: labelAt(marks, holeAt, hole?.mark, verses) } : null,
    openAt >= 0 ? openAt : null);
  const target: RecordTarget = aim.kind === 'gap' && list.includes(aim.before) ? { kind: 'gap', before: list.indexOf(aim.before) }
    : aim.kind === 'over' && list.includes(aim.hash) ? { kind: 'over', index: list.indexOf(aim.hash) } : { kind: 'end' };
  const gap = target.kind === 'gap' ? rows.find((r) => r.kind === 'gap' && r.before === target.before) : undefined;
  const targetLabel = target.kind === 'over' ? verseLabels[target.index] ?? null
    : target.kind === 'gap' ? (gap?.kind === 'gap' ? gap.label : null) ?? labelAt(marks, target.before, aim.kind === 'gap' ? aim.mark : undefined, verses) : null;
  return { rows, target, targetN: targetNumber(rows, target), targetLabel };
}

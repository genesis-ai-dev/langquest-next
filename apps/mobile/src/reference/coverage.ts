// Which reference material reaches which passage (docs/reference-material.md,
// "Coordinates place material on passages"): core's `materialReach` says
// how a document lines up with a passage (a source or a set of notes by its
// books, a guide or note by verse overlap through the versification engine,
// or a content template's node); this ranks it and adds what an admin
// placed or hid on one passage by hand. Pure: documents in, answers out.
import {
  booksMeet, mapRange, materialPlacement, materialReach,
  type LibraryDoc, type RecommendationSource, type VerseRange, type VersificationDoc
} from '@langquest-next/core';
import { refKindOf, type RefKind } from './model';

type Get = (hash: string | null | undefined) => LibraryDoc | null;

interface CoveragePassage {
  unitId: string;
  label: string;
  /** Its verses, from its unit id; null for an outline part. */
  range: VerseRange | null;
}

/** Why an item is on a passage: recommended (and its coordinates match), or placed here by hand. */
export type ReachWhy = RecommendationSource | 'linked';

export interface Reach {
  itemId: string;
  kind: RefKind;
  why: ReachWhy;
  /** How it lines up: its books, shared verses, a template part, or only by hand. */
  match: 'book' | 'verses' | 'node' | 'linked';
}

/**
 * Where an item applies in one book, as verse ranges in `into` (the language's
 * numbering) when both numberings are at hand: a book that is not divided yet
 * has no passages for coverage to match, so its helps are found by their own
 * verses. A collection's parts carry their guides' titles. Null when the item
 * is not reference material, or not loaded.
 */
export function itemRangesIn(doc: LibraryDoc | null, get: Get, book: string, into: VersificationDoc | null): {
  kind: RefKind; parts: { range: VerseRange; title?: string }[]; wholeBook: boolean;
} | null {
  const kind = refKindOf(doc);
  const p = doc && kind ? materialPlacement(doc, get) : null;
  if (!p || !kind) return null;
  const parts: { range: VerseRange; title?: string }[] = [];
  for (const r of p.ranges) {
    if (!booksMeet(r.range.book, book)) continue;
    const v11n = r.versification;
    const mapped = v11n && into && v11n.code !== into.code ? mapRange(v11n, into, r.range) : r.range;
    if (mapped && mapped.book === book) parts.push(r.title ? { range: mapped, title: r.title } : { range: mapped });
  }
  return { kind, parts, wholeBook: !!p.books?.has(book) };
}

/**
 * Coverage of a language's passages by the items offered to it. `offered`
 * is what the language recommends (core `recommendedFor`); `link` is an
 * admin's choice on one passage (core `passageLink`); `ancestors` lists a
 * part's parents, so a link to an outline folder reaches what is inside.
 * Passages are read in `versification` (the language's template's), or in
 * each item's own when the template names none.
 */
export function coverage(input: {
  passages: CoveragePassage[];
  versification: VersificationDoc | null;
  offered: Map<string, RecommendationSource>;
  docs: Map<string, LibraryDoc | null>;
  get: Get;
  link: (unitId: string, itemId: string) => boolean | undefined;
  linkedHere: (unitId: string) => string[];
  ancestors?: (unitId: string) => string[];
}): Map<string, Reach[]> {
  // Reference material only: what refKindOf names.
  const kinds = new Map<string, RefKind>();
  for (const [itemId, doc] of input.docs) {
    const kind = refKindOf(doc);
    if (doc && kind && materialPlacement(doc, input.get)) kinds.set(itemId, kind);
  }

  const out = new Map<string, Reach[]>();
  for (const passage of input.passages) {
    const reach: Reach[] = [];
    const seen = new Set<string>();
    const at = { unitId: passage.unitId, parts: input.ancestors?.(passage.unitId) ?? [], range: passage.range, versification: input.versification };
    for (const [itemId, why] of input.offered) {
      const kind = kinds.get(itemId);
      if (!kind || input.link(passage.unitId, itemId) === false) continue;
      const r = materialReach(at, input.docs.get(itemId) ?? null, input.get);
      const match: Reach['match'] | null = r.book ? 'book' : r.verses ? 'verses' : r.node ? 'node' : null;
      if (match) { reach.push({ itemId, kind, why, match }); seen.add(itemId); }
    }
    for (const itemId of input.linkedHere(passage.unitId)) {
      if (seen.has(itemId)) continue;
      const kind = kinds.get(itemId) ?? refKindOf(input.docs.get(itemId) ?? null);
      if (kind) reach.push({ itemId, kind, why: 'linked', match: 'linked' });
    }
    out.set(passage.unitId, reach);
  }
  return out;
}

interface CoverageSummary {
  passages: number;
  withSource: number;
  withGuide: number;
  withNote: number;
  /** Passages with no guide and no note. */
  bare: number;
}

export function coverageSummary(map: Map<string, Reach[]>): CoverageSummary {
  let withSource = 0, withGuide = 0, withNote = 0, bare = 0;
  for (const reach of map.values()) {
    const kinds = new Set(reach.map((r) => r.kind));
    if (kinds.has('source')) withSource++;
    if (kinds.has('guide')) withGuide++;
    if (kinds.has('note')) withNote++;
    if (!kinds.has('guide') && !kinds.has('note')) bare++;
  }
  return { passages: map.size, withSource, withGuide, withNote, bare };
}

/** Does an item reach any of these passages (the "covers this language's passages" filter)? */
export function itemReaches(map: Map<string, Reach[]>, itemId: string): number {
  let n = 0;
  for (const reach of map.values()) if (reach.some((r) => r.itemId === itemId)) n++;
  return n;
}

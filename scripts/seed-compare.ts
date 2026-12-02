/**
 * The guide collections a seed would publish, against the versions published now
 * (`npm run library:seed -- --compare`, library/README.md).
 *
 * A new version of a collection is pinned at once for every organization that follows it with
 * automatic updates, and a phone plays a step's recording from the file it kept under that step's
 * web address. So a step that names a recording now and would name none in the new version goes
 * silent even on phones that downloaded it: on 2026-12-02 FIA's API gave Luke 1:5-25's revised
 * English steps 2 to 5 no recording, while phones that downloaded the earlier ones could still
 * play them. Those steps, and passages the new version leaves out, are what the comparison stops
 * for; what else changed it only counts.
 */
import type { CollectionDoc, LibraryDoc } from '@langquest-next/core';

type Entry = CollectionDoc['entries'][number];
type Step = { id: string; text: string; audio?: { url?: string; hash?: string } };

const stepsOf = (doc: LibraryDoc | undefined): Step[] =>
  doc && (doc.format === 'study@1' || doc.format === 'study@2') ? (doc.steps as Step[]) : [];
const recordingOf = (s: Step | undefined): string | null => s?.audio?.url ?? s?.audio?.hash ?? null;

export interface CollectionChange {
  guides: { before: number; after: number; changed: number };
  /** Passages published now that the new version leaves out. */
  dropped: string[];
  added: string[];
  /** Steps that name a recording now and would name none: `LUK 1:5-25 stage`. */
  silenced: string[];
  /** Steps whose recording is at another address, steps that would gain one, steps whose text changed. */
  moved: number;
  voiced: number;
  reworded: number;
}

/** Group entries by passage; a collection may hold more than one guide for a passage. */
const byRef = (entries: readonly Entry[]) => {
  const out = new Map<string, Entry[]>();
  for (const e of entries) out.set(e.ref, [...(out.get(e.ref) ?? []), e]);
  return out;
};

/**
 * What would change, guide by guide, from the collection published now to the next one. A guide is
 * matched to the one at its passage (in order, where there are several), and looked up by hash in
 * `liveDoc` and `nextDoc`; one that is the same document is not looked at.
 */
export function compareCollections(
  live: Pick<CollectionDoc, 'entries'>, liveDoc: (hash: string) => LibraryDoc | undefined,
  next: Pick<CollectionDoc, 'entries'>, nextDoc: (hash: string) => LibraryDoc | undefined
): CollectionChange {
  const change: CollectionChange = {
    guides: { before: live.entries.length, after: next.entries.length, changed: 0 }, dropped: [], added: [], silenced: [], moved: 0, voiced: 0, reworded: 0
  };
  const now = byRef(live.entries);
  const then = byRef(next.entries);
  for (const ref of then.keys()) if (!now.has(ref)) change.added.push(ref);
  for (const [ref, guides] of now) {
    const nextGuides = then.get(ref) ?? [];
    if (!nextGuides.length) change.dropped.push(ref);
    guides.forEach((g, i) => {
      const n = nextGuides[i];
      if (!n || n.doc === g.doc) return;
      change.guides.changed++;
      const after = new Map(stepsOf(nextDoc(n.doc)).map((s) => [s.id, s]));
      for (const s of stepsOf(liveDoc(g.doc))) {
        const was = recordingOf(s);
        const is = recordingOf(after.get(s.id));
        if (was && !is) change.silenced.push(`${ref} ${s.id}`);
        else if (was && is && was !== is) change.moved++;
        if (after.get(s.id) && after.get(s.id)!.text !== s.text) change.reworded++;
      }
      const before = new Map(stepsOf(liveDoc(g.doc)).map((s) => [s.id, s]));
      for (const [id, s] of after) if (recordingOf(s) && !recordingOf(before.get(id))) change.voiced++;
    });
  }
  return change;
}

/** The documents a comparison reads from the published side: each changed guide's, matched by passage. */
export function liveGuidesToRead(live: Pick<CollectionDoc, 'entries'>, next: Pick<CollectionDoc, 'entries'>): string[] {
  const then = byRef(next.entries);
  const out = new Set<string>();
  for (const [ref, guides] of byRef(live.entries)) {
    guides.forEach((g, i) => {
      const n = then.get(ref)?.[i];
      if (n && n.doc !== g.doc) out.add(g.doc);
    });
  }
  return [...out];
}

export interface CompareReport {
  /** Steps that would go silent and passages that would be left out: what stops the seed. */
  blocking: number;
  text: string;
  /** One line per step that would go silent or passage left out: the item, what, where. */
  tsv: string;
}

export function compareReport(changes: readonly { itemId: string; change: CollectionChange | null }[]): CompareReport {
  const lines = ['compared with what is published:'];
  const rows: string[] = [];
  let blocking = 0;
  for (const { itemId, change: c } of changes) {
    if (!c) {
      lines.push(`  ${itemId}: not published yet`);
      continue;
    }
    lines.push(`  ${itemId}: ${c.guides.before} guides → ${c.guides.after}, ${c.guides.changed} changed; ` +
      `recordings moved ${c.moved}, gained ${c.voiced}, text changed in ${c.reworded} steps` +
      (c.added.length ? `; ${c.added.length} passages added` : ''));
    if (c.silenced.length) {
      lines.push(`    steps that would lose their recording: ${c.silenced.length} (${c.silenced.slice(0, 6).join(', ')}${c.silenced.length > 6 ? ', …' : ''})`);
    }
    if (c.dropped.length) {
      lines.push(`    passages left out: ${c.dropped.length} (${c.dropped.slice(0, 6).join(', ')}${c.dropped.length > 6 ? ', …' : ''})`);
    }
    blocking += c.silenced.length + c.dropped.length;
    rows.push(...c.silenced.map((s) => `${itemId}\tloses its recording\t${s}`), ...c.dropped.map((r) => `${itemId}\tleft out\t${r}`));
  }
  return { blocking, text: lines.join('\n'), tsv: rows.length ? `${rows.join('\n')}\n` : '' };
}

// A language's checks as one list (decisions.md 91): a row per check, in
// order, each marked when it happens at the same time as the one above (a
// flow step that holds two kinds, like Peer check and back translation).
// The list is what the Checks screen shows and edits; `stepsOf` turns it
// back into the flow steps `saveFlowSteps` writes. Pure, so tests hold it.
import type { KindDef, LanguoidRef } from '@langquest-next/core';

export interface CheckRow {
  kindId: string;
  /** Happens with the check above it (same flow step). Never true for the first row. */
  together: boolean;
  /** Must pass before the next checks: a property of its whole step. */
  checkpoint: boolean;
  /** The step it came from, kept so what the record says about the step stays with it. */
  stepId?: string;
}

export interface Step {
  stepId?: string;
  kindIds: string[];
  checkpoint: boolean;
}

/** A row for every kind in every step, in order. */
export function rowsOf(steps: readonly { id?: string; stepId?: string; kindIds: readonly string[]; checkpoint?: boolean }[]): CheckRow[] {
  return steps.flatMap((s) => s.kindIds.map((kindId, j): CheckRow => {
    const stepId = s.stepId ?? s.id;
    return { kindId, together: j > 0, checkpoint: !!s.checkpoint, ...(stepId ? { stepId } : {}) };
  }));
}

/** The flow steps the rows make: rows marked together join the step above; a step keeps the id it came from. */
export function stepsOf(rows: readonly CheckRow[]): Step[] {
  const out: Step[] = [];
  for (const r of rows) {
    const last = out.at(-1);
    if (r.together && last) last.kindIds.push(r.kindId);
    else out.push({ ...(r.stepId ? { stepId: r.stepId } : {}), kindIds: [r.kindId], checkpoint: r.checkpoint });
  }
  // A step id belongs to one step only: a split keeps it on the first part.
  const seen = new Set<string>();
  return out.map((s) => {
    if (!s.stepId || !seen.has(s.stepId)) { if (s.stepId) seen.add(s.stepId); return s; }
    const { stepId: _drop, ...rest } = s;
    return rest;
  });
}

/** The step number each row shows: rows that happen together share one. */
export function rowNumbers(rows: readonly CheckRow[]): number[] {
  let n = 0;
  return rows.map((r, i) => (r.together && i > 0 ? n : ++n));
}

/** The index of the first row of the step row `i` is in. */
function head(rows: readonly CheckRow[], i: number): number {
  let h = i;
  while (h > 0 && rows[h]!.together) h--;
  return h;
}

/** Rows in the same step as row `i`. */
export function groupOf(rows: readonly CheckRow[], i: number): number[] {
  const h = head(rows, i);
  const out = [h];
  for (let j = h + 1; j < rows.length && rows[j]!.together; j++) out.push(j);
  return out;
}

/** Take row `i` out; the row after it leads its step if `i` did. */
export function removeRow(rows: readonly CheckRow[], i: number): CheckRow[] {
  const out = rows.map((r) => ({ ...r }));
  const [gone] = out.splice(i, 1);
  if (gone && !gone.together && out[i]?.together) out[i] = { ...out[i]!, together: false, checkpoint: gone.checkpoint, ...(gone.stepId ? { stepId: gone.stepId } : {}) };
  return out;
}

/** Move row `from` to `to`, as a check of its own there. */
export function moveRow(rows: readonly CheckRow[], from: number, to: number): CheckRow[] {
  if (from === to || from < 0 || from >= rows.length) return [...rows];
  const moving = rows[from]!;
  const rest = removeRow(rows, from);
  const at = Math.max(0, Math.min(rest.length, to));
  // Landing inside a step splits it: the row after stands alone.
  if (rest[at]?.together) rest[at] = { ...rest[at]!, together: false };
  // It keeps its step's id only when it was the whole step; otherwise the id stays with the rows left there.
  const alone = !moving.together && !rows[from + 1]?.together;
  const { stepId: _keep, ...plain } = moving;
  rest.splice(at, 0, { ...plain, together: false, ...(alone && moving.stepId ? { stepId: moving.stepId } : {}) });
  return rest;
}

/** Row `i` happens with the check above it, or on its own. */
export function setTogether(rows: readonly CheckRow[], i: number, on: boolean): CheckRow[] {
  if (i <= 0 || i >= rows.length || rows[i]!.together === on) return [...rows];
  const out = rows.map((r) => ({ ...r }));
  if (on) {
    out[i] = { ...out[i]!, together: true, checkpoint: out[head(out, i - 1)]!.checkpoint };
  } else {
    out[i] = { ...out[i]!, together: false };
    delete out[i]!.stepId;
  }
  return out;
}

/** The whole step of row `i` must pass, or not. */
export function setCheckpoint(rows: readonly CheckRow[], i: number, on: boolean): CheckRow[] {
  const group = new Set(groupOf(rows, i));
  return rows.map((r, j) => (group.has(j) ? { ...r, checkpoint: on } : { ...r }));
}

/** A check added at the end, on its own. */
export function addRow(rows: readonly CheckRow[], kindId: string): CheckRow[] {
  return [...rows.map((r) => ({ ...r })), { kindId, together: false, checkpoint: false }];
}

/** The other checks that happen at the same time as row `i`, by kind. */
export function sameTimeOf(rows: readonly CheckRow[], i: number): string[] {
  return groupOf(rows, i).filter((j) => j !== i).map((j) => rows[j]!.kindId);
}

/**
 * Row `i` happens at the same time as exactly the checks `others` (kind
 * ids), wherever they are in the list. They join its step, in the list's
 * order, where row `i` stands; checks that were with it and are not chosen
 * any more stay where they are, on their own. The step keeps whether it
 * must pass, and its id when its first check stays in it.
 */
export function setSameTime(rows: readonly CheckRow[], i: number, others: readonly string[]): CheckRow[] {
  const me = rows[i];
  if (!me) return [...rows];
  const group = groupOf(rows, i);
  const lead = rows[group[0]!]!;
  const chosen = new Set([me.kindId, ...others]);
  const joined = rows.filter((r) => chosen.has(r.kindId));
  // What stays put, each row still with the one above it only if that is still the row above it.
  const kept = rows.map((r, j) => ({ r, j })).filter(({ r }) => !chosen.has(r.kindId));
  const rest = kept.map(({ r, j }, k): CheckRow => {
    const sameAbove = k > 0 && kept[k - 1]!.j === j - 1;
    if (r.together && !sameAbove) {
      const { stepId: _id, ...plain } = r;
      return { ...plain, together: false };
    }
    return { ...r };
  });
  const at = kept.filter(({ j }) => j < i).length;
  const step = joined.map((r, k): CheckRow => {
    const { stepId: _id, ...plain } = r;
    return k === 0
      ? { ...plain, together: false, checkpoint: lead.checkpoint, ...(chosen.has(lead.kindId) && lead.stepId ? { stepId: lead.stepId } : {}) }
      : { ...plain, together: true, checkpoint: lead.checkpoint };
  });
  rest.splice(at, 0, ...step);
  return rest;
}

/**
 * A new step that makes something, and a check of its own
 * (docs/decisions/2026-12-04-back-translation-in-stages.md). A step either
 * checks or makes; one that makes is made from what the last step in the list
 * that makes something made (Kabwa to Swahili, then Swahili to English), or
 * from the version when none does, and goes right after that step (and after
 * its own check, when that comes next), before any check that must pass. Its
 * check hears what it makes beside the version. Ids are new beside every kind
 * there is.
 */
export function newMaker(o: {
  /** Its name, as whoever adds it typed it: "Back translation". It is also what it makes. */
  name: string;
  /** The language it is made in. */
  into: string;
  /** That language in the language list, when it is linked. */
  languoid?: LanguoidRef;
  kinds: readonly KindDef[];
  rows: readonly CheckRow[];
  /**
   * In the words of whoever adds it: its check's name, from the step it is made from (none: the version), as
   * "Review Swahili to English back translation", and its button ("Record it").
   */
  names: { check: (from: string | undefined) => string; action: string };
}): { kinds: KindDef[]; rows: CheckRow[]; id: string } {
  const taken = [...o.kinds.map((k) => k.id), ...o.rows.map((r) => r.kindId)];
  const id = freshId(o.name, taken);
  const checkId = freshId(`${id}_check`, [...taken, id]);
  const at = o.rows.map((r) => !!o.kinds.find((k) => k.id === r.kindId)?.produces).lastIndexOf(true);
  const from = at >= 0 ? o.rows[at]!.kindId : undefined;
  // After the step that row is in (the rows done at the same time as it stay together), and after its own check
  // when that comes next.
  let end = at < 0 ? o.rows.length : at + 1;
  const pastStep = () => { while (end < o.rows.length && o.rows[end]!.together) end++; };
  pastStep();
  const checkedBy = from ? o.kinds.find((k) => k.id === from)?.produces?.checkedBy : undefined;
  if (checkedBy && o.rows[end]?.kindId === checkedBy) { end++; pastStep(); }
  const name = o.name.trim();
  const step: KindDef = {
    id, name, description: '', usualReviewer: '',
    produces: { what: name, into: o.into, ...(o.languoid ? { languoid: o.languoid } : {}), action: o.names.action, checkedBy: checkId, ...(from ? { from } : {}) }
  };
  const check: KindDef = { id: checkId, name: o.names.check(from), description: '', usualReviewer: '' };
  return {
    id,
    kinds: [step, check],
    rows: [
      ...o.rows.slice(0, end).map((r) => ({ ...r })),
      { kindId: id, together: false, checkpoint: false }, { kindId: checkId, together: false, checkpoint: false },
      ...o.rows.slice(end).map((r) => ({ ...r }))
    ]
  };
}

/** The steps that make something whose check is `checkId`: what that check hears beside the version. */
export function checkedBy(kinds: readonly KindDef[], checkId: string): KindDef[] {
  return kinds.filter((k) => k.produces?.checkedBy === checkId);
}

/**
 * Which check hears `makerId` when `except` stops hearing it: every step that
 * makes something has one. The first check after it in the list that hears no
 * other step, else the first check after it, else none (the caller adds a
 * check of its own).
 */
export function nextChecker(kinds: readonly KindDef[], rows: readonly CheckRow[], makerId: string, except: string): string | undefined {
  const at = rows.findIndex((r) => r.kindId === makerId);
  const after = rows.slice(at + 1).map((r) => r.kindId)
    .filter((id) => id !== except && id !== makerId && !kinds.find((k) => k.id === id)?.produces);
  return after.find((id) => checkedBy(kinds, id).length === 0) ?? after[0];
}

/** A kind id from a name: its letters and digits, numbered past any taken (config/model.ts newKindId, kept pure here). */
function freshId(name: string, taken: readonly string[]): string {
  const base = name.trim().toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'step';
  const used = new Set(taken);
  if (!used.has(base)) return base;
  for (let n = 2; ; n++) if (!used.has(`${base}_${n}`)) return `${base}_${n}`;
}

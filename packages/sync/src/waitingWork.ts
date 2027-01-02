// What waits to upload, counted as the work people did rather than the events and files that
// carry it (docs/decisions/2026-12-01-sync-counts-work-by-passage.md): the sync icon, the upload
// bar, Sync's Uploads fold and Me's line all read these numbers. Pure.
import { eventPassage, passageInMemory, type AnyEvent, type LanguageState } from '@langquest-next/core';

/** What waits to upload on this device, as people count it. */
export interface WaitingWork {
  /** Passages with this person's own work waiting: their recordings, versions, reviews, notes. */
  passages: number;
  /** Passages waiting only on teammates' recordings held here, which this phone uploads for them. */
  teammates: number;
  /** Things done about no passage (the language's settings, its key terms, dividing a book), one each. */
  other: number;
}

export const NO_WORK: WaitingWork = { passages: 0, teammates: 0, other: 0 };

/** The same counts, so a screen is told only of a change. */
export const sameWork = (a: WaitingWork, b: WaitingWork): boolean =>
  a.passages === b.passages && a.teammates === b.teammates && a.other === b.other;

/**
 * The thing a person did that wrote each event: its command, by event id. An event's id is its
 * command's id and a counter (`<command>:0`), the command's id alone for a command of one event,
 * or the command's id with more after it where a command writes another's events under its own
 * (`<command>:take:0`, `<command>:archive`). A command's own id may hold colons too
 * (`by:<actor>:seed-flow:<uuid>`), so it is found as the shortest id the others extend.
 */
export function commandsOf(eventIds: readonly string[]): Map<string, string> {
  const keys = new Map(eventIds.map((id) => [id, id.replace(/:\d+$/, '')]));
  const roots = new Set<string>();
  const rootOf = (key: string): string => {
    for (let i = key.indexOf(':'); i > 0; i = key.indexOf(':', i + 1)) if (roots.has(key.slice(0, i))) return key.slice(0, i);
    return key;
  };
  // Shorter ids first, so a command's own id is a root before the ids that extend it.
  for (const key of [...new Set(keys.values())].sort((a, b) => a.length - b.length)) roots.add(rootOf(key));
  return new Map([...keys].map(([id, key]) => [id, rootOf(key)]));
}

/** The commands of one reading of the waiting events, worked out once: the same reading is counted again each time the files change. */
const commandsRead = new WeakMap<readonly AnyEvent[], Map<string, string>>();
function commandsIn(events: readonly AnyEvent[]): Map<string, string> {
  let known = commandsRead.get(events);
  if (!known) commandsRead.set(events, known = commandsOf(events.map((e) => e.id)));
  return known;
}

/** Events that lay out the passages rather than work in one: dividing a book is one thing done, not a passage each. */
const LAYOUT = new Set<string>(['v1.UnitAdded', 'v1.UnitHidden', 'v1.UnitRenamed', 'v1.UnitPlaced']);

/**
 * This language's waiting work. `events` are this person's own not yet accepted; `files` the
 * recordings waiting to upload, each with its passage and whether it is this person's own (a
 * teammate's is held here for them, docs/nearby-sync-plan.md 5.8).
 *
 * Each thing done counts once, for every passage it is about: recording a part and publishing a
 * version are several events, but one passage. A thing done about no passage counts once on its
 * own. A passage comes from the event, from a version made in the same waiting list, or from
 * memory (`state`); a command lends its passage to its other events. A passage with only a
 * teammate's recordings waiting is theirs, not this person's.
 */
export function waitingWork(state: LanguageState | null, events: readonly AnyEvent[], files: readonly { unitId: string; mine: boolean }[]): WaitingWork {
  const w = workOf(state, events, files);
  return { passages: w.own.size, teammates: w.held.size, other: w.other };
}

/** What these events are about: each one's own passage, and its command's passages, none for a thing done about no passage. */
function placed(state: LanguageState | null, events: readonly AnyEvent[]):
  { unitOf: (e: AnyEvent) => string | null; commandOf: Map<string, string>; commands: Map<string, Set<string>> } {
  const takes = new Map<string, string>();
  for (const e of events) if (e.type === 'v1.TakeComposed') takes.set(e.payload.takeId, e.payload.unitId);
  const unitOf = (e: AnyEvent): string | null => {
    if (LAYOUT.has(e.type)) return null;
    const of = eventPassage(e);
    if (of === null || of === 'settings') return null;
    if ('take' in of && takes.has(of.take)) return takes.get(of.take)!;
    return state ? passageInMemory(state, of) : 'unitId' in of ? of.unitId || null : null;
  };
  const commandOf = commandsIn(events);
  const commands = new Map<string, Set<string>>();
  for (const e of events) {
    const command = commandOf.get(e.id)!;
    const units = commands.get(command) ?? new Set<string>();
    const unit = unitOf(e);
    if (unit) units.add(unit);
    commands.set(command, units);
  }
  return { unitOf, commandOf, commands };
}

/**
 * The passage each event is about, by event id: its own, or its command's where it names none;
 * null for a thing done about no passage. What the server refused is listed by these
 * (docs/decisions/2026-12-10-sync-and-offline-says-each-thing-once.md).
 */
export function passagesOf(state: LanguageState | null, events: readonly AnyEvent[]): Map<string, string | null> {
  const { unitOf, commandOf, commands } = placed(state, events);
  return new Map(events.map((e) => [e.id, unitOf(e) ?? [...(commands.get(commandOf.get(e.id)!) ?? [])][0] ?? null]));
}

/** The passages behind `waitingWork`'s counts: this person's, teammates' only, and the things done about no passage. */
export function workOf(state: LanguageState | null, events: readonly AnyEvent[], files: readonly { unitId: string; mine: boolean }[]):
  { own: Set<string>; held: Set<string>; other: number } {
  const { commands } = placed(state, events);
  const own = new Set<string>();
  let other = 0;
  for (const units of commands.values()) {
    if (units.size === 0) other++;
    for (const u of units) own.add(u);
  }
  const held = new Set<string>();
  for (const f of files) {
    // A recording of no passage (a note on a shared key term) is a thing done on its own.
    if (!f.unitId) other++;
    else (f.mine ? own : held).add(f.unitId);
  }
  for (const u of own) held.delete(u);
  return { own, held, other };
}

/**
 * The organization's waiting work: about no passage, one for each thing done. `files` are the shared
 * words' recordings here that the server lacks: one whose change waits too is that one thing done, and
 * one whose change went up is a thing done on its own until its file is there (LAN-779).
 */
export function waitingOrgWork(events: readonly AnyEvent[], files: readonly { hash: string }[] = []): number {
  const named = new Set(events.flatMap((e) => (e.type === 'v1.OrgKeyTermRecordingSet' ? [e.payload.blobHash] : [])));
  return new Set(commandsOf(events.map((e) => e.id)).values()).size + files.filter((f) => !named.has(f.hash)).length;
}

/** Where a language's session keeps its waiting work for the organization's other languages' screens (decisions.md 166). */
export const workWaitingKey = (orgId: string, languageId: string) => `work-waiting:${orgId}/${languageId}`;

/** The work a closed language's session left, or null when it left none this build can read. */
export function readWork(raw: string | null | undefined): WaitingWork | null {
  if (!raw) return null;
  try {
    const w = JSON.parse(raw) as Partial<WaitingWork>;
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0);
    return { passages: n(w.passages), teammates: n(w.teammates), other: n(w.other) };
  } catch {
    return null;
  }
}

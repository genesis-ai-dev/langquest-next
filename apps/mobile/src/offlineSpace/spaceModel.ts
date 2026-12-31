// What the files on this device take, by organization, language, book or folder, and passage, and what a removal by
// hand takes with it (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md). Files are names: a hash
// for one in the file store, `study:<name>` for a study file kept by its address. No React, no I/O:
// test/offlineSpaceModel.test.ts.
import { indexesOf, unitLabel, unitOrder, unitParent, unitPlace, unitTitle, type LanguageState } from '@langquest-next/core';
import { t } from '../i18n';

/** A language's files here. `audio`: recordings and the like, the language's own files. `material`: the reference material its kept passages use. */
export interface SpaceLanguage {
  orgId: string;
  languageId: string;
  name: string;
  /** Books in the Bible's order, or the template's folders in its own, each with its passages in order. */
  groups: SpaceGroup[];
  audio: ReadonlyMap<string, readonly string[]>;
  material: ReadonlyMap<string, readonly string[]>;
  /** Files of the language that belong to no passage. */
  audioRest: readonly string[];
  materialRest: readonly string[];
  /** Passages with a file here that the server has not confirmed: never removed. */
  waiting: ReadonlySet<string>;
}
export interface SpaceGroup { key: string; name: string; units: { unitId: string; name: string }[] }
export interface SpaceOrg { orgId: string; name: string; languages: SpaceLanguage[] }

export interface Space {
  orgs: SpaceOrg[];
  /** Downloaded reference material that no kept passage uses: it can go, and it can come back. */
  spare: readonly string[];
  /** Files here that nothing above names (another account's, say): counted, never removed. */
  other: readonly string[];
  sizes: ReadonlyMap<string, number>;
  /** The app's own record on this device: the texts and the history of everyone's work. Counted, never removed. */
  texts: number;
  /** All of the above, once each. */
  total: number;
}

/** What a removal is asked for: everything of an organization or a language, a book's or a folder's passages, one passage, or the spare material. */
export type SpaceTarget =
  | { kind: 'org'; orgId: string }
  | { kind: 'language'; orgId: string; languageId: string }
  | { kind: 'group'; orgId: string; languageId: string; group: string }
  | { kind: 'unit'; orgId: string; languageId: string; unitId: string }
  | { kind: 'spare' };

/** A language's passages that have a file here, in their books or folders. */
export function spaceGroups(state: LanguageState, unitIds: Iterable<string>): SpaceGroup[] {
  const by = new Map<string, { name: string; at: string; units: { unitId: string; name: string; at: string }[] }>();
  for (const unitId of unitIds) {
    const place = unitPlace(state, unitId);
    const inBible = place.canon < 999;
    const folder = inBible ? null : unitParent(state, unitId);
    const key = inBible ? `book:${place.bookId}` : `folder:${folder ?? ''}`;
    let group = by.get(key);
    if (!group) {
      group = {
        name: inBible ? place.bookLabel : (folder && unitLabel(state, folder)) || t('map.other'), units: [],
        at: inBible ? `0${String(place.canon).padStart(3, '0')}` : folder ? `1${unitOrder(state, folder) ?? ''}` : '2'
      };
      by.set(key, group);
    }
    group.units.push({ unitId, name: unitTitle(state, unitId), at: unitOrder(state, unitId) ?? '' });
  }
  const order = <T extends { at: string }>(a: T, b: T) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0);
  return [...by].map(([key, g]) => ({ key, ...g })).sort(order)
    .map(({ key, name, units }) => ({ key, name, units: units.sort(order).map(({ unitId, name: title }) => ({ unitId, name: title })) }));
}

/** The passages of a language that its books and folders hold: never a folder, nor one the language no longer has. */
export function spacePassages(state: LanguageState, unitIds: Iterable<string>): string[] {
  const passages = new Set(indexesOf(state).passages);
  return [...unitIds].filter((u) => passages.has(u));
}

const filesOfUnit = (l: SpaceLanguage, unitId: string): string[] => [...(l.audio.get(unitId) ?? []), ...(l.material.get(unitId) ?? [])];
const filesOfLanguage = (l: SpaceLanguage): string[] => [...[l.audio, l.material].flatMap((m) => [...m.values()].flat()), ...l.audioRest, ...l.materialRest];

/** Each file once. */
export function bytesOf(files: Iterable<string>, sizes: ReadonlyMap<string, number>): number {
  let bytes = 0;
  for (const f of new Set(files)) bytes += sizes.get(f) ?? 0;
  return bytes;
}

/** One line of the list. `target` null: nothing to remove there on its own. */
export interface SpaceRow {
  key: string;
  depth: number;
  name: string;
  bytes: number;
  /** Null for a line with nothing under it. */
  open: boolean | null;
  target: SpaceTarget | null;
  /** Its passages that wait to upload, so that they stay whatever is removed. */
  waiting: number;
  /** The largest of its level, inside the largest of the level above: where a person short of room looks. */
  largest?: boolean;
  /** Of a long book or folder: this many more of its passages, on a tap. */
  more?: number;
}

/** Passages of a book or folder listed at first, and how many more at each tap. */
export const SPACE_STEP = 20;

/** The lines to show, with what is open under each: `open` holds the open lines' keys, `limits` how many passages a book shows past the first `SPACE_STEP`. */
export function spaceRows(space: Space, open: ReadonlySet<string>, limits: ReadonlyMap<string, number> = new Map()): SpaceRow[] {
  const out: SpaceRow[] = [];
  const { sizes } = space;
  const largest = <T>(list: readonly T[], bytes: (x: T) => number) => list.map((x) => ({ x, bytes: bytes(x) })).filter((r) => r.bytes > 0).sort((a, b) => b.bytes - a.bytes);
  for (const { x: org, bytes } of largest(space.orgs, (o) => bytesOf(o.languages.flatMap(filesOfLanguage), sizes))) {
    const key = `org:${org.orgId}`;
    out.push({ key, depth: 0, name: org.name, bytes, open: open.has(key), target: { kind: 'org', orgId: org.orgId }, waiting: org.languages.reduce((n, l) => n + l.waiting.size, 0) });
    if (!open.has(key)) continue;
    for (const { x: l, bytes: size } of largest(org.languages, (one) => bytesOf(filesOfLanguage(one), sizes))) out.push(...languageRows(l, size, sizes, open, limits));
  }
  const spare = bytesOf(space.spare, sizes);
  if (spare > 0) out.push({ key: 'spare', depth: 0, name: t('offline.space.spare'), bytes: spare, open: null, target: { kind: 'spare' }, waiting: 0 });
  const other = bytesOf(space.other, sizes);
  if (other > 0) out.push({ key: 'other', depth: 0, name: t('offline.space.other'), bytes: other, open: null, target: null, waiting: 0 });
  if (space.texts > 0) out.push({ key: 'texts', depth: 0, name: t('offline.space.texts'), bytes: space.texts, open: null, target: null, waiting: 0 });
  return out;
}

/**
 * The device's whole storage in three parts, for the bar: LangQuest, everything else, and free. `width`: each part's
 * share in percent, with a part that is there never too thin to see.
 */
export function storageParts(disk: { total: number; free: number }, langquest: number): { part: 'langquest' | 'other' | 'free'; bytes: number; width: number }[] {
  const other = Math.max(0, disk.total - disk.free - langquest);
  const parts = [{ part: 'langquest' as const, bytes: langquest }, { part: 'other' as const, bytes: other }, { part: 'free' as const, bytes: disk.free }];
  const shares = parts.map((p) => (p.bytes > 0 ? Math.max(THINNEST, (p.bytes / disk.total) * 100) : 0));
  const all = shares.reduce((a, b) => a + b, 0);
  return parts.map((p, i) => ({ ...p, width: all > 0 ? (shares[i]! / all) * 100 : 0 }));
}
/** In percent of the bar. */
const THINNEST = 2;

function languageRows(l: SpaceLanguage, bytes: number, sizes: ReadonlyMap<string, number>, open: ReadonlySet<string>, limits: ReadonlyMap<string, number>): SpaceRow[] {
  const at = { orgId: l.orgId, languageId: l.languageId };
  const key = `lang:${l.orgId}/${l.languageId}`;
  const out: SpaceRow[] = [{ key, depth: 1, name: l.name, bytes, open: open.has(key), target: { kind: 'language', ...at }, waiting: l.waiting.size }];
  if (!open.has(key)) return out;
  for (const g of l.groups) {
    const units = g.units.map((u) => ({ ...u, bytes: bytesOf(filesOfUnit(l, u.unitId), sizes) })).filter((u) => u.bytes > 0);
    if (units.length === 0) continue;
    const groupKey = `${key}/${g.key}`;
    out.push({
      key: groupKey, depth: 2, name: g.name, bytes: bytesOf(units.flatMap((u) => filesOfUnit(l, u.unitId)), sizes), open: open.has(groupKey),
      target: { kind: 'group', ...at, group: g.key }, waiting: units.filter((u) => l.waiting.has(u.unitId)).length
    });
    if (!open.has(groupKey)) continue;
    const limit = SPACE_STEP + (limits.get(groupKey) ?? 0);
    for (const u of units.slice(0, limit)) {
      out.push({ key: `${groupKey}/${u.unitId}`, depth: 3, name: u.name, bytes: u.bytes, open: null, target: { kind: 'unit', ...at, unitId: u.unitId }, waiting: l.waiting.has(u.unitId) ? 1 : 0 });
    }
    if (units.length > limit) out.push({ key: `${groupKey}/more`, depth: 3, name: '', bytes: 0, open: null, target: null, waiting: 0, more: units.length - limit });
  }
  const rest = bytesOf([...l.audioRest, ...l.materialRest], sizes);
  if (rest > 0) out.push({ key: `${key}/rest`, depth: 2, name: t('offline.space.rest'), bytes: rest, open: null, target: null, waiting: 0 });
  return out;
}

/**
 * The lines with the largest marked at each level, for a device almost out of room: the largest organization, its largest
 * language, and that one's largest book or folder. None where nothing here is worth removing (`worthRemoving`).
 */
export function markLargest(rows: readonly SpaceRow[]): SpaceRow[] {
  const marked = new Set<string>();
  let under: string | null = null;
  for (let depth = 0; depth < 3; depth++) {
    let inside = under === null;
    let top: SpaceRow | null = null;
    for (const r of rows) {
      if (under !== null && r.depth < depth) inside = r.key === under;
      if (inside && r.depth === depth && r.target && (!top || r.bytes > top.bytes)) top = r;
    }
    if (!top) break;
    marked.add(top.key);
    under = top.key;
  }
  return rows.map((r) => (marked.has(r.key) ? { ...r, largest: true } : r));
}

/** Would removing offline content help a device with `free` bytes left? Not where all of it is small: other apps hold the space then. */
export function worthRemoving(total: number, free: number, limit: number): boolean {
  return total >= Math.min(100 * 1024 * 1024, limit - free);
}

/** Does a file count in more than one passage, so that the lines' sizes come to more than the total? */
export function spaceShares(space: Space): boolean {
  const seen = new Set<string>();
  for (const l of space.orgs.flatMap((o) => o.languages)) {
    for (const unitId of new Set([...l.audio.keys(), ...l.material.keys()])) {
      for (const f of new Set(filesOfUnit(l, unitId))) { if (seen.has(f)) return true; seen.add(f); }
    }
  }
  return false;
}

/** What a removal asks of one language: these passages, or all of it. */
export interface LanguageRemoval { language: SpaceLanguage; units: readonly string[] | 'all' }

export function removalsOf(space: Space, target: SpaceTarget): LanguageRemoval[] {
  if (target.kind === 'spare') return [];
  const languages = space.orgs.filter((o) => o.orgId === target.orgId).flatMap((o) => o.languages);
  if (target.kind === 'org') return languages.map((language) => ({ language, units: 'all' as const }));
  const language = languages.find((l) => l.languageId === target.languageId);
  if (!language) return [];
  if (target.kind === 'language') return [{ language, units: 'all' }];
  if (target.kind === 'unit') return [{ language, units: [target.unitId] }];
  return [{ language, units: language.groups.find((g) => g.key === target.group)?.units.map((u) => u.unitId) ?? [] }];
}

/**
 * The reference material a removal deletes: what the passages removed use, and no passage that stays, in any language on
 * this device. `waiting`: passages that stay whole, by language (`languageKey`). `neededElsewhere`: what the saved lists
 * of languages the list does not show need. A name that is also a recording of a language here is never taken.
 */
export function materialToRemove(space: Space, removals: readonly LanguageRemoval[], waiting: ReadonlyMap<string, ReadonlySet<string>>, neededElsewhere: ReadonlySet<string>): string[] {
  const going = new Set<string>();
  const stays = new Set(neededElsewhere);
  const asked = new Map(removals.map((r) => [languageKey(r.language), r]));
  for (const l of space.orgs.flatMap((o) => o.languages)) {
    const removal = asked.get(languageKey(l));
    const stay = waiting.get(languageKey(l));
    const units = removal ? (removal.units === 'all' ? null : new Set(removal.units)) : new Set<string>();
    for (const [unitId, files] of l.material) {
      const goes = (units === null || units.has(unitId)) && !stay?.has(unitId);
      for (const f of files) (goes ? going : stays).add(f);
    }
    for (const f of l.materialRest) (units === null && !stay?.size ? going : stays).add(f);
    for (const files of l.audio.values()) for (const f of files) stays.add(f);
    for (const f of l.audioRest) stays.add(f);
  }
  return [...going].filter((f) => !stays.has(f));
}

export const languageKey = (l: Pick<SpaceLanguage, 'orgId' | 'languageId'>): string => `${l.orgId}/${l.languageId}`;

/** What the person is told before a removal. */
export interface RemovalPlan {
  target: SpaceTarget;
  name: string;
  /** What goes, by name, each with its size here: the languages of an organization, the books of a language, the passages of a book. */
  parts: { name: string; bytes: number }[];
  /** How many passages lose their files. */
  passages: number;
  /** What the device gains: less than the sizes shown where a passage that stays uses the same file. */
  bytes: number;
  /** Passages that stay, by name, since some of their recordings are on this device alone. */
  stay: string[];
}

export function removalPlan(space: Space, target: SpaceTarget, name: string, files: Iterable<string>, waiting: ReadonlyMap<string, ReadonlySet<string>>): RemovalPlan {
  const removals = removalsOf(space, target);
  const { sizes } = space;
  const goes = (l: SpaceLanguage, unitId: string) => !waiting.get(languageKey(l))?.has(unitId) && bytesOf(filesOfUnit(l, unitId), sizes) > 0;
  const groupParts = (l: SpaceLanguage) => l.groups.map((g) => ({ name: g.name, bytes: bytesOf(g.units.filter((u) => goes(l, u.unitId)).flatMap((u) => filesOfUnit(l, u.unitId)), sizes) }));
  let passages = 0;
  const stay: string[] = [];
  for (const { language: l, units } of removals) {
    const asked = units === 'all' ? null : new Set(units);
    for (const u of l.groups.flatMap((g) => g.units)) {
      if (asked && !asked.has(u.unitId)) continue;
      if (waiting.get(languageKey(l))?.has(u.unitId)) stay.push(u.name);
      else if (goes(l, u.unitId)) passages += 1;
    }
  }
  const only = removals[0]?.language;
  const parts = target.kind === 'org' ? removals.map(({ language: l }) => ({ name: l.name, bytes: groupParts(l).length ? bytesOf(l.groups.flatMap((g) => g.units).filter((u) => goes(l, u.unitId)).flatMap((u) => filesOfUnit(l, u.unitId)), sizes) : 0 }))
    : !only || target.kind === 'spare' || target.kind === 'unit' ? []
      : target.kind === 'language' ? groupParts(only)
        : (only.groups.find((g) => g.key === target.group)?.units ?? []).filter((u) => goes(only, u.unitId)).map((u) => ({ name: u.name, bytes: bytesOf(filesOfUnit(only, u.unitId), sizes) }));
  return { target, name, parts: parts.filter((p) => p.bytes > 0), passages, bytes: bytesOf(files, sizes), stay };
}

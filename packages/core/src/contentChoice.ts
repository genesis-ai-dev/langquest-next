import { CONTENT_TYPES, contentType, contentTypeIdReads } from './contentTypes';

/**
 * What a person includes in a download and what they leave out
 * (docs/offline-content-plan.md section 2): a switch for each type of
 * reference material, and one for an item where a type has several (two
 * Bibles, say). Only what the person chose is written down: a type or an item
 * with no entry follows the type's start (`ContentType.startsOn`: every type
 * but videos), so a type added later needs no change to a saved choice.
 *
 * A phone remembers the last choice for each language, and keeps the choice
 * with each passage it downloaded (`KeptChoices`), so one book can have its
 * audio and another not. Ids are plain words and are kept as read: an older
 * app keeps a newer one's type it does not know.
 */
export interface ContentChoice {
  /** By type id: included or left out. */
  types?: Record<string, boolean>;
  /** By `itemKey`: one item's own switch, which wins over its type's. */
  items?: Record<string, boolean>;
}

/** A choice nobody has made: every type follows its start. */
export const NO_CHOICE: ContentChoice = Object.freeze({});

/** How a choice names an item of a type: an item can be in two types (a Bible's text and its recordings). */
export const itemKey = (type: string, itemId: string): string => `${type}/${itemId}`;

const own = (o: Record<string, boolean> | undefined, k: string): boolean | undefined =>
  (o && Object.prototype.hasOwnProperty.call(o, k) && typeof o[k] === 'boolean' ? o[k] : undefined);

/**
 * Is this type, or this item of it, included? The item's own switch, then the
 * type's, then the switch of the type it was split from, then the type's
 * start. A type this build does not know is left out: it could not read it.
 */
export function choiceIncludes(choice: ContentChoice | null | undefined, type: string, itemId?: string): boolean {
  if (itemId !== undefined) {
    const item = own(choice?.items, itemKey(type, itemId));
    if (item !== undefined) return item;
  }
  const seen = new Set<string>();
  for (let t = contentType(type); t && !seen.has(t.id); t = contentType(t.from)) {
    seen.add(t.id);
    const chosen = own(choice?.types, t.id);
    if (chosen !== undefined) return chosen;
  }
  return contentType(type)?.startsOn ?? false;
}

/**
 * The choice with one switch changed. A type's switch takes its items' own
 * switches with it, so turning Bible audio off leaves no Bible's audio on;
 * an item's switch changes only that item.
 */
export function withChoice(choice: ContentChoice | null | undefined, type: string, itemId: string | undefined, on: boolean): ContentChoice {
  const types = { ...(choice?.types ?? {}) };
  const items = { ...(choice?.items ?? {}) };
  if (itemId === undefined) {
    types[type] = on;
    for (const k of Object.keys(items)) if (k.startsWith(`${type}/`)) delete items[k];
  } else {
    items[itemKey(type, itemId)] = on;
  }
  return tidy({ types, items });
}

function tidy(c: { types: Record<string, boolean>; items: Record<string, boolean> }): ContentChoice {
  return { ...(Object.keys(c.types).length ? { types: c.types } : {}), ...(Object.keys(c.items).length ? { items: c.items } : {}) };
}

const switches = (raw: unknown, key: (k: string) => boolean): Record<string, boolean> => {
  const out: Record<string, boolean> = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === 'boolean' && key(k)) out[k] = v;
  return out;
};

/** A choice as it was saved or sent, held to its shape: anything else in it is dropped, and nothing readable is an empty choice. */
export function readChoice(raw: unknown): ContentChoice {
  if (typeof raw !== 'object' || raw === null) return {};
  const r = raw as { types?: unknown; items?: unknown };
  const itemReads = (k: string) => { const at = k.indexOf('/'); return at > 0 && k.length <= 300 && contentTypeIdReads(k.slice(0, at)) && k.length > at + 1; };
  return tidy({ types: switches(r.types, contentTypeIdReads), items: switches(r.items, itemReads) });
}

/** One choice in a fixed order of keys, so two that say the same compare equal as text. */
export function choiceText(choice: ContentChoice | null | undefined): string {
  const sorted = (o: Record<string, boolean> | undefined) => Object.fromEntries(Object.entries(o ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const c = readChoice(choice);
  return JSON.stringify({ types: sorted(c.types), items: sorted(c.items) });
}

/** The types this build shows, each with whether the choice includes it: what a list starts from. */
export function choiceByType(choice: ContentChoice | null | undefined): { id: string; on: boolean }[] {
  return CONTENT_TYPES.map((t) => ({ id: t.id, on: choiceIncludes(choice, t.id) }));
}

/**
 * The choice kept with each passage a person downloaded: a book's passages
 * share one, so the choices are kept once (`sets`) and each passage names its
 * own (`units`, an index into `sets`). A kept passage with no entry (the
 * person's own work, or one kept before choices were) follows the remembered
 * choice.
 */
export interface KeptChoices {
  sets: ContentChoice[];
  units: Record<string, number>;
}

export const NO_KEPT_CHOICES: KeptChoices = Object.freeze({ sets: [], units: {} });

/** The kept choices as they were saved, held to their shape; an entry that names no set is dropped. */
export function readKeptChoices(raw: unknown): KeptChoices {
  if (typeof raw !== 'object' || raw === null) return { sets: [], units: {} };
  const r = raw as { sets?: unknown; units?: unknown };
  const sets = Array.isArray(r.sets) ? r.sets.map(readChoice) : [];
  const units: Record<string, number> = {};
  if (typeof r.units === 'object' && r.units !== null && !Array.isArray(r.units)) {
    for (const [unitId, i] of Object.entries(r.units as Record<string, unknown>)) {
      if (typeof i === 'number' && Number.isInteger(i) && i >= 0 && i < sets.length) units[unitId] = i;
    }
  }
  return pack({ sets, units });
}

/** The same choices with no set kept twice and none that no passage names. */
function pack(kept: KeptChoices): KeptChoices {
  const sets: ContentChoice[] = [];
  const at = new Map<string, number>();
  const units: Record<string, number> = {};
  for (const [unitId, i] of Object.entries(kept.units)) {
    const set = kept.sets[i];
    if (!set) continue;
    const text = choiceText(set);
    let to = at.get(text);
    if (to === undefined) { to = sets.push(readChoice(set)) - 1; at.set(text, to); }
    units[unitId] = to;
  }
  return { sets, units };
}

/** The choice a kept passage downloads by: its own, or the remembered one where it has none. */
export function choiceOfUnit(kept: KeptChoices | null | undefined, remembered: ContentChoice | null | undefined, unitId: string): ContentChoice {
  const i = kept && Object.prototype.hasOwnProperty.call(kept.units, unitId) ? kept.units[unitId] : undefined;
  return (i !== undefined ? kept?.sets[i] : undefined) ?? remembered ?? NO_CHOICE;
}

/** These passages kept with this choice, in place of any they had. */
export function keepUnitsWith(kept: KeptChoices | null | undefined, unitIds: Iterable<string>, choice: ContentChoice): KeptChoices {
  const sets = [...(kept?.sets ?? []), readChoice(choice)];
  const units = { ...(kept?.units ?? {}) };
  for (const unitId of unitIds) units[unitId] = sets.length - 1;
  return pack({ sets, units });
}

/** These passages' choices forgotten: they are no longer kept by choice. */
export function forgetUnits(kept: KeptChoices | null | undefined, unitIds: Iterable<string>): KeptChoices {
  const units = { ...(kept?.units ?? {}) };
  for (const unitId of unitIds) delete units[unitId];
  return pack({ sets: kept?.sets ?? [], units });
}

/** Of these passages, those whose choice includes the type, or the item of it. */
export function unitsIncluding(
  kept: KeptChoices | null | undefined, remembered: ContentChoice | null | undefined, unitIds: Iterable<string>, type: string, itemId?: string
): string[] {
  return [...unitIds].filter((unitId) => choiceIncludes(choiceOfUnit(kept, remembered, unitId), type, itemId));
}

/**
 * Passages by the choice they download with. A book's passages share one, so the groups are
 * few: what fetches ahead works a group out once.
 */
export function unitsByChoice(unitIds: Iterable<string>, choiceOf: (unitId: string) => ContentChoice): { choice: ContentChoice; unitIds: string[] }[] {
  const groups = new Map<string, { choice: ContentChoice; unitIds: string[] }>();
  for (const unitId of unitIds) {
    const choice = choiceOf(unitId);
    const key = choiceText(choice);
    const g = groups.get(key);
    if (g) g.unitIds.push(unitId);
    else groups.set(key, { choice, unitIds: [unitId] });
  }
  return [...groups.values()];
}

/**
 * Does anything on this device include a type for an item: the remembered choice, or the choice kept with any passage?
 * What a phone asks a teammate for (docs/offline-content-plan.md section 6): the text of an item nobody here chose is
 * not asked for, and a book downloaded with its guides still gets them after the remembered choice changed.
 */
export function includedAnywhere(choice: ContentChoice | null | undefined, kept: KeptChoices | null | undefined, type: string, itemId?: string): boolean {
  if (choiceIncludes(choice, type, itemId)) return true;
  if (!kept) return false;
  const used = new Set(Object.values(kept.units));
  return [...used].some((i) => kept.sets[i] !== undefined && choiceIncludes(kept.sets[i], type, itemId));
}

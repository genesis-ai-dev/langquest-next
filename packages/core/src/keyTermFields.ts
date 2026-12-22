import type { EventEnvelope } from './events';
import type { Hlc } from './hlc';
import type { Register } from './state';

/**
 * Key word fields (docs/decisions/2026-11-30-key-word-fields.md).
 *
 * A key word carries a few fields every language starts with (the built-in
 * ones below, Caleb's pick of 2026-11-30), and any number an organization or
 * a language adds of its own: text, one choice from a list, several choices,
 * or links to other key words of the same language. Admins choose which
 * fields show, at two levels, as reference material is chosen: the
 * organization for every language (`v1.OrgKeyTermFieldShown`, its stream),
 * then a language for its team (`v1.KeyTermFieldShown`, its stream), which
 * follows the organization until it says otherwise.
 *
 * A field's value on a word is one of two events in the word's language:
 * `v1.KeyTermValueSet` for a field that holds one value (text, a choice,
 * yes or no), `v1.KeyTermItemSet` for one that holds several (choices,
 * linked words, other forms), one item at a time so two people adding
 * different items never lose one. Each change is kept whole by its event id
 * (grow-only), so a word's page can show its history; the current value is
 * derived from them at read time, the latest clock winning per field (or per
 * field and item).
 *
 * Merges: a field's kind is set once (earliest wins), its name is a register;
 * each choice is a register per (field, choice); what shows is a register
 * per field at each level.
 */

/** The kinds of field an organization or a language can add. */
export const KEY_TERM_FIELD_KINDS = ['text', 'choice', 'choices', 'words'] as const;
export type KeyTermFieldKind = (typeof KEY_TERM_FIELD_KINDS)[number];

/** How a built-in field holds its value; a field someone added holds one of `KeyTermFieldKind`. */
type BuiltInFieldKind = 'recording' | 'text' | 'yesNo' | 'choice' | 'forms' | 'notes' | 'history' | 'media';

/**
 * The fields every language starts with, in the order a word shows them
 * (fields someone added come after Other forms). Recording, the notes and
 * the history are what the app already kept; Definition, Proper noun,
 * Status and Other forms are new values on a word. Pictures and videos
 * (`picture`, 2026-12-18) are the key-word list's own (`KeyWordDoc.media`,
 * libraryDocs.ts): a word shows those of the list word it comes from
 * (docs/decisions/2026-12-18-a-key-word-shows-pictures-and-videos.md).
 */
const BUILT_IN_KEY_TERM_FIELDS: readonly { fieldId: string; kind: BuiltInFieldKind }[] = [
  { fieldId: 'recording', kind: 'recording' },
  { fieldId: 'definition', kind: 'text' },
  { fieldId: 'picture', kind: 'media' },
  { fieldId: 'properNoun', kind: 'yesNo' },
  { fieldId: 'status', kind: 'choice' },
  { fieldId: 'otherForms', kind: 'forms' },
  { fieldId: 'notes', kind: 'notes' },
  // Notes on a word's links to the organization's shared words (sharedKeyTerms.ts).
  { fieldId: 'linkNotes', kind: 'notes' },
  { fieldId: 'history', kind: 'history' }
];

/** Built-in ids, which no added field may take. `picture` was kept for pictures before they were built (2026-11-30). */
export const RESERVED_KEY_TERM_FIELD_IDS: readonly string[] = BUILT_IN_KEY_TERM_FIELDS.map((f) => f.fieldId);

/** Status's choices (TBX usage status): the word to use, a word in use, a word not to use. */
export const KEY_TERM_STATUSES = ['preferred', 'inUse', 'doNotUse'] as const;

/** Proper noun's values. */
export const YES_NO = ['yes', 'no'] as const;

/** A field or choice id: letters, digits, _ and -, as a cluster id. */
export const KEY_TERM_FIELD_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,80}$/;

export type KeyTermFieldLanguageSay = 'shown' | 'hidden' | 'inherit';

export interface KeyTermFieldOrgEvents {
  /** A field the organization adds to every language's key words. The kind is set once (earliest wins); the name is a register. */
  'v1.OrgKeyTermFieldDefined': { fieldId: string; name: string; kind: KeyTermFieldKind };
  /** One choice of an organization field that holds choices. Register per (field, choice); `removed` takes it off the list. */
  'v1.OrgKeyTermFieldOptionSet': { fieldId: string; optionId: string; label: string; removed: boolean };
  /** Whether a field shows in every language, unless a language says otherwise. Register per field. */
  'v1.OrgKeyTermFieldShown': { fieldId: string; shown: boolean };
}

export interface KeyTermFieldWorkEvents {
  /** A field the language adds to its own key words. As `v1.OrgKeyTermFieldDefined`. */
  'v1.KeyTermFieldDefined': { fieldId: string; name: string; kind: KeyTermFieldKind };
  /** One choice of a language's own field. As `v1.OrgKeyTermFieldOptionSet`. */
  'v1.KeyTermFieldOptionSet': { fieldId: string; optionId: string; label: string; removed: boolean };
  /** The language's say on one field: show it, hide it, or follow the organization. Register per field. */
  'v1.KeyTermFieldShown': { fieldId: string; state: KeyTermFieldLanguageSay };
  /** A word's value for a field that holds one value ('' clears it). Grow-only; the latest per (word, field) is the value. */
  'v1.KeyTermValueSet': { termId: string; fieldId: string; value: string };
  /** One item of a field that holds several, on or off. Grow-only; the latest per (word, field, item) decides. */
  'v1.KeyTermItemSet': { termId: string; fieldId: string; item: string; on: boolean };
}

interface KeyTermFieldDef {
  /** Set once: the earliest definition's. '' while only a choice has arrived. */
  kind: { value: KeyTermFieldKind | ''; hlc: Hlc; eventId: string };
  name: Register<string>;
  /** optionId -> the choice; `first` is the earliest clock it was set at, which orders the list. */
  options: Record<string, Register<{ label: string; removed: boolean }> & { first: Hlc }>;
}

export interface OrgKeyTermFields {
  defs: Record<string, KeyTermFieldDef>;
  /** fieldId -> shown in every language. */
  shown: Record<string, Register<boolean>>;
}

export interface LanguageKeyTermFields {
  defs: Record<string, KeyTermFieldDef>;
  /** fieldId -> the language's say. */
  shown: Record<string, Register<KeyTermFieldLanguageSay>>;
}

/** One change to a word's field, kept whole (grow-only by event id). */
export interface KeyTermFieldChange {
  fieldId: string;
  /** `v1.KeyTermValueSet`. */
  value?: string;
  /** `v1.KeyTermItemSet`. */
  item?: string;
  on?: boolean;
  actorId: string;
  hlc: Hlc;
}

export function emptyOrgKeyTermFields(): OrgKeyTermFields {
  return { defs: {}, shown: {} };
}

export function emptyLanguageKeyTermFields(): LanguageKeyTermFields {
  return { defs: {}, shown: {} };
}

const NONE = { hlc: '', eventId: '' };
const replaces = (current: { hlc: Hlc; eventId: string } | undefined, e: EventEnvelope) =>
  !current || current.hlc === '' || current.hlc < e.hlc || (current.hlc === e.hlc && current.eventId < e.id);
const comesBefore = (current: { hlc: Hlc; eventId: string }, e: EventEnvelope) =>
  current.hlc === '' || e.hlc < current.hlc || (e.hlc === current.hlc && e.id < current.eventId);

function def(defs: Record<string, KeyTermFieldDef>, fieldId: string): KeyTermFieldDef {
  return (defs[fieldId] ??= { kind: { value: '', ...NONE }, name: { value: '', ...NONE }, options: {} });
}

function applyDefinition(defs: Record<string, KeyTermFieldDef>, e: EventEnvelope): void {
  if (e.type === 'v1.OrgKeyTermFieldDefined' || e.type === 'v1.KeyTermFieldDefined') {
    const p = e.payload as KeyTermFieldWorkEvents['v1.KeyTermFieldDefined'];
    const d = def(defs, p.fieldId);
    if (comesBefore(d.kind, e)) d.kind = { value: p.kind, hlc: e.hlc, eventId: e.id };
    if (replaces(d.name, e)) d.name = { value: p.name, hlc: e.hlc, eventId: e.id };
    return;
  }
  const p = e.payload as KeyTermFieldWorkEvents['v1.KeyTermFieldOptionSet'];
  const options = def(defs, p.fieldId).options;
  const prior = options[p.optionId];
  const first = prior && prior.first !== '' && prior.first < e.hlc ? prior.first : e.hlc;
  options[p.optionId] = replaces(prior, e)
    ? { value: { label: p.label, removed: p.removed }, hlc: e.hlc, eventId: e.id, first }
    : { ...prior!, first };
}

/** Fold one organization-stream field event into `OrgState.keyTermFields`. Order-independent; the caller guards ids. */
export function applyOrgKeyTermFieldEvent(state: OrgKeyTermFields, e: EventEnvelope): void {
  if (e.type === 'v1.OrgKeyTermFieldShown') {
    const p = e.payload as KeyTermFieldOrgEvents['v1.OrgKeyTermFieldShown'];
    if (replaces(state.shown[p.fieldId], e)) state.shown[p.fieldId] = { value: p.shown, hlc: e.hlc, eventId: e.id };
    return;
  }
  applyDefinition(state.defs, e);
}

/** Fold one language-stream field definition or say into `LanguageState.keyTermFields`. */
export function applyLanguageKeyTermFieldEvent(state: LanguageKeyTermFields, e: EventEnvelope): void {
  if (e.type === 'v1.KeyTermFieldShown') {
    const p = e.payload as KeyTermFieldWorkEvents['v1.KeyTermFieldShown'];
    if (replaces(state.shown[p.fieldId], e)) state.shown[p.fieldId] = { value: p.state, hlc: e.hlc, eventId: e.id };
    return;
  }
  applyDefinition(state.defs, e);
}

/** Keep one change to a word's field (`v1.KeyTermValueSet`, `v1.KeyTermItemSet`). Grow-only by event id. */
export function applyKeyTermFieldChange(changes: Record<string, KeyTermFieldChange>, e: EventEnvelope): void {
  if (e.type === 'v1.KeyTermValueSet') {
    const p = e.payload as KeyTermFieldWorkEvents['v1.KeyTermValueSet'];
    changes[e.id] = { fieldId: p.fieldId, value: p.value, actorId: e.actorId, hlc: e.hlc };
    return;
  }
  const p = e.payload as KeyTermFieldWorkEvents['v1.KeyTermItemSet'];
  changes[e.id] = { fieldId: p.fieldId, item: p.item, on: p.on, actorId: e.actorId, hlc: e.hlc };
}

// ---- derivations ----------------------------------------------------------------

type KeyTermFieldSource = 'builtIn' | 'organization' | 'language';

export interface KeyTermField {
  fieldId: string;
  /** What the organization or language called it; '' for a built-in field, which the app names. */
  name: string;
  kind: KeyTermFieldKind | BuiltInFieldKind;
  /** The choices of a field that holds them, in the order they were added; Status's are `KEY_TERM_STATUSES` with no label. */
  options: { optionId: string; label: string }[];
  source: KeyTermFieldSource;
  /** Shown on a word in this language (or, for the organization's own view, in every language that follows it). */
  shown: boolean;
  /** Who decided `shown`: the language, the organization, or nobody yet (every field shows until someone hides it). */
  shownBy: 'language' | 'organization' | 'default';
  /** What the organization says, which a language follows until it says otherwise. */
  orgShown: boolean;
}

function optionsOf(d: KeyTermFieldDef): { optionId: string; label: string }[] {
  return Object.entries(d.options)
    .filter(([, o]) => !o.value.removed)
    .sort(([a, x], [b, y]) => (x.first < y.first ? -1 : x.first > y.first ? 1 : a < b ? -1 : 1))
    .map(([optionId, o]) => ({ optionId, label: o.value.label }));
}

function added(defs: Record<string, KeyTermFieldDef> | undefined): [string, KeyTermFieldDef][] {
  return Object.entries(defs ?? {})
    .filter(([fieldId, d]) => d.kind.value !== '' && !RESERVED_KEY_TERM_FIELD_IDS.includes(fieldId))
    .sort(([a, x], [b, y]) => (x.kind.hlc < y.kind.hlc ? -1 : x.kind.hlc > y.kind.hlc ? 1 : a < b ? -1 : 1));
}

/**
 * Every field a language's key words have, in the order a word shows them:
 * Recording, Definition, Pictures and videos, Proper noun, Status, Other forms, the
 * organization's own fields, the language's own fields, then the notes and
 * the history. Pass `language` null for the organization's own view (every
 * language that follows it).
 */
export function keyTermFieldsFor(org: OrgKeyTermFields | undefined, language: LanguageKeyTermFields | null | undefined): KeyTermField[] {
  const say = (fieldId: string, source: KeyTermFieldSource): Pick<KeyTermField, 'shown' | 'shownBy' | 'orgShown'> => {
    const orgSay = source === 'language' ? undefined : org?.shown[fieldId]?.value;
    const orgShown = orgSay ?? true;
    const own = language ? language.shown[fieldId]?.value : undefined;
    if (own === 'shown' || own === 'hidden') return { shown: own === 'shown', shownBy: 'language', orgShown };
    return { shown: orgShown, shownBy: orgSay === undefined ? 'default' : 'organization', orgShown };
  };
  const builtIn = (fieldId: string, kind: BuiltInFieldKind): KeyTermField => ({
    fieldId, name: '', kind, source: 'builtIn',
    options: fieldId === 'status' ? KEY_TERM_STATUSES.map((optionId) => ({ optionId, label: '' })) : [],
    ...say(fieldId, 'builtIn')
  });
  const own = (source: 'organization' | 'language') => ([fieldId, d]: [string, KeyTermFieldDef]): KeyTermField => ({
    fieldId, name: d.name.value, kind: d.kind.value as KeyTermFieldKind, source, options: optionsOf(d), ...say(fieldId, source)
  });
  // The notes and the history come after the fields people added.
  const notesAt = BUILT_IN_KEY_TERM_FIELDS.findIndex((f) => f.fieldId === 'notes');
  const head = BUILT_IN_KEY_TERM_FIELDS.slice(0, notesAt).map((f) => builtIn(f.fieldId, f.kind));
  const tail = BUILT_IN_KEY_TERM_FIELDS.slice(notesAt).map((f) => builtIn(f.fieldId, f.kind));
  const orgFields = added(org?.defs).map(own('organization'));
  const languageFields = language ? added(language.defs).filter(([id]) => !org?.defs[id]?.kind.value).map(own('language')) : [];
  return [...head, ...orgFields, ...languageFields, ...tail];
}

/** Whether a language shows a field on its words. */
export function keyTermFieldShown(fields: readonly KeyTermField[], fieldId: string): boolean {
  return fields.find((f) => f.fieldId === fieldId)?.shown ?? false;
}

export interface KeyTermFieldValues {
  /** fieldId -> the latest value and who set it, when it is not ''. */
  values: Record<string, { value: string; actorId: string; hlc: Hlc }>;
  /** fieldId -> the items that are on, in the order they were first added. */
  items: Record<string, string[]>;
  /** Every change, newest first. */
  history: (KeyTermFieldChange & { eventId: string })[];
}

/** A word's field values, worked out from its changes: the latest clock wins per field, and per field and item. */
export function keyTermFieldValues(changes: Record<string, KeyTermFieldChange> | undefined): KeyTermFieldValues {
  const all = Object.entries(changes ?? {}).map(([eventId, c]) => ({ ...c, eventId }))
    .sort((a, b) => (a.hlc < b.hlc ? -1 : a.hlc > b.hlc ? 1 : a.eventId < b.eventId ? -1 : 1));
  const latest = new Map<string, { value: string; actorId: string; hlc: Hlc }>();
  const itemState = new Map<string, { fieldId: string; item: string; on: boolean; first: Hlc }>();
  for (const c of all) {
    if (c.value !== undefined) latest.set(c.fieldId, { value: c.value, actorId: c.actorId, hlc: c.hlc });
    else if (c.item !== undefined) {
      const key = `${c.fieldId}\n${c.item}`;
      const prior = itemState.get(key);
      itemState.set(key, { fieldId: c.fieldId, item: c.item, on: c.on === true, first: prior?.first ?? c.hlc });
    }
  }
  const values: KeyTermFieldValues['values'] = {};
  for (const [fieldId, v] of latest) if (v.value !== '') values[fieldId] = v;
  const items: KeyTermFieldValues['items'] = {};
  for (const s of [...itemState.values()].filter((s) => s.on).sort((a, b) => (a.first < b.first ? -1 : a.first > b.first ? 1 : a.item < b.item ? -1 : 1))) {
    (items[s.fieldId] ??= []).push(s.item);
  }
  return { values, items, history: all.reverse() };
}

/** A word's definition: what someone set in the Definition field, else the meaning written when the word was made. */
export function keyTermDefinition(term: { gloss: string; fields: KeyTermFieldValues }): string {
  return term.fields.values['definition']?.value ?? term.gloss;
}

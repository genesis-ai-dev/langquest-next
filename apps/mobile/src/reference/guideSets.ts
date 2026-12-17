// Study guides published in several languages, chosen as one (decision 84).
// FIA's guides are one collection per language ("FIA study guides
// (French)"), so an admin chooses FIA and then the language its team reads,
// rather than one of fourteen look-alike rows. Collections that follow the
// same method from the same organization are one set; the members chosen
// for a language are what its team is offered, and the others stay out of
// the way (`chosenOnly`). Pure, so it is tested (test/guideSets.test.ts).
import {
  guideSetOf, helpsSize, recommendedFor,
  type CollectionDoc, type DictionaryDoc, type HelpsDoc, type LanguageRecommendation, type LanguageState, type LibraryDoc, type LibraryItemView, type MaterialDoc, type Register
} from '@langquest-next/core';
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import type { SharedItem } from '../library/model';
import { languageLabel, sameLanguage } from './languages';

/** "FIA study guides (English)" -> "FIA": the short name of a set of guides. */
export function guideShortName(name: string): string {
  const short = name.replace(/\(.*?\)/g, '').replace(/study guides?/i, '').replace(/guides?/i, '').trim();
  return short || name;
}

/** Where a library item comes from: the organization it follows or was copied from; '' for one made here. */
export function originOf(it: Pick<LibraryItemView, 'subscription' | 'copiedFrom'>): string {
  return it.subscription?.sourceOrgId ?? it.copiedFrom?.orgId ?? '';
}

/** The method a collection, key-word list or set of notes follows ("FIA", "AOSN"): the document says, or an older collection's title does. */
export function patternOf(doc: CollectionDoc | MaterialDoc | HelpsDoc | DictionaryDoc): string | null {
  return doc.pattern || (doc.format === 'collection@1' && /\bFIA\b/.test(doc.title) ? 'FIA' : null);
}

/** A document that can be one language of a set: a guide collection, a key-word list (decision 172), or a set of notes on verses. */
type SetDoc = CollectionDoc | MaterialDoc | HelpsDoc | DictionaryDoc;
const setDoc = (doc: LibraryDoc | null | undefined): SetDoc | null =>
  doc?.format === 'collection@1' || doc?.format === 'helps@1' || doc?.format === 'dictionary@1' || (doc?.format === 'material@1' && doc.kind === 'key_terms') ? doc : null;

/**
 * The set a document belongs to: a collection, or a key-word list, in one
 * language that follows a method; null for anything else. A method's guides
 * and its key words are two sets (`FIA` and `FIA|words`), chosen apart.
 */
export function setKeyOf(origin: string, doc: LibraryDoc | null | undefined): string | null {
  // Core's rule, which a phone's nearby walk follows too (review P13), with the publisher in front.
  const set = doc ? guideSetOf(doc) : null;
  return set ? `${origin}|${set}` : null;
}

/** What a set's members are: guides, key-word lists (`FIA|words`), or notes, questions or pictures on verses (`AOSN|notes`). */
export type SetKind = 'guide' | 'words' | 'notes' | 'questions' | 'pictures' | 'dictionary';
export function setKindOf(set: Pick<GuideSet, 'key'>): SetKind {
  const m = /\|(words|notes|questions|pictures|dictionary)$/.exec(set.key);
  return (m?.[1] as SetKind | undefined) ?? 'guide';
}

/** Whether a set's members are key-word lists (its rows count words, not passages). */
export const isWordSet = (set: Pick<GuideSet, 'key'>): boolean => setKindOf(set) === 'words';

/** How much a member holds: a collection's passages, a list's words, or a set's notes, questions or pictures. */
/** A member's download size, when its document says. */
const bytesOf = (d: SetDoc): { bytes?: number } => (d.format === 'dictionary@1' && d.bytes !== undefined ? { bytes: d.bytes } : {});
const sizeOf = (d: SetDoc): number => (d.format === 'collection@1' ? d.entries.length : d.format === 'helps@1' ? helpsSize(d) : d.format === 'dictionary@1' ? d.words.length : d.terms?.length ?? 0);

export interface SetMember {
  /** This organization's library item, once it has the member. */
  itemId: string | null;
  /** What another organization shares, while this organization has not taken it. */
  shared: SharedItem | null;
  name: string;
  /** ISO 639-3. */
  language: string;
  /** Its languoid's code when that is another ("cmn" for Aquifer's "zht"; decision 2026-12-07-imported-material-links-to-its-languoid). */
  languoid?: string;
  /** How many passages it has a guide for; for a key-word list, how many words; for a set of notes, how many notes. */
  passages: number;
  /** What a phone downloads to keep it whole, when its document says (a dictionary's `bytes`). */
  bytes?: number;
}

export interface GuideSet {
  key: string;
  pattern: string;
  /** "FIA study guides": a member's name without its language. */
  name: string;
  /** One per language, the most passages first. */
  members: SetMember[];
}

/** A member's languoid code, when its document has one that is not its own code. */
const languoidOf = (d: SetDoc): { languoid?: string } => {
  const code = 'languoid' in d ? d.languoid?.code : undefined;
  return code && !sameLanguage(code, d.language) ? { languoid: code } : {};
};

/** "FIA study guides (French)" -> "FIA study guides"; "… (Chinese (Simplified))" too. */
export function setName(name: string): string {
  return name.replace(/\s*\((?:[^()]|\([^()]*\))*\)\s*$/, '').trim() || name;
}

/**
 * The sets among the organization's guides and what others share. A
 * language this organization already has is never offered again from
 * another organization's list, and a set needs two languages: a
 * collection in one language is just a guide.
 */
export function guideSets(
  own: readonly { it: LibraryItemView; doc: LibraryDoc | null }[],
  shared: readonly { s: SharedItem; doc: LibraryDoc | null }[]
): GuideSet[] {
  const sets = new Map<string, GuideSet>();
  const add = (key: string, doc: SetDoc, m: SetMember) => {
    const set = sets.get(key) ?? { key, pattern: patternOf(doc)!, name: setName(m.name), members: [] };
    if (!set.members.some((x) => sameLanguage(x.language, m.language))) set.members.push(m);
    sets.set(key, set);
  };
  for (const { it, doc } of own) {
    const key = setKeyOf(originOf(it), doc);
    const d = setDoc(doc);
    if (key && d && !it.archived) add(key, d, { itemId: it.itemId, shared: null, name: it.name, language: d.language!, ...languoidOf(d), passages: sizeOf(d), ...bytesOf(d) });
  }
  for (const { s, doc } of shared) {
    const key = setKeyOf(s.org_id, doc);
    const d = setDoc(doc);
    if (key && d) add(key, d, { itemId: null, shared: s, name: s.name, language: d.language!, ...languoidOf(d), passages: sizeOf(d), ...bytesOf(d) });
  }
  return [...sets.values()]
    .filter((set) => set.members.length > 1)
    .map((set) => ({ ...set, members: [...set.members].sort((a, b) => b.passages - a.passages || a.language.localeCompare(b.language)) }));
}

/**
 * What of a set reaches a language's team: the members recommended there
 * (by the organization or the language), else, for a language that never
 * chose, every member in the library it has not hidden, as any guide in the
 * library reaches (reference/offered.ts). A set of key-word lists, or of notes
 * on verses, reaches only the members chosen.
 */
export function setReach(set: GuideSet, orgRecs: Record<string, Register<boolean>> | undefined, state: LanguageState | null): SetMember[] {
  const rec = recommendedFor(orgRecs, state);
  const held = set.members.filter((m) => m.itemId);
  const chosen = held.filter((m) => rec.has(m.itemId!));
  // Key words and notes reach a team only in the language chosen for it (decision 172), so its phones fetch that one alone.
  if (chosen.length || setKindOf(set) !== 'guide') return chosen;
  return held.filter((m) => state?.languageReferences[m.itemId!]?.value !== 'hidden');
}

/**
 * The member to suggest: the one already chosen when there is exactly one,
 * else the reader's language when the set has it, else English, else the
 * one with the most passages.
 */
export function suggestedMember(set: GuideSet, reader: string, chosen: readonly SetMember[] = []): SetMember {
  if (chosen.length === 1) return set.members.find((m) => m.language === chosen[0]!.language) ?? chosen[0]!;
  return set.members.find((m) => sameLanguage(m.language, reader))
    ?? set.members.find((m) => sameLanguage(m.languoid, reader))
    ?? set.members.find((m) => m.language === 'eng')
    ?? set.members[0]!;
}

/** One write in a language's own log: its say on one library item (`v1.ReferenceSet`). */
export interface ReferenceSay { itemId: string; state: LanguageRecommendation }

/**
 * The writes that make `itemId` the set's one language for a language's
 * team: it is recommended there and the set's other members in the library
 * are hidden there; and the writes that put each say back (Undo). `state`
 * is the language's, or null for a language not yet made.
 */
export function chooseSetLanguage(set: GuideSet, itemId: string, state: LanguageState | null): { says: ReferenceSay[]; undo: ReferenceSay[] } {
  return chooseSetLanguages(set, [itemId], state);
}

/**
 * The writes that make `itemIds` the set's languages for a language's team,
 * as `chooseSetLanguage` does for one: a dictionary may come in several, so
 * each person can read it in a language they know (Caleb, 2026-12-07).
 */
export function chooseSetLanguages(set: GuideSet, itemIds: readonly string[], state: LanguageState | null): { says: ReferenceSay[]; undo: ReferenceSay[] } {
  const says: ReferenceSay[] = [];
  const undo: ReferenceSay[] = [];
  const now = (id: string) => state?.languageReferences[id]?.value ?? 'inherit';
  const set1 = (id: string, to: LanguageRecommendation) => {
    if (now(id) === to) return;
    says.push({ itemId: id, state: to });
    undo.push({ itemId: id, state: now(id) });
  };
  for (const itemId of itemIds) set1(itemId, 'recommended');
  for (const m of set.members) if (m.itemId && !itemIds.includes(m.itemId)) set1(m.itemId, 'hidden');
  return { says, undo };
}

/** The writes that take a whole set away from a language's team, and their Undo. */
export function hideSet(set: GuideSet, state: LanguageState | null): { says: ReferenceSay[]; undo: ReferenceSay[] } {
  const says: ReferenceSay[] = [];
  const undo: ReferenceSay[] = [];
  for (const m of set.members) {
    const before = (m.itemId && state?.languageReferences[m.itemId]?.value) || 'inherit';
    if (!m.itemId || before === 'hidden') continue;
    says.push({ itemId: m.itemId, state: 'hidden' });
    undo.push({ itemId: m.itemId, state: before });
  }
  return { says, undo };
}

/** A guide source as the matcher sees it: its document, and where its item comes from. */
interface Source { hash: string; origin?: string }

/**
 * The guide sources a passage may use, without the set members its
 * language did not choose: once a member of a set is in the first group
 * (recommended or linked to the passage), the set's other members in the
 * later groups (the rest of the library) are left out, so a team that
 * chose French FIA is not handed English FIA where French has no guide.
 */
export function chosenOnly<T extends Source>(groups: readonly T[][], get: (hash: string) => LibraryDoc | null): T[][] {
  const [first = [], ...rest] = groups;
  const key = (s: T) => setKeyOf(s.origin ?? '', get(s.hash));
  const chosen = new Set(first.map(key).filter((k): k is string => !!k));
  if (!chosen.size) return groups.map((g) => [...g]);
  return [[...first], ...rest.map((g) => g.filter((s) => { const k = key(s); return !k || !chosen.has(k); }))];
}

/** The languages of a guide set that a passage's team chose: its method ("FIA") and its languages (["swa"]). */
export interface ChosenGuideLanguage { pattern: string; languages: string[] }

/**
 * The guide set's languages the first group (recommended or linked to the
 * passage) holds, or null when it holds none. `chosenOnly` leaves the set's
 * other languages out, so a passage that none of them has a guide for gets
 * none at all: the passage says so (LAN-383), not that it has no Study step.
 * A team may choose several languages of one set (decision 84); each is named.
 */
export function chosenGuideLanguage<T extends Source>(first: readonly T[], get: (hash: string) => LibraryDoc | null): ChosenGuideLanguage | null {
  let set: string | null = null;
  let pattern = '';
  const languages: string[] = [];
  for (const s of first) {
    const doc = get(s.hash);
    // A collection with a method and a language is one language of a guide set (core `guideSetOf`).
    if (doc?.format !== 'collection@1' || !doc.language) continue;
    const key = setKeyOf(s.origin ?? '', doc);
    if (!key || (set && key !== set)) continue;
    if (!set) { set = key; pattern = patternOf(doc)!; }
    if (!languages.includes(doc.language)) languages.push(doc.language);
  }
  return set ? { pattern, languages } : null;
}

/**
 * The line that says none of the chosen languages of a guide set has a guide
 * for the passage: "No FIA guide in Swahili for this passage", each chosen
 * language named (LAN-383). The passage's path, the Study screen and What
 * helps all say it. Null when no language was chosen.
 */
export function noGuideInLine(missing: { pattern: string; languages: readonly string[] } | null): string | null {
  if (!missing?.languages.length) return null;
  return t('passage.path.noStudyIn', { pattern: missing.pattern, language: joinAnd(missing.languages.map(languageLabel)) });
}

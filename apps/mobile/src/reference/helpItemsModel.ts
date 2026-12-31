// What can help a language's team, as one list (Get ready, question 2): the
// organization's Bibles, guides, key words and notes, and what other
// organizations share; which of them go together (FIA's guides and FIA's key
// words, decision 172), and what a search of the list finds. Pure, so it is
// tested (test/helpItemsModel.test.ts); the screen's hook only gathers the
// inputs.
import type { LanguageState, LibraryDoc, LibraryItemView, OrgState, SourceDoc } from '@langquest-next/core';
import { t } from '../i18n';
import type { BibleSummary } from '../sources/bibleBrain';
import { bibleBrainIdsOf, providerName } from './biblesModel';
import { sourceLine, type SharedItem } from '../library/model';
import { guideSets, originOf, patternOf, setKeyOf, setKindOf, setReach, suggestedMember, type GuideSet, type ReferenceSay, type SetMember, guideShortName } from './guideSets';
import { memberIn } from './languageChoices';
import { docInLanguages, docLanguage, sameLanguage, languageLabel } from './languages';
import { refKindLabel, refKindOf, type RecAction, type RecState, type RefKind } from './model';

export interface HelpItem {
  key: string;
  /** In this organization's library; null for one another organization shares, followed when turned on. */
  itemId: string | null;
  shared: SharedItem | null;
  name: string;
  kind: RefKind;
  doc: LibraryDoc;
  on: boolean;
  /** Where it comes from, as a line under its name. */
  owner: string;
  /** The organization it is followed from or shared by, when it is another's. */
  from: string | null;
  /** A guide set in several languages (FIA), chosen as one with its language (decision 84), and what of it reaches the team. */
  set?: { set: GuideSet; reach: SetMember[] };
  /** A Bible Brain Bible not in the library yet: published there (Add a Bible's way) when turned on, as New language does (LAN-194). */
  bibleBrain?: { bibleId: string };
  /**
   * Where it comes from and the method it follows ("langquest|FIA"): items
   * with the same family go together, as FIA's guides and FIA's key words
   * do (decision 172). Absent for anything that follows no method.
   */
  family?: string;
  /** A language of a guide set the library has, shown as it stands and not changed yet: what others share is still coming, and tapping it asks which language. */
  waits?: true;
}

export interface HelpItemsInput {
  /** The organization's material, current and not archived. */
  items: readonly LibraryItemView[];
  /** What other organizations share that this one does not already hold. */
  others: readonly SharedItem[];
  doc: (hash: string | null | undefined) => LibraryDoc | null;
  itemOf: (itemId: string) => LibraryItemView | null | undefined;
  recommendations: OrgState['recommendations'] | undefined;
  state: LanguageState | null;
  /** Item ids recommended to this language (core's `recommendedFor`). */
  offered: { has(itemId: string): boolean };
  /** The language the team reads, and the one the reader reads. */
  reads: string;
  languages?: readonly string[];
  reader: string;
  /** Shared documents are still arriving. */
  guidesIncoming: boolean;
  /** Bible Brain's Bibles in the team's languages, as far as it has answered: the same Bibles New language offers. */
  bibleBrain?: readonly BibleSummary[];
}

/** A Bible Brain Bible as its listing: what it is called and has, before it is in the library. No books, so it is never read as one. */
function bibleBrainListing(b: BibleSummary): SourceDoc {
  const only = (x: { OT?: string; NT?: string }) => ({ ...(x.OT ? { OT: x.OT } : {}), ...(x.NT ? { NT: x.NT } : {}) });
  return {
    format: 'source@1', name: b.name, abbreviation: b.abbreviation || b.bibleId, language: b.language, versification: '',
    provider: { kind: 'biblebrain', bibleId: b.bibleId, text: only(b.text), audio: only(b.audio) },
    offline: 'stream', copyright: {}, books: [], deps: []
  };
}

/**
 * Whether shared guides are still arriving: the list is not loaded, or some
 * document is not here yet (and nothing failed). Sibling languages arrive
 * after the one already in the library; until then that one is shown but
 * cannot be tapped (`waits`), because tapping it would turn FIA off instead
 * of asking which language. Others share over a thousand Bibles, so this can
 * take minutes: what the library has never waits for it to be seen (Carl,
 * 2026-12-10, when FIA was missing from a slow tablet all that time).
 */
export function guidesArriving(loaded: boolean, docsPending: boolean, failed: boolean): boolean {
  return (!loaded || docsPending) && !failed;
}

/** By name, examples last; never by on or off, so a row stays put when it is switched. */
const rank = (h: HelpItem) => (/example/i.test(h.name) ? 1 : 0);

/** A guide collection, key-word list or set of notes in one language that follows a method (one language of a set). */
const patterned = (doc: LibraryDoc) =>
  (doc.format === 'collection@1' || doc.format === 'helps@1' || doc.format === 'dictionary@1' || (doc.format === 'material@1' && doc.kind === 'key_terms')) && !!patternOf(doc);

/** "langquest|FIA", from a set's key ("langquest|FIA|words") or an item's origin and method. */
function familyOf(origin: string, doc: LibraryDoc): string | undefined {
  const pattern = doc.format === 'collection@1' || doc.format === 'material@1' || doc.format === 'helps@1' || doc.format === 'dictionary@1' ? patternOf(doc) : null;
  return pattern ? `${origin}|${pattern}` : undefined;
}

/**
 * Whether an item reaches a team only when chosen for it: a Bible, a
 * key-word list, or a set of notes on verses (each book a download of its
 * own). A guide or a single note reaches the team unless hidden there.
 */
export const reachesWhenChosen = (kind: RefKind, doc: LibraryDoc | null | undefined): boolean =>
  kind === 'source' || kind === 'words' || doc?.format === 'helps@1' || doc?.format === 'dictionary@1';

/** The kind of a set's row: its members'. */
const SET_KIND: Record<ReturnType<typeof setKindOf>, RefKind> = { guide: 'guide', words: 'words', notes: 'note', questions: 'questions', pictures: 'pictures', dictionary: 'dictionary' };

export function helpItems(i: HelpItemsInput): HelpItem[] {
  const out: HelpItem[] = [];
  const say = i.state?.languageReferences ?? {};
  // FIA's collections, one per language, are one row whose language is chosen (decision 84).
  const sets = guideSets(i.items.map((it) => ({ it, doc: i.doc(it.current) })), i.others.map((s) => ({ s, doc: i.doc(s.latest_hash) })));
  const setKeys = new Set(sets.map((x) => x.key));
  for (const set of sets) {
    // Until every shared document is in, only a set the library has some of, and it waits: its sheet lists every language, not the first two that arrived.
    if (i.guidesIncoming && !set.members.some((m) => m.itemId)) continue;
    const reach = setReach(set, i.recommendations, i.state);
    const first = reach[0] ?? set.members[0]!;
    const doc = first.itemId ? i.doc(i.itemOf(first.itemId)?.current) : i.doc(first.shared?.latest_hash);
    const heldFrom = set.members.map((m) => (m.itemId ? i.itemOf(m.itemId)?.subscription?.sourceOrgName ?? i.itemOf(m.itemId)?.copiedFrom?.orgName : m.shared?.org_name)).find(Boolean) ?? null;
    if (!doc) continue;
    out.push({ key: `set:${set.key}`, itemId: null, shared: null, name: set.name, kind: SET_KIND[setKindOf(set)], doc, on: reach.length > 0,
      owner: heldFrom ? t('getReady.helps.fromOrg', { org: heldFrom }) : '', from: heldFrom, set: { set, reach }, family: set.key.replace(/\|(words|notes|questions|pictures|dictionary)$/, ''), ...(i.guidesIncoming ? { waits: true } : {}) });
  }
  for (const it of i.items) {
    const doc = i.doc(it.current);
    const kind = refKindOf(doc);
    // A question set placed on verses (helps@1) is a row; an older question list in the library is not reference material.
    if (!doc || !kind || (kind === 'questions' && doc.format !== 'helps@1')) continue;
    if (setKeys.has(setKeyOf(originOf(it), doc) ?? '')) continue;
    // A Bible, a key-word list or a set of notes reaches the team when chosen for it; a guide or note in the library reaches it unless hidden here (reference/offered.ts).
    const on = reachesWhenChosen(kind, doc) ? i.offered.has(it.itemId) : say[it.itemId]?.value !== 'hidden';
    const following = it.source === 'subscription' && it.subscription?.active ? it.subscription.sourceOrgName : null;
    const family = familyOf(originOf(it), doc);
    out.push({ key: it.itemId, itemId: it.itemId, shared: null, name: it.name, kind, doc, on, owner: sourceLine(it), from: following, ...(family ? { family } : {}), ...(i.guidesIncoming && patterned(doc) ? { waits: true } : {}) });
  }
  for (const s of i.others) {
    const doc = i.doc(s.latest_hash);
    const kind = refKindOf(doc);
    if (!doc || !kind || (kind !== 'source' && kind !== 'guide' && kind !== 'words' && doc.format !== 'helps@1' && doc.format !== 'dictionary@1')) continue;
    if (setKeys.has(setKeyOf(s.org_id, doc) ?? '')) continue;
    if (i.guidesIncoming && patterned(doc)) continue;
    // Another organization's guides, key words and sets of notes in a language the team may read: the language's own or the reader's.
    if (kind !== 'source' && !docInLanguages(doc, [...(i.languages ?? [i.reads]), i.reader])) continue;
    const family = familyOf(s.org_id, doc);
    out.push({ key: `shared:${s.org_id}/${s.item_id}`, itemId: null, shared: s, name: s.name, kind, doc, on: false, owner: t('getReady.helps.fromOrg', { org: s.org_name }), from: s.org_name, ...(family ? { family } : {}) });
  }
  out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  // After the library's and the shared Bibles, Bible Brain's that neither has: the list holds every Bible New language offered (LAN-194).
  const held = bibleBrainIdsOf([...i.items.map((it) => i.doc(it.current)), ...i.others.map((s) => i.doc(s.latest_hash))]);
  for (const b of i.bibleBrain ?? []) {
    if (held.has(b.bibleId)) continue;
    held.add(b.bibleId);
    out.push({ key: `biblebrain:${b.bibleId}`, itemId: null, shared: null, name: b.name, kind: 'source', doc: bibleBrainListing(b), on: false,
      owner: providerName('biblebrain'), from: null, bibleBrain: { bibleId: b.bibleId } });
  }
  return out;
}

/**
 * What goes with an item (decision 172): the rest of its family, so FIA's
 * key words for FIA's guides, and FIA's guides for its key words. The item
 * itself is not in the list.
 */
export function relatedItems(h: HelpItem, items: readonly HelpItem[]): HelpItem[] {
  if (!h.family) return [];
  return items.filter((x) => x.key !== h.key && x.family === h.family);
}

/** A family as a search filter shows it: the related items, the one they go with first. */
export function familyItems(family: string, items: readonly HelpItem[]): HelpItem[] {
  return items.filter((x) => x.family === family);
}

/** What a document says about itself, for search: a collection's description, a list's or note's text, a Bible's name. */
function aboutOf(doc: LibraryDoc): string {
  switch (doc.format) {
    case 'collection@1': return `${doc.title} ${doc.description}`;
    case 'material@1': return `${doc.title} ${doc.body ?? ''} ${doc.source ?? ''}`;
    case 'source@1': return `${doc.name} ${doc.abbreviation}`;
    case 'study@1': case 'study@2': return `${doc.title} ${doc.source}`;
    case 'helps@1': case 'dictionary@1': return `${doc.title} ${doc.description ?? ''} ${doc.source}`;
    default: return '';
  }
}

/** Letters as a search compares them: lower case, accents left off ("espanol" finds "Español"). */
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Is every word typed in the text, in any order, ignoring case and accents? An empty search matches everything. */
export function matchesWords(text: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(text);
  return words.every((w) => hay.includes(w));
}

/**
 * Does an item match a search of the list: its name, who it is from, its
 * language (every language of a set), its kind ("key words"), the method
 * it follows ("FIA") and what its document says about itself. Every word
 * typed must be found, in any order, ignoring case and accents.
 */
export function matchesHelpItem(h: HelpItem, query: string): boolean {
  if (!query.trim()) return true;
  const languages = h.set ? h.set.set.members.map((m) => m.language) : [docLanguage(h.doc)];
  const hay = [
    h.name, h.owner, h.from ?? '', refKindLabel(h.kind), h.family?.split('|')[1] ?? '', aboutOf(h.doc),
    ...languages.flatMap((code) => (code ? [code, languageLabel(code)] : []))
  ].join(' ');
  return matchesWords(hay, query);
}

/**
 * Does the organization have it: an item in its library, or a set it has a
 * language of. What another organization shares is not in it until it is
 * turned on (followed, or copied).
 */
export function inLibrary(h: HelpItem): boolean {
  return h.set ? h.set.set.members.some((m) => m.itemId !== null) : h.itemId !== null;
}

/**
 * What a search of the list shows: the items that match every word typed,
 * among a family's items when a "Goes with" filter is set (a row's related
 * link). Typed words and the filter combine.
 */
export function searchHelps(items: readonly HelpItem[], query: string, family: string | null): HelpItem[] {
  return (family ? familyItems(family, items) : items).filter((x) => matchesHelpItem(x, query));
}

interface HelpSections {
  bibles: HelpItem[];
  guides: HelpItem[];
  words: HelpItem[];
  /** Notes for translators, questions and pictures on verses, and other material. */
  notes: HelpItem[];
  /** While searching: what the organization does not have yet, last, by kind (`inLibrary`). */
  notYet: HelpItem[];
}

// A set of questions or pictures on verses lists with the notes (unfoldingWord's Translation Questions, UBS's pictures).
const SECTION: Record<RefKind, number> = { source: 0, guide: 1, words: 2, note: 3, other: 3, questions: 3, pictures: 3, dictionary: 3 };

/**
 * The list's sections, by kind. A search (`notYetApart`) lists what the
 * organization does not have yet on its own, after everything it has, so
 * what is already the team's comes first.
 */
export function helpSections(items: readonly HelpItem[], notYetApart: boolean): HelpSections {
  const held = notYetApart ? items.filter(inLibrary) : items;
  const of = (n: number) => held.filter((x) => SECTION[x.kind] === n);
  const notYet = notYetApart ? items.filter((x) => !inLibrary(x)) : [];
  return {
    bibles: of(0), guides: of(1), words: of(2), notes: of(3),
    notYet: notYet.map((x, i) => ({ x, i })).sort((a, b) => SECTION[a.x.kind] - SECTION[b.x.kind] || a.i - b.i).map(({ x }) => x)
  };
}

/**
 * The rows that say how many related items are on ("1 related resource
 * turned on"), with how many: in each family, the first row in `order` that
 * is on and has related items on. One row a family, so the list says it
 * once, on the row the others came with (FIA's guides, above its key words).
 */
export function relatedLinks(order: readonly HelpItem[], items: readonly HelpItem[]): Map<string, number> {
  const out = new Map<string, number>();
  const told = new Set<string>();
  for (const h of order) {
    if (!h.family || !h.on || told.has(h.family)) continue;
    const n = relatedItems(h, items).filter((x) => x.on).length;
    if (!n) continue;
    out.set(h.key, n);
    told.add(h.family);
  }
  return out;
}

/** A related set's language to turn on: the language just chosen, else English, else the one the reader would be offered. */
export function relatedMember(set: GuideSet, language: string | null, reader: string): SetMember {
  return (language ? memberIn(set, language) : null) ?? memberIn(set, 'eng') ?? suggestedMember(set, reader);
}

/** One item turned on with another; for a set, the language it is turned on in. */
export interface TurnOn { item: HelpItem; member: SetMember | null }

/**
 * What turning `h` on turns on with it (decision 172): each related item
 * that is off, a set in `language` (the language `h` is turned on in) as
 * far as it has it. Nothing when `h` is on already (choosing another
 * language for it); turning something off never touches the others.
 */
export function turnOnWith(h: HelpItem, items: readonly HelpItem[], language: string | null, reader: string): TurnOn[] {
  if (h.on) return [];
  return relatedItems(h, items).filter((x) => !x.on).map((x) => ({ item: x, member: x.set ? relatedMember(x.set.set, language, reader) : null }));
}

/**
 * The say that turns an item on for a language's team, as its switch does:
 * what the language hid follows the organization again (a Bible only when
 * the organization recommends it), else it is recommended here.
 */
export function turnOnSay(itemId: string, kind: RefKind, r: RecState, doc?: LibraryDoc | null): ReferenceSay {
  const chosenOnly = reachesWhenChosen(kind, doc);
  return { itemId, state: r.language === 'hidden' && (r.org || !chosenOnly) ? 'inherit' : 'recommended' };
}

/**
 * What a help's switch does for a language's team. Off: a Bible, key-word
 * list or set of notes stops being recommended here (hidden when the
 * organization recommends it), and a guide or note is hidden here. On: what
 * was hidden follows the organization again, else it is recommended here.
 */
export function switchAction(h: Pick<HelpItem, 'on' | 'kind' | 'doc'>, r: RecState): RecAction {
  const chosenOnly = reachesWhenChosen(h.kind, h.doc);
  return h.on
    ? (chosenOnly && !r.org ? 'inherit' : 'hide')
    : (r.language === 'hidden' && (r.org || !chosenOnly) ? 'inherit' : 'recommend');
}

/**
 * The guide sets that follow the team's main reference language when it
 * changes from `before` to `main`, each with its member in `main`: a set the
 * team has in one other language. One the team does not have stays off, and
 * one the admin offers in several languages keeps them all (Caleb, 2026-12-08).
 */
export function setsFollowing(
  sets: readonly GuideSet[], recommendations: OrgState['recommendations'] | undefined, state: LanguageState | null, main: string, before: string | undefined
): { set: GuideSet; member: SetMember }[] {
  if (sameLanguage(main, before)) return [];
  const out: { set: GuideSet; member: SetMember }[] = [];
  for (const set of sets) {
    const reach = setReach(set, recommendations, state);
    const member = memberIn(set, main);
    if (!member || reach.length !== 1 || sameLanguage(reach[0]!.language, main)) continue;
    out.push({ set, member });
  }
  return out;
}

/** "FIA study guides (English)" for a team that reads English: "FIA study guides". */
export function plainName(name: string, reads: string): string {
  return name.replace(new RegExp(`\\s*\\(${reads}\\)\\s*$`), '').trim() || name;
}

/** A help's name as its row shows it, for a toast: "FIA study guides", "FIA key words", without the team's language. */
export function helpName(x: HelpItem, reads: string): string {
  return x.kind === 'guide' ? t('getReady.helps.namedGuides', { name: guideShortName(x.name) }) : plainName(x.name, reads);
}

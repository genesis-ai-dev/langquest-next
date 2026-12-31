import { refusal } from './commands';
import type { EventPayloads } from './events';
import { KEY_TERM_FIELD_ID, RESERVED_KEY_TERM_FIELD_IDS, type KeyTermFieldKind } from './keyTermFields';
import { libraryItemView, type LibraryItemState } from './library';
import type { LibraryKind } from './libraryDocs';
import { isMoreOpen, type License } from './license';
import {
  clusterName, languageInfo, languageRemoval, orgLicense, orgName, orgRemoval, type LanguageTarget, type OrgEventType, type OrgState
} from './org';
import { contentTypeSwitches } from './references';
import { sharedKeyTerm } from './sharedKeyTerms';

/**
 * Commands for the organization's stream: what a change to the organization,
 * its languages, clusters, library or shared key words means, as the events
 * that bring the fold to what was asked (docs/decisions/2026-12-10-core-builds-org-events-and-returns-keys-not-english.md).
 * The app, the Worker's admin API and the library seed all build these
 * events here, so a change through any of them means the same thing.
 *
 * Pure: each reads the fold (none, for the seed) and returns event specs,
 * and nothing when nothing would change, so asking twice writes once.
 * Whoever appends a spec gives it its id and clock: the org session, the
 * Worker (admin.ts) or the seed. What a caller may do, and its own refusals
 * (the API's 404 for an unknown language), stay with the caller.
 */

/** One write to the organization's stream. */
export type OrgEventSpec<T extends OrgEventType = OrgEventType> = { [K in T]: { type: K; payload: EventPayloads[K] } }[T];

type Org = OrgState | null;
/** What the library commands read: an organization's library, or none (the seed, which publishes without reading). */
type LibraryOrg = Pick<OrgState, 'library'> | null;

const spec = <T extends OrgEventType>(type: T, payload: EventPayloads[T]): OrgEventSpec<T> => ({ type, payload }) as OrgEventSpec<T>;

// ---- the organization ------------------------------------------------------------------

/** Its name from now on. */
export function renameOrg(org: Org, name: string): OrgEventSpec<'v1.OrgRenamed'>[] {
  const next = name.trim();
  return next === orgName(org) ? [] : [spec('v1.OrgRenamed', { name: next })];
}

/** Removed (true) or restored (false); nothing is deleted (docs/decisions/2026-12-03-an-admin-removes-an-organization.md). */
export function setOrgRemoved(org: Org, removed: boolean): OrgEventSpec<'v1.OrgRemoved'>[] {
  return removed === !!orgRemoval(org) ? [] : [spec('v1.OrgRemoved', { removed })];
}

/** Open the organization's license further; a license no more open than the one it has changes nothing (decision 38). */
export function setOrgLicense(org: Org, license: License): OrgEventSpec<'v1.LicenseSet'>[] {
  return isMoreOpen(license, orgLicense(org)) ? [spec('v1.LicenseSet', { license })] : [];
}

// ---- languages ------------------------------------------------------------------------------

/**
 * A new language: listed with its code in lower case, its name (its code in
 * capitals when it has none) and the language its reference material is in
 * (English unless said, the language of most of what LangQuest shares;
 * decision 84), and linked to a languoid when one was picked from
 * the language list (decision 78). Nothing when it is listed already: its
 * stream's id is taken.
 */
export function addLanguage(org: Org, c: { languageId: string; name: string; code: string; sourceCode?: string; languoidId?: string | null }): OrgEventSpec<'v1.LanguageAdded' | 'v1.LanguageCodeSet'>[] {
  if (languageInfo(org, c.languageId)) return [];
  const code = c.code.trim().toLowerCase();
  const added = spec('v1.LanguageAdded', { languageId: c.languageId, name: c.name.trim() || code.toUpperCase(), code, sourceCode: c.sourceCode || 'eng' });
  return c.languoidId ? [added, spec('v1.LanguageCodeSet', { languageId: c.languageId, code, languoidId: c.languoidId })] : [added];
}

/** A language's name from now on. */
export function renameLanguage(org: Org, languageId: string, name: string): OrgEventSpec<'v1.LanguageRenamed'>[] {
  const next = name.trim();
  return next === languageInfo(org, languageId)?.name ? [] : [spec('v1.LanguageRenamed', { languageId, name: next })];
}

/** Which language in the world it is: its code, and the languoid it is linked to, or none (decision 78). */
export function setLanguageCode(org: Org, languageId: string, code: string, languoidId: string | null): OrgEventSpec<'v1.LanguageCodeSet'>[] {
  const info = languageInfo(org, languageId);
  return info && info.code === code && info.languoidId === languoidId ? [] : [spec('v1.LanguageCodeSet', { languageId, code, languoidId })];
}

/** Where its work happens, for Reports (decision 41). */
export function setLanguageCountry(org: Org, languageId: string, country: string): OrgEventSpec<'v1.LanguageCountrySet'>[] {
  const info = languageInfo(org, languageId);
  return info && info.country === country ? [] : [spec('v1.LanguageCountrySet', { languageId, country })];
}

/** What it aims to record, from when and by when, for Reports (decision 41). */
export function setLanguageTarget(org: Org, languageId: string, target: LanguageTarget): OrgEventSpec<'v1.LanguageTargetSet'>[] {
  const now = languageInfo(org, languageId)?.target;
  const same = !!now && now.scope === target.scope && now.startDate === target.startDate && now.targetDate === target.targetDate;
  return same ? [] : [spec('v1.LanguageTargetSet', { languageId, scope: target.scope, startDate: target.startDate, targetDate: target.targetDate })];
}

/** Removed (true) or restored (false); nothing is deleted (docs/decisions/2026-12-03-an-admin-removes-a-language.md). */
export function setLanguageRemoved(org: Org, languageId: string, removed: boolean): OrgEventSpec<'v1.LanguageRemoved'>[] {
  return removed === !!languageRemoval(org, languageId) ? [] : [spec('v1.LanguageRemoved', { languageId, removed })];
}

// ---- clusters (decision 108) ------------------------------------------------------------------

/** Is this language in this cluster now? */
export function inCluster(org: Org, clusterId: string, languageId: string): boolean {
  return org?.clusters?.[clusterId]?.languages[languageId]?.value === true;
}

/**
 * The events that bring a cluster to what was asked: its name when it is
 * new or changed, a tag for each language put in that is not in yet, and
 * one off for each taken out that is in.
 */
export function clusterEvents(org: Org, change: { clusterId: string; name?: string; add?: readonly string[]; remove?: readonly string[] }): OrgEventSpec<'v1.ClusterNamed' | 'v1.LanguageClusterSet'>[] {
  const out: OrgEventSpec<'v1.ClusterNamed' | 'v1.LanguageClusterSet'>[] = [];
  const name = change.name?.trim();
  if (name && name !== clusterName(org, change.clusterId)) out.push(spec('v1.ClusterNamed', { clusterId: change.clusterId, name }));
  for (const languageId of new Set(change.add ?? [])) {
    if (!inCluster(org, change.clusterId, languageId)) out.push(spec('v1.LanguageClusterSet', { languageId, clusterId: change.clusterId, inCluster: true }));
  }
  for (const languageId of new Set(change.remove ?? [])) {
    if (inCluster(org, change.clusterId, languageId)) out.push(spec('v1.LanguageClusterSet', { languageId, clusterId: change.clusterId, inCluster: false }));
  }
  return out;
}

// ---- the library (docs/library.md) ----------------------------------------------------------

type CopiedFrom = NonNullable<EventPayloads['v1.LibraryItemDefined']['copiedFrom']>;

const itemOf = (org: LibraryOrg, itemId: string) => libraryItemView(org?.library ?? ({} as Record<string, LibraryItemState>), itemId);

/** An item's name and description, when it is new or they changed. A copy says what it was copied from. */
export function defineLibraryItem(org: LibraryOrg, c: { itemId: string; kind: LibraryKind; name: string; description: string; copiedFrom?: CopiedFrom }): OrgEventSpec<'v1.LibraryItemDefined'>[] {
  const it = itemOf(org, c.itemId);
  if (it && it.name === c.name && it.description === c.description) return [];
  return [spec('v1.LibraryItemDefined', { itemId: c.itemId, kind: c.kind, name: c.name, description: c.description, ...(c.copiedFrom ? { copiedFrom: c.copiedFrom } : {}) })];
}

/** A document as a version of an item, unless that exact document already is one. */
export function publishLibraryVersion(org: LibraryOrg, c: { itemId: string; kind: LibraryKind; docHash: string; note?: string }): OrgEventSpec<'v1.LibraryVersionPublished'>[] {
  if (itemOf(org, c.itemId)?.versions.some((v) => v.docHash === c.docHash)) return [];
  return [spec('v1.LibraryVersionPublished', { itemId: c.itemId, kind: c.kind, docHash: c.docHash, ...(c.note ? { note: c.note } : {}) })];
}

/**
 * Publish a document as a version of an item this organization controls:
 * the item's definition when it is new or renamed, then the version.
 * Refused for an item that follows another organization: copy it to change it.
 */
export function publishToLibrary(
  org: LibraryOrg,
  c: { itemId: string; kind: LibraryKind; name: string; description: string; docHash: string; note?: string; copiedFrom?: CopiedFrom }
): OrgEventSpec<'v1.LibraryItemDefined' | 'v1.LibraryVersionPublished'>[] {
  if (itemOf(org, c.itemId)?.source === 'subscription') throw refusal('followsAnother');
  const { docHash, note, ...item } = c;
  return [...defineLibraryItem(org, item), ...publishLibraryVersion(org, { itemId: c.itemId, kind: c.kind, docHash, ...(note ? { note } : {}) })];
}

/** Whether other organizations see an item, and may follow it; following needs sharing, so it is never one without the other. */
export function setLibrarySharing(org: LibraryOrg, c: { itemId: string; kind: LibraryKind; shared: boolean; subscribable: boolean }): OrgEventSpec<'v1.LibrarySharingSet'>[] {
  const subscribable = c.shared && c.subscribable;
  const it = itemOf(org, c.itemId);
  if (it && it.shared === c.shared && it.subscribable === subscribable) return [];
  return [spec('v1.LibrarySharingSet', { itemId: c.itemId, kind: c.kind, shared: c.shared, subscribable })];
}

/** Out of the lists, or back in them; nothing that uses it changes. */
export function archiveLibraryItem(org: LibraryOrg, c: { itemId: string; kind: LibraryKind; archived: boolean }): OrgEventSpec<'v1.LibraryItemArchived'>[] {
  return itemOf(org, c.itemId)?.archived === c.archived ? [] : [spec('v1.LibraryItemArchived', { itemId: c.itemId, kind: c.kind, archived: c.archived })];
}

type Subscription = NonNullable<LibraryItemState['subscription']['value']>;

/**
 * Follow another organization's item (docs/library.md, "Following"): as
 * `itemId` here, at `docHash`, its latest version. Nothing that already
 * stands is written again.
 */
export function followLibraryItem(
  org: LibraryOrg, c: { itemId: string; kind: LibraryKind; docHash: string } & Omit<Subscription, 'active'>
): OrgEventSpec<'v1.LibrarySubscribed' | 'v1.LibraryPinned'>[] {
  const was = org?.library[c.itemId]?.subscription.value;
  const same = !!was && was.active && was.sourceOrgId === c.sourceOrgId && was.sourceOrgName === c.sourceOrgName
    && was.sourceItemId === c.sourceItemId && was.name === c.name && was.autoUpdate === c.autoUpdate;
  const sub = spec('v1.LibrarySubscribed', {
    itemId: c.itemId, kind: c.kind, sourceOrgId: c.sourceOrgId, sourceOrgName: c.sourceOrgName, sourceItemId: c.sourceItemId, name: c.name, autoUpdate: c.autoUpdate, active: true
  });
  return [...(same ? [] : [sub]), ...pinLibraryVersion(org, { itemId: c.itemId, kind: c.kind, docHash: c.docHash })];
}

/** Change how an item here follows its source, or stop following (its pinned version stays in use). Nothing for an item that follows nothing. */
export function setFollowing(org: LibraryOrg, itemId: string, change: { autoUpdate?: boolean; active?: boolean }): OrgEventSpec<'v1.LibrarySubscribed'>[] {
  const it = org?.library[itemId];
  const sub = it?.subscription.value;
  const kind = it?.kind.value;
  if (!sub || !kind) return [];
  const autoUpdate = change.autoUpdate ?? sub.autoUpdate;
  const active = change.active ?? sub.active;
  if (autoUpdate === sub.autoUpdate && active === sub.active) return [];
  return [spec('v1.LibrarySubscribed', { itemId, kind, sourceOrgId: sub.sourceOrgId, sourceOrgName: sub.sourceOrgName, sourceItemId: sub.sourceItemId, name: sub.name, autoUpdate, active })];
}

/** The version a followed item uses from now on. */
export function pinLibraryVersion(org: LibraryOrg, c: { itemId: string; kind: LibraryKind; docHash: string }): OrgEventSpec<'v1.LibraryPinned'>[] {
  return org?.library[c.itemId]?.pinned.value === c.docHash ? [] : [spec('v1.LibraryPinned', { itemId: c.itemId, kind: c.kind, docHash: c.docHash })];
}

/** Recommend a library item to every language, or stop (decision 62). */
export function recommendReference(org: Pick<OrgState, 'recommendations'> | null, itemId: string, recommended: boolean): OrgEventSpec<'v1.ReferenceRecommended'>[] {
  return (org?.recommendations[itemId]?.value === true) === recommended ? [] : [spec('v1.ReferenceRecommended', { itemId, recommended })];
}

/**
 * Offer a type of reference material to the organization's phones, or stop
 * (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md).
 * Nothing when the organization already says so, or for a type this build does not know.
 */
export function offerContentType(org: Pick<OrgState, 'contentTypes'> | null, type: string, offered: boolean): OrgEventSpec<'v1.OrgContentTypeOffered'>[] {
  const now = contentTypeSwitches(org, null).find((s) => s.id === type);
  return !now || now.organization === offered ? [] : [spec('v1.OrgContentTypeOffered', { type, offered })];
}

/** The publisher's offer is separate from the types a phone keeps offline.
 * The same org register works on older clients, which retain unknown ids. */
export function openMediaOn(org: Pick<OrgState, 'contentTypes'> | null | undefined): boolean {
  return org?.contentTypes?.['open-bible-media']?.value !== false;
}

export function offerOpenMedia(org: Pick<OrgState, 'contentTypes'> | null, offered: boolean): OrgEventSpec<'v1.OrgContentTypeOffered'>[] {
  return openMediaOn(org) === offered ? [] : [spec('v1.OrgContentTypeOffered', { type: 'open-bible-media', offered })];
}

// ---- shared key words (docs/decisions/2026-11-30-shared-key-words.md) ------------------------

/**
 * A shared word, new or changed: its term and meaning, trimmed. A word
 * already shared keeps its language. A word that is only said keeps an
 * empty term (docs/decisions/2026-12-03-shared-key-words-are-recorded.md).
 */
export function defineSharedKeyTerm(org: Org, c: { termId: string; language: string; term: string; gloss: string }): OrgEventSpec<'v1.OrgKeyTermDefined'>[] {
  const was = sharedKeyTerm(org?.sharedKeyTerms, c.termId);
  const term = c.term.trim();
  const gloss = c.gloss.trim();
  if (was && was.term === term && was.gloss === gloss) return [];
  return [spec('v1.OrgKeyTermDefined', { termId: c.termId, language: was?.language ?? c.language, term, gloss })];
}

/** The name the organization gives a language its shared words are in, when the app's list of languages has none (docs/decisions/2026-12-03-shared-words-in-any-language.md). */
export function nameSharedLanguage(org: Org, language: string, name: string): OrgEventSpec<'v1.OrgKeyTermLanguageNamed'>[] {
  const next = name.trim();
  return !next || org?.sharedKeyTerms?.names?.[language]?.value === next ? [] : [spec('v1.OrgKeyTermLanguageNamed', { language, name: next })];
}

/** Put a shared word away, or back. */
export function archiveSharedKeyTerm(org: Org, termId: string, archived: boolean): OrgEventSpec<'v1.OrgKeyTermArchived'>[] {
  return (sharedKeyTerm(org?.sharedKeyTerms, termId)?.archived ?? false) === archived ? [] : [spec('v1.OrgKeyTermArchived', { termId, archived })];
}

// ---- the organization's key-word fields (docs/decisions/2026-11-30-key-word-fields.md) ------

/** A field every language's key words have, with its first choices (a field of choices only). */
export function defineOrgKeyTermField(
  org: Org, c: { fieldId: string; name: string; kind: KeyTermFieldKind; options?: readonly { optionId: string; label: string }[] }
): OrgEventSpec<'v1.OrgKeyTermFieldDefined' | 'v1.OrgKeyTermFieldOptionSet'>[] {
  const name = c.name.trim();
  if (!name) throw refusal('nameField');
  if (!KEY_TERM_FIELD_ID.test(c.fieldId) || RESERVED_KEY_TERM_FIELD_IDS.includes(c.fieldId)) throw refusal('badFieldId');
  const options = (c.kind === 'choice' || c.kind === 'choices' ? c.options ?? [] : []).filter((o) => o.label.trim());
  const was = org?.keyTermFields?.defs[c.fieldId];
  return [
    ...(was?.kind.value === c.kind && was.name.value === name ? [] : [spec('v1.OrgKeyTermFieldDefined', { fieldId: c.fieldId, name, kind: c.kind })]),
    ...options.flatMap((o) => setOrgKeyTermFieldOption(org, { fieldId: c.fieldId, optionId: o.optionId, label: o.label, removed: false }, c.kind))
  ];
}

/** A new name for one of the organization's own fields. */
export function renameOrgKeyTermField(org: Org, fieldId: string, name: string): OrgEventSpec<'v1.OrgKeyTermFieldDefined'>[] {
  const d = org?.keyTermFields?.defs[fieldId];
  if (!d || d.kind.value === '') throw refusal('fieldNotHere');
  const next = name.trim();
  if (!next) throw refusal('nameField');
  return next === d.name.value ? [] : [spec('v1.OrgKeyTermFieldDefined', { fieldId, name: next, kind: d.kind.value })];
}

/** Add, rename or take off one choice of the organization's own field. `kind` names a field defined with it, not folded yet. */
export function setOrgKeyTermFieldOption(
  org: Org, c: { fieldId: string; optionId: string; label: string; removed: boolean }, kind?: KeyTermFieldKind
): OrgEventSpec<'v1.OrgKeyTermFieldOptionSet'>[] {
  const d = org?.keyTermFields?.defs[c.fieldId];
  if (!kind && !d?.kind.value) throw refusal('fieldNotHere');
  if (!KEY_TERM_FIELD_ID.test(c.optionId)) throw refusal('badChoiceId');
  const label = c.label.trim();
  if (!label) throw refusal('nameChoice');
  const was = d?.options[c.optionId]?.value;
  return was && was.label === label && was.removed === c.removed ? [] : [spec('v1.OrgKeyTermFieldOptionSet', { fieldId: c.fieldId, optionId: c.optionId, label, removed: c.removed })];
}

/** Whether a field shows on every language's key words, until a language says otherwise; shown until someone hides it. */
export function showOrgKeyTermField(org: Org, fieldId: string, shown: boolean): OrgEventSpec<'v1.OrgKeyTermFieldShown'>[] {
  return (org?.keyTermFields?.shown[fieldId]?.value ?? true) === shown ? [] : [spec('v1.OrgKeyTermFieldShown', { fieldId, shown })];
}

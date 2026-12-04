import {
  checkHelps, checkShows, clustersOf, deriveFlow, deriveKinds, keyTermDefinition, keyTermFieldsFor, keyTermsFor, keyTermView, languageInfo, languageLinksOf, languageRemoval,
  libraryItems, libraryItemView, linkNotesOf, materialView, orgClusters, privilegesFor, RECORD_STEP, recommendedFor, replacementsOf, sharedKeyTerm, sharedKeyTerms, sharedLinksOf,
  stepAllowsLinks, type ClusterInfo, type KeyTermField, type KeyTermLinkNote, type KeyTermView, type LanguageState, type LibraryItemView, type MaterialView,
  type OrgState, type SharedKeyTerm
} from '@langquest-next/core';
import { API_LIBRARY_KINDS, SCOPE_NEEDS, type ApiLibraryKind } from './adminScopes';
import { type Grant, type ManageScope } from './tokens';

/**
 * What the admin controls answer: the organization's and a language's
 * settings as the fold holds them, in the app's words (adminSchemas.ts).
 * Pure: every function reads a state and returns plain data.
 */

const iso = (hlc: string) => new Date(Number(hlc.slice(0, hlc.indexOf(':')))).toISOString();
const byId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export const isApiKind = (kind: string): kind is ApiLibraryKind => (API_LIBRARY_KINDS as readonly string[]).includes(kind);

export function libraryItemOut(org: OrgState, v: LibraryItemView) {
  const newest = v.versions[v.versions.length - 1];
  return {
    itemId: v.itemId, kind: v.kind, name: v.name, description: v.description, source: v.source, shared: v.shared, subscribable: v.subscribable,
    archived: v.archived, recommended: org.recommendations[v.itemId]?.value === true, current: v.current, versionCount: v.versions.length,
    updatedAt: newest ? iso(newest.hlc) : null
  };
}

/** The library's items of the kinds the API handles, archived ones last, then by name. */
export function libraryOut(org: OrgState, kind?: ApiLibraryKind) {
  return libraryItems(org.library, kind).filter((v) => isApiKind(v.kind)).map((v) => libraryItemOut(org, v));
}

export function libraryDetailOut(org: OrgState, v: LibraryItemView, docHash: string | null, document: unknown) {
  return {
    ...libraryItemOut(org, v),
    versions: v.versions.map((x) => ({ n: x.n, docHash: x.docHash, publishedAt: iso(x.hlc), note: x.note ?? null })),
    version: v.versions.find((x) => x.docHash === docHash)?.n ?? null,
    document: document ?? null
  };
}

export const clusterOut = (c: ClusterInfo) => ({ clusterId: c.clusterId, name: c.name, languageIds: c.languageIds });

export const clustersOut = (org: OrgState) => orgClusters(org).map(clusterOut);

export const materialOut = (m: MaterialView) => ({
  materialId: m.materialId, kind: m.kind, title: m.title, unitId: m.scope.unitId ?? null, kindId: m.scope.stepId ?? null, locked: m.locked, createdBy: m.createdBy,
  fields: m.fields.map((f) => ({ fieldId: f.fieldId, text: f.text ?? '', audio: !!f.blobHash }))
});

export const fieldOut = (f: KeyTermField) => ({
  fieldId: f.fieldId, name: f.name, kind: f.kind, source: f.source, shown: f.shown, shownBy: f.shownBy, options: f.options.map((o) => ({ optionId: o.optionId, label: o.label }))
});

/** The fields a language's key words have; with no language, the organization's own view. */
export const fieldsOut = (org: OrgState, state: LanguageState | null) => keyTermFieldsFor(org.keyTermFields, state ? state.keyTermFields ?? { defs: {}, shown: {} } : null).map(fieldOut);

const noteOut = (n: KeyTermLinkNote & { noteId: string }) => ({ noteId: n.noteId, text: n.text, by: n.actorId, at: iso(n.hlc) });

/** The older words a way is said instead of (docs/decisions/2026-12-02-key-word-change-flags.md). */
const insteadOf = (state: LanguageState, termId: string, wayId: string) => replacementsOf(state, termId).filter((r) => r.wordId === wayId).map((r) => r.replacedWordId);

export function keyWordOut(state: LanguageState, v: KeyTermView) {
  return {
    termId: v.termId, term: v.term, meaning: keyTermDefinition(v), unitIds: [...v.unitScope],
    ways: v.renderings.map((r) => ({ wayId: r.renderingId, way: r.rendering, context: r.context, insteadOf: insteadOf(state, v.termId, r.renderingId) })),
    recordings: v.audioRenderings.length,
    notes: v.adjustments.map((a) => ({ noteId: a.adjustmentId, text: a.note, by: a.actorId, at: iso(a.hlc) })),
    values: Object.entries(v.fields.values).sort(([a], [b]) => byId(a, b)).map(([fieldId, x]) => ({ fieldId, value: x.value })),
    items: Object.entries(v.fields.items).sort(([a], [b]) => byId(a, b)).map(([fieldId, items]) => ({ fieldId, items: [...items] })),
    links: languageLinksOf(state.sharedLinks, v.termId).map((l) => ({
      sharedTermId: l.termId, notes: linkNotesOf(state.sharedLinks?.notes, v.termId, l.termId).map(noteOut)
    }))
  };
}

/** One key word, or null when the language has none with that id. */
export function keyWordOf(state: LanguageState, termId: string) {
  const v = keyTermView(state, termId);
  return v && v.term !== '' ? keyWordOut(state, v) : null;
}

/** A page of the language's key words in the order of their words, and where the next page starts. */
export function keyWordsPage(state: LanguageState, after: number, limit: number) {
  const all = keyTermsFor(state);
  const page = all.slice(after, after + limit);
  return { keyWords: page.map((v) => keyWordOut(state, v)), nextAfter: after + page.length < all.length ? String(after + page.length) : null };
}

export function sharedKeyWordOut(org: OrgState, t: SharedKeyTerm) {
  return {
    termId: t.termId, language: t.language, term: t.term, meaning: t.gloss, archived: t.archived,
    // The word said aloud: the organization's file <org>/_org/<hash>.<format> (docs/decisions/2026-12-03-shared-key-words-are-recorded.md).
    recording: t.recording ? { hash: t.recording.blobHash, format: t.recording.format, durationMs: t.recording.durationMs } : null,
    links: sharedLinksOf(org.sharedKeyTerms, t.termId).map((l) => ({ termId: l.termId, notes: linkNotesOf(org.sharedKeyTerms?.notes, t.termId, l.termId).map(noteOut) }))
  };
}

export const sharedKeyWordsOut = (org: OrgState) => sharedKeyTerms(org.sharedKeyTerms).map((t) => sharedKeyWordOut(org, t));

export function sharedKeyWordOf(org: OrgState, termId: string) {
  const t = sharedKeyTerm(org.sharedKeyTerms, termId);
  return t ? sharedKeyWordOut(org, t) : null;
}

/** What an admin placed on one passage by hand; `state` must hold that passage's records (LanguageRecords.view). */
export function passageLinksOut(state: LanguageState, unitId: string) {
  return {
    unitId,
    items: Object.entries(state.passageLinks[unitId] ?? {}).sort(([a], [b]) => byId(a, b)).map(([itemId, r]) => ({ itemId, linked: r.value }))
  };
}

/** What this token can change in a language: it holds the scope, and its person a privilege the scope needs, today. */
export function canManage(grant: Grant, org: OrgState, languageId: string): Record<'languages' | 'templates' | 'flows' | 'reference' | 'keyWords', boolean> {
  const privs = privilegesFor(org, grant.profileId, languageId);
  const can = (scope: ManageScope) => grant.scopes.includes(scope) && SCOPE_NEEDS[scope].some((p) => privs.has(p));
  return {
    languages: can('manage:languages'), templates: can('manage:templates'), flows: can('manage:flows'),
    reference: can('manage:reference'), keyWords: can('manage:key_words')
  };
}

/** How a language is set up. `state` is what the language shares (LanguageRecords.shared). */
export function settingsOut(grant: Grant, org: OrgState, languageId: string, state: LanguageState) {
  const info = languageInfo(org, languageId)!;
  const sel = state.template?.value ?? null;
  const item = sel ? libraryItemView(org.library, sel.itemId) : null;
  const hidden = Object.entries(state.hiddenUnits).filter(([, r]) => r.value === true).map(([id]) => id).sort();
  const flow = deriveFlow(state);
  const offered = recommendedFor(org.recommendations, state);
  const said = new Set([
    ...Object.entries(org.recommendations).filter(([, r]) => r.value).map(([id]) => id),
    ...Object.entries(state.languageReferences).filter(([, r]) => r.value !== 'inherit').map(([id]) => id)
  ]);
  return {
    languageId, name: info.name, code: info.code, languoidId: info.languoidId, readsIn: info.sourceCode, country: info.country, target: info.target,
    removed: !!languageRemoval(org, languageId),
    clusters: clustersOf(org, languageId).map((c) => ({ clusterId: c.clusterId, name: c.name })),
    template: sel ? {
      itemId: sel.itemId, docHash: sel.docHash, version: item?.versions.find((v) => v.docHash === sel.docHash)?.n ?? null, name: item?.name ?? sel.itemId,
      books: sel.books ? [...sel.books] : null,
      bookNames: Object.entries(state.bookNames ?? {}).filter(([, r]) => r.value).sort(([a], [b]) => byId(a, b)).map(([book, r]) => ({ book, name: r.value })),
      bookNamesFrom: state.bookNamesFrom?.value ? { itemId: state.bookNamesFrom.value.itemId, docHash: state.bookNamesFrom.value.docHash } : null,
      passages: Object.keys(state.units).length - hidden.filter((id) => state.units[id]).length,
      hidden
    } : null,
    flow: flow.flowId ? {
      flowId: flow.flowId, name: flow.name, itemId: flow.itemId,
      steps: flow.steps.map((s) => ({ stepId: s.id, kindIds: s.kindIds, checkpoint: s.checkpoint, links: stepAllowsLinks(state, s) }))
    } : null,
    checks: deriveKinds(state).map((k) => ({
      kindId: k.id, name: k.name, description: k.description, usualReviewer: k.usualReviewer, withholdsContext: !!k.withholdsContext,
      inFlow: flow.steps.some((s) => s.kindIds.includes(k.id)), helps: checkHelps(state, k.id), shows: checkShows(state, k.id)
    })),
    recording: { shows: checkShows(state, RECORD_STEP) },
    reference: {
      language: state.referenceLanguage?.value ?? info.sourceCode,
      alsoLanguages: Object.entries(state.referenceLanguagesAdded ?? {}).filter(([, r]) => r.value).map(([l]) => l).sort(),
      items: [...said].sort().map((itemId) => ({
        itemId, organization: org.recommendations[itemId]?.value === true, language: state.languageReferences[itemId]?.value ?? 'inherit', offered: offered.has(itemId)
      }))
    },
    materials: Object.keys(state.materials).map((id) => materialView(state, id)!).sort((a, b) => byId(a.title, b.title) || byId(a.materialId, b.materialId)).map(materialOut),
    keyWordFields: fieldsOut(org, state),
    can: canManage(grant, org, languageId)
  };
}

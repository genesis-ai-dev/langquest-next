import type { Privilege } from '@langquest-next/core';
import type { ManageScope } from './tokens';

/**
 * Which `manage:` scope each event needs
 * (docs/decisions/2026-12-01-a-token-can-do-an-admins-work.md). The database
 * holds the same table (`_api_admin_scope`, migration 20261201010000) and is
 * the one that decides; this copy lets the Worker refuse in plain words
 * before it asks. server/apiAdminSmoke.sql and apps/web/test/agentAdmin.test.ts
 * hold the two together.
 */

/** A library event's scope follows its item's kind, as its privilege does (core LIBRARY_PRIVILEGE). `labels` is not a kind the API makes. */
export const LIBRARY_KIND_SCOPE: Readonly<Record<string, ManageScope>> = {
  template: 'manage:templates', versification: 'manage:templates', names: 'manage:templates', flow: 'manage:flows', material: 'manage:reference'
};

/** The kinds of library item the API makes and changes. */
export const API_LIBRARY_KINDS = ['template', 'flow', 'material', 'versification', 'names'] as const;
export type ApiLibraryKind = (typeof API_LIBRARY_KINDS)[number];

const BY_KIND = 'by_kind';

export const ADMIN_EVENT_SCOPE: Readonly<Record<string, ManageScope | typeof BY_KIND>> = {
  'v1.LanguageAdded': 'manage:languages', 'v1.LanguageRenamed': 'manage:languages', 'v1.LanguageRemoved': 'manage:languages', 'v1.LanguageCodeSet': 'manage:languages',
  'v1.LanguageCountrySet': 'manage:languages', 'v1.LanguageTargetSet': 'manage:languages',
  'v1.ClusterNamed': 'manage:languages', 'v1.LanguageClusterSet': 'manage:languages',
  'v1.LibraryItemDefined': BY_KIND, 'v1.LibraryVersionPublished': BY_KIND, 'v1.LibrarySharingSet': BY_KIND, 'v1.LibraryItemArchived': BY_KIND,
  'v1.TemplateSelected': 'manage:templates', 'v1.UnitAdded': 'manage:templates', 'v1.UnitHidden': 'manage:templates',
  'v1.UnitRenamed': 'manage:templates', 'v1.UnitPlaced': 'manage:templates',
  'v1.BookNameSet': 'manage:templates', 'v1.BookNamesSelected': 'manage:templates',
  'v1.FlowSelected': 'manage:flows', 'v1.FlowStepSet': 'manage:flows', 'v1.FlowStepRemoved': 'manage:flows', 'v1.ReviewKindDefined': 'manage:flows',
  'v1.FlowStepLinksSet': 'manage:flows', 'v1.CheckHelpSet': 'manage:flows', 'v1.CheckShowsSet': 'manage:flows',
  'v1.ReferenceRecommended': 'manage:reference', 'v1.ReferenceSet': 'manage:reference', 'v1.ReferenceLanguageSet': 'manage:reference',
  'v1.ReferenceLanguageAdded': 'manage:reference', 'v1.VideoDownloadsSet': 'manage:reference',
  'v1.OrgContentTypeOffered': 'manage:reference', 'v1.ContentTypeOffered': 'manage:reference', 'v1.PassageReferenceLinked': 'manage:reference',
  'v1.MaterialDefined': 'manage:reference', 'v1.MaterialFieldSet': 'manage:reference', 'v1.MaterialLocked': 'manage:reference',
  'v1.OrgKeyTermDefined': 'manage:key_words', 'v1.OrgKeyTermArchived': 'manage:key_words', 'v1.OrgKeyTermLinked': 'manage:key_words',
  'v1.OrgKeyTermLinkNoted': 'manage:key_words', 'v1.OrgKeyTermFieldDefined': 'manage:key_words', 'v1.OrgKeyTermFieldOptionSet': 'manage:key_words',
  'v1.OrgKeyTermFieldShown': 'manage:key_words', 'v1.OrgKeyTermLanguageNamed': 'manage:key_words',
  'v1.KeyTermDefined': 'manage:key_words', 'v1.KeyTermRenderingAdded': 'manage:key_words', 'v1.KeyTermAdjusted': 'manage:key_words',
  'v1.KeyTermValueSet': 'manage:key_words', 'v1.KeyTermItemSet': 'manage:key_words', 'v1.KeyTermSharedLinked': 'manage:key_words',
  'v1.KeyTermLinkNoted': 'manage:key_words', 'v1.KeyTermWordReplaced': 'manage:key_words', 'v1.KeyTermFieldDefined': 'manage:key_words', 'v1.KeyTermFieldOptionSet': 'manage:key_words',
  'v1.KeyTermFieldShown': 'manage:key_words'
};

/** The scope an event needs, or null when the API does not make it. */
export function adminScopeOf(type: string, payload: unknown): ManageScope | null {
  const scope = ADMIN_EVENT_SCOPE[type];
  if (scope === undefined) return null;
  if (scope !== BY_KIND) return scope;
  const kind = (payload as { kind?: unknown } | null)?.kind;
  return typeof kind === 'string' ? LIBRARY_KIND_SCOPE[kind] ?? null : null;
}

/**
 * What a person must be able to do, somewhere the token reaches, to give a
 * token each scope: any one of these privileges. A scope its person cannot
 * use would be an empty promise; the database still checks each event
 * against what they can do on the day (`may_emit`).
 */
export const SCOPE_NEEDS: Readonly<Record<ManageScope, readonly Privilege[]>> = {
  'manage:languages': ['manage_structure'],
  'manage:templates': ['manage_templates', 'shape_templates'],
  'manage:flows': ['manage_flows'],
  'manage:reference': ['manage_reference', 'fill_reference'],
  'manage:key_words': ['manage_reference', 'fill_reference']
};

// The switches that say which types of reference material phones may download
// (docs/offline-content-plan.md section 4): what a row shows at the
// organization and in a language, and what a tap writes. Core decides whether
// a type is offered (`contentTypeSwitches`).
import { contentTypeSwitches, type ContentTypeId, type ContentTypeSwitch } from '@langquest-next/core';

export type TypeLevel = 'org' | 'language';

export interface TypeRow {
  id: ContentTypeId;
  /** The switch as this level shows it: the organization's own, or what the language's team is offered. */
  on: boolean;
  /** In a language, a type the organization turned off: shown off, and not the language's to turn on. */
  locked: boolean;
  /** What a tap writes at this level. */
  next: boolean;
}

type Org = Parameters<typeof contentTypeSwitches>[0];
type Language = Parameters<typeof contentTypeSwitches>[1];

const rowOf = (level: TypeLevel, s: ContentTypeSwitch): TypeRow => (level === 'org'
  ? { id: s.id, on: s.organization, locked: false, next: !s.organization }
  : { id: s.id, on: s.offered, locked: !s.organization, next: !s.language });

/** A row for each type, in the list's order. At the organization the language says nothing. */
export function typeRows(level: TypeLevel, org: Org, language: Language): TypeRow[] {
  return contentTypeSwitches(org, level === 'org' ? null : language).map((s) => rowOf(level, s));
}

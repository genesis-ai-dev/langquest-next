// A language the language list lacks, sent to LangQuest to add
// (docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md).
// Whoever may link a language sends its name, its other names and where
// people speak it from the language's page; LangQuest staff add it to the
// list (or find it there under another name); the app then links the
// language to it, written by a phone of someone who may link it. Pure, so it
// can be tested; useLanguoidRequests.ts reads and sends.
import { languageInfo, mayRenameLanguage, type OrgState } from '@langquest-next/core';

export type LanguoidRequestStatus = 'waiting' | 'added' | 'found' | 'declined' | 'withdrawn';

/** A language's latest request, as `languoid_requests_of` answers it. */
export interface LanguoidRequest {
  id: string;
  languageId: string;
  name: string;
  otherNames: string[];
  place: string;
  country: string | null;
  status: LanguoidRequestStatus;
  createdAt: string;
  decidedAt: string | null;
  /** The languoid to link, once it is in the list. */
  languoid: { id: string; name: string; code: string } | null;
}

const STATUSES = new Set<string>(['waiting', 'added', 'found', 'declined', 'withdrawn']);
const str = (v: unknown): v is string => typeof v === 'string';

/** The server's answer, with anything the app cannot read left out. */
export function parseLanguoidRequests(data: unknown): LanguoidRequest[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((r: Record<string, unknown>) => {
    if (!r || !str(r.id) || !str(r.languageId) || !str(r.name) || !str(r.status) || !STATUSES.has(r.status) || !str(r.createdAt)) return [];
    const l = r.languoid as Record<string, unknown> | null | undefined;
    const languoid = l && str(l.id) && str(l.name) && str(l.code) && l.code ? { id: l.id, name: l.name, code: l.code } : null;
    return [{
      id: r.id, languageId: r.languageId, name: r.name,
      otherNames: Array.isArray(r.otherNames) ? r.otherNames.filter(str) : [],
      place: str(r.place) ? r.place : '', country: str(r.country) ? r.country : null,
      status: r.status as LanguoidRequestStatus, createdAt: r.createdAt, decidedAt: str(r.decidedAt) ? r.decidedAt : null, languoid
    }];
  });
}

/** The language's latest request, if it has one. */
export function requestOf(requests: readonly LanguoidRequest[], languageId: string): LanguoidRequest | null {
  return requests.find((r) => r.languageId === languageId) ?? null;
}

/**
 * The other names someone typed, one a line or between commas or
 * semicolons: each once, without the language's own name.
 */
export function otherNamesOf(typed: string, name: string): string[] {
  const own = name.trim().toLocaleLowerCase();
  const seen = new Set<string>();
  return typed.split(/[\n,;،、]+/).map((s) => s.trim()).filter((s) => {
    const key = s.toLocaleLowerCase();
    if (!s || s.length > 200 || key === own || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 20);
}

/**
 * The links the app writes for this person: each language whose request
 * LangQuest answered with a languoid, that is still unlinked, and that this
 * person may link. A language linked meanwhile, by anyone, is left as it is.
 */
export function linksToWrite(requests: readonly LanguoidRequest[], org: OrgState | null, actorId: string): { languageId: string; name: string; picked: { id: string; code: string } }[] {
  if (!org) return [];
  return requests.flatMap((r) => {
    if ((r.status !== 'added' && r.status !== 'found') || !r.languoid) return [];
    const info = languageInfo(org, r.languageId);
    if (!info || info.languoidId || !mayRenameLanguage(org, actorId, r.languageId)) return [];
    return [{ languageId: r.languageId, name: info.name, picked: { id: r.languoid.id, code: r.languoid.code } }];
  });
}

// A language the language list lacks, asked for from any search of the list
// (docs/decisions/2026-12-08-a-missing-language-is-sent-to-langquest-as-a-request.md).
// The language goes into the list at once, pending, so anyone may link to it;
// LangQuest staff then confirm it, merge it into a language the list has
// already, or decline it. A phone of someone who may link a language links it
// again after a merge, or unlinks it after a no. Pure, so it can be tested;
// languoidAsk.ts sends and reads.
import { liveLanguages, mayRenameLanguage, type OrgState } from '@langquest-next/core';
import type { LanguoidHit } from './languoidModel';

/** Where a languoid stands, as `languoid_states` answers it. */
export interface LanguoidState {
  id: string;
  /** The languoid's own name: the name someone asked for. */
  name: string;
  state: 'listed' | 'pending' | 'merged' | 'gone';
  /** The languoid it was merged into, when `merged`. */
  merged: { id: string; code: string; name: string } | null;
}

const STATES = new Set<string>(['listed', 'pending', 'merged', 'gone']);
const str = (v: unknown): v is string => typeof v === 'string' && v !== '';

export function parseLanguoidStates(data: unknown): LanguoidState[] {
  if (!Array.isArray(data)) return [];
  return data.flatMap((r: Record<string, unknown>) => {
    if (!r || !str(r.id) || !str(r.name) || !str(r.state) || !STATES.has(r.state)) return [];
    const merged = r.state === 'merged' && str(r.merged_id) && str(r.merged_code) && str(r.merged_name)
      ? { id: r.merged_id, code: r.merged_code.toLowerCase(), name: r.merged_name } : null;
    if (r.state === 'merged' && !merged) return [];
    return [{ id: r.id, name: r.name, state: r.state as LanguoidState['state'], merged }];
  });
}

/**
 * The code LangQuest gives a language it adds starts "x-"
 * (docs/languoids.md); only a language linked to one of those can be
 * pending, merged or declined, so only those are asked about.
 */
export function mayBePending(code: string): boolean {
  return code.toLowerCase().startsWith('x-');
}

/** The languoids of the organization's languages to ask about. */
export function languoidsToCheck(org: OrgState | null): string[] {
  return [...new Set(liveLanguages(org).flatMap((l) => (l.languoidId && mayBePending(l.code) ? [l.languoidId] : [])))].sort();
}

/**
 * What the app writes for this person: each language linked to a languoid
 * LangQuest merged (linked to the one it was merged into) or declined
 * (unlinked; its name and code stay), when this person may link it.
 */
export interface Relink { languageId: string; name: string; from: string; code: string; languoidId: string | null; to: string | null }

export function relinksToWrite(org: OrgState | null, states: readonly LanguoidState[], actorId: string): Relink[] {
  const byId = new Map(states.map((s) => [s.id, s]));
  return liveLanguages(org).flatMap((l): Relink[] => {
    const s = l.languoidId ? byId.get(l.languoidId) : undefined;
    if (!s || (s.state !== 'merged' && s.state !== 'gone') || !mayRenameLanguage(org, actorId, l.languageId)) return [];
    return s.merged
      ? [{ languageId: l.languageId, name: l.name, from: s.name, code: s.merged.code, languoidId: s.merged.id, to: s.merged.name }]
      : [{ languageId: l.languageId, name: l.name, from: s.name, code: l.code, languoidId: null, to: null }];
  });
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

/** Why a request was not sent. */
export type AskRefusal = 'tooMany' | 'badName' | 'offline';

/** The server's answer to a request: the pending language to pick, or why not. */
export function askAnswer(data: unknown): { ok: true; hit: LanguoidHit } | { ok: false; reason: AskRefusal } {
  const a = data as { ok?: unknown; reason?: unknown; languoid?: { id?: unknown; name?: unknown; code?: unknown } } | null;
  const l = a?.languoid;
  if (a?.ok === true && l && str(l.id) && str(l.name) && str(l.code)) {
    return { ok: true, hit: { id: l.id, name: l.name, dialect: false, parentName: null, alsoCalled: null, code: l.code.toLowerCase(), pending: true } };
  }
  return { ok: false, reason: a?.reason === 'too_many' ? 'tooMany' : a?.ok === undefined ? 'offline' : 'badName' };
}

// Which language this phone has open (decision 63). Each language is its
// own stream; the phone syncs the organization's stream and the open
// language's, and keeps any it opened before. Pure, so it can be tested.
import { languageRemoval, orgLanguages, privilegesFor, type OrgState } from '@langquest-next/core';

/**
 * The language to open: the one the current screen is about, else the one
 * opened last, else the first this person is a member of, else the first by
 * name. Only languages the organization has added, and that this person may
 * read, count, and a removed one only when nothing else is left. Null before it has any.
 */
export function openLanguage(
  org: OrgState | null,
  actorId: string,
  wanted: { param?: string | undefined; saved?: string | null | undefined },
  /** A Global Viewer whose access is on reads every language (decisions.md 158). */
  readsAll = false
): string | null {
  const languages = orgLanguages(org);
  const added = new Set(languages.map((l) => l.languageId));
  // Only a language this person may read: the server refuses its stream to
  // anyone without a privilege there (can_read_stream), and opening it left
  // the session with none at all, as if they belonged to no organization.
  // Someone who may read none (not a member yet) keeps the old order.
  const readable = (id: string) => !org || readsAll || privilegesFor(org, actorId, id).size > 0;
  const anyReadable = languages.some((l) => readable(l.languageId));
  const ok = (id: string | null | undefined): id is string => !!id && added.has(id) && (!anyReadable || readable(id));
  const mine = Object.values(org?.members[actorId] ?? {})
    .filter((m) => m.removed.value === false && m.scope.level === 'language' && added.has(m.scope.languageId))
    .map((m) => (m.scope.level === 'language' ? m.scope.languageId : ''))
    .sort();
  // A removed language opens when a screen names it, or when it is the only one this person may open
  // (docs/decisions/2026-12-03-an-admin-removes-a-language.md).
  const live = (id: string | null | undefined): id is string => ok(id) && !languageRemoval(org, id);
  const all = languages.map((l) => l.languageId);
  return [wanted.param].find(ok) ?? [wanted.saved, ...mine, ...all].find(live) ?? [wanted.saved, mine[0], ...all].find(ok) ?? null;
}

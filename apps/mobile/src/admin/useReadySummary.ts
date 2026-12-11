// What the Ready screen reads: the language's summary, requests waiting and the roles in plain words (admin/ready.tsx).
import { deriveFlow, languageName, libraryItems, libraryItemView, mayGrantRole, recommendedFor, scopeKey, type LibraryDoc, type Scope, type SourceDoc, type TemplateDoc } from '@langquest-next/core';
import { useMemo } from 'react';
import { deriveKinds } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import type { PendingRequest } from '../invites/invites';
import { useJoinRequestList } from '../invites/useJoinRequestList';
import { useLibraryDocs } from '../library/useLibrary';
import { useLabels } from '../library/useLabels';
import { itemName } from '../library/labelsModel';
import { guideSets, setReach, guideShortName } from '../reference/guideSets';
import { docLanguage, languageLabel } from '../reference/languages';
import { helpsSummary, invitedTo, languageTranslators, readiness, recordSummary, translatorsOf, type Readiness } from './adminModel';
import { checksLine } from '../flows/kindsModel';
import { plainRoleChoices, type RoleInfo } from '../roles/model';

export interface ReadySummary {
  languageId: string;
  name: string;
  readiness: Readiness;
  /** Plain answers, per question; undefined while unanswered. */
  lines: (string | undefined)[];
  /** Everyone who translates there (the organization's translators too). */
  team: string[];
}

/** What the four questions say for the open language. */
export function useReadySummary(ctx: Ctx): ReadySummary {
  const state = ctx.language.state;
  const org = ctx.org.state;
  const languageId = ctx.language.languageId;
  const orgId = ctx.language.orgId;
  const sel = state?.template?.value;
  const offered = useMemo(() => recommendedFor(org?.recommendations, state), [org, state]);
  // Recommended items and the library's own material (guides and notes reach the team unless hidden).
  const offeredHashes = [...offered.keys(), ...libraryItems(org?.library ?? {}, 'material').map((it) => it.itemId)].map((id) => libraryItemView(org?.library ?? {}, id)?.current);
  const docs = useLibraryDocs(orgId, [sel?.docHash, ...offeredHashes], { deps: false });
  const labels = useLabels();
  return useMemo(() => {
    const templateDoc = docs.get<TemplateDoc>(sel?.docHash);
    const templateItem = sel ? libraryItemView(org?.library ?? {}, sel.itemId) : null;
    const templateName = templateItem ? itemName(labels, templateItem) : templateDoc?.name;
    const bibles: string[] = [];
    const guides: (string | { name: string; language: string })[] = [];
    let notes = 0;
    // What reaches the team: recommended items, and the library's guides and notes not hidden here (reference/offered.ts).
    const reach = new Set(offered.keys());
    const held = libraryItems(org?.library ?? {}, 'material').filter((it) => it.current && !it.archived);
    for (const it of held) {
      if (state?.languageReferences[it.itemId]?.value !== 'hidden') reach.add(it.itemId);
    }
    // A guide set (FIA) reaches in the languages chosen for the team; the rest of it does not (decision 84).
    const sets = guideSets(held.map((it) => ({ it, doc: docs.get(it.current) })), []);
    for (const set of sets) {
      const chosen = setReach(set, org?.recommendations, state);
      for (const m of set.members) if (m.itemId && !chosen.includes(m)) reach.delete(m.itemId);
    }
    for (const id of reach) {
      const it = libraryItemView(org?.library ?? {}, id);
      const doc: LibraryDoc | null = docs.get(it?.current);
      if (!it || it.archived || !doc) continue;
      const language = docLanguage(doc);
      if (doc.format === 'source@1') { if (offered.has(id)) bibles.push(languageLabel((doc as SourceDoc).language)); }
      else if (doc.format === 'study@1' || doc.format === 'study@2' || doc.format === 'collection@1') guides.push(language ? { name: guideShortName(it.name), language: languageLabel(language) } : guideShortName(it.name));
      else if (doc.format === 'material@1' && doc.kind === 'note') notes++;
      // A set of notes on verses reaches the team only when chosen for it (reference/helpItemsModel.ts `reachesWhenChosen`).
      else if ((doc.format === 'helps@1' || doc.format === 'dictionary@1') && offered.has(id)) notes++;
    }
    const flow = state?.flow ? deriveFlow(state) : null;
    const team = translatorsOf(org, languageId);
    const facts = {
      template: !!sel, helps: bibles.length + guides.length + notes > 0, flow: !!flow,
      translators: languageTranslators(org, languageId).length, invited: invitedTo(org, languageId)
    };
    const r = readiness(facts);
    const lines = [
      sel ? recordSummary(templateDoc, sel.books, templateName) : undefined,
      facts.helps ? helpsSummary(bibles, guides, notes) : undefined,
      flow && state ? checksLine(flow.steps, deriveKinds(state)) : undefined,
      r.done[3] ? (team.length ? t('admin.ready.translators', { count: team.length }) : t('admin.ready.invited')) : undefined
    ];
    return { languageId, name: languageName(org, languageId), readiness: r, lines, team };
  }, [docs, sel, org, state, offered, languageId, labels]);
}

/**
 * Join requests this person may decide; empty for everyone else. Read again
 * when what waits in the Inbox moves, and a request decided on this phone leaves at
 * once, as on My Work.
 */
export function usePendingRequests(ctx: Ctx): PendingRequest[] {
  // The list last read stays shown offline (useJoinRequestList, UI audit finding 85).
  const { rows } = useJoinRequestList(ctx.language.orgId, ctx.session.can('invite_members'), ctx.inbox.waiting);
  const decided = ctx.org.state?.joinDecisions ?? {};
  return rows.filter((r) => !decided[r.id]);
}

/** The four plain choices of what someone will do, from this organization's roles. */
/**
 * The roles to offer as plain choices. With a scope, only those this person
 * may grant there: nobody invites to more than they hold (decisions.md 75).
 */
export function usePlainRoles(ctx: Ctx, scope?: Scope | null) {
  // The fold changes its maps in place; the state object is new on every change.
  const org = ctx.org.state;
  const me = ctx.session.actorId;
  const key = scope ? scopeKey(scope) : '';
  return useMemo(() => {
    const list: RoleInfo[] = Object.entries(org?.roles ?? {}).filter(([id, r]) => !r.retired && (!scope || mayGrantRole(org, me, id, scope)))
      .map(([id, r]) => ({ id, name: r.name.value || id, privileges: r.privileges.value ?? [] }));
    return plainRoleChoices(list);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the scope is its key
  }, [org, me, key]);
}

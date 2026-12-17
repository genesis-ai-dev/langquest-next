// What the organization's screens read of it (screens/org.tsx, clusters/ClusterHomePage.tsx, org/homeParts.tsx).
import { languageName, progressOf as linesProgress, languageRemoval, type LanguageProgress, type Scope } from '@langquest-next/core';
import { useMemo } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { sumProgress, type HomeProgress } from './orgAdmin';
import { useOrgSummary } from '../reports/useOrgSummary';
import { languageFigures } from './orgFigures';

/**
 * Names and progress for the open organization, derived once per fold.
 * Every language the organization lists is here (docs/decisions.md 63). A
 * phone pulls just the language it has open, so the others' progress comes
 * from the app's Worker when it can be reached (decision 44).
 */
export function useOrgView(ctx: Ctx) {
  const state = ctx.language.state;
  const org = ctx.org.state;
  const openId = ctx.language.languageId;
  const summary = useOrgSummary(ctx.session.actorId, ctx.language.orgId);
  const local = useMemo(() => {
    const out = new Map<string, LanguageProgress>();
    if (state && openId) out.set(openId, linesProgress(ctx.language.lines, indexesFor(state).passages, state));
    return out;
  }, [state, ctx.language.lines, openId]);
  // A removed language is under Manage's Removed, not in its lists (docs/decisions/2026-12-03-an-admin-removes-a-language.md).
  const languages = useMemo(() => ctx.languages.map((l) => l.languageId).filter((id) => !languageRemoval(org, id)), [ctx.languages, org]);
  // The open language from this phone's fold, the others from the app's Worker (decision 44).
  const progress = useMemo(() => new Map([...languageFigures(languages, local, summary)].map(([id, f]) => [id, f.progress])), [languages, local, summary]);
  const orgName = org?.org?.value.name ?? t('org.home.title');
  const label = (languageId: string) => languageName(org, languageId);
  /** Progress of a language, folded here or from the server; null when neither knows it. */
  const progressOf = (languageId: string): HomeProgress | null => progress.get(languageId) ?? null;
  const allKnown = languages.every((l) => progress.has(l));
  const orgProgress = allKnown ? sumProgress(languages.map((l) => progress.get(l)!)) : null;
  /** "Dinka" or "Wycliffe Associates": where a membership applies. */
  const target = (scope: Scope) => (scope.level === 'language' ? label(scope.languageId) : orgName);
  return { state, org, openId, orgName, languages, label, progressOf, orgProgress, target };
}

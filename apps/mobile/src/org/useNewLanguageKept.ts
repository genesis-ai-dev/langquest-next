// New language kept on this phone as it is set up (newLanguageDraftModel.ts):
// what the wizard holds (useNewLanguage), step 2's answers (useTranslate) and
// its checks' draft (checks/draft.ts) go into one kept value, and come back
// from it when New language opens again after the app restarted.
import { useCallback } from 'react';
import type { TranslateAnswers } from '../breakup/model';
import { restoreDraft } from '../checks/draft';
import type { LanguageDraft } from '../checks/languageDraftModel';
import { draftKey } from '../drafts/draftModel';
import { useKeptForm, type KeptForm } from '../drafts/useKeptForm';
import { isNewLanguageKept, keepRestoring, keptOrNothing, type NewLanguageKept } from './newLanguageDraftModel';
import type { useNewLanguage } from './useNewLanguage';

type Wizard = ReturnType<typeof useNewLanguage>;

/**
 * `where` names the New language this is: one language, one from a
 * cluster's page, or a new cluster, so each opens on its own set-up.
 * `entered`: something was answered (the screen's own test, for ✕).
 */
export function useNewLanguageKept(o: {
  actorId: string; orgId: string; where: string; w: Wizard; entered: boolean;
  translate: { answers: TranslateAnswers; restoreAnswers: (a: TranslateAnswers) => void };
  checks: LanguageDraft | null;
}): KeptForm {
  const { w, translate } = o;
  const value: NewLanguageKept = {
    v: 1, step: w.step, languagePage: w.languagePage, name: w.name, code: w.code, picked: w.picked, filled: w.filled, many: w.many,
    joins: w.joins, newCluster: w.newCluster, clusterTitle: w.clusterTitle, batch: w.batch, existing: [...w.existing], scope: w.scope,
    chosenBooks: [...w.chosenBooks], materialPage: w.materialPage, ticked: w.ticked, flowPage: w.flowPage, flowKey: w.flowKey,
    moreFlows: w.moreFlows, readsPicked: w.readsPicked, translate: translate.answers, checks: o.checks,
    made: [...w.madeRef.current].map(([key, m]) => ({ key, ...m })), created: w.created
  };
  const restore = useCallback((k: NewLanguageKept, savedAt: number) => {
    if (!keepRestoring(k, savedAt, Date.now())) return;
    w.setStep(k.step); w.setLanguagePage(k.languagePage); w.setName(k.name); w.setCode(k.code); w.setPicked(k.picked); w.setFilled(k.filled);
    w.setMany(k.many); w.setJoins(k.joins); w.setNewCluster(k.newCluster); w.setClusterTitle(k.clusterTitle); w.setBatch(k.batch);
    w.setExisting(new Set(k.existing)); w.setScope(k.scope); w.setChosenBooks(new Set(k.chosenBooks)); w.setMaterialPage(k.materialPage);
    w.setTicked(k.ticked); w.setFlowPage(k.flowPage); w.setFlowKey(k.flowKey); w.setMoreFlows(k.moreFlows); w.setReadsPicked(k.readsPicked);
    w.madeRef.current = new Map(k.made.map(({ key, ...m }) => [key, m]));
    w.setCreated(k.created);
    translate.restoreAnswers(k.translate);
    if (k.checks) restoreDraft(k.checks);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- runs once, when the kept value is read; the setters are stable
  return useKeptForm(draftKey('newLanguage', o.actorId, o.orgId, o.where), keptOrNothing(value, o.entered), isNewLanguageKept, restore);
}

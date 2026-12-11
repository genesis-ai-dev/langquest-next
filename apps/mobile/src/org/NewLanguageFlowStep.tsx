// New language's review flow: a ready-made one, or none to start from (screens/org.tsx NewLanguage).
import type { ReactNode } from 'react';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { Text } from '../ui/text';
import { choiceName, type LibraryChoice } from '../templates/contentTemplatesModel';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Banner, PrimaryBtn, Screen, ChoiceCard, NumberedSteps, Question, QuietLink } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { OrgLine } from '../verified/VerifiedSeal';
import { flowSub, stepTitle } from '../flows/kindsModel';
import type { useCheckChoices, FlowEntry } from '../admin/useChoices';
import { CHOOSE_STEPS } from './newLanguageModel';
import type { useNewLanguage } from './useNewLanguage';
import type { StepFrame } from './NewLanguageStages';

/**
 * Where a review flow comes from, under its name: the organization it is
 * followed from or shared by, else its version ("Version 3").
 */
/** The organization a flow comes from, by name and id, for its blue check; null for the organization's own. */
function flowSource(c: LibraryChoice): { name: string; id: string } | null {
  if (c.source === 'shared') return { name: c.shared.org_name, id: c.shared.org_id };
  const sub = c.item.source === 'subscription' ? c.item.subscription : null;
  return sub ? { name: sub.sourceOrgName, id: sub.sourceOrgId } : null;
}

function flowFrom(c: LibraryChoice): string {
  if (c.source === 'shared') return t('org.newLanguage.fromOrg', { org: c.shared.org_name });
  const it = c.item;
  if (it.source === 'subscription' && it.subscription) {
    return it.subscription.active ? t('org.newLanguage.fromOrg', { org: it.subscription.sourceOrgName }) : t('org.newLanguage.stoppedFollowing', { org: it.subscription.sourceOrgName });
  }
  return it.versions.length ? t('org.newLanguage.version', { number: formatNumber(it.versions.length) }) : t('org.newLanguage.notPublished');
}

/** Its review flow: a ready-made one, or none to start from ("I'll choose the checks"). */
export function NewLanguageFlowStep(props: {
  frame: StepFrame; w: ReturnType<typeof useNewLanguage>; ctx: Ctx; title: string; back: ReactNode;
  chk: ReturnType<typeof useCheckChoices>; flow: FlowEntry | null; choosing: boolean; flowChoice: string | null;
  toChecks: (again?: boolean) => void
}) {
  const { header, bodyStyle, page } = props.frame;
  const { ctx, title, back, chk, flow, choosing, flowChoice, toChecks } = props;
  const { many, batch, setFlowKey, moreFlows, setMoreFlows, startAgain, setStartAgain, error } = props.w;
  // Spoken's method is offered beside the suggested ways (the prototype's NewLangFlow); the rest one tap deeper.
  const spoken = chk.rest.filter((e) => /spoken/i.test(e.c.name));
  const rest = chk.rest.filter((e) => !spoken.includes(e));
  const flowCard = (e: FlowEntry) => {
    const on = flow === e;
    const from = flowFrom(e.c);
    // A long description would push the rest off the screen: then its number of checks says enough.
    const about = e.c.label?.description ?? e.doc.description;
    const source = flowSource(e.c);
    const sub = e === chk.first ? t('org.newLanguage.suggested', { from }) : about && about.length <= 60 ? about : `${flowSub(e.doc.steps)} · ${from}`;
    return (
      <HelpRow key={e.c.key} of="newLanguage.way">
        <ChoiceCard on={on} icon="flow" title={choiceName(e.c)} sub={sub} drawSub={(style) => <OrgLine text={sub} orgName={source?.name} orgId={source?.id} style={style} />} help={t('getReady.checks.wayHelp')} onPress={() => setFlowKey(e.c.key)}>
          {on && e.doc.steps.length ? <NumberedSteps items={e.doc.steps.map((st) => ({ label: stepTitle(st.kindIds, chk.kindsOf(e.doc)), lock: !!st.checkpoint }))} /> : null}
        </ChoiceCard>
      </HelpRow>
    );
  };
  const startingFrom = choosing ? t('getReady.checks.illChoose') : flow ? choiceName(flow.c) : '';
  return (
    <Screen header={header()} bodyStyle={bodyStyle} page={page}
      footer={<>
        <PrimaryBtn label={t('org.continue')} icon="right" disabled={!flowChoice} help={t('org.newLanguage.toChecksHelp')} onPress={() => toChecks()} />
        {back}
      </>}>
      <Question>{t('org.newLanguage.howChecked')}</Question>
      {many ? <Text style={[txt.sm, { color: C.muted }]}>{t('clusters.newLanguage.forNew', { count: batch.length, cluster: title })}</Text> : null}
      {/* Making your own comes first, set apart, so the ready-made list below can grow (design principle 12). */}
      {ctx.session.can('manage_flows') && chk.loaded ? (
        <ChoiceCard own on={choosing} icon="edit" title={t('getReady.checks.illChoose')} help={t('org.newLanguage.illChooseHelp')} onPress={() => setFlowKey(CHOOSE_STEPS)} />
      ) : null}
      {[...chk.main, ...spoken].map(flowCard)}
      {rest.length ? (moreFlows ? rest.map(flowCard)
        : <QuietLink icon="down" label={t('getReady.checks.otherWaysCount', { total: formatNumber(rest.length) })} detail={t('getReady.checks.otherWaysHelp')}
          onPress={() => setMoreFlows(true)} />) : null}
      {chk.entries.length === 0 ? <Text style={txt.smMuted}>{chk.loaded ? t('org.newLanguage.noWays') : t('common.loading')}</Text> : null}
      {error ? <Banner icon="flag" tone="amber" title={t('org.newLanguage.notAdded')} body={error} /> : null}
      {/* Its checks were changed by hand: starting from another flow drops those changes, so it asks first (decision 134). */}
      <ConfirmDelete visible={startAgain} name={startingFrom} title={t('org.newLanguage.startAgainAsk', { flow: startingFrom })}
        confirmLabel={t('org.newLanguage.startAgain')} replaces onClose={() => setStartAgain(false)} onConfirm={() => toChecks(true)} />
    </Screen>
  );
}

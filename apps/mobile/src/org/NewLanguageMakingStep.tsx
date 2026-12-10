// New language's page: making (screens/org.tsx NewLanguageSteps).
import { clusterName } from '@langquest-next/core';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { MovingBar, Screen } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { Making, NewOne } from './newLanguage';
import { C, space } from '../ui/theme';
import { Question, WorkSteps } from '../admin/admin';
import { joinAnd } from '../admin/adminModel';
import { NEW_CLUSTER } from './newLanguageModel';
import type { useNewLanguage } from './useNewLanguage';
import type { StepFrame } from './NewLanguageStages';

/** Adding it, part by part under a bar that keeps moving. */
export function NewLanguageMakingStep(props: {
  frame: StepFrame; w: ReturnType<typeof useNewLanguage>; ctx: Ctx; orgName: string; title: string; offerNames: string[]; toMake: NewOne[];
  making: NonNullable<ReturnType<typeof useNewLanguage>['making']>
}) {
  const { header, bodyStyle, page } = props.frame;
  const { ctx, orgName, title, offerNames, toMake, making } = props;
  const { many, joins, newCluster } = props.w;
  const at = making.parts.indexOf(making.now);
  const label = (p: Making) => p === 'passages' ? t('org.newLanguage.making.passages')
    : p === 'checks' ? t('org.newLanguage.making.checks')
      : p === 'helps' ? t('org.newLanguage.making.helps', { offers: joinAnd(offerNames) })
        : p === 'listing' ? t('org.newLanguage.making.listing', { language: title, org: orgName })
          : p === 'saving' ? t('org.newLanguage.making.saving', { language: title })
            : p === 'cluster' ? t('clusters.newLanguage.making.grouping', { cluster: many ? title : joins === NEW_CLUSTER ? newCluster.trim() : clusterName(ctx.org.state, joins ?? '') ?? '' })
              : t('clusters.newLanguage.making.adding', { language: toMake[Number(p.slice('language:'.length))]?.name ?? '' });
  return (
    <Screen header={header()} bodyStyle={bodyStyle} page={page}>
      <Question>{t('org.newLanguage.making.title', { language: title })}</Question>
      <MovingBar height={8} />
      <WorkSteps items={making.parts.map((p, i) => ({ key: p, label: label(p), state: i < at ? 'done' : i === at ? 'now' : 'later' }))} />
      <Text style={[txt.sm, { color: C.muted, paddingHorizontal: space.xs }]}>{t('org.newLanguage.making.keepOpen')}</Text>
    </Screen>
  );
}

// New language's page: checks (screens/org.tsx NewLanguageSteps).
import type { ReactNode } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Banner, PrimaryBtn, Screen } from '../ui/kit';
import { Question } from '../admin/admin';
import type { useChecksUndo } from '../checks/useChecksUndo';
import { ChecksContent } from '../checks/LanguageChecks';
import { UndoRedo } from '../ui/undoRedo';
import type { useNewLanguage } from './useNewLanguage';
import type { useTranslate } from '../breakup/useTranslate';
import type { StepFrame } from './NewLanguageStages';

/** Its checks, on the pages a ready language sets them up on, as a draft it starts with (decision 146). */
export function NewLanguageChecksStep(props: {
  frame: StepFrame; w: ReturnType<typeof useNewLanguage>; ready1: boolean; title: string; back: ReactNode;
  tq: ReturnType<typeof useTranslate>; draftContext: Ctx; undo: ReturnType<typeof useChecksUndo>; create: () => Promise<void>
}) {
  const { header, bodyStyle, page } = props.frame;
  const { ready1, title, back, tq, draftContext, undo, create } = props;
  const { many, busy, error } = props.w;
  return (
    <Screen header={header(<UndoRedo {...undo.props} help={{ undo: t('checks.undoHelp'), redo: t('common.redoHelp') }} />)} bodyStyle={bodyStyle} page={page}
      footer={<>
        <PrimaryBtn label={t('org.newLanguage.addIt', { language: title })} icon="check" busy={busy}
          disabled={!tq.ready || !ready1} help={many ? t('clusters.newLanguage.addHelp', { cluster: title }) : t('org.newLanguage.addHelp', { language: title })}
          onPress={() => void create()} />
        {back}
      </>}>
      <Question>{t('org.newLanguage.theChecks', { language: title })}</Question>
      <ChecksContent ctx={draftContext} undo={undo} startFrom={false} />
      {error ? <Banner icon="flag" tone="amber" title={t('org.newLanguage.notAdded')} body={error} /> : null}
    </Screen>
  );
}

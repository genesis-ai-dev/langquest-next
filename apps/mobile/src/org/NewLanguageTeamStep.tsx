// New language's page: team (screens/org.tsx NewLanguageSteps).
import type { ReactNode } from 'react';
import { t } from '../i18n';
import { PrimaryBtn, Screen } from '../ui/kit';
import type { useNewLanguage } from './useNewLanguage';
import { startingLanguage } from '../reference/languageChoices';
import { ReferenceLanguagePage } from '../reference/ReferenceLanguagePage';
import type { useReferenceLanguages } from '../reference/useReferenceLanguages';
import type { StepFrame } from './NewLanguageStages';

/** The languages its translators use, right after its name (decision 193): what the next steps offer follows them. */
export function NewLanguageTeamStep(props: {
  frame: StepFrame; w: ReturnType<typeof useNewLanguage>; refs: ReturnType<typeof useReferenceLanguages>; readsAll: string[];
  reader: string; title: string; back: ReactNode
}) {
  const { header, bodyStyle, page } = props.frame;
  const { refs, readsAll, reader, title, back } = props;
  const { setStep, setReadsPicked } = props.w;
  return (
    <Screen header={header()} bodyStyle={bodyStyle} page={page}
      footer={<>
        <PrimaryBtn label={t('org.continue')} icon="right" disabled={refs.loading} help={t('org.newLanguage.continueHelp')} onPress={() => setStep(2)} />
        {back}
      </>}>
      <ReferenceLanguagePage team={title} choices={refs.choices} value={readsAll} first={[startingLanguage(refs.choices, reader)]} onChange={setReadsPicked}
        loading={refs.loading} question={t('org.newLanguage.teamLanguages', { language: title })} />
    </Screen>
  );
}

// New language's page: material (screens/org.tsx NewLanguageSteps).
import type { ReactNode } from 'react';
import { t } from '../i18n';
import { PrimaryBtn, Screen } from '../ui/kit';
import { MaterialPicker } from './MaterialPicker';
import type { useNewLanguage } from './useNewLanguage';
import type { useNewLanguageOffers } from './useNewLanguageOffers';
import type { useTranslate } from '../breakup/useTranslate';
import { startingLanguage } from '../reference/languageChoices';
import { ReferenceLanguagePage } from '../reference/ReferenceLanguagePage';
import type { useReferenceLanguages } from '../reference/useReferenceLanguages';
import type { StepFrame } from './NewLanguageStages';

/** Reference material: what its team will have, in its translators' languages; those can be changed from here too. */
export function NewLanguageMaterialStep(props: {
  frame: StepFrame; w: ReturnType<typeof useNewLanguage>; refs: ReturnType<typeof useReferenceLanguages>; readsAll: string[];
  reader: string; title: string; back: ReactNode; doc: ReturnType<typeof useTranslate>['doc'];
  material: ReturnType<typeof useNewLanguageOffers>; isOn: (key: string) => boolean
}) {
  const { header, bodyStyle, page } = props.frame;
  const { refs, readsAll, reader, title, back, doc, material, isOn } = props;
  const { setStep, materialPage, setMaterialPage, setTicked, setReadsPicked } = props.w;
  return (
    // An open kind's heading stays at the top while its list scrolls (MaterialPicker).
    <Screen header={header()} bodyStyle={bodyStyle} page={page} sticky
      footer={<>
        <PrimaryBtn label={t('org.continue')} icon="right" disabled={materialPage === 'languages' && refs.loading} help={t('org.newLanguage.continueHelp')}
          // Someone who may not choose reference material is not asked what the team will have.
          onPress={() => (materialPage === 'languages' && material.may ? setMaterialPage('material') : setStep(4))} />
        {back}
      </>}>
      {materialPage === 'languages' || !material.may ? (
        <ReferenceLanguagePage team={title} choices={refs.choices} value={readsAll} first={[startingLanguage(refs.choices, reader)]} onChange={setReadsPicked} loading={refs.loading}
          bible={!!doc?.bible} />
      ) : (
        <MaterialPicker team={title} languages={readsAll} items={material.items} on={isOn} loading={material.loading}
          onToggle={(key) => setTicked((cur) => ({ ...cur, [key]: !isOn(key) }))} onLanguages={() => setMaterialPage('languages')} />
      )}
    </Screen>
  );
}

// Bring in our own content (docs/own-content.md): an organization's files
// become study guides, notes, questions and key words, seen beside the files
// and counted before anything is published. It needs a computer's screen and
// files: the phone app has only OwnContentPage.tsx, which says so, as a
// window as narrow as a phone does here.
import './ownContentWords';
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { EmptyState, GhostBtn, Header, PrimaryBtn, Screen } from '../ui/kit';
import { measure, space } from '../ui/theme';
import { useLayout } from '../ui/useLayout';
import { CoverStep } from './CoverStep';
import { PREVIEW_START } from './ownContentModel';
import { PreviewStep, TryStep } from './PreviewStep';
import { PublishFooter, PublishStep } from './PublishStep';
import { ChooseStep, FilesFooter, FilesStep, ReadingStep } from './StartSteps';
import { useOwnContent, type Stage } from './useOwnContent';
import { usePublishChoices } from './usePublishChoices';
import { UseAComputer } from './UseAComputer';

export function OwnContentPage(props: { ctx: Ctx; orgName: string }) {
  return useLayout().kind === 'phone' ? <UseAComputer ctx={props.ctx} /> : <OnComputer {...props} />;
}

const BACK: Partial<Record<Stage, Stage>> = { files: 'choose', reading: 'files', preview: 'files', cover: 'preview', publish: 'cover' };

function OnComputer(props: { ctx: Ctx; orgName: string }) {
  const { ctx, orgName } = props;
  const own = useOwnContent(ctx, orgName);
  const choices = usePublishChoices(own, orgName, ctx.toast);
  const [at, setAt] = useState(PREVIEW_START);
  const [trying, setTrying] = useState(false);
  const { stage } = own;
  const back = () => {
    const to = BACK[stage];
    if (choices.sending) return;
    if (stage === 'reading') own.stop();
    else if (trying) setTrying(false);
    else if (to) own.setStage(to);
    else ctx.back();
  };
  const header = (sub: string) => <Header title={t('screens.own_content')} sub={sub} onBack={back} columnWidth={measure.report} />;

  if (stage === 'preview' && own.made) {
    if (trying) return <Screen fixed columnWidth={9999} header={header(t('ownContent.notPublished'))}><TryStep ctx={ctx} own={own} at={at} onAt={setAt} onStop={() => setTrying(false)} onGood={() => { setTrying(false); own.setStage('cover'); }} /></Screen>;
    return (
      <Screen fixed columnWidth={9999} header={header(t('ownContent.notPublished'))}
        footer={<PrimaryBtn icon="list" label={t('ownContent.cover.title')} help={t('ownContent.cover.openHelp')} onPress={() => own.setStage('cover')} />}>
        <PreviewStep ctx={ctx} own={own} at={at} onAt={setAt} onTry={() => setTrying(true)} />
      </Screen>
    );
  }
  if (stage === 'cover' && own.made) {
    return (
      <Screen page="cover" columnWidth={measure.report} header={header(t('ownContent.notPublished'))}
        footer={<PrimaryBtn label={t('ownContent.cover.next')} help={t('ownContent.cover.nextHelp')} disabled={!choices.has.length} onPress={() => own.setStage('publish')} />}>
        <CoverStep own={own} />
      </Screen>
    );
  }
  if (stage === 'publish') return <Screen page="publish" header={header(t('ownContent.notPublished'))} footer={<PublishFooter own={own} choices={choices} />}><PublishStep own={own} choices={choices} /></Screen>;
  if (stage === 'done') {
    return (
      <Screen page="done" header={header(orgName)} footer={<PrimaryBtn label={t('common.done')} help={t('help.details.done')} onPress={ctx.back} />}>
        <EmptyState icon="check" title={t('ownContent.done.title')} sub={t('ownContent.done.body')}>
          <View style={{ alignItems: 'center', marginTop: space.md }}>
            <GhostBtn full={false} icon="upload" label={t('ownContent.choose.again')} help={t('ownContent.choose.againHelp')} onPress={() => own.setStage('choose')} />
          </View>
        </EmptyState>
      </Screen>
    );
  }
  return (
    <Screen page={stage} header={header(orgName)} footer={stage === 'files' ? <FilesFooter own={own} /> : undefined}>
      {stage === 'files' ? <FilesStep own={own} toast={ctx.toast} /> : stage === 'reading' ? <ReadingStep own={own} /> : <ChooseStep own={own} toast={ctx.toast} />}
    </Screen>
  );
}

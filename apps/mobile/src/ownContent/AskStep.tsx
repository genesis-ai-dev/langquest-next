// Ask the LangQuest team (docs/own-content.md): the organization's files as
// they are, what to make of them, and whether to email the answers too.
import { View } from 'react-native';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { Banner, Card, Field, Group, PrimaryBtn, ProgressBar, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { REQUEST_BYTES, REQUEST_FILES } from './contentRequestModel';
import { GiveFiles } from './StartSteps';
import type { Ask } from './useAsk';
import type { ContentRequests } from './useContentRequests';
import type { OwnContent } from './useOwnContent';

export function AskStep(props: { own: OwnContent; requests: ContentRequests; ask: Ask; toast: (message: string, tone?: 'problem') => void }) {
  const { own, ask, requests } = props;
  if (requests.sending) {
    const { done, total } = requests.sending;
    return (
      <Card>
        <View style={{ gap: space.md }}>
          <Text style={txt.h3}>{t('ownContent.ask.sending')}</Text>
          <ProgressBar value={(done / total) * 100} label={t('ownContent.reading.progress', { done, total })} />
          <Text style={txt.smMuted}>{t('ownContent.reading.progress', { done, total })}</Text>
          <Text style={txt.smMuted}>{t('ownContent.publish.stay')}</Text>
        </View>
      </Card>
    );
  }
  return (
    <>
      <Banner icon="chat" title={t('ownContent.ask.answer')} body={t('ownContent.ask.answerSub')} />
      {ask.failed ? <Banner icon="warning" tone="amber" title={t('ownContent.ask.failed')} /> : null}
      <GiveFiles own={own} toast={props.toast} />
      {ask.problem ? <Banner icon="warning" tone="amber" title={ask.problem.kind === 'tooBig' ? t('ownContent.ask.tooBig', { names: ask.problem.names.slice(0, 3).join(', ') }) : t('ownContent.ask.tooMuch', { files: REQUEST_FILES, size: formatBytes(REQUEST_BYTES) })} /> : null}
      <Card>
        <Field testID="own-content-what" multiline label={t('ownContent.ask.what')} placeholder={t('ownContent.ask.whatExample')} help={t('ownContent.ask.whatHelp')} value={ask.what} onChangeText={(v) => ask.setWhat(v.slice(0, 4000))} />
      </Card>
      <Group>
        <SwitchRow label={t('ownContent.ask.email')} sub={t('ownContent.ask.emailSub')} on={ask.byEmail} last help={t('ownContent.ask.emailHelp')} onToggle={() => ask.setByEmail(!ask.byEmail)} />
      </Group>
    </>
  );
}

export function AskFooter(props: { ask: Ask; requests: ContentRequests }) {
  const { ask, requests } = props;
  return <PrimaryBtn icon="send" label={t('ownContent.ask.send')} help={t('ownContent.ask.sendHelp')} busy={!!requests.sending} disabled={!ask.can || !!ask.problem || !!requests.sending} onPress={ask.send} />;
}

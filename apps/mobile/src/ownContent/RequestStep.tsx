// A request to the LangQuest team (docs/own-content.md): the day, the steps
// and which one is now, and the messages. When LangQuest has made the
// content, its preview opens from here.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { failureMessage } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatDayTime } from '../i18n/format';
import { Banner, Card, Chip, ChipWrap, Field, GhostBtn, Ico, PrimaryBtn, ProgressBar, SectionLabel, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space } from '../ui/theme';
import { answersNow, stepsOf, type ContentRequest } from './contentRequestModel';
import { requestLine, stepName, stepSaid } from './requestWords';
import type { ContentRequests } from './useContentRequests';

export function RequestStep(props: { request: ContentRequest; requests: ContentRequests; toast: (message: string, tone?: 'problem') => void }) {
  const { request: r, requests, toast } = props;
  const [words, setWords] = useState('');
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const open = !r.endedAt;
  if (requests.getting) {
    return (
      <Card>
        <View style={{ gap: space.md }}>
          <Text style={txt.h3}>{t('ownContent.request.getting')}</Text>
          <ProgressBar value={requests.getting.total ? (requests.getting.done / requests.getting.total) * 100 : 0} label={t('ownContent.reading.progress', requests.getting)} />
          <Text style={txt.smMuted}>{t('ownContent.reading.progress', requests.getting)}</Text>
        </View>
      </Card>
    );
  }
  const say = (body: string) => {
    setBusy(true);
    requests.say(r.id, body).then(() => { if (body === words.trim()) setWords(''); }, (e: unknown) => toast(failureMessage('content request message', e), 'problem')).finally(() => setBusy(false));
  };
  return (
    <>
      <Banner icon={r.status === 'ready' || r.status === 'done' ? 'check' : 'clock'} tone={r.status === 'ready' || r.status === 'done' ? 'green' : 'brand'} title={requestLine(r)}
        {...(r.status === 'making' ? { body: t('ownContent.request.changes') } : r.status === 'ready' ? { body: t('ownContent.request.readySub') } : {})} />
      <Card>
        <View style={{ gap: space.md }}>
          {stepsOf(r).map((s) => (
            <View key={s.step} style={styles.step}>
              <View style={[styles.dot, s.state === 'done' ? { backgroundColor: C.green, borderColor: C.green } : s.state === 'now' ? { borderColor: C.primary } : null]}>
                {s.state === 'done' ? <Ico name="check" size={16} color={C.white} /> : s.state === 'now' ? <View style={styles.now} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[s.state === 'next' ? txt.bodyMuted : txt.body, s.state === 'now' ? { fontWeight: '700' } : null]}>{stepName(s.step)}</Text>
                {s.at ? <Text style={txt.smMuted}>{formatDayTime(s.at)}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      </Card>
      <Card>
        <View style={{ gap: space.xs }}>
          <Text style={txt.body}>{r.what}</Text>
          <Text style={txt.smMuted}>{t('ownContent.files', { count: r.files })}</Text>
        </View>
      </Card>
      <SectionLabel label={t('ownContent.request.messages')} />
      {r.messages.map((m) => {
        const said = stepSaid(m);
        return (
          <View key={m.id} style={[styles.said, m.fromTeam ? { backgroundColor: C.light, alignSelf: 'flex-start' } : { backgroundColor: C.card, alignSelf: 'flex-end' }]}>
            <Text style={txt.xsStrong}>{`${m.fromTeam ? t('ownContent.request.team') : t('ownContent.request.yours')} · ${formatDayTime(m.at)}`}</Text>
            {said ? <Text style={[txt.body, { fontWeight: '700' }]}>{said}</Text> : null}
            {m.body ? <Text style={txt.body}>{m.body}</Text> : null}
          </View>
        );
      })}
      {answersNow(r).length ? (
        <ChipWrap>
          {answersNow(r).map((a) => <HelpRow key={a} of="ownContent.answer"><Chip label={a} on={false} help={t('ownContent.request.answerHelp')} onPress={() => { if (!busy) say(a); }} /></HelpRow>)}
        </ChipWrap>
      ) : null}
      {open ? (
        <Card>
          <View style={{ gap: space.md }}>
            <Field testID="own-content-message" multiline label={t('ownContent.request.write')} help={t('ownContent.request.writeHelp')} value={words} onChangeText={(v) => setWords(v.slice(0, 4000))} />
            <SmallBtn icon="send" tone="primary" label={t('ownContent.request.send')} help={t('ownContent.request.sendHelp')} disabled={!words.trim() || busy} onPress={() => say(words.trim())} />
          </View>
        </Card>
      ) : null}
      {asking ? (
        <Banner icon="warning" tone="amber" title={t('ownContent.request.takeBack')} body={t('ownContent.request.takeBackHelp')} action={(
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <SmallBtn tone="primary" label={t('ownContent.request.takeBack')} help={t('ownContent.request.takeBackHelp')} onPress={() => { setAsking(false); requests.end(r.id, false).catch((e: unknown) => toast(failureMessage('content request end', e), 'problem')); }} />
            <SmallBtn label={t('common.cancel')} help={t('help.details.cancel')} onPress={() => setAsking(false)} />
          </View>
        )} />
      ) : open ? <GhostBtn full={false} label={t('ownContent.request.takeBack')} help={t('ownContent.request.takeBackHelp')} onPress={() => setAsking(true)} /> : null}
    </>
  );
}

export function RequestFooter(props: { busy: boolean; onPreview: () => void }) {
  return <PrimaryBtn icon="eye" label={t('ownContent.request.preview')} help={t('ownContent.request.previewHelp')} busy={props.busy} disabled={props.busy} onPress={props.onPreview} />;
}

const styles = StyleSheet.create({
  step: { flexDirection: 'row', gap: space.md, alignItems: 'flex-start' },
  dot: { width: 28, height: 28, borderRadius: 14, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  now: { width: 12, height: 12, borderRadius: 6, backgroundColor: C.primary },
  said: { maxWidth: '85%', borderRadius: radius.lg, padding: space.md, gap: space.xs }
});

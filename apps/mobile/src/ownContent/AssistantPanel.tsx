// The assistant beside the preview (docs/own-content.md): what the admin
// says in their own words, what the assistant changed, and our own count of
// the content before and after it. It is on the page only while there is one.
import { ActivityIndicator, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { useEffect, useRef } from 'react';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatDayTime, formatPercent } from '../i18n/format';
import { Card, Chip, ChipWrap, Field, Group, ProgressBar, Row, SmallBtn, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT } from '../ui/theme';
import { limitState, type AssistantUse } from './assistantModel';
import type { Open } from './assistantJobs';
import type { Assistant, AssistantFor } from './useAssistant';

const WORDS = 2000;

/** Today's use against the organization's limit: quiet, then amber near it, then red with the time it starts again. */
function UseBar(props: { use: AssistantUse }) {
  const { used, again } = props.use;
  const state = limitState(props.use);
  const label = t('ownContent.assistant.use', { share: formatPercent(Math.round(used * 100)) });
  return (
    <View testID="assistant-use" style={[styles.use, state === 'near' && { backgroundColor: TINT.amber }, state === 'full' && { backgroundColor: TINT.red }]}>
      <Text style={state === 'plain' ? txt.smMuted : txt.xsStrong}>{label}</Text>
      <ProgressBar value={used * 100} color={state === 'full' ? C.red : state === 'near' ? C.amber : C.primary} label={label} />
      {state === 'near' ? <Text style={txt.sm}>{t('ownContent.assistant.near')}</Text> : null}
      {state === 'full' ? <Text style={txt.sm}>{t('ownContent.assistant.full', { time: formatDayTime(Date.parse(again)) })}</Text> : null}
    </View>
  );
}

/** `rules` as they are now, and how they are changed; `onTeam` opens "Ask the LangQuest team", where there is one to ask. */
export function AssistantPanel<W extends { rules: R }, R, C>(props: {
  assistant: AssistantFor<W, R, C>; work: () => W; rules: R; setRules: (r: R) => void; open?: Open; onAsk?: () => void; onTeam?: () => void;
  /** What to write, where it is not about a guide. */
  words?: { help: string; example: string };
}) {
  const { assistant } = props;
  const { use, refresh } = assistant;
  // The newest message is what the admin waits for, so the list stays at its end.
  const list = useRef<ScrollViewInstance>(null);
  useEffect(refresh, [refresh]);
  if (!use) return null;
  const full = limitState(use) === 'full';
  const asked = assistant.messages.at(-1);
  const say = (text: string) => {
    if (assistant.busy || full) return;
    props.onAsk?.();
    void assistant.say(text, props.work, props.setRules, props.open);
  };
  return (
    <View style={styles.panel}>
      <UseBar use={use} />
      <ScrollView ref={list} style={{ flex: 1 }} contentContainerStyle={{ gap: space.md }} onContentSizeChange={() => list.current?.scrollToEnd({ animated: false })}>
        {assistant.messages.map((m) => (
          <View key={m.id} style={[styles.said, m.by === 'assistant' ? { backgroundColor: C.light, alignSelf: 'flex-start' } : { backgroundColor: C.card, alignSelf: 'flex-end' }]}>
            <Text style={txt.xsStrong}>{m.by === 'assistant' ? t('ownContent.assistant.name') : t('ownContent.assistant.you')}</Text>
            <Text style={txt.body}>{m.text}</Text>
            {m.shares ? (
              <Text style={[txt.sm, { fontWeight: '700' }]}>
                {m.undone ? t('ownContent.assistant.undone') : m.shares.before === m.shares.after ? t('ownContent.assistant.share', { share: formatPercent(m.shares.after) }) : t('ownContent.assistant.shares', { before: formatPercent(m.shares.before), after: formatPercent(m.shares.after) })}
              </Text>
            ) : null}
            {assistant.last?.id === m.id && assistant.last.after === props.rules ? (
              <HelpRow of="ownContent.undo"><SmallBtn icon="restart" label={t('ownContent.assistant.undo')} help={t('ownContent.assistant.undoHelp')} onPress={() => assistant.undo(props.setRules)} /></HelpRow>
            ) : null}
          </View>
        ))}
        {assistant.busy ? (
          <View style={styles.wait}><ActivityIndicator color={C.primary} /><Text style={[txt.smMuted, { flex: 1 }]}>{t('ownContent.assistant.thinks')}</Text></View>
        ) : null}
        {!assistant.busy && !full && asked?.answers.length ? (
          <ChipWrap>
            {asked.answers.map((a) => <HelpRow key={a} of="ownContent.answer"><Chip label={a} on={false} help={t('ownContent.assistant.answerHelp')} onPress={() => say(a)} /></HelpRow>)}
          </ChipWrap>
        ) : null}
        {assistant.failed && !full ? <Text style={[txt.sm, { color: C.red }]}>{t('ownContent.assistant.failed')}</Text> : null}
      </ScrollView>
      {full ? null : (
        <Card>
          <View style={{ gap: space.md }}>
            <Field testID="assistant-words" multiline label={t('ownContent.assistant.write')} help={props.words?.help ?? t('ownContent.assistant.writeHelp')} placeholder={props.words?.example ?? t('ownContent.assistant.example')} value={assistant.words}
              onChangeText={(v) => assistant.setWords(v.slice(0, WORDS))} />
            <SmallBtn icon="send" tone="primary" label={t('ownContent.assistant.send')} help={t('ownContent.assistant.sendHelp')} disabled={!assistant.words.trim() || assistant.busy} onPress={() => say(assistant.words.trim())} />
          </View>
        </Card>
      )}
      {!props.onTeam ? null : full ? (
        <Group><Row icon="chat" label={t('ownContent.ask.title')} sub={t('ownContent.assistant.urgent')} last help={t('ownContent.ask.rowSub')} onPress={props.onTeam} /></Group>
      ) : <SmallBtn icon="chat" label={t('ownContent.ask.title')} help={t('ownContent.ask.rowSub')} onPress={props.onTeam} />}
    </View>
  );
}

/** Whether the assistant helps with the first try; gone while there is none, or when the files go by last time's rules. */
export function AssistantSwitch(props: { from: unknown; assistant: Pick<Assistant, 'use' | 'helps' | 'setHelps'>; sub?: string }) {
  const { assistant } = props;
  if (!assistant.use || props.from) return null;
  const full = limitState(assistant.use) === 'full';
  return (
    <Group>
      <SwitchRow icon="sparkle" label={t('ownContent.assistant.first')} last on={assistant.helps && !full} disabled={full} help={t('ownContent.assistant.firstHelp')} onToggle={() => assistant.setHelps(!assistant.helps)}
        sub={full ? t('ownContent.assistant.full', { time: formatDayTime(Date.parse(assistant.use.again)) }) : props.sub ?? t('ownContent.assistant.firstSub')} />
    </Group>
  );
}

const styles = StyleSheet.create({
  panel: { flex: 1, minHeight: 0, gap: space.md },
  use: { gap: space.xs, borderRadius: radius.md, padding: space.sm },
  said: { maxWidth: '92%', borderRadius: radius.lg, padding: space.md, gap: space.xs },
  wait: { flexDirection: 'row', alignItems: 'center', gap: space.sm }
});

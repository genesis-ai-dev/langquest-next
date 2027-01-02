// Bring in the recordings that teams made before (docs/own-content.md,
// Recordings): the files and what the admin says about them, where each goes,
// and publishing for the languages the admin chooses.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { failureMessage } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import type { Ctx } from '../shell/ctx';
import { Badge, Banner, Card, EmptyState, Field, GhostBtn, Group, Header, PrimaryBtn, ProgressBar, Row, Screen, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, measure, radius, space } from '../ui/theme';
import { AssistantSwitch } from './AssistantPanel';
import { barShares } from './ownContentModel';
import { LanguageSheet, RecordingsPreview, type List } from './RecordingsPreview';
import { byLanguage, countOf, outGroups, shortPath } from './recordingsModel';
import { outReason } from './recordingWords';
import { GiveFiles, ReadingStep } from './StartSteps';
import type { OwnRecordings, RecordingsAssistant } from './useOwnRecordings';

type Toast = (message: string, tone?: 'problem') => void;

/** `onBack` leaves it for where it was opened; `onMove` takes files to the other upload; `onOthers` goes on with that one, when files wait there. */
export function RecordingsPage(props: { ctx: Ctx; rec: OwnRecordings; assistant: RecordingsAssistant; onBack: () => void; onDone: () => void; onMove: () => void; onOthers?: () => void }) {
  const { ctx, rec, assistant } = props;
  const { stage } = rec;
  const [words, setWords] = useState('');
  const [list, setList] = useState<List | null>(null);
  const [skip, setSkip] = useState<ReadonlySet<string>>(new Set());
  const chosen = byLanguage(rec.plan.passages).filter((l) => !skip.has(l.languageId));
  const files = chosen.reduce((n, l) => n + l.files, 0);
  const back = () => {
    if (rec.sending) return;
    if (stage === 'reading') rec.stop();
    else if (stage === 'preview') rec.setStage('files');
    else if (stage === 'publish') rec.setStage('preview');
    else props.onBack();
  };
  const see = () => { rec.begin(words).catch((e: unknown) => ctx.toast(failureMessage('own recordings read', e), 'problem')); };
  const publish = () => { rec.publish(new Set(chosen.map((l) => l.languageId))).catch((e: unknown) => ctx.toast(failureMessage('own recordings publish', e), 'problem')); };
  const header = <Header title={t('ownContent.choose.recordings')} sub={stage === 'done' ? undefined : t('ownContent.notPublished')} onBack={back} columnWidth={measure.report} />;

  if (stage === 'preview') {
    return (
      <Screen fixed columnWidth={9999} header={header} footer={<PrimaryBtn icon="list" label={t('ownContent.recordings.next')} help={t('ownContent.recordings.nextHelp')} disabled={!rec.plan.placed} onPress={() => rec.setStage('publish')} />}>
        <RecordingsPreview rec={rec} assistant={assistant} toast={ctx.toast} list={list} onList={setList} onMove={props.onMove} />
      </Screen>
    );
  }
  if (stage === 'publish') {
    return (
      <Screen page="recordings-publish" header={header}
        footer={<PrimaryBtn icon="check" label={t('ownContent.recordings.publish', { count: files })} help={t('ownContent.recordings.publishHelp')} busy={!!rec.sending} disabled={!files || !!rec.sending} onPress={publish} />}>
        <PublishStep rec={rec} skip={skip} onSkip={setSkip} onOut={() => { setList('out'); rec.setStage('preview'); }} />
      </Screen>
    );
  }
  if (stage === 'done') {
    return (
      <Screen page="recordings-done" header={header} footer={<PrimaryBtn label={t('common.done')} help={t('help.details.done')} onPress={props.onDone} />}>
        <EmptyState icon="check" title={t('ownContent.recordings.doneTitle')} sub={t('ownContent.recordings.doneBody', { count: rec.result?.passages ?? 0 })}>
          {props.onOthers ? <View style={{ alignItems: 'center', marginTop: space.md }}><GhostBtn full={false} icon="file" label={t('ownContent.move.goOn')} help={t('ownContent.move.goOnHelp')} onPress={props.onOthers} /></View> : null}
        </EmptyState>
        {rec.result?.refused.length ? (
          <>
            <Text style={txt.body}>{t('ownContent.recordings.refused')}</Text>
            <Group>{rec.result.refused.map((p, i, all) => <HelpRow key={p} of="ownContent.recordingFile"><Row icon="mic" label={shortPath(p)} last={i === all.length - 1} /></HelpRow>)}</Group>
          </>
        ) : null}
      </Screen>
    );
  }
  return (
    <Screen page={`recordings-${stage}`} header={header}
      footer={stage === 'files' ? <PrimaryBtn icon="eye" label={t('ownContent.recordings.show')} help={t('ownContent.recordings.showHelp')} disabled={!rec.given.length} onPress={see} /> : undefined}>
      {stage === 'reading' ? <ReadingStep own={{ progress: rec.progress, assisted: rec.assisted, getting: false, stop: rec.stop }} assistant={assistant} />
        : <GiveStep rec={rec} assistant={assistant} words={words} onWords={setWords} toast={ctx.toast} />}
    </Screen>
  );
}

const WORDS = 2000;

function GiveStep(props: { rec: OwnRecordings; assistant: RecordingsAssistant; words: string; onWords: (v: string) => void; toast: Toast }) {
  const { rec, assistant } = props;
  const [picking, setPicking] = useState(false);
  const all = rec.rules.rules.find((r) => r.files === '*')?.language ?? null;
  return (
    <>
      <Text style={txt.body}>{t('ownContent.recordings.intro')}</Text>
      <GiveFiles own={rec} toast={props.toast} />
      <Group>
        <Row testID="recordings-language" icon="globe" label={t('ownContent.recordings.language')} sub={rec.languages.find((l) => l.languageId === all)?.name ?? t('ownContent.recordings.names')} last help={t('ownContent.recordings.languageHelp')} onPress={() => setPicking(true)} />
      </Group>
      {assistant.use && assistant.helps && !rec.from ? (
        <Card><Field testID="recordings-words" multiline label={t('ownContent.recordings.about')} help={t('ownContent.recordings.aboutHelp')} placeholder={t('ownContent.recordings.aboutExample')} value={props.words} onChangeText={(v) => props.onWords(v.slice(0, WORDS))} /></Card>
      ) : null}
      <AssistantSwitch from={rec.from} assistant={assistant} sub={t('ownContent.recordings.assistantSub')} />
      {picking ? <LanguageSheet rec={rec} value={all} names onClose={() => setPicking(false)} onPick={(id) => { setPicking(false); rec.setLanguage(id); }} /> : null}
    </>
  );
}

const COLOR = { in: C.green, changed: C.amber, out: C.red, left_out: C.muted };

function PublishStep(props: { rec: OwnRecordings; skip: ReadonlySet<string>; onSkip: (s: ReadonlySet<string>) => void; onOut: () => void }) {
  const { rec, skip } = props;
  if (rec.sending) {
    return (
      <Card>
        <View style={{ gap: space.md }}>
          <Text style={txt.h3}>{t('ownContent.recordings.sending')}</Text>
          <ProgressBar value={rec.sending.total ? (rec.sending.done / rec.sending.total) * 100 : 0} label={t('ownContent.reading.progress', rec.sending)} />
          <Text style={txt.smMuted}>{t('ownContent.reading.progress', rec.sending)}</Text>
          <Text style={txt.smMuted}>{t('ownContent.publish.stay')}</Text>
          <GhostBtn full={false} label={t('ownContent.reading.stop')} help={t('ownContent.recordings.stopHelp')} onPress={rec.stopSending} />
        </View>
      </Card>
    );
  }
  const languages = byLanguage(rec.plan.passages), by = countOf(rec.plan);
  const outs = outGroups(rec.plan).filter((g) => g.why !== 'not_sound');
  return (
    <>
      <Text style={txt.h3}>{t('ownContent.recordings.placed', { in: by.in, all: by.in + by.out + by.left_out })}</Text>
      <View style={styles.bar}>{barShares(by).map((s) => <View key={s.status} style={{ flex: s.share, backgroundColor: COLOR[s.status] }} />)}</View>
      {outs.length ? (
        <Group>
          {outs.map((g, i, all) => <HelpRow key={g.why} of="ownContent.recordingReason"><Row icon={g.why === 'left_out' ? 'close' : 'eye'} label={outReason(g.why)} last={i === all.length - 1} right={<Badge label={formatNumber(g.files.length)} tone={g.why === 'left_out' ? 'default' : 'amber'} />} help={t('ownContent.recordings.filterHelp')} onPress={props.onOut} /></HelpRow>)}
        </Group>
      ) : null}
      <Text style={txt.body}>{t('ownContent.recordings.ask')}</Text>
      <Group>
        {languages.map((l, i) => (
          <HelpRow key={l.languageId} of="ownContent.recordingLanguage">
            <SwitchRow icon="globe" label={rec.languages.find((x) => x.languageId === l.languageId)?.name ?? ''} last={i === languages.length - 1} on={!skip.has(l.languageId)} help={t('ownContent.recordings.includeHelp')}
              sub={`${t('ownContent.recordings.passages', { count: l.passages })} · ${t('ownContent.recordings.count', { count: l.files })}`}
              onToggle={() => { const next = new Set(skip); if (!next.delete(l.languageId)) next.add(l.languageId); props.onSkip(next); }} />
          </HelpRow>
        ))}
      </Group>
      <Banner icon="warning" tone="amber" title={t('ownContent.recordings.forever')} />
      <Text style={txt.smMuted}>{t('ownContent.recordings.converted')}</Text>
    </>
  );
}

const styles = StyleSheet.create({ bar: { flexDirection: 'row', height: 28, borderRadius: radius.md, overflow: 'hidden' } });

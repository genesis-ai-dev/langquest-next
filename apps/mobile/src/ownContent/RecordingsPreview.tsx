// Where a team's recordings go (docs/own-content.md, Recordings): the
// passages on the left, the open one as its team will see it, to hear, and
// beside it the assistant or the same choices by hand.
import { bookNames, type PassagePlan, type PlacedRecording, type RecordingLook } from '@langquest-next/own-content';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { failureMessage } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatClock, formatNumber } from '../i18n/format';
import { Badge, Banner, Card, Chip, ChipWrap, EmptyState, Field, Group, IconBtn, Row, SectionLabel, Sheet, ShowMore, SmallBtn, SwitchRow } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { AssistantPanel } from './AssistantPanel';
import { MoveFiles } from './MoveFiles';
import { folderOf, outGroups, setFile, setFolder, setLeftOut, shortPath, versesShown } from './recordingsModel';
import { outReason } from './recordingWords';
import { useOnePlayer } from './useOnePlayer';
import type { OwnRecordings, RecordingsAssistant } from './useOwnRecordings';

export type List = 'all' | 'look' | 'out';
const PAGE = 60;
/** Before every numbered version, and after every one. */
const NEWEST = 9999;

export function RecordingsPreview(props: { rec: OwnRecordings; assistant: RecordingsAssistant; toast: (message: string, tone?: 'problem') => void; list: List | null; onList: (list: List) => void; onMove: () => void }) {
  const { rec, assistant, toast } = props;
  const { plan } = rec;
  const look = plan.passages.filter((p) => p.look.length);
  const outs = outGroups(plan), out = outs.filter((g) => g.why !== 'not_sound').reduce((n, g) => n + g.files.length, 0);
  const [first] = useState<List>(look.length ? 'look' : 'all');
  const list = props.list ?? first, setList = props.onList;
  const [picked, setPicked] = useState<string | null>(null);
  const [file, setPickedFile] = useState<string | null>(null);
  const [n, setN] = useState(PAGE);
  const player = useOnePlayer(rec.files, (e) => toast(failureMessage('own recordings play', e), 'problem'));
  const shown = list === 'look' && look.length ? look : plan.passages;
  const passage = list === 'out' ? null : shown.find((p) => p.key === picked) ?? shown[0] ?? null;
  const open = file ? plan.files.find((f) => f.path === file) ?? null : null;
  const pickFile = (path: string | null) => { setPickedFile(path); if (path) assistant.setPanel('hand'); };
  const noSound = plan.files.every((f) => f.out === 'not_sound');
  const several = new Set(plan.passages.map((p) => p.languageId)).size > 1;
  const nameOf = (id: string) => rec.languages.find((l) => l.languageId === id)?.name ?? '';
  const chat = !!assistant.use && assistant.panel === 'chat';
  const front = file ?? passage?.versions.at(-1)?.parts[0]?.path;
  const lists: [List, string, number][] = [['all', t('ownContent.recordings.all'), plan.passages.length], ['look', t('ownContent.recordings.look'), look.length], ['out', t('ownContent.recordings.out'), out]];
  return (
    <View style={{ flex: 1, padding: space.lg, gap: space.md }}>
      {rec.offline ? <Banner icon="cloudAlert" tone="amber" title={t('ownContent.recordings.offline')} /> : null}
      <MoveFiles files={rec.move} to="content" onMove={props.onMove} />
      <View style={styles.columns}>
        <View style={styles.list}>
          <ChipWrap>
            {lists.filter(([k, , count]) => count > 0 || k === 'all').map(([k, name, count]) => (
              <HelpRow key={k} of="ownContent.recordingList"><Chip label={name} count={count} on={k === list || (k === 'all' && list === 'look' && !look.length)} help={t('ownContent.recordings.filterHelp')} onPress={() => { setList(k); setPicked(null); pickFile(null); setN(PAGE); }} /></HelpRow>
            ))}
          </ChipWrap>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.xl }}>
            {list === 'out' ? (
              <>
                {outs.length === 0 ? <Text style={txt.smMuted}>{t('ownContent.recordings.noneOut')}</Text> : null}
                {outs.map((g) => (
                  <HelpRow key={g.why} of="ownContent.recordingReason"><View style={{ gap: space.xs }}>
                    <SectionLabel label={`${outReason(g.why)} · ${formatNumber(g.files.length)}`} />
                    {g.why === 'has_recording' ? <SmallBtn icon="plus" label={t('ownContent.recordings.addNewest')} help={t('ownContent.recordings.addNewestHelp')} onPress={() => rec.setRules({ ...rec.rules, existing: 'newest' })} /> : null}
                    {g.why === 'many_passages' ? <Text style={txt.smMuted}>{t('ownContent.recordings.cut')}</Text> : null}
                    <Group>
                      {g.files.slice(0, n).map((f, i, all) => (
                        <HelpRow key={f.path} of="ownContent.recordingFile">
                          <Row icon={g.why === 'not_sound' ? 'list' : 'mic'} label={shortPath(f.path)} sub={f.says || undefined} last={i === all.length - 1} selected={f.path === file} help={t('ownContent.recordings.choose')} onPress={() => pickFile(f.path)} />
                        </HelpRow>
                      ))}
                    </Group>
                    <ShowMore remaining={g.files.length - n} step={PAGE} onMore={() => setN(n + PAGE)} />
                  </View></HelpRow>
                ))}
              </>
            ) : (
              <>
                {rec.rules.existing === 'newest' ? <SmallBtn icon="restart" label={t('ownContent.recordings.leaveThem')} help={t('ownContent.recordings.leaveThemHelp')} onPress={() => rec.setRules({ ...rec.rules, existing: 'leave_out' })} /> : null}
                <Group>
                  {shown.slice(0, n).map((p, i, all) => (
                    <HelpRow key={p.key} of="ownContent.recordingPassage">
                      <Row icon={p.look.length ? 'eye' : 'mic'} label={p.title} last={i === all.length - 1} selected={p === passage} help={t('ownContent.recordings.open')} onPress={() => { player.stop(); setPicked(p.key); pickFile(null); }}
                        sub={[several ? nameOf(p.languageId) : '', t('ownContent.recordings.count', { count: new Set(p.versions.flatMap((v) => v.parts.map((x) => x.path))).size })].filter(Boolean).join(' · ')} />
                    </HelpRow>
                  ))}
                </Group>
                <ShowMore remaining={shown.length - n} step={PAGE} onMore={() => setN(n + PAGE)} />
              </>
            )}
          </ScrollView>
        </View>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: space.md, paddingBottom: space.xl }}>
          {passage ? <Passage key={`${passage.key} ${passage.versions.length}`} passage={passage} language={nameOf(passage.languageId)} rec={rec} player={player} file={file} onFile={pickFile} />
            : open ? <OneFile file={open} rec={rec} player={player} />
              : <EmptyState icon="mic" title={list === 'out' ? t('ownContent.recordings.choose') : noSound ? t('ownContent.move.noRecordings') : t('ownContent.recordings.noPlace')} sub={list === 'out' || noSound ? '' : t('ownContent.recordings.noPlaceBody')} />}
        </ScrollView>
        <View style={styles.panel}>
          {assistant.use ? (
            <ChipWrap>
              <HelpRow of="ownContent.side"><Chip label={t('ownContent.assistant.name')} on={chat} help={t('ownContent.assistant.chatHelp')} onPress={() => assistant.setPanel('chat')} /></HelpRow>
              <HelpRow of="ownContent.side"><Chip label={t('ownContent.assistant.byHand')} on={!chat} help={t('ownContent.assistant.byHandHelp')} onPress={() => assistant.setPanel('hand')} /></HelpRow>
            </ChipWrap>
          ) : null}
          {chat ? <AssistantPanel assistant={assistant} work={rec.work} rules={rec.rules} setRules={rec.setRules} words={{ help: t('ownContent.recordings.aboutHelp'), example: t('ownContent.recordings.writeExample') }} {...(front ? { open: { file: front } } : {})} />
            : <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: space.xl }}>{open ? <FileChoices key={open.path} file={open} rec={rec} /> : <Text style={txt.smMuted}>{t('ownContent.recordings.choose')}</Text>}</ScrollView>}
        </View>
      </View>
    </View>
  );
}

type Player = ReturnType<typeof useOnePlayer>;

const PlayFile = (props: { path: string; player: Player }) => {
  const on = props.player.playing === props.path;
  return <IconBtn name={on ? 'pause' : 'play'} bg={C.light} color={C.primary} label={on ? t('common.pause') : t('ownContent.recordings.play', { name: shortPath(props.path) })} help={t('ownContent.recordings.playHelp')} onPress={() => (on ? props.player.stop() : props.player.play([props.path]))} />;
};

const LOOK: Record<RecordingLook, () => string> = { same_verses: () => t('ownContent.recordings.same'), missing_verses: () => t('ownContent.recordings.missing') };

/** One passage with its versions and their parts, as its team sees it, and which file each part is. */
function Passage(props: { passage: PassagePlan; language: string; rec: OwnRecordings; player: Player; file: string | null; onFile: (path: string) => void }) {
  const { passage, rec, player } = props;
  const last = passage.versions.length - 1;
  const [at, setAt] = useState(last);
  const parts = passage.versions[Math.min(at, last)]!.parts;
  const all = parts.some((p) => p.path === player.playing);
  return (
    <>
      <View style={{ gap: 2 }}>
        <Text style={txt.h2}>{passage.title}</Text>
        <Text style={txt.smMuted}>{`${props.language} · ${t('ownContent.recordings.asTeam')}`}</Text>
      </View>
      {passage.look.map((l) => <Banner key={l} icon="eye" tone="amber" title={LOOK[l]()} />)}
      {last > 0 ? (
        <ChipWrap>
          {passage.versions.map((_v, i) => <HelpRow key={i} of="ownContent.recordingVersion"><Chip label={t(i === last ? 'ownContent.recordings.newest' : 'ownContent.recordings.version', { n: i + 1 })} on={i === Math.min(at, last)} help={t('ownContent.recordings.versionHelp')} onPress={() => setAt(i)} /></HelpRow>)}
        </ChipWrap>
      ) : null}
      <View style={{ alignItems: 'flex-start' }}>
        <SmallBtn icon={all ? 'pause' : 'play'} tone="primary" label={all ? t('common.pause') : t('ownContent.recordings.playAll')} help={t('ownContent.recordings.playAllHelp')} onPress={() => (all ? player.stop() : player.play(parts.map((p) => p.path)))} />
      </View>
      <Group>
        {parts.map((p, i) => (
          <HelpRow key={p.path} of="ownContent.recordingFile">
            <Row leading={<PlayFile path={p.path} player={player} />} last={i === parts.length - 1} selected={p.path === props.file} help={t('ownContent.recordings.choose')} onPress={() => props.onFile(p.path)}
              label={p.verses ? t(p.verses.from === p.verses.to ? 'ownContent.recordings.verse' : 'ownContent.recordings.verses', { verses: versesShown(p.verses) }) : t('ownContent.recordings.whole')}
              sub={`${shortPath(p.path)} · ${formatClock(rec.lengths.get(p.path) ?? 0)}`} />
          </HelpRow>
        ))}
      </Group>
    </>
  );
}

function OneFile(props: { file: PlacedRecording; rec: OwnRecordings; player: Player }) {
  const { file } = props;
  return (
    <Card>
      <View style={{ gap: space.md }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          {file.out === 'broken' || file.out === 'not_sound' ? null : <PlayFile path={file.path} player={props.player} />}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={txt.h3}>{shortPath(file.path)}</Text>
            <Text style={txt.smMuted}>{[file.says, formatClock(props.rec.lengths.get(file.path) ?? 0)].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        {file.out ? <View style={{ alignItems: 'flex-start' }}><Badge label={outReason(file.out)} tone="amber" /></View> : null}
      </View>
    </Card>
  );
}

/** Where one file goes, or every file of its folder, chosen by hand. */
function FileChoices(props: { file: PlacedRecording; rec: OwnRecordings }) {
  const { file, rec } = props;
  const { rules, setRules } = rec;
  const folder = folderOf(file.path);
  const [whole, setWhole] = useState(false);
  const [passage, setPassage] = useState(file.says);
  const [wrong, setWrong] = useState(false);
  const [picking, setPicking] = useState(false);
  const names = useMemo(() => bookNames(), []);
  const units = rec.languages.find((l) => l.languageId === file.languageId)?.units ?? [];
  const change = (c: { language?: string; version?: number }) => setRules(whole ? setFolder(rules, folder, c) : setFile(rules, file.path, c));
  const put = () => {
    const words = passage.trim();
    const known = !!names.find(words) || units.some((u) => u.title.toLowerCase() === words.toLowerCase()) || Object.keys(rules.books).some((b) => words.includes(b));
    setWrong(!known);
    if (known) setRules(setFile(rules, file.path, { passage: words }));
  };
  if (file.out === 'left_out') {
    return <Card><View style={{ gap: space.md }}><Text style={txt.xsStrong}>{shortPath(file.path)}</Text><SmallBtn icon="restart" label={t('ownContent.recordings.bringBack')} help={t('ownContent.recordings.bringBackHelp')} onPress={() => setRules(setLeftOut(rules, [file.path], false))} /></View></Card>;
  }
  if (file.out === 'broken' || file.out === 'not_sound') return null;
  return (
    <Card>
      <View style={{ gap: space.md }}>
        <Text style={txt.xsStrong}>{t('ownContent.recordings.file')}</Text>
        <Text style={txt.smMuted}>{file.path}</Text>
        <Field testID="recording-passage" label={t('ownContent.recordings.passage')} help={t('ownContent.recordings.passageHelp')} placeholder={t('ownContent.recordings.passageExample')} value={passage} onChangeText={(v) => { setPassage(v); setWrong(false); }} />
        {wrong ? <Text style={[txt.sm, { color: C.red }]}>{t('ownContent.recordings.unknown')}</Text> : null}
        <SmallBtn icon="check" label={t('ownContent.recordings.save')} help={t('ownContent.recordings.saveHelp')} disabled={!passage.trim() || passage.trim() === file.says} onPress={put} />
        {folder ? <SwitchRow label={t('ownContent.recordings.folder', { folder: folder.split('/').at(-1) })} on={whole} last help={t('ownContent.recordings.folderHelp')} onToggle={() => setWhole(!whole)} /> : null}
        <Group><Row icon="globe" label={t('ownContent.recordings.inLanguage')} sub={rec.languages.find((l) => l.languageId === file.languageId)?.name ?? t('ownContent.recordings.pickLanguage')} last help={t('ownContent.recordings.pickHelp')} onPress={() => setPicking(true)} /></Group>
        <Text style={txt.xsStrong}>{t('ownContent.recordings.order')}</Text>
        <ChipWrap>
          <HelpRow of="ownContent.recordingOrder"><Chip label={t('ownContent.recordings.older')} on={file.version < 1} help={t('ownContent.recordings.orderHelp')} onPress={() => change({ version: 0 })} /></HelpRow>
          <HelpRow of="ownContent.recordingOrder"><Chip label={t('ownContent.recordings.newer')} on={file.version === NEWEST} help={t('ownContent.recordings.orderHelp')} onPress={() => change({ version: NEWEST })} /></HelpRow>
        </ChipWrap>
        <SmallBtn icon="close" label={t('ownContent.recordings.leaveOut')} help={t('ownContent.recordings.leaveOutHelp')} onPress={() => setRules(setLeftOut(rules, [file.path], true))} />
      </View>
      {picking ? <LanguageSheet rec={rec} value={file.languageId} onClose={() => setPicking(false)} onPick={(language) => { setPicking(false); change({ language: language! }); }} /> : null}
    </Card>
  );
}

/** The organization's languages this person may record in; with `names`, that the names of the files say it. */
export function LanguageSheet(props: { rec: OwnRecordings; value: string | null; names?: boolean; onPick: (id: string | null) => void; onClose: () => void }) {
  const may = props.rec.languages.filter((l) => l.may);
  return (
    <Sheet visible title={t('ownContent.recordings.language')} onClose={props.onClose}>
      <Group>
        {props.names ? <Row icon="folder" label={t('ownContent.recordings.names')} sub={t('ownContent.recordings.namesSub')} selected={props.value === null} last={!may.length} help={t('ownContent.recordings.languageHelp')} onPress={() => props.onPick(null)} /> : null}
        {may.map((l, i) => <HelpRow key={l.languageId} of="ownContent.recordingLanguage"><Row icon="globe" label={l.name} selected={props.value === l.languageId} last={i === may.length - 1} help={t('ownContent.recordings.pickHelp')} onPress={() => props.onPick(l.languageId)} /></HelpRow>)}
      </Group>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  columns: { flex: 1, flexDirection: 'row', gap: space.lg, minHeight: 0 },
  list: { flexGrow: 0, flexShrink: 0, width: 320, gap: space.md },
  panel: { flexGrow: 0, flexShrink: 0, width: 320, gap: space.md }
});

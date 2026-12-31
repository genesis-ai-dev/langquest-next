// Bring in our own content, up to the preview (docs/own-content.md): the way
// to give it, the files, and the page's wait while they are read.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { fileName, hostOf, type FileKind, type GivenFile } from '@langquest-next/own-content';
import { failureMessage } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatBytes, formatDay } from '../i18n/format';
import { LanguageField } from '../reference/LanguageField';
import { AssistantSwitch } from './AssistantPanel';
import type { SavedRules } from '../server/ownContent';
import { Banner, Card, Group, GhostBtn, IconBtn, MovingBar, PrimaryBtn, ProgressBar, Row, SectionLabel, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, withAlpha } from '../ui/theme';
import { givenBytes, givenGroups } from './ownContentModel';
import { droppedFiles, pickFiles } from './pickFiles';
import { requestLine } from './requestWords';
import { shownSources, stateOf, type ContentSource } from './sourceModel';
import type { Assistant } from './useAssistant';
import type { ContentRequests } from './useContentRequests';
import type { OwnContent } from './useOwnContent';
import type { Sources } from './useSources';
import { FILE_ICON } from './words';

export function ChooseStep(props: { own: OwnContent; online: Sources; requests: ContentRequests; onRequest: (id: string) => void; onRecordings: (from: SavedRules | null) => void; toast: (message: string, tone?: 'problem') => void }) {
  const { own, online, requests } = props;
  const [asking, setAsking] = useState<SavedRules | null>(null);
  return (
    <>
      <Text style={txt.body}>{t('ownContent.choose.ask')}</Text>
      <Group>
        <Row testID="own-content-files" icon="upload" label={t('ownContent.choose.files')} sub={t('ownContent.choose.filesSub')} onPress={() => own.start(null)} />
        <Row testID="own-content-recordings" icon="mic" label={t('ownContent.choose.recordings')} sub={t('ownContent.choose.recordingsSub')} onPress={() => props.onRecordings(null)} />
        <Row testID="own-content-online" icon="globe" label={t('ownContent.online.row')} sub={t('ownContent.online.rowSub')} onPress={() => { online.start(null); own.setStage('online'); }} />
        <Row testID="own-content-ask" icon="chat" label={t('ownContent.ask.row')} sub={t('ownContent.ask.rowSub')} last onPress={() => { own.start(null); own.setStage('ask'); }} />
      </Group>
      {requests.requests.length ? (
        <>
          <SectionLabel label={t('ownContent.request.list')} />
          <Group>
            {requests.requests.map((r, i, all) => (
              <HelpRow key={r.id} of="ownContent.request">
                <Row icon="chat" label={r.what} last={i === all.length - 1} help={t('ownContent.request.openHelp')} onPress={() => props.onRequest(r.id)}
                  sub={`${requestLine(r)} · ${t('ownContent.files', { count: r.files })}`} {...(r.status === 'ready' ? { badge: t('ownContent.request.check'), badgeTone: 'green' as const } : {})} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : requests.state === 'offline' ? <Text style={txt.smMuted}>{t('ownContent.request.offline')}</Text> : null}
      <SourceList own={own} online={online} toast={props.toast} />
      {own.saved.length ? (
        <>
          <SectionLabel label={t('ownContent.choose.again')} />
          <Group>
            {own.saved.map((s, i) => (
              <HelpRow key={s.id} of="ownContent.rules">
                <Row icon={s.rules.recordings ? 'mic' : 'restart'} label={s.name} last={i === own.saved.length - 1} help={t('ownContent.choose.againHelp')} onPress={() => (s.rules.recordings ? props.onRecordings(s) : own.start(s))}
                  sub={[t('ownContent.files', { count: s.lastCount.files ?? 0 }), s.publishedAt ? t('ownContent.choose.published', { day: formatDay(Date.parse(s.publishedAt)) }) : null].filter(Boolean).join(' · ')}
                  action={<IconBtn name="close" label={t('ownContent.choose.forget', { name: s.name })} help={t('ownContent.choose.forgetHelp')} onPress={() => setAsking(s)} />} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : null}
      {asking ? (
        <Banner icon="trash" tone="amber" title={t('ownContent.choose.forget', { name: asking.name })} body={t('ownContent.choose.forgetHelp')} action={(
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <SmallBtn tone="primary" label={t('common.remove')} help={t('ownContent.choose.forgetHelp')} onPress={() => { const s = asking; setAsking(null); own.forget(s).catch((e: unknown) => props.toast(failureMessage('own content rules', e), 'problem')); }} />
            <SmallBtn label={t('common.cancel')} help={t('help.details.cancel')} onPress={() => setAsking(null)} />
          </View>
        )} />
      ) : null}
      <Text style={txt.smMuted}>{t('ownContent.nothingYet')}</Text>
    </>
  );
}

const sourceLine = (s: ContentSource): string => {
  switch (stateOf(s, Date.now())) {
    case 'key': return t('ownContent.online.keyHere');
    case 'waiting': return t('ownContent.online.waiting');
    case 'new': case 'plain': return s.lists.map((l) => l.name).join(', ');
  }
};

/** The websites and APIs content came from before, each to look at again. */
function SourceList(props: { own: OwnContent; online: Sources; toast: (message: string, tone?: 'problem') => void }) {
  const { own, online } = props;
  const [asking, setAsking] = useState<ContentSource | null>(null);
  const all = shownSources(online.sources, Date.now());
  if (!all.length) return null;
  return (
    <>
      <SectionLabel label={t('ownContent.online.list')} />
      <Group>
        {all.map((s, i) => (
          <HelpRow key={s.id} of="ownContent.source">
            <Row icon="globe" label={hostOf(s.address)} sub={sourceLine(s)} last={i === all.length - 1} help={t('ownContent.online.openHelp')} onPress={() => { online.start(s); own.setStage('online'); }}
              {...(s.newAt ? { badge: t('ownContent.online.new'), badgeTone: 'green' as const } : {})}
              action={<IconBtn name="close" label={t('ownContent.online.forget', { site: hostOf(s.address) })} help={t('ownContent.online.forgetHelp')} onPress={() => setAsking(s)} />} />
          </HelpRow>
        ))}
      </Group>
      {asking ? (
        <Banner icon="trash" tone="amber" title={t('ownContent.online.forget', { site: hostOf(asking.address) })} body={t('ownContent.online.forgetHelp')} action={(
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <SmallBtn tone="primary" label={t('common.remove')} help={t('ownContent.online.forgetHelp')} onPress={() => { const s = asking; setAsking(null); online.forget(s.id).catch((e: unknown) => props.toast(failureMessage('content source', e), 'problem')); }} />
            <SmallBtn label={t('common.cancel')} help={t('help.details.cancel')} onPress={() => setAsking(null)} />
          </View>
        )} />
      ) : null}
    </>
  );
}

const groupName = (kind: FileKind, count: number): string => {
  switch (kind) {
    case 'bible': return t('ownContent.kinds.books', { count });
    case 'document': return t('ownContent.kinds.documents', { count });
    case 'table': return t('ownContent.kinds.tables', { count });
    case 'picture': return t('ownContent.kinds.pictures', { count });
    case 'recording': return t('ownContent.kinds.recordings', { count });
    case 'video': return t('ownContent.kinds.videos', { count });
    case 'other': return t('ownContent.kinds.others', { count });
  }
};

/** The box that takes files, and the files given so far by kind. */
export function GiveFiles(props: { own: Pick<OwnContent, 'given' | 'add' | 'drop'>; toast: (message: string, tone?: 'problem') => void }) {
  const { own } = props;
  const [over, setOver] = useState(false);
  const { add } = own;
  const toast = props.toast;
  const take = (files: Promise<GivenFile[]>) => { files.then(add).catch((e: unknown) => toast(failureMessage('own content files', e), 'problem')); };
  // The whole page takes a drop, so one beside the box is not opened by the browser in place of the app.
  useEffect(() => {
    const on = (e: DragEvent) => { e.preventDefault(); setOver(true); };
    const off = (e: DragEvent) => { if (!e.relatedTarget) setOver(false); };
    const drop = (e: DragEvent) => {
      e.preventDefault();
      setOver(false);
      if (e.dataTransfer) droppedFiles(e.dataTransfer).then(add).catch((x: unknown) => toast(failureMessage('own content drop', x), 'problem'));
    };
    document.addEventListener('dragover', on);
    document.addEventListener('dragleave', off);
    document.addEventListener('drop', drop);
    return () => { document.removeEventListener('dragover', on); document.removeEventListener('dragleave', off); document.removeEventListener('drop', drop); };
  }, [add, toast]);
  return (
    <>
      <View style={{ borderWidth: 2, borderStyle: 'dashed', borderColor: C.primary, borderRadius: radius.lg, backgroundColor: over ? withAlpha(C.primary, 0.14) : C.light, padding: space.xl, gap: space.md, alignItems: 'center' }}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md, justifyContent: 'center' }}>
          <GhostBtn full={false} icon="file" label={t('ownContent.give.files')} help={t('ownContent.give.filesHelp')} onPress={() => take(pickFiles(false))} />
          <GhostBtn full={false} icon="folder" label={t('ownContent.give.folder')} help={t('ownContent.give.folderHelp')} onPress={() => take(pickFiles(true))} />
        </View>
        <Text style={txt.smMuted}>{t('ownContent.give.drop')}</Text>
      </View>
      {own.given.length ? (
        <>
          <SectionLabel label={`${t('ownContent.files', { count: own.given.length })} · ${formatBytes(givenBytes(own.given))}`} />
          <Group>
            {givenGroups(own.given).map((g, i, all) => (
              <HelpRow key={g.kind} of="ownContent.fileKind">
                <Row icon={FILE_ICON[g.kind]} label={groupName(g.kind, g.files.length)} last={i === all.length - 1}
                  sub={`${g.files.slice(0, 3).map((f) => fileName(f.path)).join(', ')}${g.files.length > 3 ? ` ${t('ownContent.give.more', { count: g.files.length - 3 })}` : ''}`}
                  action={<IconBtn name="close" label={t('ownContent.give.remove', { what: groupName(g.kind, g.files.length) })} help={t('ownContent.give.removeHelp')} onPress={() => own.drop(new Set(g.files.map((f) => f.path)))} />} />
              </HelpRow>
            ))}
          </Group>
        </>
      ) : null}
    </>
  );
}

export function FilesStep(props: { own: OwnContent; assistant: Assistant; toast: (message: string, tone?: 'problem') => void }) {
  const { own } = props;
  return (
    <>
      <GiveFiles own={own} toast={props.toast} />
      <Card><LanguageField label={t('ownContent.give.language')} value={own.language} onChange={own.setLanguage} /></Card>
      <AssistantSwitch from={own.from} assistant={props.assistant} />
    </>
  );
}

export function FilesFooter(props: { own: OwnContent }) {
  return <PrimaryBtn icon="eye" label={t('ownContent.give.preview')} help={t('ownContent.give.previewHelp')} disabled={!props.own.given.length} onPress={() => void props.own.read()} />;
}

export function ReadingStep(props: { own: Pick<OwnContent, 'progress' | 'assisted' | 'getting' | 'stop'>; assistant: Pick<Assistant, 'busy' | 'skip'> }) {
  const { done, total } = props.own.progress;
  if (props.own.assisted && props.assistant.busy) {
    return (
      <Card>
        <View style={{ gap: space.md }}>
          <Text style={txt.h3}>{t('ownContent.assistant.looks')}</Text>
          <MovingBar color={C.primary} />
          <GhostBtn full={false} label={t('ownContent.assistant.skip')} help={t('ownContent.assistant.skipHelp')} onPress={props.assistant.skip} />
        </View>
      </Card>
    );
  }
  return (
    <Card>
      <View style={{ gap: space.md }}>
        <Text style={txt.h3}>{props.own.getting ? t('ownContent.online.getting') : t('ownContent.reading.title')}</Text>
        <ProgressBar value={total ? (done / total) * 100 : 0} label={t('ownContent.reading.progress', { done, total })} />
        <Text style={txt.smMuted}>{t('ownContent.reading.progress', { done, total })}</Text>
        <GhostBtn full={false} label={t('ownContent.reading.stop')} help={t('ownContent.reading.stopHelp')} onPress={props.own.stop} />
      </View>
    </Card>
  );
}

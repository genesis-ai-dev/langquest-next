// Bring in our own content (docs/own-content.md): an organization's files
// become study guides, notes, questions and key words, seen beside the files
// and counted before anything is published. It needs a computer's screen and
// files: the phone app has only OwnContentPage.tsx, which says so, as a
// window as narrow as a phone does here.
import './ownContentWords';
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { failureMessage, noteExpected } from '../diagnostics/report';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { EmptyState, GhostBtn, Header, PrimaryBtn, Screen } from '../ui/kit';
import { measure, space } from '../ui/theme';
import { useLayout } from '../ui/useLayout';
import { AskFooter, AskStep } from './AskStep';
import { CoverStep } from './CoverStep';
import { OnlineFooter, OnlineStep } from './OnlineStep';
import { PREVIEW_START } from './ownContentModel';
import { PreviewStep, TryStep } from './PreviewStep';
import { PublishFooter, PublishStep } from './PublishStep';
import { RecordingsPage } from './RecordingsPage';
import { RequestFooter, RequestStep } from './RequestStep';
import { ChooseStep, FilesFooter, FilesStep, ReadingStep } from './StartSteps';
import { useAsk } from './useAsk';
import { CONTENT_JOB, RECORDINGS_JOB } from './assistantJobs';
import { useAssistant } from './useAssistant';
import { useContentRequests } from './useContentRequests';
import { useOwnContent, type Stage } from './useOwnContent';
import { useOwnRecordings } from './useOwnRecordings';
import { useSources } from './useSources';
import { usePublishChoices } from './usePublishChoices';
import { UseAComputer } from './UseAComputer';

export function OwnContentPage(props: { ctx: Ctx; orgName: string }) {
  return useLayout().kind === 'phone' ? <UseAComputer ctx={props.ctx} /> : <OnComputer {...props} />;
}

const BACK: Partial<Record<Stage, Stage>> = { online: 'choose', ask: 'choose', request: 'choose', files: 'choose', reading: 'files', preview: 'files', cover: 'preview', publish: 'cover' };

function OnComputer(props: { ctx: Ctx; orgName: string }) {
  const { ctx, orgName } = props;
  const assistant = useAssistant(ctx.language.orgId, CONTENT_JOB);
  const own = useOwnContent(ctx, orgName, ctx.params['requestId'] ? 'request' : ctx.params['sourceId'] ? 'online' : 'choose', assistant.firstTry);
  // The Inbox opens the request it tells about.
  const [requestId, setRequestId] = useState<string | null>(ctx.params['requestId'] ?? null);
  const requests = useContentRequests(own.orgId, own.stage === 'request');
  const { setStage } = own;
  const online = useSources(own.orgId, ctx.params['sourceId'] ?? null);
  const openRequest = useCallback((id: string) => { setRequestId(id); setStage('request'); }, [setStage]);
  const ask = useAsk(own, requests, openRequest);
  const request = requests.requests.find((r) => r.id === requestId);
  const choices = usePublishChoices(own, orgName, ctx.toast, () => { if (own.request) requests.end(own.request, true).catch((e: unknown) => noteExpected('content request end', e)); });
  // A team's own recordings go another way: to passages, not to the library.
  // Both are kept while the other is on the page, so files can move between them (docs/own-content.md, Files in the wrong upload).
  const recAssistant = useAssistant(ctx.language.orgId, RECORDINGS_JOB);
  const rec = useOwnRecordings(ctx, recAssistant);
  const [recordings, setRecordings] = useState(false);
  // Files came here from the recordings: Back goes there again, once.
  const [crossed, setCrossed] = useState(false);
  const recordingsWait = rec.given.length > 0 && rec.stage !== 'done';
  const contentWaits = own.given.length > 0 && (own.stage === 'files' || own.stage === 'preview');
  const toContent = () => {
    const files = rec.move;
    if (!contentWaits) own.start(null);
    own.add(files).catch((e: unknown) => ctx.toast(failureMessage('own content files', e), 'problem'));
    rec.drop(new Set(files.map((g) => g.path)));
    own.setStage('files');
    setCrossed(rec.given.length > files.length);
    setRecordings(false);
  };
  const toRecordings = () => {
    const files = own.move(assistant.move);
    if (!recordingsWait) rec.start(null);
    rec.add(files).catch((e: unknown) => ctx.toast(failureMessage('own recordings files', e), 'problem'));
    own.drop(new Set(files.map((g) => g.path)));
    rec.setStage('files');
    setRecordings(true);
  };
  const [at, setAt] = useState(PREVIEW_START);
  const [trying, setTrying] = useState(false);
  const { stage } = own;
  const preview = () => { if (request) requests.work(request.id).then((w) => own.open(request.id, w), (e: unknown) => ctx.toast(failureMessage('content request files', e), 'problem')); };
  const bring = () => { online.keep().then(own.bring).catch((e: unknown) => { noteExpected('content source', e); ctx.toast(t('ownContent.online.lost'), 'problem'); }); };
  /** The team gets the address as a file, for the ones who can't get past it themselves. */
  const askWithAddress = () => {
    const address = online.source?.address ?? online.typed.trim();
    own.start(null);
    if (address) {
      const bytes = new TextEncoder().encode(address);
      void own.add([{ path: 'address.txt', bytes: bytes.length, read: async () => new Uint8Array(bytes) }]);
      ask.setWhat((was) => was || t('ownContent.online.askWords', { address }));
    }
    own.setStage('ask');
  };
  const back = () => {
    const to = BACK[stage];
    if (choices.sending || requests.sending || requests.getting) return;
    if (stage === 'reading') own.stop();
    else if (trying) setTrying(false);
    // A request's preview goes back to the request: its files are LangQuest's copy, not ones to add to.
    else if (own.request && stage === 'preview') own.setStage('request');
    else if (own.source && stage === 'preview') own.setStage('online');
    else if (stage === 'ask' && own.made) own.setStage('cover');
    else if (stage === 'files' && crossed) { setCrossed(false); setRecordings(true); }
    else if (to) own.setStage(to);
    else ctx.back();
  };
  const header = (sub: string) => <Header title={t('screens.own_content')} sub={sub} onBack={back} columnWidth={measure.report} />;

  if (recordings) return <RecordingsPage ctx={ctx} rec={rec} assistant={recAssistant} onBack={() => setRecordings(false)} onDone={ctx.back} onMove={toContent} {...(contentWaits ? { onOthers: () => setRecordings(false) } : {})} />;
  if (stage === 'preview' && own.made) {
    if (trying) return <Screen fixed columnWidth={9999} header={header(t('ownContent.notPublished'))}><TryStep ctx={ctx} own={own} at={at} onAt={setAt} onStop={() => setTrying(false)} onGood={() => { setTrying(false); own.setStage('cover'); }} /></Screen>;
    return (
      <Screen fixed columnWidth={9999} header={header(t('ownContent.notPublished'))}
        footer={<PrimaryBtn icon="list" label={t('ownContent.cover.title')} help={t('ownContent.cover.openHelp')} onPress={() => own.setStage('cover')} />}>
        <PreviewStep ctx={ctx} own={own} assistant={assistant} at={at} onAt={setAt} onTry={() => setTrying(true)} onMove={toRecordings} />
      </Screen>
    );
  }
  if (stage === 'cover' && own.made) {
    return (
      <Screen page="cover" columnWidth={measure.report} header={header(t('ownContent.notPublished'))}
        footer={<PrimaryBtn label={t('ownContent.cover.next')} help={t('ownContent.cover.nextHelp')} disabled={!choices.has.length} onPress={() => own.setStage('publish')} />}>
        <CoverStep own={own} assistant={assistant} onAskAssistant={() => { assistant.setPanel('chat'); assistant.setWords(t('ownContent.assistant.askOutWords')); own.setStage('preview'); }} />
      </Screen>
    );
  }
  if (stage === 'publish') return <Screen page="publish" header={header(t('ownContent.notPublished'))} footer={<PublishFooter own={own} choices={choices} />}><PublishStep own={own} choices={choices} /></Screen>;
  if (stage === 'done') {
    return (
      <Screen page="done" header={header(orgName)} footer={<PrimaryBtn label={t('common.done')} help={t('help.details.done')} onPress={ctx.back} />}>
        <EmptyState icon="check" title={t('ownContent.done.title')} sub={t('ownContent.done.body')}>
          <View style={{ alignItems: 'center', marginTop: space.md, gap: space.md }}>
            {recordingsWait ? <GhostBtn full={false} icon="mic" label={t('ownContent.move.goOn')} help={t('ownContent.move.goOnHelp')} onPress={() => setRecordings(true)} /> : null}
            <GhostBtn full={false} icon="upload" label={t('ownContent.choose.again')} help={t('ownContent.choose.againHelp')} onPress={() => own.setStage('choose')} />
          </View>
        </EmptyState>
      </Screen>
    );
  }
  if (stage === 'online') {
    return (
      <Screen page={`online-${online.phase}`} header={header(online.phase === 'choose' ? t('ownContent.online.choose') : t('ownContent.online.title'))} footer={<OnlineFooter online={online} onPreview={bring} />}>
        <OnlineStep own={own} assistant={assistant} online={online} orgName={orgName} onAskTeam={askWithAddress} toast={ctx.toast} />
      </Screen>
    );
  }
  if (stage === 'ask') return <Screen page="ask" header={header(t('ownContent.ask.title'))} footer={<AskFooter ask={ask} requests={requests} />}><AskStep own={own} requests={requests} ask={ask} toast={ctx.toast} /></Screen>;
  if (stage === 'request' && request) {
    return (
      <Screen page="request" header={header(t('ownContent.request.title'))} footer={request.status === 'ready' ? <RequestFooter busy={!!requests.getting} onPreview={preview} /> : undefined}>
        <RequestStep request={request} requests={requests} toast={ctx.toast} />
      </Screen>
    );
  }
  return (
    <Screen page={stage} header={header(orgName)} footer={stage === 'files' ? <FilesFooter own={own} /> : undefined}>
      {stage === 'files' ? <FilesStep own={own} assistant={assistant} toast={ctx.toast} /> : stage === 'reading' ? <ReadingStep own={own} assistant={assistant} /> : <ChooseStep own={own} online={online} requests={requests} onRequest={openRequest} onRecordings={(from) => { rec.start(from); setRecordings(true); }} toast={ctx.toast} />}
    </Screen>
  );
}

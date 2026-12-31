// Get our content from our website, app or API (docs/own-content.md): its
// address, the key when one is needed and who has it, and what to bring in.
import { hostOf, type SourceList } from '@langquest-next/own-content';
import { useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatDay } from '../i18n/format';
import { LanguageField } from '../reference/LanguageField';
import { Banner, Card, CheckRow, Field, GhostBtn, Group, PrimaryBtn, RadioRow, Row, SectionLabel, SwitchRow } from '../ui/kit';
import { shareText } from '../ui/share';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space } from '../ui/theme';
import { AssistantSwitch } from './AssistantPanel';
import { listKey } from './sourceModel';
import type { Assistant } from './useAssistant';
import type { OwnContent } from './useOwnContent';
import type { Sources } from './useSources';

type Toast = (message: string, tone?: 'problem') => void;
interface StepProps { own: OwnContent; assistant: Assistant; online: Sources; orgName: string; onAskTeam: () => void; toast: Toast }

export function OnlineStep(props: StepProps) {
  const { online } = props;
  const site = online.source ? hostOf(online.source.address) : '';
  if (online.phase === 'looking') {
    return (
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <ActivityIndicator color={C.primary} />
          <Text style={[txt.h3, { flex: 1 }]} accessibilityLiveRegion="polite">{t('ownContent.online.looking', { site })}</Text>
        </View>
      </Card>
    );
  }
  if (online.phase === 'key') return <KeyPart {...props} site={site} />;
  if (online.phase === 'choose') return <ChoosePart {...props} />;
  return (
    <>
      <Text style={txt.body}>{t('ownContent.online.ask')}</Text>
      {online.problem ? <Banner icon="warning" tone="amber" title={problemText(online.problem, site || online.typed)} /> : null}
      <Card>
        <Field testID="own-content-address" label={t('ownContent.online.address')} placeholder={t('ownContent.online.addressExample')} help={t('ownContent.online.addressHelp')} value={online.typed} autoCapitalize="none" autoFocus
          onChangeText={(v) => { online.setTyped(v.slice(0, 500)); online.setProblem(null); }} onSubmit={online.lookNow} />
      </Card>
      {online.problem === 'nothing' || online.problem === 'unreachable' ? <AskTeam onPress={props.onAskTeam} /> : null}
    </>
  );
}

const problemText = (p: NonNullable<Sources['problem']>, site: string): string => {
  switch (p) {
    case 'notAddress': return t('ownContent.online.notAddress');
    case 'nothing': return t('ownContent.online.nothing');
    case 'unreachable': return t('ownContent.online.unreachable', { site });
    case 'refused': return t('ownContent.online.refused');
    case 'failed': return t('ownContent.online.failed');
  }
};

const AskTeam = (props: { onPress: () => void }) => (
  <Group><Row testID="own-content-online-ask" icon="chat" label={t('ownContent.ask.row')} sub={t('ownContent.ask.rowSub')} last onPress={props.onPress} /></Group>
);

/** A key is needed: the admin has it, another person does, or nobody knows. */
function KeyPart(props: StepProps & { site: string }) {
  const { online, site } = props;
  const [who, setWho] = useState<'me' | 'other' | null>(null);
  const [key, setKey] = useState('');
  const { message, source } = online;
  const words = message ? t('ownContent.online.message', { org: props.orgName, address: source?.address ?? '', link: message.link, day: formatDay(Date.parse(message.until)) }) : '';
  // A link was sent on another day: another message stops it, so that one is asked for.
  const sent = !message && source?.linkUntil && Date.parse(source.linkUntil) > Date.now() ? source.linkUntil : null;
  const other = () => { setWho('other'); if (!message && !sent) void online.newLink(); };
  const toClipboard = () => void shareText(words).then((r) => props.toast(r === 'failed' ? t('ownContent.online.failed') : t('ownContent.online.copied'), r === 'failed' ? 'problem' : undefined));
  return (
    <>
      <Banner icon="key" title={t('ownContent.online.needKey', { site })} body={t('ownContent.online.needKeySub')} />
      {online.problem ? <Banner icon="warning" tone="amber" title={problemText(online.problem, site)} /> : null}
      <SectionLabel label={t('ownContent.online.who')} />
      <RadioRow icon="key" label={t('ownContent.online.me')} sub={t('ownContent.online.meSub')} on={who === 'me'} onPress={() => setWho('me')} />
      <RadioRow icon="people" label={t('ownContent.online.other')} sub={t('ownContent.online.otherSub')} on={who === 'other'} onPress={other} />
      <Group><Row testID="own-content-key-unknown" icon="chat" label={t('ownContent.online.unknown')} sub={t('ownContent.online.unknownSub')} last onPress={props.onAskTeam} /></Group>
      {who === 'me' ? (
        <Card>
          <View style={{ gap: space.md }}>
            <Field testID="own-content-key" secure label={t('ownContent.online.key')} help={t('ownContent.online.keyHelp')} value={key} autoCapitalize="none" autoFocus onChangeText={(v) => setKey(v.slice(0, 4000))} onSubmit={() => { if (key.trim()) void online.giveKey(key); }} />
            <Text style={txt.smMuted}>{t('ownContent.online.private')}</Text>
            <PrimaryBtn label={t('ownContent.online.saveKey')} help={t('ownContent.online.saveKeyHelp')} busy={online.busy} disabled={!key.trim() || online.busy} onPress={() => void online.giveKey(key)} />
          </View>
        </Card>
      ) : null}
      {who === 'other' ? (
        <Card>
          <View style={{ gap: space.md }}>
            <Text style={txt.h3}>{sent ? t('ownContent.online.linkSent', { day: formatDay(Date.parse(sent)) }) : t('ownContent.online.messageTitle')}</Text>
            {message ? (
              <>
                <View style={{ backgroundColor: C.light, borderRadius: radius.md, padding: space.md }}><Text testID="own-content-key-message" style={txt.body} selectable>{words}</Text></View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.md }}>
                  <GhostBtn full={false} icon="copy" label={t('ownContent.online.copy')} help={t('ownContent.online.copyHelp')} onPress={toClipboard} />
                  <GhostBtn full={false} icon="send" label={t('ownContent.online.email')} help={t('ownContent.online.emailHelp')}
                    onPress={() => void Linking.openURL(`mailto:?subject=${encodeURIComponent(t('ownContent.online.subject', { org: props.orgName }))}&body=${encodeURIComponent(words)}`)} />
                </View>
              </>
            ) : null}
            {sent ? <GhostBtn full={false} icon="edit" label={t('ownContent.online.again')} help={t('ownContent.online.againHelp')} onPress={() => void online.newLink()} /> : null}
            {message || sent ? <Text style={txt.smMuted}>{t('ownContent.online.wait')}</Text> : online.busy ? <ActivityIndicator color={C.primary} /> : null}
          </View>
        </Card>
      ) : null}
    </>
  );
}

const countText = (l: SourceList): string => {
  const { count } = l;
  const n = l.kind === 'pages' ? t('ownContent.online.pages', { count }) : l.kind === 'files' ? t('ownContent.files', { count }) : t('ownContent.online.items', { count });
  return l.more ? t('ownContent.online.orMore', { amount: n }) : n;
};

function ChoosePart(props: StepProps) {
  const { own, online } = props;
  return (
    <>
      <Group>
        {online.found.map((l, i, all) => (
          <HelpRow key={listKey(l)} of="ownContent.list">
            <CheckRow label={l.name} checked={online.chosen.has(listKey(l))} last={i === all.length - 1} detail={t('ownContent.online.listHelp')}
              sub={[countText(l), l.under && l.under !== '/' ? l.under : null].filter(Boolean).join(' · ')} onToggle={() => online.toggle(l)} />
          </HelpRow>
        ))}
      </Group>
      <Card><LanguageField label={t('ownContent.give.language')} value={own.language} onChange={own.setLanguage} /></Card>
      <AssistantSwitch from={own.from} assistant={props.assistant} />
      <Group>
        <SwitchRow label={t('ownContent.online.daily')} sub={t('ownContent.online.dailySub')} on={online.daily} last help={t('ownContent.online.dailyHelp')} onToggle={() => online.setDaily(!online.daily)} />
      </Group>
    </>
  );
}

export function OnlineFooter(props: { online: Sources; onPreview: () => void }) {
  const { online } = props;
  if (online.phase === 'address') return <PrimaryBtn icon="search" label={t('ownContent.online.look')} help={t('ownContent.online.lookHelp')} disabled={!online.typed.trim()} onPress={online.lookNow} />;
  if (online.phase === 'choose') return <PrimaryBtn icon="eye" label={t('ownContent.give.preview')} help={t('ownContent.online.previewHelp')} disabled={!online.chosen.size} onPress={props.onPreview} />;
  return null;
}

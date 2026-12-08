// A language the language list lacks, sent to LangQuest from its page
// (languoidRequestModel.ts, docs/languoids.md). The sheet asks for its name,
// its other names and where people speak it; once sent, it shows what was
// sent and offers to take it back. LangQuest adds it to the list, and the app
// then links the language (useLinkAnsweredRequests).
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { formatDayYear } from '../i18n/format';
import { Banner, Field, GhostBtn, Group, PrimaryBtn, Row, Sheet } from '../ui/kit';
import { space } from '../ui/theme';
import { otherNamesOf, type LanguoidRequest } from './languoidRequestModel';
import type { SendRefusal } from './useLanguoidRequests';

export function LanguoidRequestSheet(props: {
  visible: boolean;
  onClose: () => void;
  /** Back to the search it came from. */
  onBack?: () => void;
  /** The language as the organization names it. */
  name: string;
  /** The language's latest request, if it has one. */
  request: LanguoidRequest | null;
  send: (r: { name: string; otherNames: string[]; place: string }) => Promise<{ sent: true } | { sent: false; reason: SendRefusal }>;
  withdraw: () => Promise<boolean>;
  toast: (message: string) => void;
}) {
  const { visible, request } = props;
  const [name, setName] = useState(props.name);
  const [others, setOthers] = useState('');
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!visible) return;
    // Sent again after a no: what was sent before, to change.
    const before = request?.status === 'declined' || request?.status === 'withdrawn' ? request : null;
    setName(before?.name ?? props.name); setOthers(before?.otherNames.join('\n') ?? ''); setPlace(before?.place ?? ''); setError('');
  }, [visible, props.name, request]);
  const waiting = request?.status === 'waiting' ? request : null;
  const typed = name.trim();

  async function send() {
    if (!typed) return;
    setBusy(true);
    setError('');
    const r = await props.send({ name: typed, otherNames: otherNamesOf(others, typed), place: place.trim() });
    setBusy(false);
    if (r.sent) { props.toast(t('languoid.request.sent', { name: typed })); return; }
    setError(t(`languoid.request.refused.${r.reason}`));
  }

  async function withdraw() {
    setBusy(true);
    const ok = await props.withdraw();
    setBusy(false);
    if (ok) { props.toast(t('languoid.request.withdrawn')); props.onClose(); } else setError(t('languoid.request.refused.offline'));
  }

  if (waiting) {
    return (
      <Sheet visible={visible} title={t('languoid.request.sentTitle')} sub={props.name} onClose={props.onClose} {...(props.onBack ? { onBack: props.onBack } : {})}
        footer={<GhostBtn label={t('languoid.request.withdraw')} icon="close" disabled={busy} full help={t('languoid.request.withdrawHelp')} onPress={() => void withdraw()} />}>
        <Banner icon="send" title={t('languoid.request.waiting', { date: formatDayYear(Date.parse(waiting.createdAt)) })} body={t('languoid.request.waitingBody')} />
        <Group>
          <Row icon="globe" label={waiting.name} sub={t('languoid.request.itsName')} last={!waiting.otherNames.length && !waiting.place} />
          {waiting.otherNames.length ? <Row icon="list" label={waiting.otherNames.join(', ')} sub={t('languoid.request.otherNames')} last={!waiting.place} /> : null}
          {waiting.place ? <Row icon="place" label={waiting.place} sub={t('languoid.request.place')} last /> : null}
        </Group>
        {error ? <Banner icon="flag" tone="amber" title={t('languoid.request.notSent')} body={error} /> : null}
      </Sheet>
    );
  }
  return (
    <Sheet visible={visible} title={t('languoid.request.title')} sub={t('languoid.request.sub')} onClose={props.onClose} {...(props.onBack ? { onBack: props.onBack } : {})}
      footer={<PrimaryBtn label={t('languoid.request.send')} icon="send" busy={busy} disabled={!typed} help={t('languoid.request.sendHelp')} onPress={() => void send()} />}>
      {request?.status === 'declined' ? <Banner icon="flag" tone="amber" title={t('languoid.request.declined')} body={t('languoid.request.declinedBody')} /> : null}
      <View style={{ gap: space.sm }}>
        <Field label={t('languoid.request.itsName')} value={name} onChangeText={setName} autoCapitalize="words" help={t('languoid.request.itsNameHelp')} />
        <Field label={t('languoid.request.otherNames')} value={others} onChangeText={setOthers} multiline placeholder={t('languoid.request.otherNamesPlaceholder')} help={t('languoid.request.otherNamesHelp')} />
        <Field label={t('languoid.request.place')} value={place} onChangeText={setPlace} placeholder={t('languoid.request.placePlaceholder')} help={t('languoid.request.placeHelp')} />
      </View>
      {error ? <Banner icon="flag" tone="amber" title={t('languoid.request.notSent')} body={error} /> : null}
    </Sheet>
  );
}

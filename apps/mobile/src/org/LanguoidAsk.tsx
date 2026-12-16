// "Not found? Ask to add it", inside every search of the whole language list
// (languoidPicker.tsx, languoidRequestModel.ts). A short form sends the name,
// its other names and where people speak it; LangQuest adds the language to
// the list at once, pending, and the search picks it. It loads when first
// opened, not with the web app's first visit (lazyLanguoidAsk.tsx, decision 123).
import { useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { Banner, Field, GhostBtn, PrimaryBtn, SectionLabel } from '../ui/kit';
import { space } from '../ui/theme';
import type { LanguoidHit } from './languoidModel';
import { otherNamesOf } from './languoidRequestModel';
import { askToAddLanguoid } from './languoidRequests';

export function LanguoidAsk(props: { name: string; onSent: (hit: LanguoidHit) => void; onCancel: () => void }) {
  const [name, setName] = useState(props.name);
  const [others, setOthers] = useState('');
  const [place, setPlace] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const typed = name.trim();

  async function send() {
    if (!typed) return;
    setBusy(true);
    setError('');
    const answer = await askToAddLanguoid({ name: typed, otherNames: otherNamesOf(others, typed), place: place.trim() });
    setBusy(false);
    if (answer.ok) props.onSent(answer.hit);
    else setError(t(`languoid.request.refused.${answer.reason}`));
  }

  return (
    <View style={{ gap: space.sm }}>
      <SectionLabel label={t('languoid.request.title')} />
      <Field label={t('languoid.request.itsName')} value={name} onChangeText={setName} autoCapitalize="words" help={t('languoid.request.itsNameHelp')} />
      <Field label={t('languoid.request.otherNames')} value={others} onChangeText={setOthers} multiline placeholder={t('languoid.request.otherNamesPlaceholder')}
        help={t('languoid.request.otherNamesHelp')} />
      <Field label={t('languoid.request.place')} value={place} onChangeText={setPlace} placeholder={t('languoid.request.placePlaceholder')}
        help={t('languoid.request.placeHelp')} />
      {error ? <Banner icon="flag" tone="amber" title={t('languoid.request.notSent')} body={error} /> : null}
      <PrimaryBtn label={t('languoid.request.send')} icon="send" busy={busy} disabled={!typed} full help={t('languoid.request.sendHelp')} onPress={() => void send()} />
      <GhostBtn label={t('common.cancel')} full help={t('help.details.cancel')} onPress={props.onCancel} />
    </View>
  );
}

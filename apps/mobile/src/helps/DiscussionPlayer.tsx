// A recorded note or article never fetches its audio on opening the text.
// Only a deliberate Play can fetch it. The player uses the verified copy.
import type { DiscussionAudio } from '@langquest-next/core';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { AudioBar } from '../study/ui';
import { useStudyAudio } from '../study/useStudyAudio';
import { useStudyFileUri } from '../study/useStudyFileUri';
import { SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';

export function DiscussionPlayer(props: { file: DiscussionAudio; label: string; orgId: string }) {
  const [requested, request] = useState(false);
  const { uri, waiting, failed } = useStudyFileUri(props.orgId, props.file, undefined, { fetch: requested });
  const player = useStudyAudio(uri, props.file.seconds);
  const { play, pause } = player;
  useEffect(() => {
    if (!requested) return;
    if (failed) request(false);
    if (uri) { request(false); play(); }
  }, [requested, uri, play, failed]);
  useEffect(() => () => pause(), []); // eslint-disable-line react-hooks/exhaustive-deps -- pause reads refs on unmount
  const [error, setError] = useState(false);
  useEffect(() => { if (failed) setError(true); }, [failed]);
  if (uri) return <AudioBar audio={player} label={props.label}
    {...(player.failed ? { sub: t('study.guide.couldNotLoad') } : {})} />;
  return (
    <View>
      {error ? <Text style={txt.smMuted}>{t('study.guide.couldNotLoad')}</Text> : null}
      <SmallBtn label={waiting ? t('study.guide.gettingRecording')
        : t('study.audio.play', { label: formatBytes(props.file.bytes) })}
        icon="play" help={t('recording.player.playHelp')} disabled={waiting}
        onPress={() => { setError(false); request(true); }} />
    </View>
  );
}

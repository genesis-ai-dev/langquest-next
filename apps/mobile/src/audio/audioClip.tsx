// Avatar U. A round play button for a note, feedback or a recording, drawn
// over useClip (useClip.ts): a file on this device plays at even loudness
// (levelStore.ts, decision 182), one not here but on the server streams
// while connected, and until sound comes the button shows a spinner in place
// of Pause. It does not light the parts' rows (decision 197).
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { LanguageHandle } from '../sync/useLanguage';
import { t } from '../i18n';
import { IconBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, target } from '../ui/theme';
import { useClearOfArrow } from '../ui/useClearOfArrow';
import { useClip } from './useClip';

// A player failure is a fault (native audio): it is reported and said without its message.
export function AudioClip(props: {
  language: LanguageHandle;
  hashes: string[];
  label?: string;
  disabled?: boolean;
}) {
  const clip = useClip(props.language, props.hashes, {
    disabled: props.disabled, rows: false,
    where: 'audio clip', whereCreate: 'audio clip create player' // i18n-ignore: log labels
  });
  const clear = useClearOfArrow();
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View {...clear}>
          <IconBtn name={clip.available ? clip.playing ? 'pause' : 'play' : 'download'} busy={clip.loading} size={target.primary} bg={C.light} color={C.primary}
            label={clip.available ? clip.playing ? t('common.pause') : props.label ?? t('recording.player.playAudio') : t('recording.player.notOnDevice')}
            help={t('recording.player.playHelp')} disabled={!clip.available || props.disabled} onPress={clip.toggle} />
        </View>
      </View>
      {/* Wraps under the buttons rather than widening the clip and squeezing the words beside it. */}
      {clip.error ? <Text accessibilityRole="alert" style={[txt.error, { maxWidth: ERROR_WIDTH }]}>{clip.error}</Text> : null}
    </View>
  );
}

/** About two play buttons wide. */
const ERROR_WIDTH = 160;

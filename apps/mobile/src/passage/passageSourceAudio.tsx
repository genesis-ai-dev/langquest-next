// Recordings beside the recorder: the team's own source audio and the
// recordings in reference material (passageResources.ts). Bible text and
// audio are the source reader's (sources/SourceReader.tsx).
//
// The recording screen's top pane (LAN-23) plays these while a take is
// being recorded, so its player takes the listen loop's hooks: playing first
// pauses the microphone, and stopping (pause, end, failure) lets it resume.
// It draws useClip (audio/useClip.ts) for reference material: played as
// published, with the other players stopped once the microphone has paused.
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { getReferenceSlides } from './passageResources';
import { HelpRow } from '../helpMode/helpBadge';
import { Card, IconBtn, Ico } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { ListenHooks } from '../recording/useListenLoop';
import { useClip } from '../audio/useClip';
import { C, space, target, TINT } from '../ui/theme';
import type { LanguageHandle } from '../sync/useLanguage';

/** The passage's reference recordings, each with its own player; nothing when there are none. */
export function ReferenceRecordings({ ctx, unitId, disabled, listen, onPlay }: {
  ctx: Ctx; unitId: string; disabled: boolean; listen?: ListenHooks; onPlay?: (id: string) => void;
}) {
  const references = ctx.language.state
    ? getReferenceSlides(ctx.language.state, unitId) : [];
  if (references.length === 0) return null;
  return <View style={{ gap: space.sm }}>
    {references.map((item) => <HelpRow key={item.id} of="source.recording"><Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Ico name="listen" size={22} color={TINT.amberText} />
        <Text style={[txt.sm, { flex: 1 }]}>{item.label}</Text>
      </View>
      <SourcePlayer language={ctx.language} hashes={[item.hash]} {...(listen ? { listen } : {})}
        label={t('sources.recordings.play', { name: item.label })} disabled={disabled} {...(onPlay ? { onPlay: () => onPlay(item.id) } : {})} />
    </Card></HelpRow>)}
  </View>;
}

/**
 * Play/pause with ±10 seconds, for something to listen to while recording.
 * With `listen`, playing waits for the microphone to pause, and every way
 * playback stops is reported so recording can resume.
 */
function SourcePlayer(props: {
  language: LanguageHandle;
  hashes: string[];
  label: string;
  disabled?: boolean;
  listen?: ListenHooks;
  /** Called when it starts playing (the record of what was used). */
  onPlay?: () => void;
}) {
  const clip = useClip(props.language, props.hashes, {
    disabled: props.disabled, listen: props.listen, onPlay: props.onPlay, notHere: t('sources.recordings.notHere'),
    published: true, holdSession: true, rows: false,
    where: 'source player' // i18n-ignore: log label
  });
  const { available, playing } = clip;
  return (
    <View style={{ gap: space.sm }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <IconBtn name="restart" label={t('sources.recordings.rewind')} help={t('recording.player.back10Help')} size={target.min}
          bg={C.light} color={C.primary} disabled={props.disabled || !available} onPress={() => clip.skip(-10)} />
        <IconBtn name={available ? playing ? 'pause' : 'play' : 'download'} size={target.primary} bg={C.light} color={C.primary}
          label={available ? playing ? t('sources.recordings.pause') : props.label : t('sources.recordings.notHereLabel')}
          help={props.listen ? t('sources.recordings.playListenHelp') : t('recording.player.playHelp')} disabled={!available || props.disabled} onPress={clip.toggle} />
        <IconBtn name="skip" label={t('sources.recordings.forward')} help={t('recording.player.forwardHelp')} size={target.min}
          bg={C.light} color={C.primary} disabled={props.disabled || !available} onPress={() => clip.skip(10)} />
      </View>
      {clip.error ? <Text accessibilityRole="alert" style={txt.error}>{clip.error}</Text> : null}
    </View>
  );
}

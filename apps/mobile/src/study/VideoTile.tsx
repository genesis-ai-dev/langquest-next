// A film before it plays: its still picture, a play mark and how long it is,
// 16:9, the whole width (study/VideoPlayer.tsx on phones, VideoPlayer.web.tsx
// in the browser). A tap starts it. A dark tile with the mark where there is
// no picture (offline, none made).
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { HelpBadge } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { Ico } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { radius, space } from '../ui/theme';
import { clock } from './text';

export function VideoTile(props: { title: string; poster?: string | undefined; seconds?: number | undefined; busy?: boolean; failed?: boolean; onPress: () => void }) {
  const label = t('study.video.play', { title: props.title });
  const spot = useHelpSpot(label, t('study.video.playHelp'), props.busy ? undefined : props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label} testID="video-tile"
      style={({ pressed }) => [styles.tile, pressed && { opacity: 0.85 }]}>
      {props.poster ? <Image source={{ uri: props.poster }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors /> : null}
      <View style={styles.disc}>
        <Ico name={props.failed ? 'notOnPhone' : 'play'} size={30} color="#fff" fill={props.failed ? 'none' : '#fff'} />
      </View>
      {props.seconds ? <View style={styles.time}><Text style={[txt.xs, styles.timeText]}>{clock(props.seconds)}</Text></View> : null}
      {props.failed ? <View style={styles.why}><Text style={[txt.xs, styles.timeText]}>{t('study.video.cannotPlay')}</Text></View> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

export const videoStyles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 9, backgroundColor: '#000', borderRadius: radius.md, overflow: 'hidden' }
});

const styles = StyleSheet.create({
  tile: { ...videoStyles.frame, alignItems: 'center', justifyContent: 'center', backgroundColor: '#1f1d2b' },
  disc: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(0,0,0,0.55)', alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  time: { position: 'absolute', right: space.sm, bottom: space.sm, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: radius.sm, paddingHorizontal: space.xs, paddingVertical: 2 },
  why: { position: 'absolute', left: space.sm, bottom: space.sm, backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: radius.sm, paddingHorizontal: space.xs, paddingVertical: 2 },
  timeText: { color: '#fff', fontWeight: '700' }
});

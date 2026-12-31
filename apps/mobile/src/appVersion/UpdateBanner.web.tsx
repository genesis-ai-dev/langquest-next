import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { C, radius, space, type as T } from '../ui/theme';
import { isRecording } from '../recording/recorderState';
import { useIsRecording } from '../recording/useIsRecording';
import { BUILD_ID } from '../build/webBuild';
import { restartKeepingWork } from './restartKeepingWork';

/**
 * The web's update line (UpdateBanner.tsx is the phones', on expo-updates,
 * which has nothing to fetch in a browser). Each web build writes its id
 * into the page and into `/version.json`; when the deployed one differs,
 * this offers a reload. Checked when the tab is shown and every hour, never
 * reloading on its own, and not while a take is being recorded.
 */
const HOUR = 3_600_000;

/** `hidden` is the phones' (UpdateBanner.tsx): a browser has no store version, so nothing hides this line. */
export function UpdateBanner(_props: { hidden?: boolean }) {
  const [newer, setNewer] = useState(false);
  useEffect(() => {
    if (!BUILD_ID) return;
    const check = async () => {
      try {
        const res = await fetch('/version.json', { cache: 'no-store' });
        const { build } = (await res.json()) as { build?: string };
        if (build && build !== BUILD_ID) setNewer(true);
      } catch {
        // Offline: the next check will tell.
      }
    };
    void check();
    const timer = setInterval(() => void check(), HOUR);
    const shown = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', shown);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', shown); };
  }, []);
  const recording = useIsRecording();
  /** The line was tapped, and the reload waits for the browser's writes. */
  const [restarting, setRestarting] = useState(false);
  if (!newer) return null;
  // While a take is being recorded, the line goes quiet: a reload would cut it off.
  if (recording) return <View style={[styles.banner, styles.quiet]}><Text style={styles.quietText}>{t('account.update.afterRecording')}</Text></View>;
  if (restarting) return <View style={[styles.banner, styles.quiet]}><Text style={styles.quietText}>{t('account.update.restarting')}</Text></View>;
  const text = t('account.update.webReady');
  // The reload keeps the page, what is being typed and each tap's write, as the phones' restart does. The line comes
  // back after it: a take begun meanwhile stops the reload, and a person asked before leaving can stay.
  const onPress = () => {
    if (isRecording()) return;
    setRestarting(true);
    void restartKeepingWork(() => window.location.reload()).finally(() => setRestarting(false));
  };
  return (
    // help-ignore: above the screens and the help layer (App.tsx); its words say what tapping does
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={text}
      style={({ pressed }) => [styles.banner, pressed && { opacity: 0.8 }]}>
      <Text style={styles.text}>{text}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: { margin: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.md, backgroundColor: C.primary, minHeight: 48, justifyContent: 'center' },
  text: { fontSize: T.xs, color: C.white, fontWeight: '600' },
  quiet: { backgroundColor: C.bg, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  quietText: { fontSize: T.xs, color: C.muted }
});

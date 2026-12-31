import * as Updates from 'expo-updates';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { noteExpected } from '../diagnostics/report';
import { C, radius, space, type as T } from '../ui/theme';
import { updateFailureNote, updateStatus } from './updateStatus';
import { lookForUpdate } from './updatesHeld';
import { useUpdateDownload } from './useUpdateDownload';
import { isRecording } from '../recording/recorderState';
import { useIsRecording } from '../recording/useIsRecording';
import { restartKeepingWork } from './restartKeepingWork';

/**
 * One line at the top of the app saying where an OTA update has got to, and
 * offering the restart that makes it take effect. Without it the download is
 * silent and the swap happens at an arbitrary later cold start. A check or
 * download that failed shows nothing (decisions.md 166): diagnostics hear
 * why, and the next return to the app looks again.
 *
 * Its restart opens the app again on the page it was on, with what was being
 * typed (shell/reopen.ts, drafts/flushDrafts.ts), and with each tap the screen
 * already showed written first (storage/savesBeforeRestart.ts).
 *
 * While a take is being recorded or saved, the ready line goes quiet and
 * restarts nothing: a restart would cut the take off (UI audit, finding 26).
 * From the tap until the restart the line says it restarts; a take begun in
 * that time stops the restart, and the update stays ready (LAN-729).
 *
 * While a bar for a newer store version shows (`hidden`, `showsUpdateLine`), this line waits
 * under it, until the person updates from the store: one bar about updates at a time. Its looks
 * and its counts of failures go on.
 *
 * It also re-checks when the app comes back to the foreground: a device that
 * lives in a pocket between sessions may go days without a cold start.
 *
 * Neither this look nor the app's own at each start (`useUpdateAtStart`) runs
 * while the phone holds a teammate's starting copy the server has not replaced
 * (`lookForUpdate`, review item 26, 2026-11-24): an update with another reducer
 * would drop that copy at the next start, and offline only a teammate could
 * give it again. expo-updates' own look at each start (app.json's
 * `checkAutomatically` `ON_LOAD`) waits for nothing until a store build carries
 * `NEVER` (updatesHeldModel.ts, `updatesLookByThemselves`).
 */
export function UpdateBanner(props: { hidden?: boolean }) {
  const u = Updates.useUpdates();
  const share = useUpdateDownload(u.isDownloading && !props.hidden, u.availableUpdate?.manifest);
  const recording = useIsRecording();
  /** The line was tapped, and the restart waits for the phone's writes. */
  const [restarting, setRestarting] = useState(false);
  const status = updateStatus({ ...u, isRestarting: u.isRestarting || (restarting && !recording), downloadShare: share });
  const pending = u.isUpdatePending;
  // Each failure counted once: expo-updates hands the same error over again, a new object, on every
  // change of its state (a download's progress, the next check starting).
  const failure = updateFailureNote(u);
  const noted = useRef<string | null>(null);
  useEffect(() => {
    if (!failure || failure.key === noted.current) return;
    noted.current = failure.key;
    noteExpected(failure.where, failure.error, failure.code);
  }, [failure]);

  const check = useCallback(() => lookForUpdate(), []);

  useEffect(() => {
    if (!Updates.isEnabled) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      // Nothing to look for once a bundle is already waiting to be launched.
      if (pending) return;
      // Offline or the update server is away: expected, and counted once, from expo-updates' own
      // state (`checkError`, above), which the same failure also sets.
      void check().catch(() => {});
    });
    return () => sub.remove();
  }, [check, pending]);

  // The restart keeps the page and what is being typed first, so the app comes back where the person was (shell/reopen.ts),
  // and waits for the writes of a tap just before it, which the screen already shows (LAN-458).
  const onPress = useCallback(() => {
    if (status?.action !== 'restart' || isRecording()) return;
    setRestarting(true);
    void restartKeepingWork(() => Updates.reloadAsync()).then(
      (restarted) => { if (!restarted) setRestarting(false); },
      (e: unknown) => { setRestarting(false); noteExpected('update reload', e); }
    );
  }, [status?.action]);

  if (!status || props.hidden) return null;
  const ready = status.kind === 'ready' && !recording;
  const body = (
    <View style={[styles.banner, ready ? styles.ready : styles.quiet]}>
      {status.kind === 'busy' ? <ActivityIndicator size="small" color={C.muted} /> : null}
      <Text style={[styles.text, ready && styles.readyText]}>
        {status.action && recording ? t('account.update.afterRecording') : status.text}
      </Text>
    </View>
  );
  if (!status.action || recording) return body;
  return (
    // help-ignore: above the screens and the help layer (App.tsx); its words say what tapping does
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={status.text}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    margin: space.sm,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: C.border
  },
  quiet: { backgroundColor: C.bg },
  ready: { backgroundColor: C.primary, borderColor: C.primary },
  text: { flex: 1, fontSize: T.xs, color: C.muted },
  readyText: { color: C.white, fontWeight: '600' }
});

// What goes with a microphone in use (useRecorder.ts): the phone counts as
// busy, its screen stays on, a browser tab warns before it closes, and a
// refused microphone is asked about again on the way back from Settings.
import { AudioModule } from 'expo-audio';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';
import { holdTab } from '../web/tabBusy';
import { startActivity } from './recorderState';
import type { useTakeDelivery } from './useTakeDelivery';

const WEB = Platform.OS === 'web';
let keepAwakeTags = 0;

/** `listening` is the microphone recording or waiting for a voice; `sessionOpen` its parts not left yet. */
export function useMicrophoneUpkeep(m: { listening: boolean; sessionOpen: boolean; delivery: ReturnType<typeof useTakeDelivery> }): void {
  const { listening, sessionOpen, delivery: { busy, micRefused, mounted, clearProblem } } = m;
  useEffect(() => {
    if (!(listening || busy)) return;
    return startActivity();
  }, [listening, busy]);

  // The microphone turned on in Settings (or the browser's site settings): the refusal clears by itself on the way back.
  useEffect(() => {
    if (!micRefused) return;
    const clear = () => { if (mounted.current) clearProblem(); };
    if (WEB) {
      let status: PermissionStatus | null = null;
      navigator.permissions?.query({ name: 'microphone' as PermissionName })
        .then((s) => { status = s; s.onchange = () => { if (s.state === 'granted') clear(); }; })
        .catch((e: unknown) => noteExpected('recorder: permission', e));
      return () => { if (status) status.onchange = null; };
    }
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      AudioModule.getRecordingPermissionsAsync()
        .then((p) => { if (p.granted) clear(); })
        .catch((e: unknown) => noteExpected('recorder: permission', e));
    });
    return () => sub.remove();
  }, [clearProblem, micRefused, mounted]);

  // Hands-free recording means nobody touches the screen: keep it on, as v2
  // did, or the phone's screen timeout sends the app away and ends the session.
  useEffect(() => {
    if (!listening) return;
    const tag = `recorder-${++keepAwakeTags}`;
    activateKeepAwakeAsync(tag).catch((e: unknown) => noteExpected('recorder: keep awake', e));
    return () => { deactivateKeepAwake(tag).catch((e: unknown) => noteExpected('recorder: keep awake', e)); };
  }, [listening]);

  // Web: closing the tab mid-take loses it (its audio lives in the page until it stops), so say so first;
  // and another tab asking for LangQuest is told this one is busy rather than reloading it away (tabLock.ts).
  const recording = listening || sessionOpen || busy;
  useEffect(() => {
    if (!WEB || !recording) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    const release = holdTab();
    return () => { window.removeEventListener('beforeunload', warn); release(); };
  }, [recording]);
}

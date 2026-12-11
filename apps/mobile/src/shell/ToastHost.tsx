import { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';
import { ToastView, type ToastSpec } from '../ui/kit';
import { readToastTime, toastTime } from '../ui/toastTime';
import { publishToast } from '../ui/toastLayer';
import { useSheetOpen } from '../ui/useToastLayer';

/**
 * The toast showing now, kept outside any component: signing in or opening an
 * organization remounts the shell, and with it the host, right after the
 * screen that said what happened ("Signed in", "… is ready to grow"). The new
 * host shows it for the rest of its time (AUTH-049, NOORG-009).
 */
let showing: { message: string; until: number; tone?: 'problem' } | null = null;

/**
 * Shows one toast at a time for 3.5 s, or as long as Android's "Time to take
 * action" asks (decision 159), twice as long while a screen reader is on. A
 * toast only says what happened: it never offers Undo (decision 134).
 */
export function ToastHost(props: { register: (show: (spec: ToastSpec) => void) => void; bottom: number }) {
  const [spec, setSpec] = useState<ToastSpec | null>(() => {
    const left = showing ? showing.until - Date.now() : 0;
    if (!showing || left <= 1000) return null;
    // A problem stays until closed: it has no time left to count.
    return showing.tone === 'problem'
      ? { id: Date.now(), message: showing.message, tone: 'problem' }
      : { id: Date.now(), message: showing.message, ms: left };
  });
  // While a sheet is open, the sheet on top draws the toast, as this one would be under it (toastLayer.ts).
  const sheetOpen = useSheetOpen();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reader = useRef(false);
  useEffect(() => {
    // react-native-web cannot tell and always answers yes, which doubled every toast on web.
    if (Platform.OS === 'web') return;
    readToastTime();
    void AccessibilityInfo.isScreenReaderEnabled().then((on) => { reader.current = on; }, () => undefined);
    const sub = AccessibilityInfo.addEventListener('screenReaderChanged', (on) => { reader.current = on; });
    return () => sub.remove();
  }, []);
  const { register } = props;
  useEffect(() => {
    register((next) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (next.tone === 'problem') {
        showing = { message: next.message, until: Infinity, tone: 'problem' };
        setSpec(next);
        return;
      }
      const ms = toastTime() * (reader.current ? 2 : 1);
      showing = { message: next.message, until: Date.now() + ms };
      setSpec({ ...next, ms });
      timer.current = setTimeout(() => setSpec((t) => (t?.id === next.id ? null : t)), ms);
    });
  }, [register]);
  // A toast carried over from the host before goes when its time is up.
  useEffect(() => {
    if (!spec?.ms || timer.current) return;
    const id = spec.id;
    const t = setTimeout(() => setSpec((cur) => (cur?.id === id ? null : cur)), spec.ms);
    return () => clearTimeout(t);
  }, [spec]);
  const dismiss = useCallback(() => { showing = null; setSpec(null); }, []);
  useEffect(() => publishToast(spec, dismiss), [spec, dismiss]);
  return sheetOpen ? null : <ToastView toast={spec} onDismiss={dismiss} bottom={props.bottom} />;
}

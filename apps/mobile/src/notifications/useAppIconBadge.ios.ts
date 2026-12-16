import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { onNotificationsOn, showBellOnIcon } from './notifications';

/** How long the bell's number must stay the same before the icon and the server get it: it moves as the Inbox loads. */
const ICON_SETTLE_MS = 1500;

/**
 * The bell's number on the iPhone's app icon, and on the server, so the next
 * alert to this phone shows one more while the app is closed
 * (docs/decisions/2026-12-16-the-app-icon-shows-the-bells-number.md). Set
 * again each time the app comes back (an alert may have changed the icon
 * while the bell stayed the same) and when notifications turn on. A number the server did not take (offline)
 * is sent again at the next change or the next return to the app.
 */
export function useAppIconBadge(count: number): void {
  const sent = useRef<number | null>(null);
  const [back, setBack] = useState(0);
  useEffect(() => {
    const again = () => { sent.current = null; setBack((n) => n + 1); };
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') again(); });
    // Turned on in Me: the bell has not moved, but the icon and the server have no number yet.
    const off = onNotificationsOn(again);
    return () => { sub.remove(); off(); };
  }, []);
  useEffect(() => {
    if (sent.current === count) return;
    let current = true;
    const timer = setTimeout(() => {
      showBellOnIcon(count).then((ok) => { if (ok && current) sent.current = count; }).catch(() => { /* again at the next change */ });
    }, ICON_SETTLE_MS);
    return () => { current = false; clearTimeout(timer); };
  }, [count, back]);
}

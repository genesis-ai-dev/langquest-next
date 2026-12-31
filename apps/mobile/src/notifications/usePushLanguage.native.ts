import { useEffect } from 'react';
import { AppState } from 'react-native';
import { onNotificationsOn } from './notifications';
import { tellPushLanguage } from './tellPushLanguage.native';

/**
 * Keeps the server's copy of this phone's app language current: as the app opens (choosing another language restarts
 * it), when notifications turn on (Me, inside OrgWork, which holds this), and each time the app comes back, for a phone
 * that was offline. Once the server has the language, nothing more is sent. On phones only: a browser gets no alerts,
 * and its first visit does not carry this.
 */
export function usePushLanguage(): void {
  useEffect(() => {
    const tell = (again: boolean) => { tellPushLanguage(again).catch(() => { /* again when the app comes back */ }); };
    tell(false);
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') tell(false); });
    const off = onNotificationsOn(() => { tell(true); });
    return () => { sub.remove(); off(); };
  }, []);
}

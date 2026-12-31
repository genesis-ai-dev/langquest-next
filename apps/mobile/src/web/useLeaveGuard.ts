// Warn before leaving the page while work is unsaved (web/storageGate.tsx).
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { tapsAreSaving } from '../storage/savesBeforeRestart';

const WEB = Platform.OS === 'web';

/**
 * Web: say so before the tab closes while this session still has work to
 * send. Nothing is lost (it waits in this browser), but nobody else gets it
 * until LangQuest opens here again. A tap still being saved is lost with the
 * page, and no count on screen has it yet, so it is asked for as the page
 * closes (LAN-681).
 */
export function useLeaveGuard(unsent: boolean): void {
  useEffect(() => {
    if (!WEB) return;
    const warn = (e: BeforeUnloadEvent) => {
      if (!unsent && !tapsAreSaving()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsent]);
}

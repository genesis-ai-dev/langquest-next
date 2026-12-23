import { useAppIconBadge } from './useAppIconBadge';
import { usePushLanguage } from './usePushLanguage.native';

/**
 * What a phone keeps in step for its alerts while the app is open: the bell's number on an iPhone's app icon, and the
 * app's language on the server. A browser gets no alerts, and its first visit carries neither (webBudget.json).
 */
export function usePhoneAlerts(unread: number): void {
  useAppIconBadge(unread);
  usePushLanguage();
}

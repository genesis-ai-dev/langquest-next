import { CommandError } from '@langquest-next/core';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { t } from '../i18n';

/**
 * The phones' push (push.web.ts is the browser's, which has none). Kept
 * apart so the web build never loads expo-notifications, which registers a
 * push-token listener as soon as it is imported.
 */

// From Expo SDK 58 a notification that arrives while the app is open is shown
// unless a handler says otherwise. The app showed none before, and still does
// not; it loads this module at launch (useIncoming.ts), before any arrives.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false })
});

/**
 * Android's place for the app's alerts. Its importance is HIGH, so an alert
 * shows as a banner over the screen. Android keeps a channel's importance
 * once the phone made it, so the banner needed a new id: 'work' (DEFAULT, no
 * banner) is deleted. server/pushDelivery.ts sends to this id.
 */
export const ALERT_CHANNEL = 'alerts';

async function alertChannel(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(ALERT_CHANNEL, {
    name: t('account.notifications.channel'), importance: Notifications.AndroidImportance.HIGH
  });
  await Notifications.deleteNotificationChannelAsync('work');
}

/** Asks for permission and returns this phone's Expo push token. */
export async function requestPushToken(): Promise<string> {
  await alertChannel();
  const permission = await Notifications.requestPermissionsAsync();
  // A CommandError: an expected answer, shown to the person as it is (account.tsx).
  if (!permission.granted) throw new CommandError(t('account.notifications.off'));
  return (await Notifications.getExpoPushTokenAsync({
    projectId: '582d3757-4245-419a-9087-e269e3bf4c4d'
  })).data;
}

/** Whether this phone lets the app notify: yes, refused for good (only the phone's settings change it), or it may still ask. */
export async function pushPermission(): Promise<'granted' | 'blocked' | 'ask'> {
  const p = await Notifications.getPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain === false ? 'blocked' : 'ask';
}

/** Calls `open` with the Inbox row's id for the notification that launched the app, and for each one tapped while it runs. */
export function onNotificationOpened(open: (notificationId: string) => void): () => void {
  // At each start (useIncoming.ts runs this once the language is known): a
  // phone that turned alerts on before gets the new channel without turning
  // the switch off and on.
  void alertChannel().catch(() => undefined);
  const receive = (response: Notifications.NotificationResponse | null) => {
    const id = response?.notification.request.content.data?.notificationId;
    if (typeof id !== 'string' || !id) return;
    open(id);
    void Notifications.clearLastNotificationResponseAsync();
  };
  void Notifications.getLastNotificationResponseAsync().then(receive);
  const listener = Notifications.addNotificationResponseReceivedListener(receive);
  return () => listener.remove();
}

/** The number on the app's icon; 0 takes it away. False when the phone does not allow it (iOS asks with the alerts). */
export async function setAppBadge(n: number): Promise<boolean> {
  return Notifications.setBadgeCountAsync(n).catch(() => false);
}

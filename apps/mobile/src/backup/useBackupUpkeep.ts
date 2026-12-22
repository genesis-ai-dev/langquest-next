import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { choosePassword, currentSession } from '../server/auth';
import { dropPendingPassword, onPasswordRemembered, pendingPassword } from '../server/lock';
import { reportError } from '../diagnostics/report';
import { nearbyFlag, onNearbyFlag } from '../nearby/nearbyFlag';
import { backupOrgsHere, rewrapFolder, updateKept } from './backupPhone';
import { backupOrgs } from './backupOrgsModel';
import { useCopySoon } from './useCopySoon';

/**
 * Backups' upkeep while someone is signed in (docs/backups.md), mounted by App.tsx above any
 * organization: each time the server says which organizations have backups on, the phone keeps the
 * answer, so Save works offline; a password set for backups with no account password waits
 * here until the server answers, then becomes the account's (decision 168 as amended); and on
 * Android a kept folder is brought up to date each time the app goes to the background (and soon after
 * work is saved, useCopySoon.ts), and its key is wrapped again for a new password (Edit Profile, a reset link).
 * On the web it does nothing: the stubs answer nothing.
 */
export function useBackupUpkeep(props: { actorId: string; signedIn: boolean }) {
  useCopySoon(props);
  const { actorId, signedIn } = props;
  useEffect(() => {
    if (!signedIn || Platform.OS === 'web') return;
    const heard = async () => {
      const features = nearbyFlag(actorId).features;
      if (!features) return;
      await backupOrgsHere(actorId, backupOrgs(features));
      // The server answered, so this phone is online: a password waiting for the account goes now.
      const waiting = await pendingPassword(actorId);
      if (!waiting) return;
      const session = await currentSession();
      if (session?.user.id !== actorId) return;
      if (session.user.user_metadata?.['has_password'] !== false) { await dropPendingPassword(actorId); return; }
      const { error } = await choosePassword(waiting);
      if (!error) await dropPendingPassword(actorId);
    };
    void heard().catch((e: unknown) => reportError('backup: upkeep', e));
    return onNearbyFlag(() => { void heard().catch((e: unknown) => reportError('backup: upkeep', e)); });
  }, [actorId, signedIn]);

  useEffect(() => {
    if (!signedIn || Platform.OS === 'web') return;
    return onPasswordRemembered((who, password) => {
      if (who !== actorId) return;
      void rewrapFolder(who, password).catch((e: unknown) => reportError('backup: rewrap', e));
    });
  }, [actorId, signedIn]);

  useEffect(() => {
    if (!signedIn || Platform.OS !== 'android') return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'background') return;
      void updateKept(actorId).catch((e: unknown) => reportError('backup: folder', e));
    });
    return () => sub.remove();
  }, [actorId, signedIn]);
}

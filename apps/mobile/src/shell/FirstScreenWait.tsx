import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { GhostBtn, Ico, LinkBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { Waiting } from './boundaries';

/** The list is asked three times in this long (orgListRetryMs); most failures are over by the second. */
const SAY_AFTER_MS = 10_000;

/**
 * The wait over the stack until routing has a first screen for a signed-in person. While the server has not said which
 * team is theirs (Session.teamUnknown), it may last as long as the server cannot be read: after a while a steady
 * mark takes the spinner's place (docs/decisions/2026-12-08-a-spinner-is-for-a-wait-that-ends.md), with a way to ask
 * again, and to sign out, so nobody is held (LAN-656).
 */
export function FirstScreenWait(props: { teamUnknown: boolean; onTryAgain: () => void; onSignOut: () => void }) {
  const { teamUnknown } = props;
  const [asked, setAsked] = useState(0);
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (!teamUnknown) return;
    const timer = setTimeout(() => setLong(true), SAY_AFTER_MS);
    return () => clearTimeout(timer);
  }, [teamUnknown, asked]);
  if (!teamUnknown || !long) return <Waiting label={t('common.loading')} over />;
  return (
    <View style={styles.wait} accessibilityViewIsModal>
      <View style={styles.mark}><Ico name="cloud" size={40} color={C.muted} /></View>
      <Text style={[txt.h3, styles.words]} accessibilityRole="header">{t('shell.openingOrganization')}</Text>
      <Text style={[txt.bodyMuted, styles.words]}>{t('common.tryWhenConnected')}</Text>
      {/* help-ignore: the wait has no ? to turn help on */}
      <GhostBtn label={t('common.tryAgain')} icon="restart" onPress={() => { setAsked((n) => n + 1); props.onTryAgain(); }} />
      {/* help-ignore: the wait has no ? to turn help on */}
      <LinkBtn label={t('entry.intent.signOut')} color={C.muted} onPress={props.onSignOut} style={{ alignSelf: 'center' }} />
    </View>
  );
}

const styles = StyleSheet.create({
  wait: { ...StyleSheet.absoluteFill, backgroundColor: C.card, justifyContent: 'center', padding: space.xl, gap: space.lg },
  mark: { alignItems: 'center' },
  words: { textAlign: 'center' }
});

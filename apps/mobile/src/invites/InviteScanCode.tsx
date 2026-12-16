// The code a group invite shows to scan, with what to tell people (Get ready's
// last question, Invite people). Its state comes from useGroupInvite.
import { StyleSheet, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { Text } from '../ui/text';
import { t } from '../i18n';
import { SmallBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { shadow } from '../ui/shadow';
import { C, space } from '../ui/theme';
import type { InviteState } from '../admin/useGroupInvite';

/** The code to scan, with what to tell people. */
export function InviteCode(props: { state: InviteState }) {
  const s = props.state;
  return (
    <View style={{ alignItems: 'center', gap: space.md }}>
      <View style={styles.qr}>
        {s && 'uri' in s ? <QRCode value={s.uri} size={196} backgroundColor={C.white} color={C.dark} />
          : <Text style={[txt.smMuted, { textAlign: 'center' }]}>{s && 'error' in s ? t('admin.inviteCode.notMade') : t('admin.inviteCode.making')}</Text>}
      </View>
      <Text style={[txt.body, { fontWeight: '700' }]}>{t('admin.inviteCode.askToScan')}</Text>
      <Text style={[txt.sm, { color: C.muted, textAlign: 'center' }]}>
        {s && 'error' in s ? s.error : t('admin.inviteCode.noPassword')}
      </Text>
      {s && 'error' in s ? <SmallBtn label={t('common.tryAgain')} icon="restart" help={t('help.details.tryAgain')} onPress={s.retry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  qr: { width: 232, height: 232, borderRadius: 24, backgroundColor: C.card, borderWidth: 1, borderColor: C.border, alignItems: 'center', justifyContent: 'center', padding: space.lg, ...shadow }
});

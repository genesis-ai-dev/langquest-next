// The bin on an organization's card on Switch Organization, for an
// Organization Admin of it (docs/decisions/2026-12-03-an-admin-removes-an-organization.md,
// amended 2026-12-03): the same sheet as Manage's bin, and the server writes
// the removal, so an organization not open here goes without opening it.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { failureMessage as failure } from '../diagnostics/report';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { Ico } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, target } from '../ui/theme';
import { removeOrg, type OrgRow } from './orgRows';

export function RemoveOrgCard(props: { row: OrgRow; onRemoved: () => void; toast: (message: string, tone?: 'problem') => void }) {
  const { row } = props;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const spot = useHelpSpot(t('orgRemove.button'), t('orgRemove.buttonHelp'), () => setOpen(true));
  async function remove() {
    setBusy(true);
    try {
      await removeOrg(row.org_id);
      setOpen(false);
      props.toast(t('orgRemove.done', { name: row.name }));
      props.onRemoved();
    } catch (e) {
      props.toast(failure('remove organization', e), 'problem');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Pressable testID={`org-remove-${row.org_id}`} onPress={spot.onPress} accessibilityRole="button"
        accessibilityLabel={`${t('orgRemove.button')}: ${row.name}`} style={({ pressed }) => [styles.icon, pressed && { opacity: 0.7 }]}>
        <Ico name="trash" size={20} color={C.primary} />
        <HelpBadge spot={spot} />
      </Pressable>
      <ConfirmDelete visible={open} name={row.name} title={t('orgRemove.ask', { name: row.name })} confirmLabel={t('orgRemove.button')} busy={busy}
        onConfirm={() => void remove()} onClose={() => setOpen(false)}>
        <View style={styles.where}>
          <Ico name="undo" size={20} color={C.primary} />
          <Text style={[txt.sm, { flex: 1 }]}>{t('orgRemove.where', { switchOrg: t('account.more.switchOrg'), removed: t('orgRemove.removed'), restore: t('orgRemove.restore') })}</Text>
        </View>
      </ConfirmDelete>
    </>
  );
}

const styles = StyleSheet.create({
  icon: { width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center' },
  where: { flexDirection: 'row', alignItems: 'center', gap: space.sm }
});

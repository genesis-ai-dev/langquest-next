// Switch Organization's Removed: the organizations an admin removed, each
// with who removed it and when, and Restore for an Organization Admin
// (docs/decisions/2026-12-03-an-admin-removes-an-organization.md). A tap on
// one opens it, as any organization in the list does.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatDay, formatNumber } from '../i18n/format';
import { failureMessage as failure } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { Card, Group, Ico, Row, Sheet, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, tile } from '../ui/theme';
import { restoreOrg, type OrgRow } from './orgRows';

export function RemovedOrgs(props: { rows: readonly OrgRow[]; onOpen: (orgId: string) => void; onRestored: () => void;
  toast: (message: string, tone?: 'problem') => void }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (!props.rows.length) return null;
  async function restore(r: OrgRow) {
    setBusy(r.org_id);
    try {
      await restoreOrg(r.org_id);
      props.toast(t('orgRemove.restored', { name: r.name }));
      props.onRestored();
    } catch (e) {
      props.toast(failure('restore organization', e), 'problem');
    } finally {
      setBusy(null);
    }
  }
  const label = `${t('orgRemove.removed')} (${formatNumber(props.rows.length)})`;
  return (
    <>
      <Card testID="org-removed-list" onPress={() => setOpen(true)} accessibilityLabel={label} help={t('orgRemove.removedHelp')}>
        <View style={styles.profile}>
          <View style={styles.tile}><Ico name="trash" size={24} color={C.dark} /></View>
          <Text style={[txt.body, { flex: 1, fontWeight: '600' }]}>{label}</Text>
        </View>
      </Card>
      <Sheet visible={open} title={t('orgRemove.removed')} onClose={() => setOpen(false)}>
        <Group>
          {props.rows.map((r, i) => (
            <HelpRow key={r.org_id} of="orgRemove.removedOrg">
            <Row icon="trash" label={r.name} last={i === props.rows.length - 1} help={t('account.orgs.openHelp')}
              sub={t('orgRemove.removedLine', { person: r.removed?.byName ?? t('shell.person.someone'), date: r.removed ? formatDay(r.removed.at) : '' })}
              onPress={() => { setOpen(false); props.onOpen(r.org_id); }}
              // Restore beside the row's own tap, not inside it (LAN-158): a button in a button is read as one.
              {...(r.mayRestore ? { right: false, action: <SmallBtn label={t('orgRemove.restore')} icon="undo" tone="primary" help={t('orgRemove.restoreHelp')}
                disabled={busy !== null} onPress={() => void restore(r)} /> } : {})} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  profile: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  tile: { width: tile.md, height: tile.md, borderRadius: radius.md, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' }
});

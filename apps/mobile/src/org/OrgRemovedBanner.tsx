// At the top of the app while the open organization is removed: who removed
// it, Switch Organization and, for an admin, Restore
// (docs/decisions/2026-12-03-an-admin-removes-an-organization.md). It loads
// only when an organization is removed (lazyRemoval.tsx).
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { mayRemoveOrg, orgName, orgRemoval, type OrgState } from '@langquest-next/core';
import { t } from '../i18n';
import { failureMessage as failure } from '../diagnostics/report';
import { Ico, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, TINT, space } from '../ui/theme';
import type { OrgHandle } from '../sync/useOrg';
import { setOrgRemoved } from './orgCommands';

type Org = Pick<OrgHandle, 'append' | 'state'>;

/**
 * At the top of the app while the open organization is removed: who removed
 * it, Switch Organization, and Restore for whoever may restore it.
 */
export function OrgRemovedBanner(props: { org: Org; actorId: string; name: (profileId: string) => string; onSwitch: () => void;
  toast: (message: string, tone?: 'problem') => void }) {
  const { org } = props;
  const [busy, setBusy] = useState(false);
  const removal = orgRemoval(org.state as OrgState | null);
  if (!removal) return null;
  const name = orgName(org.state) ?? '';
  const mayRestore = mayRemoveOrg(org.state, props.actorId);
  async function restore() {
    setBusy(true);
    try {
      await setOrgRemoved(org, false);
      props.toast(t('orgRemove.restored', { name }));
    } catch (e) {
      props.toast(failure('restore organization', e), 'problem');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View testID="org-removed-banner" style={styles.banner} accessibilityRole="summary">
      <View style={styles.line}>
        <Ico name="trash" size={20} color={TINT.redText} />
        <Text style={[txt.sm, { flex: 1, fontWeight: '700', color: C.dark }]}>{t('orgRemove.banner', { person: props.name(removal.by), name })}</Text>
      </View>
      <View style={styles.line}>
        <SmallBtn label={t('account.more.switchOrg')} tone="primary" icon="building" help={t('orgRemove.switchHelp')} onPress={props.onSwitch} />
        {mayRestore ? <SmallBtn label={t('orgRemove.restore')} tone="plain" icon="undo" help={t('orgRemove.restoreHelp')} disabled={busy} onPress={() => void restore()} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: TINT.red, paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }
});

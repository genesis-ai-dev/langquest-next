// The bin beside the organization's name on Manage
// (docs/decisions/2026-12-03-an-admin-removes-an-organization.md). An
// Organization Admin taps it and says yes on a sheet. Nothing is deleted.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { mayRemoveOrg, orgLanguages, orgName, orgRemoval } from '@langquest-next/core';
import { t } from '../i18n';
import { failureMessage as failure } from '../diagnostics/report';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { Ico } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space, target } from '../ui/theme';
import type { OrgHandle } from '../sync/useOrg';
import { setOrgRemoved } from './orgCommands';
import { memberEntries } from './orgAdmin';

type Org = Pick<OrgHandle, 'append' | 'state'>;

/** The bin beside the organization's name on Manage, for an Organization Admin, and the sheet it opens. */
export function RemoveOrgButton(props: { org: Org; actorId: string; toast: (message: string, tone?: 'problem') => void }) {
  const { org } = props;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const may = mayRemoveOrg(org.state, props.actorId) && !orgRemoval(org.state);
  const spot = useHelpSpot(t('orgRemove.button'), t('orgRemove.buttonHelp'), may ? () => setOpen(true) : undefined);
  if (!may) return null;
  const name = orgName(org.state) ?? '';
  async function remove() {
    setBusy(true);
    try {
      await setOrgRemoved(org, true);
      setOpen(false);
      props.toast(t('orgRemove.done', { name }));
    } catch (e) {
      props.toast(failure('remove organization', e), 'problem');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Pressable testID="org-remove" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('orgRemove.button')} hitSlop={8}
        style={({ pressed }) => [styles.icon, pressed && { opacity: 0.7 }]}>
        <Ico name="trash" size={18} color={C.primary} />
        <HelpBadge spot={spot} />
      </Pressable>
      <ConfirmDelete visible={open} name={name} title={t('orgRemove.ask', { name })} confirmLabel={t('orgRemove.button')} busy={busy}
        sub={`${t('org.home.languages', { count: orgLanguages(org.state).length })} · ${t('org.home.members', { count: new Set(memberEntries(org.state).map((e) => e.profileId)).size })}`}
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

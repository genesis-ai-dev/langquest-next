// Manage's Removed: the languages someone removed, each with who removed it
// and when, and Restore for whoever may add a language
// (docs/decisions/2026-12-03-an-admin-removes-a-language.md). A tap on one
// opens its page, where the banner says it is removed.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { mayRemoveLanguage, removedLanguages, type OrgState } from '@langquest-next/core';
import { t } from '../i18n';
import { formatDay, formatNumber } from '../i18n/format';
import { failureMessage as failure } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { Card, Group, Ico, Row, Sheet, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, tile } from '../ui/theme';
import type { OrgHandle } from '../sync/useOrg';
import { setLanguageRemoved } from './orgCommands';

type Org = Pick<OrgHandle, 'append' | 'state'>;

export function RemovedLanguages(props: { org: Org; actorId: string; name: (profileId: string) => string; onOpen: (languageId: string) => void;
  toast: (message: string, tone?: 'problem') => void }) {
  const { org } = props;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const state = org.state as OrgState | null;
  const rows = removedLanguages(state);
  if (!rows.length) return null;
  const mayRestore = mayRemoveLanguage(state, props.actorId);
  async function restore(languageId: string, name: string) {
    setBusy(languageId);
    try {
      await setLanguageRemoved(org, languageId, false);
      props.toast(t('orgRemove.restored', { name }));
      if (rows.length === 1) setOpen(false);
    } catch (e) {
      props.toast(failure('restore language', e), 'problem');
    } finally {
      setBusy(null);
    }
  }
  const label = `${t('orgRemove.removed')} (${formatNumber(rows.length)})`;
  return (
    <>
      <Card testID="language-removed-list" onPress={() => setOpen(true)} accessibilityLabel={label} help={t('languageRemove.removedHelp')}>
        <View style={styles.profile}>
          <View style={styles.tile}><Ico name="trash" size={24} color={C.primary} /></View>
          <Text style={[txt.body, { flex: 1, fontWeight: '600' }]}>{label}</Text>
          <Ico name="right" size={22} color={C.muted} />
        </View>
      </Card>
      <Sheet visible={open} title={t('orgRemove.removed')} onClose={() => setOpen(false)}>
        <Group>
          {rows.map((r, i) => (
            <HelpRow key={r.languageId} of="languageRemove.removedLanguage">
              <Row icon="trash" label={r.name} last={i === rows.length - 1} help={t('org.home.languageHelp')}
                sub={t('orgRemove.removedLine', { person: props.name(r.removal.by), date: formatDay(new Date(r.removal.atMs).toISOString()) })}
                onPress={() => { setOpen(false); props.onOpen(r.languageId); }}
                // Restore beside the row's own tap, not inside it (LAN-158): a button in a button is read as one.
                {...(mayRestore ? { right: false, action: <SmallBtn label={t('orgRemove.restore')} icon="undo" tone="primary" help={t('languageRemove.restoreHelp')}
                  disabled={busy !== null} onPress={() => void restore(r.languageId, r.name)} /> } : {})} />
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

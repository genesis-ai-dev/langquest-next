// The bin beside a language's name on its page
// (docs/decisions/2026-12-03-an-admin-removes-a-language.md). Whoever may
// add a language taps it and says yes on a sheet. Nothing is deleted.
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { languageRemoval, mayRemoveLanguage } from '@langquest-next/core';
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
import { setLanguageRemoved } from './orgCommands';

type Org = Pick<OrgHandle, 'append' | 'state'>;

/** The bin beside a language's name, for whoever may add a language, and the sheet it opens. */
export function RemoveLanguageButton(props: { org: Org; actorId: string; languageId: string; name: string; sub: string;
  toast: (message: string, tone?: 'problem') => void }) {
  const { org, languageId, name } = props;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const may = mayRemoveLanguage(org.state, props.actorId) && !languageRemoval(org.state, languageId);
  const spot = useHelpSpot(t('languageRemove.button'), t('languageRemove.buttonHelp'), may ? () => setOpen(true) : undefined);
  if (!may) return null;
  async function remove() {
    setBusy(true);
    try {
      await setLanguageRemoved(org, languageId, true);
      setOpen(false);
      props.toast(t('orgRemove.done', { name }));
    } catch (e) {
      props.toast(failure('remove language', e), 'problem');
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Pressable testID="language-remove" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('languageRemove.button')}
        style={({ pressed }) => [styles.icon, pressed && { opacity: 0.7 }]}>
        <Ico name="trash" size={20} color={C.primary} />
        <HelpBadge spot={spot} />
      </Pressable>
      <ConfirmDelete visible={open} name={name} title={t('orgRemove.ask', { name })} confirmLabel={t('languageRemove.button')} busy={busy}
        sub={props.sub} onConfirm={() => void remove()} onClose={() => setOpen(false)}>
        <View style={styles.where}>
          <Ico name="undo" size={20} color={C.primary} />
          <Text style={[txt.sm, { flex: 1 }]}>{t('languageRemove.where', { manage: t('account.tabs.manage'), removed: t('orgRemove.removed'), restore: t('orgRemove.restore') })}</Text>
        </View>
      </ConfirmDelete>
    </>
  );
}

const styles = StyleSheet.create({
  icon: { width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center' },
  where: { flexDirection: 'row', alignItems: 'center', gap: space.sm }
});

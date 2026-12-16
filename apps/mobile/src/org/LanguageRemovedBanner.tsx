// At the top of the app while the open language is removed: who removed it
// and, for whoever may, Restore
// (docs/decisions/2026-12-03-an-admin-removes-a-language.md). Work in it
// still saves. It loads only when the open language is removed (lazyRemoval.tsx).
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { languageName, languageRemoval, mayRemoveLanguage, type OrgState } from '@langquest-next/core';
import { t } from '../i18n';
import { failureMessage as failure } from '../diagnostics/report';
import { Ico, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, TINT, space } from '../ui/theme';
import type { OrgHandle } from '../sync/useOrg';
import { setLanguageRemoved } from './orgCommands';

type Org = Pick<OrgHandle, 'append' | 'state'>;

export function LanguageRemovedBanner(props: { org: Org; languageId: string | null; actorId: string; name: (profileId: string) => string;
  toast: (message: string, tone?: 'problem') => void }) {
  const { org, languageId } = props;
  const [busy, setBusy] = useState(false);
  const state = org.state as OrgState | null;
  const removal = languageId ? languageRemoval(state, languageId) : null;
  if (!removal || !languageId) return null;
  const name = languageName(state, languageId);
  const mayRestore = mayRemoveLanguage(state, props.actorId);
  async function restore() {
    setBusy(true);
    try {
      await setLanguageRemoved(org, languageId!, false);
      props.toast(t('orgRemove.restored', { name }));
    } catch (e) {
      props.toast(failure('restore language', e), 'problem');
    } finally {
      setBusy(false);
    }
  }
  return (
    <View testID="language-removed-banner" style={styles.banner} accessibilityRole="summary">
      <View style={styles.line}>
        <Ico name="trash" size={20} color={TINT.redText} />
        <Text style={[txt.sm, { flex: 1, fontWeight: '700', color: C.dark }]}>{t('orgRemove.banner', { person: props.name(removal.by), name })}</Text>
        {mayRestore ? <SmallBtn label={t('orgRemove.restore')} tone="plain" icon="undo" help={t('languageRemove.restoreHelp')} disabled={busy} onPress={() => void restore()} /> : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { backgroundColor: TINT.red, paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }
});

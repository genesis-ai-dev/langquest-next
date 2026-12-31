import { View } from 'react-native';
import { failureMessage } from '../diagnostics/report';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { waitingWords } from '../sync/uploadsModel';
import type { UnsentElsewhere } from '../sync/waitingElsewhere';
import { Group, Row } from '../ui/kit';
import { C } from '../ui/theme';

/**
 * The languages whose unsent work holds back a browser's sign-out or deleting the account (useUnsentElsewhere.ts).
 * A device sends only the language it has open, so a tap opens the language, and its work goes; the screen stays, and
 * lets the person go on once nothing waits. One in another organization opens there. One an admin removed opens only for
 * a screen that names it (shell/languages.ts), so `name` has the screen name it.
 */
export function UnsentLanguages(props: { ctx: Ctx; rows: readonly UnsentElsewhere[]; name: (languageId: string) => void }) {
  const { ctx, rows } = props;
  if (rows.length === 0) return null;
  const open = (r: UnsentElsewhere) => {
    if (r.orgId !== ctx.language.orgId) {
      ctx.openOrganization(r.orgId, r.languageId ? { languageId: r.languageId } : undefined)
        .catch((e: unknown) => ctx.toast(failureMessage('open unsent language', e), 'problem'));
    } else if (r.languageId && r.removed) props.name(r.languageId);
    else if (r.languageId) ctx.setLanguage(r.languageId);
  };
  return (
    <View style={{ alignSelf: 'stretch' }}>
      <Group>
        {rows.map((r, i) => (
          <HelpRow key={`${r.orgId}/${r.languageId ?? ''}`} of="account.unsentLanguage">
            <Row testID={`unsent-language-${r.languageId ?? r.orgId}`} icon={r.languageId ? 'globe' : 'building'} iconColor={C.primary}
              label={r.name} sub={waitingWords(r.work)} help={t('work.elsewhere.help', { language: r.name })} onPress={() => open(r)} last={i === rows.length - 1} />
          </HelpRow>
        ))}
      </Group>
    </View>
  );
}

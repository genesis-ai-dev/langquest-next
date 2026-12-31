// The passage's open review links on the ask screen, each with a button that
// closes it: how a link sent to the wrong people stops playing the recording
// (docs/decisions/2026-12-26-someone-without-the-app-gets-a-review-link.md).
import { useState } from 'react';
import { View } from 'react-native';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import type { Ctx } from '../shell/ctx';
import { GhostBtn, Group, PrimaryBtn, Row, SectionLabel, Sheet, SmallBtn } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import { openLinkRows } from './openLinksModel';
import type { PassageView } from './passageView';
import { useOpenLinks } from './useOpenLinks';

export function OpenLinks(props: { ctx: Ctx; v: PassageView; madeId: string | null; onClosed: (id: string) => void }) {
  const { ctx, v } = props;
  const { links, failed, again, close, closing } = useOpenLinks({ orgId: ctx.language.orgId, languageId: v.languageId, unitId: v.unitId, madeId: props.madeId });
  const [picked, setPicked] = useState<string | null>(null);
  const rows = openLinkRows(links ?? [], { v, me: ctx.session.actorId, name: ctx.name, assigns: ctx.session.can('assign_work'), now: Date.now() });
  const row = rows.find((r) => r.id === picked);

  const confirm = async (id: string) => {
    const ok = await close(id);
    setPicked(null);
    if (ok) props.onClosed(id);
    ctx.toast(ok ? t('passage.ask.linkClosed') : t('passage.ask.closeLinkFailed'), ok ? undefined : 'problem');
  };

  if (rows.length === 0 && !failed) return null;
  return (
    <View style={{ gap: space.md }}>
      <SectionLabel label={t('passage.ask.openLinks')} />
      {failed ? (
        <View style={{ gap: space.sm, alignItems: 'flex-start' }}>
          <Text style={txt.sm}>{t('passage.ask.openLinksFailed')}</Text>
          <SmallBtn label={t('common.tryAgain')} help={t('passage.ask.openLinksHelp')} onPress={again} />
        </View>
      ) : null}
      {rows.length > 0 ? (
        <Group>
          {rows.map((r, i) => (
            <HelpRow key={r.id} of="ask.openLink">
              <Row testID={`open-link-${r.id}`} icon="link" label={r.label} sub={r.sub} help={t('passage.ask.openLinksHelp')} last={i === rows.length - 1}
                belowAction={<SmallBtn label={t('passage.ask.closeLink')} help={t('passage.ask.closeLinkSub')} onPress={() => setPicked(r.id)} />} />
            </HelpRow>
          ))}
        </Group>
      ) : null}
      <Sheet visible={!!row} title={t('passage.ask.closeLinkAsk')} sub={row ? `${row.label} · ${row.sub}` : ''} onClose={() => setPicked(null)}
        footer={(
          <>
            <PrimaryBtn label={t('passage.ask.closeLink')} help={t('passage.ask.closeLinkSub')} tone="red" busy={closing} busyLabel={t('passage.ask.closingLink')}
              onPress={() => { if (row) void confirm(row.id); }} />
            <GhostBtn label={t('common.cancel')} help={t('help.details.cancel')} onPress={() => setPicked(null)} />
          </>
        )}>
        <Text style={txt.sm}>{t('passage.ask.closeLinkSub')}</Text>
      </Sheet>
    </View>
  );
}

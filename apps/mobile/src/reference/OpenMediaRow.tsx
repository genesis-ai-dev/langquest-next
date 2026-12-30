import { offerOpenMedia, openMediaOn } from '@langquest-next/core';
import { useState } from 'react';
import { t } from '../i18n';
import { appendOrgSpecs } from '../org/orgCommands';
import type { Ctx } from '../shell/ctx';
import { Group, Row } from '../ui/kit';
import { referenceFailure } from './failureModel';
import { orgLevelCan } from './model';

export function OpenMediaRow({ ctx }: { ctx: Ctx }) {
  const [busy, setBusy] = useState(false);
  const may = !ctx.session.readOnly && orgLevelCan(ctx.org.state, ctx.session.actorId, 'manage_reference');
  const on = openMediaOn(ctx.org.state);
  const toggle = async () => {
    if (!may || busy) return;
    setBusy(true);
    try {
      await appendOrgSpecs(ctx.org, offerOpenMedia(ctx.org.state, !on));
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: referenceFailure('recommend', e) }), 'problem');
    } finally {
      setBusy(false);
    }
  };
  return (
    <Group>
      <Row testID="open-media" icon="book" role="switch" checked={on}
        disabled={!may || busy} label={t('openMedia.title')}
        sub={t('openMedia.description')} help={t('openMedia.help')}
        onPress={() => void toggle()} last />
    </Group>
  );
}

// Which types of reference material phones may download for offline
// (docs/decisions/2026-12-11-reference-material-downloads-by-type-and-each-person-chooses.md,
// docs/offline-content-plan.md section 4): a row on the organization's
// reference material and on a language's, for whoever manages it, and a sheet
// with a switch for each type. The organization limits and a language
// narrows: a type the organization turned off shows off in a language, and
// says who turned it off. It takes the place of "Videos on phones". Its words
// say "for offline": online, every type opens whatever the switches say.
import { offerContentType, type ContentTypeId } from '@langquest-next/core';
import { useState } from 'react';
import { orgName } from '../config/screenHelpers';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import { appendOrgSpecs } from '../org/orgCommands';
import type { Ctx } from '../shell/ctx';
import { Group, Row, Sheet } from '../ui/kit';
import { contentTypeHolds, contentTypeName } from '../i18n/contentTypeNames';
import { typeRows, type TypeLevel, type TypeRow } from './contentTypesModel';
import { referenceFailure } from './failureModel';
import { referenceEvents } from './referenceCommands';

export function ContentTypesRow(props: { ctx: Ctx; level: TypeLevel; may: boolean; last?: boolean }) {
  const { ctx, level, may } = props;
  const rows = typeRows(level, ctx.org.state, ctx.language.state);
  const [open, setOpen] = useState(false);
  const on = rows.filter((r) => r.on).map((r) => contentTypeName(r.id));
  const said = (id: ContentTypeId, offered: boolean) => t(offered ? 'contentTypes.savedOn' : 'contentTypes.savedOff', { type: contentTypeName(id) });
  const set = async (r: TypeRow) => {
    if (level === 'language') {
      await ctx.act(referenceEvents(ctx.session.actorId, [{ type: 'v1.ContentTypeOffered', payload: { type: r.id, offered: r.next } }]), said(r.id, r.next)).catch(() => undefined); // ctx.act has said "Not saved" and why
      return;
    }
    try {
      await appendOrgSpecs(ctx.org, offerContentType(ctx.org.state, r.id, r.next));
      ctx.toast(said(r.id, r.next));
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: referenceFailure('recommend', e) }), 'problem');
    }
  };
  return (
    <>
      <HelpRow of="contentTypes.row">
        <Row testID="content-types" icon="download" label={t('contentTypes.title')} sub={on.length ? joinAnd(on) : t('contentTypes.none')}
          help={level === 'org' ? t('contentTypes.helpOrg') : t('contentTypes.helpLanguage')} last={props.last ?? true} onPress={() => setOpen(true)} />
      </HelpRow>
      <Sheet visible={open} title={t('contentTypes.title')} sub={level === 'org' ? t('contentTypes.subOrg') : t('contentTypes.subLanguage')} onClose={() => setOpen(false)}>
        <Group>
          {rows.map((r, i) => (
            <HelpRow key={r.id} of="contentTypes.type">
              <Row testID={`content-type-${r.id}`} role="switch" checked={r.on} muted={!r.on} disabled={!may || r.locked}
                label={contentTypeName(r.id)} sub={r.locked ? t('contentTypes.offByOrg', { organization: orgName(ctx) }) : contentTypeHolds(r.id)}
                help={r.locked ? t('contentTypes.lockedHelp') : t('contentTypes.switchHelp')}
                last={i === rows.length - 1} onPress={() => void set(r)} />
            </HelpRow>
          ))}
        </Group>
      </Sheet>
    </>
  );
}

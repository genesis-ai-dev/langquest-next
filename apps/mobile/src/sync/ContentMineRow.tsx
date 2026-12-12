// The choice this phone remembers for the open language, on Sync and
// offline (docs/offline-content-plan.md section 2, UX demo: Sync and
// offline, "Ready for offline"): what a person's own passages take along
// when they download by themselves (those asked of them or worked on), and
// what the next download's list starts from. A switch for each type the
// admins offer; an item's own switch is set in a download's list.
import { CONTENT_TYPES, choiceIncludes, withChoice, type ContentTypeId } from '@langquest-next/core';
import { useState } from 'react';
import { t } from '../i18n';
import { joinAnd } from '../i18n/format';
import { contentTypeName } from '../i18n/contentTypeNames';
import type { Ctx } from '../shell/ctx';
import { LinkBtn, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, TINT } from '../ui/theme';
import { ContentRows } from '../study/ContentRows';
import type { ListRow } from '../study/contentListModel';
import { Block } from './offline';
import { askToFree } from './contentChoice';
import { useContentChoice } from './useContentChoice';

export function ContentMineRow(props: { ctx: Ctx }) {
  const { ctx } = props;
  const content = useContentChoice(ctx);
  const [open, setOpen] = useState(false);
  const { orgId, languageId } = ctx.language;
  const offered = CONTENT_TYPES.filter((type) => content.offered(type.id));
  if (!languageId || offered.length === 0) return null;
  const rows: ListRow[] = offered.map((type) => ({
    key: type.id, type: type.id, bytes: 0, atLeast: false, unknown: true, here: false, on: choiceIncludes(content.remembered, type.id)
  }));
  const on = rows.filter((r) => r.on).map((r) => contentTypeName(r.type));
  const toggle = (type: ContentTypeId, _itemId: string | undefined, next: boolean) => {
    content.remember(withChoice(content.remembered, type, undefined, next));
    // A type turned off frees what the person's own passages took of it.
    if (!next) askToFree(orgId, languageId);
  };
  return (
    <>
      <Block icon="download" tint={C.primary} bg={C.light} title={t('contentList.mine.title')}
        body={on.length ? t('contentList.mine.body', { types: joinAnd(on) }) : t('contentList.mine.bodyNone')} />
      <LinkBtn label={t('contentList.mine.change')} help={t('contentList.mine.help')} onPress={() => setOpen(true)} style={{ alignSelf: 'flex-start' }} />
      <Sheet visible={open} title={t('contentList.mine.title')} onClose={() => setOpen(false)}>
        <Text style={txt.body}>{t('contentList.mine.sub')}</Text>
        <ContentRows testID="content-mine-list" rows={rows} onToggle={toggle} plain />
        <Text style={[txt.xs, { color: TINT.amberText }]}>{t('contentList.mine.note')}</Text>
      </Sheet>
    </>
  );
}

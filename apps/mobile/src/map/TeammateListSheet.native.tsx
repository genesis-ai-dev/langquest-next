// The list on "Download from Sam's phone" (docs/offline-content-plan.md
// section 6, UX demo: the book's download sheet): the same rows as a
// download from the server, each saying what the teammate's phone has of it,
// and the download that follows the choice. Phones only, as the offer is.
import { useMemo } from 'react';
import { View } from 'react-native';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { teammateListParts } from '../nearby/teammateList.native';
import type { Ctx } from '../shell/ctx';
import { ContentRows } from '../study/ContentRows';
import { listTotal } from '../study/contentListModel';
import { useListChoice } from '../sync/useListChoice';
import { useContentChoice } from '../sync/useContentChoice';
import { GhostBtn, PrimaryBtn, Sheet } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { space } from '../ui/theme';
import type { TeammateList } from './teammateListModel';

/** The list of a book's or a section's download from a teammate's phone; nothing while no teammate offers one. */
export function TeammateListSheet(props: { ctx: Ctx; list: TeammateList | null }) {
  return props.list ? <ListSheet ctx={props.ctx} list={props.list} /> : null;
}

function ListSheet({ ctx, list: props }: { ctx: Ctx; list: TeammateList }) {
  const { teammate } = props;
  const { orgId, languageId } = ctx.language;
  const content = useContentChoice(ctx);
  // The list is worked out from what this phone keeps of the teammate's phone: nothing is asked of it now.
  const via = useMemo(() => ({
    key: `teammate:${teammate}`,
    parts: (ask: Parameters<typeof teammateListParts>[0]) => teammateListParts(ask, { orgId, languageId: languageId ?? '', key: teammate })
  }), [orgId, languageId, teammate]);
  const list = useListChoice(ctx, props.unitIds, props.visible, content.remembered, via);
  const bytes = list.rows ? listTotal(list.rows).bytes : 0;
  const confirm = bytes > 0 ? t('offline.group.downloadButtonSize', { size: formatBytes(bytes) }) : t('offline.group.downloadButton');
  const download = () => {
    props.close();
    content.remember(list.choice);
    props.download(list.choice);
    list.reset();
  };
  return (
    <Sheet visible={props.visible} title={t('nearby.save.listTitle', { what: props.what, name: props.name })} onClose={props.close}
      footer={(
        <View style={{ gap: space.sm }}>
          <PrimaryBtn label={confirm} icon="download" onPress={download} help={t('nearby.save.listHelp', { name: props.name })} />
          <GhostBtn label={t('common.cancel')} onPress={props.close} full help={t('offline.group.keepCancelHelp')} />
        </View>
      )}>
      <Text style={txt.body}>{t('nearby.save.listBody', { name: props.name })}</Text>
      <Text style={txt.label}>{t('contentList.title')}</Text>
      <ContentRows testID="teammate-list" rows={list.rows} onToggle={list.toggle} teammate={props.name} remembers />
    </Sheet>
  );
}

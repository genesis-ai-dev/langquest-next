// The rows of a download's list (docs/offline-content-plan.md section 2,
// UX demo: the book's download sheet): a row for each type of reference
// material the passages have and the admins offer, with what is still to
// fetch and a switch, and under a type with several items a row for each.
// The same rows serve a download from the server, a kept book's list and the
// remembered choice in Sync and offline. What a row says is
// contentListModel.ts's; this file draws it.
import type { ContentTypeId } from '@langquest-next/core';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { contentTypeHolds, contentTypeName } from '../i18n/contentTypeNames';
import { HelpRow } from '../helpMode/helpBadge';
import { Toggle } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { rowSizeWords, type ListRow } from './contentListModel';

export function ContentRows(props: {
  /** Null while the list is worked out. */
  rows: readonly ListRow[] | null;
  onToggle: (type: ContentTypeId, itemId: string | undefined, on: boolean) => void;
  /** No sizes: the remembered choice is for no passages in particular. */
  plain?: boolean;
  /** A list from a teammate's phone: their name, for the rows that say what that phone has. */
  teammate?: string;
  testID?: string;
}) {
  const id = props.testID ?? 'content-list';
  if (!props.rows) return <Text testID={`${id}-working`} style={txt.smMuted}>{t('contentList.working')}</Text>;
  if (props.rows.length === 0) return <Text testID={`${id}-none`} style={txt.smMuted}>{t('contentList.none')}</Text>;
  return (
    <View testID={id} style={styles.list}>
      {props.rows.map((row) => {
        const name = row.name ?? contentTypeName(row.type);
        const size = props.plain ? '' : rowSizeWords(row, props.teammate);
        // A type's row says what it holds, or which item it is; an item's row is named by the item.
        const sub = row.itemId !== undefined ? null : row.sub ?? contentTypeHolds(row.type);
        return (
          <HelpRow key={row.key} of="contentList.row">
          <View testID={`${id}-${row.key}`} style={[styles.row, row.itemId !== undefined && styles.item]}
            accessible={!!row.fixed} {...(row.fixed ? { accessibilityLabel: t('shell.a11y.labelDetail', { label: name, detail: size }) } : {})}>
            <View style={{ flex: 1 }}>
              <Text style={[txt.body, row.itemId === undefined && { fontWeight: '700' }]}>{name}</Text>
              {sub ? <Text style={txt.smMuted}>{sub}</Text> : null}
            </View>
            {size ? <Text style={[txt.sm, { fontWeight: '700', color: row.on && !row.fixed ? C.dark : C.muted }]}>{size}</Text> : null}
            {row.fixed ? null : (
              <Toggle testID={`${id}-${row.key}-switch`} on={row.on} onToggle={() => props.onToggle(row.type, row.itemId, !row.on)}
                label={size ? t('shell.a11y.labelDetail', { label: name, detail: size }) : name} help={t('contentList.switchHelp', { name })} />
            )}
          </View>
          </HelpRow>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  item: { paddingStart: space.lg }
});

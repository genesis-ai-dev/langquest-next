// The rows of a download's list (docs/offline-content-plan.md section 2,
// UX demo: the book's download sheet): a row for each type of reference
// material the passages have and the admins offer, with what is still to
// fetch and a switch, and under a type with several items a row for each,
// folded under the type's total a tap away (Carl, 2026-12-15). The same rows
// serve a download from the server, a kept book's list and the remembered
// choice in Sync and offline. What a row says is contentListModel.ts's; this
// file draws it.
import type { ContentTypeId } from '@langquest-next/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { contentTypeHolds, contentTypeName } from '../i18n/contentTypeNames';
import { HelpRow } from '../helpMode/helpBadge';
import { LinkBtn, Toggle } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { listAllOff, rowSizeWords, type ListRow } from './contentListModel';

export function ContentRows(props: {
  /** Null while the list is worked out. */
  rows: readonly ListRow[] | null;
  onToggle: (type: ContentTypeId, itemId: string | undefined, on: boolean) => void;
  /** No sizes: the remembered choice is for no passages in particular. */
  plain?: boolean;
  /**
   * A download's list, whose choice this phone remembers: with every switch off it says what that carries on to, the
   * next download's list and the passages a person works on (Carl, 2026-12-15).
   */
  remembers?: boolean;
  /** A list from a teammate's phone: their name, for the rows that say what that phone has. */
  teammate?: string;
  testID?: string;
}) {
  const id = props.testID ?? 'content-list';
  // The types whose items are shown one by one; folded under the type's total until tapped.
  const [open, setOpen] = useState<ReadonlySet<ContentTypeId>>(new Set());
  if (!props.rows) return <Text testID={`${id}-working`} style={txt.smMuted}>{t('contentList.working')}</Text>;
  if (props.rows.length === 0) return <Text testID={`${id}-none`} style={txt.smMuted}>{t('contentList.none')}</Text>;
  return (
    <View testID={id} style={styles.list}>
      {props.rows.map((row) => {
        if (row.itemId !== undefined && !open.has(row.type)) return null;
        const name = row.name ?? contentTypeName(row.type);
        const size = props.plain ? '' : rowSizeWords(row, props.teammate);
        // A type's row says what it holds, or which item it is; an item's row is named by the item.
        const sub = row.itemId !== undefined ? null : row.sub ?? contentTypeHolds(row.type);
        const shown = open.has(row.type);
        const fold = row.itemId === undefined && props.rows!.some((r) => r.type === row.type && r.itemId !== undefined) ? (
          <LinkBtn label={shown ? t('contentList.each.hide') : t('contentList.each.show')} expanded={shown} help={t('contentList.each.help')}
            onPress={() => setOpen((was) => { const next = new Set(was); if (next.has(row.type)) next.delete(row.type); else next.add(row.type); return next; })}
            style={styles.fold} />
        ) : null;
        return (
          <HelpRow key={row.key} of="contentList.row">
          <View testID={`${id}-${row.key}`} style={[styles.row, row.itemId !== undefined && styles.item]}
            accessible={!!row.fixed} {...(row.fixed ? { accessibilityLabel: t('shell.a11y.labelDetail', { label: name, detail: size }) } : {})}>
            <View style={{ flex: 1 }}>
              <Text style={[txt.body, row.itemId === undefined && { fontWeight: '700' }]}>{name}</Text>
              {sub ? <Text style={txt.smMuted}>{sub}</Text> : null}
              {fold ? <View testID={`${id}-${row.key}-each`}>{fold}</View> : null}
            </View>
            {size ? <Text style={[txt.sm, styles.size, { color: row.on && !row.fixed ? C.dark : C.muted }]}>{size}</Text> : null}
            {row.fixed ? null : (
              <Toggle testID={`${id}-${row.key}-switch`} on={row.on} onToggle={() => props.onToggle(row.type, row.itemId, !row.on)}
                label={size ? t('shell.a11y.labelDetail', { label: name, detail: size }) : name} help={t('contentList.switchHelp', { name })} />
            )}
          </View>
          </HelpRow>
        );
      })}
      {props.remembers && listAllOff(props.rows) ? <Text testID={`${id}-all-off`} style={[txt.smMuted, styles.allOff]}>{t('contentList.allOff')}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 56, paddingVertical: space.sm, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  // Never more than half the row: "Sam's phone has 60 MB of 85 MB" left the name one letter wide (2026-12-22).
  size: { fontWeight: '700', maxWidth: '50%', textAlign: 'right' },
  item: { paddingStart: space.lg },
  fold: { alignSelf: 'flex-start' },
  allOff: { paddingTop: space.sm }
});

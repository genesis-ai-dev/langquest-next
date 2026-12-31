// The device's whole storage as one bar: LangQuest, everything else and what is free, each named under it with its size
// (docs/decisions/2026-12-31-a-person-removes-offline-content-by-hand.md).
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import { formatBytes } from '../i18n/format';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space as gap } from '../ui/theme';
import { storageParts } from './spaceModel';

const COLOR = { langquest: C.primary, other: C.faint, free: C.white } as const;

export function StorageBar(props: { disk: { total: number; free: number }; langquest: number }) {
  const parts = storageParts(props.disk, props.langquest);
  const name = { langquest: t('offline.space.barLangquest'), other: t('offline.space.barOther'), free: t('offline.space.barFree') };
  const said = parts.map((p) => t('shell.a11y.labelDetail', { label: name[p.part], detail: formatBytes(p.bytes) })).join(', ');
  return (
    <View testID="storage-bar" accessible accessibilityRole="image" accessibilityLabel={said} style={{ gap: gap.sm }}>
      <View style={styles.bar}>
        {parts.map((p) => <View key={p.part} testID={`storage-${p.part}`} style={{ width: `${p.width}%`, backgroundColor: COLOR[p.part] }} />)}
      </View>
      <View style={styles.legend}>
        {parts.map((p) => (
          <View key={p.part} style={styles.item}>
            <View style={[styles.swatch, { backgroundColor: COLOR[p.part] }]} />
            <Text style={txt.xs}><Text style={txt.xsStrong}>{name[p.part]}</Text> {formatBytes(p.bytes)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', height: 18, borderRadius: 9, overflow: 'hidden', borderWidth: 1, borderColor: C.faint, backgroundColor: C.white },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: gap.md, rowGap: gap.xs },
  item: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 12, height: 12, borderRadius: 6, borderWidth: 1, borderColor: C.faint }
});

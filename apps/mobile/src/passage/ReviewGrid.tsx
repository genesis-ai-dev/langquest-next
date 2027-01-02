// Reviews by version (REC-8): the record's grid (screens/passage.tsx PassageRecord).
import { checkName } from '../flows/kindsModel';
import type { KindState } from '@langquest-next/core';
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { stateLabel } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { HelpInfo, Ico, ShowMore, StateMark } from '../ui/kit';
import { kindIcon } from '../ui/kindIcon';
import { txt } from '../ui/textStyles';
import { reviewMark } from './recordTextModel';
import { gridCell, gridCellLabel, gridColumnNames, gridModel } from './reviewModel';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { kindInSentence, versionTitle, when, type PassageView } from './passageView';
import { C, space } from '../ui/theme';
import { markHelp } from './stepMarksModel';

const GRID_STEP = 10;
/** A grid column is never narrower than its 48 pt mark plus a little air. */
const GRID_COL_MIN = 56;

/** Versions (rows, newest first) against kinds (columns): which versions have had which reviews. */
export function ReviewGrid(props: { ctx: Ctx; v: PassageView; kindIds: string[]; onVersion: (takeId: string) => void; onReview: (reviewId: string) => void }) {
  const { v, kindIds } = props;
  const [shown, setShown] = useState(GRID_STEP);
  const grid = gridModel(v.p, kindIds, v.kind);
  const { rows, producing } = grid;
  // Every column is as wide as the longest word in any head, so no check's name is cut off
  // (a head breaks only between words); a language whose words run long scrolls the grid sideways.
  const heads = gridColumnNames(kindIds.map((id) => v.kind(id)));
  const words = [...new Set(heads.flatMap((h) => h.split(' ')))];
  const [wordWidths, setWordWidths] = useState<Record<string, number>>({});
  const colWidth = Math.max(GRID_COL_MIN, ...words.map((w) => Math.ceil(wordWidths[w] ?? 0) + space.sm));
  const col = { flexGrow: 1, flexBasis: colWidth, minWidth: colWidth };
  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ flexGrow: 1 }}>
          {/* The heads' words at their own width, unseen: what sizes the columns. */}
          <View style={styles.gridMeasure} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden>
            {words.map((word) => (
              <Text key={word} style={styles.gridHead} onLayout={(e) => { const w = e.nativeEvent.layout.width; setWordWidths((m) => (m[word] === w ? m : { ...m, [word]: w })); }}>{word}</Text>
            ))}
          </View>
          {/* The column heads: which check each column is. In help mode they say how the grid reads. */}
          <HelpInfo label={t('passage.page.reviewsByVersion')} detail={t('passage.grid.gridHelp')}>
            <View style={[styles.gridRow, { paddingTop: space.md, paddingBottom: space.sm }]}>
              <View style={{ width: 76 }} />
              {kindIds.map((id, i) => (
                <View key={id} style={[styles.gridCol, col]}>
                  <Ico name={kindIcon(id)} size={16} color={C.muted} />
                  <Text style={styles.gridHead}>{heads[i]}</Text>
                </View>
              ))}
            </View>
          </HelpInfo>
          {rows.slice(0, shown).map((row, ri) => (
            <HelpRow key={row.version.takeId} of="grid.version">
              <View style={[styles.gridRow, styles.topBorder]}>
                <GridVersion n={row.version.n} hlc={row.version.hlc} onPress={() => props.onVersion(row.version.takeId)} />
                {row.cells.map((cell) => {
                  const kind = { ...v.kind(cell.kindId), name: checkName(cell.kindId, v.kinds) };
                  const shown = gridCell(cell, { newest: ri === 0, grid, produces: !!kind.produces });
                  return (
                    <HelpRow key={cell.kindId} of={`grid.${shown.id}`}>
                      <View style={[styles.gridCol, col]}>
                        {shown.id === 'review' ? (
                          <GridCell label={gridCellLabel(kind.name, shown.review, shown.count, props.ctx.name)}
                            help={shown.produced ? t('passage.grid.madeHelp', { kind: kindInSentence(kind.name) }) : t('passage.grid.cellHelp', { mark: markHelp(reviewMark(shown.review)) })}
                            onPress={() => props.onReview(shown.review.id)}>
                            {shown.produced
                              // Made content, not a verdict: its own mark, never a "looks good" tick.
                              ? <View style={[styles.producedMark]}><Ico name={kindIcon(cell.kindId)} size={14} color={C.primary} /></View>
                              : <StateMark state={reviewMark(shown.review)} size={24} />}
                            {shown.count > 1 ? <View style={styles.countBadge}><Text style={[txt.xsStrong, { color: C.white }]}>{formatNumber(shown.count)}</Text></View> : null}
                          </GridCell>
                        ) : shown.id === 'skipped' ? <HelpInfo label={stateLabel('skipped')} detail={markHelp('skipped')}><StateMark state="skipped" size={24} /></HelpInfo>
                          : shown.id === 'asked' ? <HelpInfo label={stateLabel('asked')} detail={markHelp('asked')}><StateMark state="asked" size={24} /></HelpInfo>
                          : <View style={styles.gridEmpty} />}
                      </View>
                    </HelpRow>
                  );
                })}
              </View>
            </HelpRow>
          ))}
        </View>
      </ScrollView>
      {rows.length > shown ? (
        <View style={{ padding: space.md }}>
          <ShowMore remaining={rows.length - shown} step={GRID_STEP} onMore={() => setShown((n) => n + GRID_STEP)} />
        </View>
      ) : null}
      <View style={styles.legend}>
        {(['approved', 'suggestions', 'addressed', 'asked', 'skipped'] as KindState[]).map((st) => (
          <View key={st} style={[styles.rowCenter, { gap: 4 }]}>
            <StateMark state={st} size={14} />
            <Text style={txt.xs}>{stateLabel(st)}</Text>
          </View>
        ))}
        {producing.map((k) => (
          <View key={k.id} style={[styles.rowCenter, { gap: 4 }]}>
            <Ico name={kindIcon(k.id)} size={14} color={C.primary} />
            <Text style={txt.xs}>{t('passage.grid.kindRecorded', { kind: checkName(k.id, v.kinds) })}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/** A version's row head in the grid: opens the version. */
function GridVersion(props: { n: number; hlc: string; onPress: () => void }) {
  const label = t('passage.page.openVersion', { version: versionTitle(props.n) });
  const spot = useHelpSpot(label, t('passage.page.openVersionHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.gridVersion, pressed && { opacity: 0.6 }]}>
      <Text style={[txt.sm, { fontWeight: '700', color: C.primary }]}>{t('passage.grid.versionShort', { n: props.n })}</Text>
      <Text style={txt.xs}>{when(props.hlc)}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** A review's mark in the grid: opens the review; in help mode, says what its mark means. */
function GridCell(props: { label: string; help: string; onPress: () => void; children: ReactNode }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label}
      style={({ pressed }) => [styles.gridCell, pressed && { opacity: 0.6 }]}>
      {props.children}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  topBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  gridRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm },
  gridCol: { alignItems: 'center', justifyContent: 'center', gap: 2 },
  gridHead: { fontSize: txt.xs.fontSize, lineHeight: txt.xs.lineHeight, color: C.muted, fontWeight: '600', textAlign: 'center' },
  gridMeasure: { position: 'absolute', top: 0, left: 0, flexDirection: 'row', opacity: 0, pointerEvents: 'none' },
  gridVersion: { width: 76, minHeight: 48, justifyContent: 'center', paddingHorizontal: 4 },
  gridCell: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  gridEmpty: { width: 6, height: 6, borderRadius: 3, backgroundColor: C.border },
  producedMark: { width: 26, height: 26, borderRadius: 13, backgroundColor: C.light, alignItems: 'center', justifyContent: 'center' },
  countBadge: { position: 'absolute', top: 2, right: 0, minWidth: 20, height: 20, paddingHorizontal: 4, borderRadius: 10, backgroundColor: C.dark, alignItems: 'center', justifyContent: 'center' },
  legend: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.md, rowGap: 6, padding: space.md, backgroundColor: C.bg, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border }
});

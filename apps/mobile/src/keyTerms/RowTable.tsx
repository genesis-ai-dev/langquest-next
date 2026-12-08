// Rows of key words that mean the same thing, as a small table: a column
// for each language, a line for each row
// (docs/decisions/2026-12-07-key-words-in-rows.md). On the picker + opens
// in Key Words (WordColumns.tsx), on a word's page, on its sheet over the
// recorder and in Add a key word, so the person sees the match in every
// language while they choose, add or check a key word. The open language's
// column is in the primary colour; an empty cell shows a dash. A line may
// open its row (`onOpen`), and may end with + (`plus`).
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { a11yState } from '../ui/a11yModel';
import { Ico } from '../ui/kit';
import { Text } from '../ui/text';
import { C, radius, space, target, type as T } from '../ui/theme';
import { wordName } from './sharedName';

/** A word in a cell: what it says, or its recording's length when it is only said. */
export interface RowTableWord {
  termId: string;
  label: string;
  recording?: { durationMs: number };
}

/** The narrowest a column gets; more columns than fit slide to the side. */
const COLUMN = 96;
/** With + beside them, three columns still fit a phone. */
const NARROW = 80;

type Cells = readonly (readonly RowTableWord[])[];

const said = (words: readonly RowTableWord[] | undefined) => (words && words.length ? words.map((w) => wordName(w.label, w.recording)).join(', ') : '—');

export function RowTable(props: {
  columns: readonly string[]; rows: readonly Cells[]; /** The column in the primary colour. */ mark?: number; testID?: string;
  /** Opens one row: its words, its notes. */ onOpen?: (at: number) => void; openHelp?: string;
  /** + at the end of each line. */ plus?: (at: number) => ReactNode;
}) {
  const { columns, rows } = props;
  // Each column's share of the width follows its longest word, the same on every line, so the columns line up.
  // A head's small capitals take about three quarters of a word's width for each letter.
  const share = columns.map((c, at) => Math.max(4, c.length * 0.75, ...rows.flatMap((r) => (r[at] ?? []).map((w) => wordName(w.label, w.recording).length))));
  const line = (r: Cells, i: number) => (
    <View style={[styles.line, props.plus && styles.tall]}>
      {columns.map((c, at) => (
        <View key={at} style={[styles.cell, { flexGrow: share[at] ?? 1 }, props.plus && styles.narrow, at > 0 && styles.side]}>
          {i === 0 ? <Text style={styles.head} numberOfLines={1}>{c}</Text> : null}
          {/* One word to a line: a cell with two words never breaks one in half. */}
          <Text style={[styles.word, at === props.mark && styles.mark]}>{said(r[at]).split(', ').join('\n')}</Text>
        </View>
      ))}
    </View>
  );
  const label = (r: Cells) => columns.map((c, at) => `${c}: ${said(r[at])}`).join('; ');
  // + stays in sight at the end of each line, outside what slides; it takes the height its line has.
  const [heights, setHeights] = useState<readonly number[]>([]);
  const [width, setWidth] = useState(0);
  const measured = (i: number, h: number) => setHeights((was) => (was[i] === h ? was : Object.assign([...was], { [i]: h })));
  return (
    <View testID={props.testID} style={[styles.card, props.plus && styles.withPlus]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1, minWidth: 0 }} contentContainerStyle={{ flexGrow: 1 }}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        {/* As wide as what shows, or wider when the columns need it: a long word wraps in its column. */}
        <View style={width ? { width: Math.max(width, columns.length * (props.plus ? NARROW : COLUMN)) } : { flexGrow: 1 }}>
          {rows.map((r, i) => (
            // help-each: each line is another row of words that mean the same thing
            <HelpRow key={i} of="rowTable.row">
              <View style={i > 0 ? styles.next : undefined} onLayout={props.plus ? (e) => measured(i, e.nativeEvent.layout.height) : undefined}>
                {props.onOpen ? (
                  <OpenLine label={label(r)} help={props.openHelp ?? ''} testID={props.testID ? `${props.testID}-${i}` : undefined} onPress={() => props.onOpen!(i)}>{line(r, i)}</OpenLine>
                ) : <View accessible accessibilityLabel={label(r)}>{line(r, i)}</View>}
              </View>
            </HelpRow>
          ))}
        </View>
      </ScrollView>
      {props.plus ? (
        <View style={styles.plusColumn}>
          {/* help-each: each + puts the word in another row */}
          {rows.map((_, i) => (
            <View key={i} style={[styles.plusCell, i > 0 && styles.next, heights[i] ? { height: heights[i] } : null]}>{props.plus!(i)}</View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function OpenLine(props: { label: string; help: string; testID: string | undefined; onPress: () => void; children: ReactNode }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable testID={props.testID} onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={props.label}
      style={({ pressed }) => [styles.open, pressed && styles.pressed]}>
      {props.children}
      <HelpBadge spot={spot} inset />
    </Pressable>
  );
}

/** + at the end of a line: puts a word in that row. */
export function RowPlus(props: { label: string; help: string; testID?: string; /** Picked: a tick in place of +. */ on?: boolean; onPress: () => void }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable testID={props.testID} onPress={spot.onPress} accessibilityRole="checkbox" {...a11yState({ checked: !!props.on }, 'checkbox')} accessibilityLabel={props.label}
      style={({ pressed }) => [styles.plus, props.on && styles.plusOn, pressed && styles.pressed]}>
      <Ico name={props.on ? 'check' : 'plus'} size={20} color={props.on ? C.white : C.primary} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden' },
  line: { flexDirection: 'row', minHeight: target.min },
  open: { minHeight: target.min },
  next: { borderTopWidth: 1, borderColor: C.border },
  cell: { flexBasis: 0, minWidth: COLUMN, paddingHorizontal: space.md, paddingVertical: space.sm, gap: 2, justifyContent: 'center' },
  side: { borderStartWidth: 1, borderColor: C.border },
  head: { fontSize: T.xs, fontWeight: '700', letterSpacing: 0.5, color: C.muted, textTransform: 'uppercase' },
  word: { fontSize: T.base, fontWeight: '700', color: C.dark },
  mark: { color: C.primary },
  withPlus: { flexDirection: 'row' },
  plusColumn: { flexShrink: 0, borderStartWidth: 1, borderColor: C.border },
  plusCell: { justifyContent: 'center', paddingHorizontal: space.sm },
  tall: { minHeight: target.min + space.sm * 2 },
  narrow: { minWidth: NARROW, paddingHorizontal: space.sm },
  plus: {
    width: target.min, height: target.min, alignItems: 'center', justifyContent: 'center',
    borderRadius: radius.full, borderWidth: 1, borderStyle: 'dashed', borderColor: C.faint, backgroundColor: C.card
  },
  plusOn: { backgroundColor: C.primary, borderColor: C.primary, borderStyle: 'solid' },
  pressed: { opacity: 0.7 }
});

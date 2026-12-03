// Key marks (docs/decisions/2026-12-02-key-word-change-flags.md; the agreed
// mocks "key-word-flags"): the amber key on a passage whose newest version is
// older than a change of a key word's word, and on the passage, a row for
// each such key word that opens the two words beside the version, with
// Record again or Keep (KeyMarkSheets.tsx, loaded when first opened).
import type { KeyWordFlag } from '@langquest-next/core';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Card, Ico } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { C, radius, space, TINT } from '../ui/theme';
import type { PassageView } from '../passage/passageView';
import { useKeyMarks } from './useKeyMarks';
import { KeyMarkSheet } from './lazySheets';

/** How long a sheet takes to fold away before the next screen opens. */
const SHEET_GAP_MS = 400;

/** The amber key after a passage's title: a key word here has a new word, and the passage's newest version is older. */
export function KeyMark(props: { size?: number; /** In a line of text, after a title: a little apart, on the text's line. */ inline?: boolean }) {
  const size = props.size ?? 26;
  return (
    <View accessibilityLabel={t('keyTerms.marks.label')}
      style={[styles.mark, { width: size, height: size, borderRadius: size / 2 }, props.inline && { marginLeft: space.sm, transform: [{ translateY: Math.round(size * 0.22) }] }]}>
      <Ico name="key" size={Math.round(size * 0.6)} color={TINT.amberText} />
    </View>
  );
}

/** The key with how many passages have a mark for one key word: on the word in Key Words. */
export function KeyMarkCount(props: { count: number }) {
  return (
    <View accessibilityLabel={t('keyTerms.marks.count', { n: props.count })} style={styles.count}>
      <Ico name="key" size={14} color={TINT.amberText} />
      <Text style={[txt.xsStrong, { color: TINT.amberText }]}>{formatNumber(props.count)}</Text>
    </View>
  );
}

/**
 * On a passage, first: one amber row for each key word whose word changed
 * after the newest version. A tap opens the two words beside the version.
 */
export function PassageKeyMarks(props: { ctx: Ctx; v: PassageView; onRecord?: () => void }) {
  const { ctx, v } = props;
  const flags = useKeyMarks(ctx).get(v.unitId) ?? [];
  const [open, setOpen] = useState<KeyWordFlag | null>(null);
  const state = ctx.language.state;
  if (!state || !flags.length) return null;
  return (
    <View style={{ gap: space.sm }}>
      {/* help-each: each row is a different key word */}
      {flags.map((f) => {
        const term = state.keyTerms[f.termId]?.term ?? '';
        return (
          <Card key={f.termId} testID={`key-mark-${f.termId}`} onPress={() => setOpen(f)} accessibilityLabel={`${t('keyTerms.marks.label')}: ${term}`}
            help={t('keyTerms.marks.passageHelp')} style={styles.row}>
            <View style={styles.rowInner}>
              <Ico name="key" size={22} color={TINT.amberText} />
              <Text style={[txt.body, { flex: 1, fontWeight: '700', color: TINT.amberText }]}>{term}</Text>
              <Ico name="right" size={22} color={TINT.amberText} />
            </View>
          </Card>
        );
      })}
      {open ? (
        <KeyMarkSheet ctx={ctx} v={v} flag={open} onClose={() => setOpen(null)}
          // The sheet folds away first; the recorder opens after it (as the passage's other sheets do).
          {...(props.onRecord ? { onRecord: () => { setOpen(null); setTimeout(props.onRecord!, SHEET_GAP_MS); } } : {})} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: { backgroundColor: TINT.amber, borderWidth: 1.5, borderColor: C.amber, alignItems: 'center', justifyContent: 'center' },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: TINT.amber, borderWidth: 1, borderColor: C.amber, borderRadius: radius.full, paddingHorizontal: space.sm, paddingVertical: 2 },
  row: { backgroundColor: TINT.amber, borderWidth: 1.5, borderColor: C.amber },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 32 }
});

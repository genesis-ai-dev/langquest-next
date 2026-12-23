// The small marks at the end of a passage's row: the recording's green
// microphone, then one mark for each step of its flow (stepMarksModel.ts).
import { StyleSheet, View } from 'react-native';
import type { PassageGlance } from '@langquest-next/core';
import { StateMark } from '../ui/kit';
import { C, space } from '../ui/theme';
import { stepMarks } from './stepMarksModel';

/** With the gap below, no wider than the row of one mark for each check it replaced: the title beside it needs the room. */
const SIZE = 14;

/** For a passage with `hasStepMarks`. A checkpoint is outlined. */
export function PassageMarks(props: { s: Pick<PassageGlance, 'steps' | 'next'> }) {
  return (
    <View style={styles.marks} testID="step-marks">
      <View testID="step-mark-recorded"><StateMark state="recorded" size={SIZE} /></View>
      {stepMarks(props.s).map((m, i) => (
        <View key={i} testID={`step-mark-${m.state}`} style={m.checkpoint ? styles.mustPass : null}>
          <StateMark state={m.state} size={SIZE} />
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  marks: { flexDirection: 'row', alignItems: 'center', gap: space.xs, flexWrap: 'wrap' },
  mustPass: { padding: 2, borderRadius: 99, borderWidth: 1, borderColor: C.faint }
});

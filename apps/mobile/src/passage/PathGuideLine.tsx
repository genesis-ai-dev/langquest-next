// Where the study steps will be on the path: that a guide has not come yet (without this the passage looks as if it
// had none), or that none is in the languages the team chose (LAN-383).
import { StyleSheet, View } from 'react-native';
import { t } from '../i18n';
import type { usePassageGuide } from '../study/useStudyGuides';
import { Ico } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';

export function PathGuideLine(props: { wait: ReturnType<typeof usePassageGuide>['wait']; noStudy: string | null }) {
  const { wait, noStudy } = props;
  const line = wait !== null ? (wait === 'connection' ? t('passage.path.connectForGuides') : t('getReady.helps.lookingForGuides')) : noStudy;
  if (!line) return null;
  return (
    <View testID={wait !== null ? 'path-guide-wait' : 'path-no-study'} style={styles.line}>
      <Ico name="star" size={18} color={C.muted} />
      <Text style={[txt.smMuted, { flexShrink: 1 }]}>{line}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', gap: space.sm }
});

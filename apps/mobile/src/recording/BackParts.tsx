// The bottom half of the back translation workspace, while nothing records (btWorkspace.tsx).
import { ScrollView, StyleSheet } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { HelpClip, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { txt } from '../ui/textStyles';
import { saidLine } from './backTranslationParts';
import { RecorderProblem, SaveProblem } from './parts';
import { space } from '../ui/theme';
import { PartCard } from './BackPartCard';
import type { BackTranslating } from './useBackTranslation';

/** The parts, said and to come, with what went wrong above them and how many notes wait below. */
export function BackParts(props: { ctx: Ctx; b: BackTranslating; into: string; what: string; notes: number; checkedBy: string | undefined }) {
  const { ctx, b, into, notes, checkedBy } = props;
  const { drafts, parts, focus, rec } = b;
  const problem = drafts.problem ? <SaveProblem message={drafts.problem} />
    : rec.failureCount > 0 ? <SaveProblem message={rec.error || t('backTranslation.partNotSaved')} retryLabel={t('backTranslation.retrySaving')} busy={rec.busy} onRetry={() => void rec.retryFailed()} />
    : rec.error ? <RecorderProblem rec={rec} /> : null;
  return (
    <HelpClip style={{ flex: 1 }}>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.paneBody} accessibilityLabel={t('backTranslation.yourWhat', { what: props.what, said: saidLine(parts) })}>
        {problem}
        {!drafts.loaded ? <Text style={[txt.smMuted, { textAlign: 'center' }]}>{t('backTranslation.loadingParts')}</Text> : parts.map((x) => (
          <HelpRow key={x.index} of="bt.part">
            <PartCard ctx={ctx} part={x} verse={b.verseOf(x.index)} into={into} focused={x.index === focus} disabled={b.blocked} fresh={b.justSaid.has(x.index)}
              kept={x.index === focus && !!b.partUnheard}
              onPick={() => b.setPicked(x.index)} onDelete={() => void b.clearPart(x)} />
          </HelpRow>
        ))}
        {notes ? (
          <Text style={[txt.xs, { textAlign: 'center' }]}>
            {checkedBy ? t('backTranslation.notesForCheck', { count: notes, check: checkedBy }) : t('backTranslation.notesAtMoments', { count: notes })}
          </Text>
        ) : null}
      </ScrollView>
    </HelpClip>
  );
}

const styles = StyleSheet.create({
  paneBody: { padding: space.lg, gap: space.sm + 2 }
});

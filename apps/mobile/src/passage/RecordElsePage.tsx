// The record's "Something else?" page (demo a-else; screens/passage.tsx PassageRecord).
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { ScreenId } from '../shell/flow';
import { t } from '../i18n';
import { Group, Header, Ico, PrimaryBtn, Row, Screen, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { currentStepId } from './recordTextModel';
import type { pathSteps } from './pathModel';
import { currentCheck, elseMove, elseOptions, type recordCan, type recordModel, type ElseOption, type RecordMove } from './recordModel';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import type { usePassage } from './usePassage';
import { C, radius, space, TINT } from '../ui/theme';

/** One of the ways forward on "Something else?": a big card row. */
function BigOption(props: { icon: IconName; label: string; sub: string; onPress: () => void; testID?: string }) {
  return (
    <Group>
      <Row {...(props.testID ? { testID: props.testID } : {})} icon={props.icon} label={props.label} sub={props.sub} onPress={props.onPress} last />
    </Group>
  );
}

function SmallOption(props: { icon: IconName; label: string; onPress: () => void; testID?: string; help?: string }) {
  const spot = useHelpSpot(props.label, props.help, props.onPress);
  return (
    <Pressable {...(props.testID ? { testID: props.testID } : {})} onPress={spot.onPress} accessibilityRole="button" style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]}>
      <Ico name={props.icon} size={20} color={props.icon === 'chat' ? TINT.amberText : C.primary} />
      <Text style={[txt.sm, { fontWeight: '700', flex: 1 }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

/** The record's "Something else?" page (demo a-else): the other ways forward, a note, what helps. */
export function RecordElsePage(props: {
  v: NonNullable<ReturnType<typeof usePassage>>; page: string; setPage: (page: 'path' | 'else' | 'ask' | 'versions') => void;
  p: NonNullable<ReturnType<typeof usePassage>>['p']; kinds: NonNullable<ReturnType<typeof usePassage>>['kinds'];
  can: ReturnType<typeof recordCan>; answersMine: ReturnType<typeof recordModel>['answersMine'];
  myDraft: ReturnType<typeof recordModel>['myDraft']; isAuthor: boolean; alone: boolean; canAct: boolean; setSkipping: (s: { kindId: string;
  stepId: string }) => void; setOverriding: (stepId: string) => void; setNoting: (n: 'note' | 'say') => void;
  doMove: (mv: RecordMove) => void; go: (to: ScreenId, extra?: Record<string, string>) => void; sheets: ReactNode;
  lit: ReturnType<typeof pathSteps>[number] | undefined
}) {
  const {
    v, page, setPage, p, kinds, can, answersMine, myDraft, isAuthor, alone, canAct, setSkipping, setOverriding, setNoting, doMove, go,
    sheets, lit
  } = props;
  const options = elseOptions({ p, kinds, can, current: currentCheck(p, currentStepId(p)), answersMine, myDraft, isAuthor, alone });
  const onOption = (o: ElseOption) => {
    const mv = elseMove(o);
    if (mv.id === 'skip') return setSkipping({ kindId: mv.kindId, stepId: mv.stepId });
    if (mv.id === 'override') return setOverriding(mv.stepId);
    return doMove(mv);
  };
  return (
    <Screen page={page} header={<Header title={t('passage.else.title')} sub={[v.title, lit?.title ?? ''].filter(Boolean).join(' · ')} onBack={() => setPage('path')} close />}
      footer={can.note ? (
        <View style={{ gap: 2 }}>
          <PrimaryBtn label={t('passage.else.sayInstead')} icon="mic" help={t('passage.else.sayInsteadHelp')} onPress={() => setNoting('say')} />
          <Text style={[txt.xs, { textAlign: 'center' }]}>{t('passage.else.sayInsteadSub')}</Text>
        </View>
      ) : undefined}>
      <View style={{ gap: space.md }}>
        {/* help-each: each option does something different */}
        {options.map((o) => <BigOption key={o.id} testID={`else-${o.id}${o.kindId ? `-${o.kindId}` : ''}`} icon={o.icon} label={o.label} sub={o.sub} onPress={() => onOption(o)} />)}
        <View style={styles.tiles}>
          {can.note ? <SmallOption testID="else-note" icon="note" label={t('common.addNote')} help={t('passage.else.addNoteHelp')} onPress={() => setNoting('note')} /> : null}
          <SmallOption testID="else-reference" icon="book" label={t('passage.else.whatHelps')} help={t('passage.else.whatHelpsHelp')} onPress={() => go('passage_reference')} />
        </View>
        {canAct ? <Text style={txt.xs}>{t('passage.else.teamOptions', { section: t('passage.path.thenTheTeam') })}</Text> : null}
      </View>
      {sheets}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { flexGrow: 1, flexBasis: '45%', flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 56, paddingHorizontal: space.md,
    borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, backgroundColor: C.card }
});

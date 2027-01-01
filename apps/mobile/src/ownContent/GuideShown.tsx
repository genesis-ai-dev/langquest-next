// A guide of the preview as a translator sees it (docs/own-content.md): the
// study reader's own parts (study/guide.tsx) in a phone's frame, with the
// number each part has in the organization's file beside it.
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { MiniPlayer } from '../recording/blocks';
import type { Ctx } from '../shell/ctx';
import { GuideNav, MediaCard, SectionView } from '../study/guide';
import { glossaryEntryOf } from '../study/libraryGuides';
import type { StudyGuide, StudyResource } from '../study/guides';
import { guidePictures } from '../study/picturesModel';
import type { StudyProgress } from '../study/progress';
import { shownClock } from '../study/studyText';
import { studySections } from '../study/text';
import { GlossarySheet, MediaSheet } from '../study/ui';
import { useStudyAudio } from '../study/useStudyAudio';
import { a11yState } from '../ui/a11yModel';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, onColor, space, TINT, type as T } from '../ui/theme';

const NONE = { current: null };
const NOTHING = () => undefined;

/** The small number that marks the same part in the file and in the app. */
export function PartNumber(props: { n: number; on: boolean }) {
  return <View style={[styles.number, props.on && styles.numberOn]}><Text style={styles.numberText}>{formatNumber(props.n)}</Text></View>;
}

/** The number as a button: it opens how this part shows. */
function PartButton(props: { n: number; on: boolean; onPress: () => void }) {
  const label = t('ownContent.preview.part', { n: props.n });
  const spot = useHelpSpot(label, t('ownContent.panel.lookHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} hitSlop={12} accessibilityRole="button" {...a11yState({ selected: props.on }, 'button')} accessibilityLabel={label}>
      <PartNumber n={props.n} on={props.on} />
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

export function GuideShown(props: {
  ctx: Ctx; guide: StudyGuide; step: number; onStep: (i: number) => void; title: string;
  /** The block each section came from, and the one chosen: absent on a trial, where only the app's own look shows. */
  blocks?: ReadonlyMap<string, number>; chosen?: number | undefined; onChoose?: (block: number) => void;
}) {
  const { guide } = props;
  const step = guide.steps[props.step] ?? guide.steps[0]!;
  const sp = useMemo((): StudyProgress => ({ guide, steps: guide.steps.map((s, index) => ({ step: s, index, notes: [] })), doneCount: 0, noteCount: 0, people: [] }), [guide]);
  return (
    <View style={styles.phone}>
      <View style={styles.top}>
        <Text style={[txt.h3, { textAlign: 'center' }]} numberOfLines={2}>{props.title}</Text>
        <GuideNav ctx={props.ctx} sp={sp} index={props.step} onIndex={props.onStep} />
      </View>
      <ScrollView contentContainerStyle={{ padding: space.md, gap: space.md }}>
        <StepBody key={`${guide.id}/${step.id}`} {...props} />
      </ScrollView>
    </View>
  );
}

function StepBody(props: Parameters<typeof GuideShown>[0]) {
  const { ctx, guide } = props;
  const step = guide.steps[props.step] ?? guide.steps[0]!;
  const sections = useMemo(() => studySections(step.text), [step.text]);
  const pictures = useMemo(() => guidePictures(guide), [guide]);
  const placed = pictures.step(step.id, true);
  const audio = useStudyAudio(step.audio.url, step.audio.seconds);
  const [resource, setResource] = useState<StudyResource | null>(null);
  const entry = resource?.kind === 'term' ? glossaryEntryOf(guide, resource.ref) : null;
  return (
    <>
      {step.audio.url ? (
        <MiniPlayer title={t('study.guide.spoken')} sub={audio.failed ? t('study.guide.couldNotLoad') : shownClock(audio.playing || audio.time > 0 ? audio.time : audio.duration)}
          playing={audio.playing} available={!audio.failed} onToggle={audio.toggle} onBack10={() => audio.seek(audio.time - 10)} backDisabled={audio.time <= 0} />
      ) : null}
      {sections.map((sec) => {
        const block = props.blocks?.get(sec.id);
        const body = (
          <SectionView ctx={ctx} section={sec} resolve={pictures.resolve} media={placed.bySection[sec.id] ?? []} notes={[]} orgId={ctx.language.orgId} selected={false} canContribute={false}
            tapped={NONE} onSelect={NOTHING} onAdd={NOTHING} onOpen={setResource} />
        );
        return (
          <HelpRow key={sec.id} of="study.section">
            {block === undefined || !props.onChoose ? body : (
              <View style={[styles.part, props.chosen === block && styles.partOn]}>
                <View style={{ flex: 1 }}>{body}</View>
                <PartButton n={block + 1} on={props.chosen === block} onPress={() => props.onChoose!(block)} />
              </View>
            )}
          </HelpRow>
        );
      })}
      {placed.end.map((r) => <HelpRow key={r.ref} of="study.picture"><MediaCard resource={r} orgId={ctx.language.orgId} onPress={() => setResource(r)} /></HelpRow>)}
      {resource && resource.kind !== 'term' ? <MediaSheet resource={resource} source={guide.source} orgId={ctx.language.orgId} onClose={() => setResource(null)} /> : null}
      {resource && entry ? <GlossarySheet entry={entry} source={guide.source} orgId={ctx.language.orgId} hasKeyTerm={false} onOpenTerm={NOTHING} onClose={() => setResource(null)} /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  phone: { flex: 1, width: '100%', maxWidth: 420, alignSelf: 'center', borderWidth: 3, borderColor: C.dark, borderRadius: 28, backgroundColor: C.bg, overflow: 'hidden' },
  top: { padding: space.md, gap: space.sm, backgroundColor: C.card, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  part: { flexDirection: 'row', gap: space.xs, borderRadius: 12 },
  partOn: { backgroundColor: TINT.note },
  number: { minWidth: 24, height: 24, borderRadius: 12, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: TINT.amber },
  numberOn: { backgroundColor: onColor.amber },
  numberText: { fontSize: T.xs, fontWeight: '800', color: C.dark }
});

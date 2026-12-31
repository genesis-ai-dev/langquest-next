// What the translator gave besides the recording, on the reviewer's Listen (Caleb, 2026-12-03;
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): the key words tied to the version and the study
// steps the team answered, a row each. A tap opens the thing, as it did in Background; a hold adds a note on
// it, and a row with notes shows how many. Many key words find with a search and show four until "Show all".
import type { KeyTermView } from '@langquest-next/core';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Card, Group, Ico, Row, SearchField, SectionLabel } from '../ui/kit';
import { HoldFill, NoteCount } from '../ui/hold';
import { useHold } from '../ui/useHold';
import { AudioClip } from '../audio/audioClip';
import { txt } from '../ui/textStyles';
import { matchRanges } from '../ui/textMatch';
import { StepMark } from '../study/ui';
import { stepLine } from '../study/studyText';
import type { StudyProgress, StudyStepStatus } from '../study/progress';
import { C, radius, space, target } from '../ui/theme';

/** Key words shown before "Show all", and a search once there are more. */
const FIRST_WORDS = 4;

/** A row's notes in the review, with what a screen reader says of them. */
type CountOf = (key: string) => { count: number; label: string };

/** A row on Listen whose tap opens it and whose hold notes it, with its count of notes beside the arrow; without `onHold`, only the tap. */
function HoldRow(props: { icon?: 'key'; leading?: ReactNode; label: string; sub: string; help: string; holdHelp: string; count: { count: number; label: string }; highlight?: string;
  onPress: () => void; onHold?: () => void }) {
  const onHold = props.onHold;
  return (
    <Row {...(props.icon ? { icon: props.icon } : {})} {...(props.leading ? { leading: props.leading } : {})} label={props.label} sub={props.sub}
      help={onHold ? props.holdHelp : props.help} {...(props.highlight ? { highlight: props.highlight } : {})} onPress={props.onPress}
      {...(onHold ? { hold: { label: t('common.addNote'), onHold }, right: <View style={styles.right}><NoteCount {...props.count} /><Ico name="right" size={22} color={C.muted} /></View> } : {})} />
  );
}

/**
 * What changed in the version, as the translator said it: read or played. It opens nothing of its own, so a
 * tap as well as a hold adds a note on it.
 */
export function ChangeCard(props: { ctx: Ctx; title: string; note: string; hash?: string; onHold?: () => void; count?: { count: number; label: string } }) {
  const onHold = props.onHold;
  const spot = useHelpSpot(props.title, t('review.hold.changeHelp'), onHold);
  const hold = useHold(onHold && !spot.id ? { label: t('common.addNote'), onHold } : undefined);
  const line = (
    <View style={styles.changeLine}>
      <Text style={[txt.sm, { flex: 1 }]}><Text style={{ fontWeight: '700' }}>{props.title}</Text> {props.note}</Text>
      {props.count ? <NoteCount {...props.count} /> : null}
    </View>
  );
  const play = props.hash ? <AudioClip language={props.ctx.language} hashes={[props.hash]} label={t('review.parts.playWhatChanged')} /> : null;
  if (!onHold) return <Card>{line}{play}</Card>;
  // The words take the tap and the hold; the player beside them stays a button of its own, not one inside another.
  return (
    <View style={styles.change}>
      <HoldFill at={hold.fill} />
      <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={`${props.title} ${props.note}`} {...hold.press} style={styles.changeTap}>
        {line}
        <HelpBadge spot={spot} />
      </Pressable>
      {play}
    </View>
  );
}

/** "Key words · 25": a search over many, four rows, then "Show all 25 key words". */
export function KeyWordRows(props: { links: readonly { term: KeyTermView }[]; count: CountOf; onOpen: (termId: string) => void; onHold?: (termId: string) => void }) {
  const onHold = props.onHold;
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const total = props.links.length;
  const many = total > FIRST_WORDS;
  const found = q.trim() ? props.links.filter((l) => matchRanges(l.term.term, q).length > 0 || l.term.renderings.some((r) => matchRanges(r.rendering, q).length > 0)) : props.links;
  const shown = all || q.trim() ? found : found.slice(0, FIRST_WORDS);
  const moreLabel = t('review.hold.showAllWords', { count: total });
  const more = useHelpSpot(moreLabel, t('help.details.showMore'), () => setAll(true));
  if (total === 0) return null;
  return (
    <>
      <SectionLabel label={t('shell.kit.chipCount', { label: t('review.simple.chips.terms'), number: formatNumber(total) })} />
      <Group>
        {many ? <View style={styles.search}><SearchField value={q} onChangeText={setQ} placeholder={t('review.hold.findWord')} /></View> : null}
        {shown.map(({ term }) => {
          const word = term.renderings.at(-1)?.rendering;
          return (
            <HelpRow key={term.termId} of="review.termRow">
              <HoldRow icon="key" label={term.term} sub={word ? t('review.simple.theirWord', { word }) : t('review.simple.noWordYet')}
                help={t('passage.version.termHelp')} holdHelp={t('review.hold.andHold', { help: t('passage.version.termHelp') })} count={props.count(`term:${term.termId}`)} highlight={q}
                onPress={() => props.onOpen(term.termId)} {...(onHold ? { onHold: () => onHold(term.termId) } : {})} />
            </HelpRow>
          );
        })}
        {q.trim() && found.length === 0 ? <Text style={[txt.smMuted, styles.none]}>{t('review.hold.noWordFound', { q: q.trim() })}</Text> : null}
        {many && !all && !q.trim() ? (
          <Pressable onPress={more.onPress} accessibilityRole="button" style={({ pressed }) => [styles.more, pressed && { opacity: 0.6 }]}>
            <Text style={[txt.body, { color: C.primary, fontWeight: '700' }]}>{moreLabel}</Text>
            <Ico name="down" size={18} color={C.primary} />
            <HelpBadge spot={more} />
          </Pressable>
        ) : null}
      </Group>
    </>
  );
}

/** The study steps the team answered or noted, a row each, then "Open the study" for the rest. */
export function StudyRows(props: { ctx: Ctx; study: StudyProgress; count: CountOf; onOpen: (stepId: string) => void; onHold?: (step: StudyStepStatus) => void; onOpenStudy: () => void }) {
  const onHold = props.onHold;
  const answered = props.study.steps.filter((s) => s.done || s.notes.length > 0);
  const guideId = props.study.guide.id;
  return (
    <>
      <SectionLabel label={answered.length ? t('review.hold.studyAnswered', { count: answered.length }) : t('review.feedback.study')} />
      <Group>
        {answered.map((st) => (
          <HelpRow key={st.step.id} of="review.studyStep">
            <HoldRow leading={<StepMark status={st} />} label={st.step.title} sub={stepLine(props.ctx, st)}
              help={t('passage.page.openStudyStepHelp')} holdHelp={t('review.hold.andHold', { help: t('passage.page.openStudyStepHelp') })} count={props.count(`study:${guideId}:${st.step.id}`)}
              onPress={() => props.onOpen(st.step.id)} {...(onHold ? { onHold: () => onHold(st) } : {})} />
          </HelpRow>
        ))}
        <Row icon="sparkle" label={t('review.parts.openStudy')} help={t('passage.page.openStudyHelp')} onPress={props.onOpenStudy} last />
      </Group>
    </>
  );
}

const styles = StyleSheet.create({
  right: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  search: { padding: space.sm },
  none: { padding: space.lg },
  more: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.xs, minHeight: 52, borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  change: { gap: space.sm, padding: space.lg, borderRadius: radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, backgroundColor: C.card, overflow: 'hidden' },
  changeLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  changeTap: { minHeight: target.min, justifyContent: 'center' }
});

// What a note's sheet shows of the thing held, above the note (Caleb, 2026-12-03;
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): a key word with the translator's word, their note
// on it and their recording of it; a study step with the team's answers; what changed in the version. Only
// that one thing, so a sheet stays short however many key words or steps the passage has. A link opens the
// thing itself, after the sheet closes.
import type { KeyTermView, PassageNote, PassageState } from '@langquest-next/core';
import { StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { LinkBtn } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { stepLine } from '../study/studyText';
import type { StudyStepStatus } from '../study/progress';
import { NotesUnder } from './notesOn';
import { firstName } from './notesModel';
import { C, radius, space } from '../ui/theme';

/** A key word as the translator left it: their word, their note on it for this version, their recording of it. */
export function TermTop(props: { ctx: Ctx; term: KeyTermView; note?: string; onOpen: () => void }) {
  const { ctx, term } = props;
  const word = term.renderings.at(-1)?.rendering;
  const said = term.audioRenderings.at(-1);
  return (
    <View style={styles.top}>
      <View style={styles.box}>
        <Text style={txt.xsStrong}>{t('review.hold.theirWord')}</Text>
        <Text style={[txt.title, { color: word ? C.dark : C.muted }]}>{word ?? t('review.simple.noWordYet')}</Text>
        {props.note ? <Text style={txt.smMuted}>{props.note}</Text> : null}
        {said ? <AudioClip language={ctx.language} hashes={[said.blobHash]} label={t('review.hold.saysIt', { name: firstName(ctx.name(said.actorId)) })} /> : null}
      </View>
      <LinkBtn label={t('review.hold.openWord')} help={t('passage.version.termHelp')} style={{ alignSelf: 'flex-start' }} onPress={props.onOpen} />
    </View>
  );
}

/** A study step as the team answered it: who marked it done, and each answer said or typed. */
export function StudyTop(props: { ctx: Ctx; p: PassageState; step: StudyStepStatus; onOpen: () => void }) {
  const { ctx, step } = props;
  return (
    <View style={styles.top}>
      <View style={styles.box}>
        <Text style={txt.smMuted}>{stepLine(ctx, step)}</Text>
        <NotesUnder ctx={ctx} p={props.p} notes={step.notes as PassageNote[]} />
      </View>
      <LinkBtn label={t('review.hold.openStep')} help={t('passage.page.openStudyStepHelp')} style={{ alignSelf: 'flex-start' }} onPress={props.onOpen} />
    </View>
  );
}

/** What the translator said changed in this version, read or played. */
export function ChangeTop(props: { ctx: Ctx; note?: string; hash?: string }) {
  return (
    <View style={[styles.top, styles.box]}>
      <Text style={txt.body}>{props.note ?? t('review.screen.saidInVoiceNote')}</Text>
      {props.hash ? <AudioClip language={props.ctx.language} hashes={[props.hash]} label={t('review.parts.playWhatChanged')} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { gap: space.sm, marginBottom: space.sm },
  box: { gap: space.xs, padding: space.md, borderRadius: radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: C.border, backgroundColor: C.card }
});

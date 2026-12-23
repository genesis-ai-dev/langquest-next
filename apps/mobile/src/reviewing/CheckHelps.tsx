// The check's helps on Listen (decision 91): the languages the reviewer knows
// first, the others under Other languages; a tap opens one, a hold notes it.
import { helpNotesFor } from '@langquest-next/core';
import { StyleSheet, View } from 'react-native';
import type { HelpRow as CheckHelpRow } from '../checks/useCheckHelpRows';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { OtherLanguagesRow } from '../reference/OtherLanguagesRow';
import type { Ctx } from '../shell/ctx';
import { NoteCount } from '../ui/hold';
import { Group, Ico, Row, SectionLabel } from '../ui/kit';
import { C, space, TINT } from '../ui/theme';
import { NotesUnder } from './notesOn';
import type { ReviewNotes } from './useReviewNotes';
import type { Reviewing } from './useReviewing';

export function CheckHelps(props: { ctx: Ctx; r: Reviewing; n: ReviewNotes }) {
  const { helps, helpsByKnown, otherHelps, setOtherHelps, check } = props.r;
  if (!helps.length) return null;
  const { mine, other } = helpsByKnown;
  const row = (h: CheckHelpRow, last: boolean) => (
    <HelpRow key={h.key} of="review.checkHelp"><CheckHelp {...props} h={h} last={last} /></HelpRow>
  );
  return (
    <>
      <SectionLabel label={t('checks.forCheck', { check })} />
      <Group>
        {/* The languages the reviewer knows first; the others wait under Other languages (2026-12-04-each-person-sees-their-languages-first). */}
        {mine.map((h, i) => row(h, i === mine.length - 1 && !other.length))}
        {other.length ? <OtherLanguagesRow count={other.length} open={otherHelps} onPress={() => setOtherHelps((x) => !x)} last={!otherHelps} /> : null}
        {otherHelps ? other.map((h, i) => row(h, i === other.length - 1)) : null}
      </Group>
    </>
  );
}

/** One help, with the notes already sent on it under it. */
function CheckHelp(props: { ctx: Ctx; r: Reviewing; n: ReviewNotes; h: CheckHelpRow; last: boolean }) {
  const { ctx, r, n, h, last } = props;
  const sent = helpNotesFor(r.v.p, h.help);
  const words = 'words' in h.open ? h.open.words : null;
  const sub = h.sub || (words ? r.wordsLine(words) : undefined);
  return (
    <>
      <Row icon={h.icon} label={h.name} {...(sub ? { sub } : {})} {...(words ? { iconColor: TINT.amberText, iconBg: TINT.amber } : {})}
        help={r.makes ? helpRowHelp(h) : t('review.hold.andHold', { help: helpRowHelp(h) })} onPress={() => r.openHelp(h)} last={last && !sent.length}
        {...(r.makes ? {} : {
          hold: { label: t('common.addNote'), onHold: () => n.noteHelp(h) },
          right: <View style={styles.right}><NoteCount {...n.countOf(`help:${h.help}`)} /><Ico name="right" size={22} color={C.muted} /></View>
        })} />
      {sent.length ? <View style={styles.notes}><NotesUnder ctx={ctx} p={r.v.p} notes={sent} onReply={n.reply} /></View> : null}
    </>
  );
}

/** What opening one of the check's helps does (decision 91), as help mode says it. */
function helpRowHelp(h: CheckHelpRow): string {
  if ('words' in h.open) return t('review.screen.helpWordsHelp');
  if ('bible' in h.open) return t('review.screen.helpBibleHelp');
  return h.open.screen === 'study_guide' ? t('review.screen.helpGuideHelp') : t('review.screen.helpNoteHelp');
}

const styles = StyleSheet.create({
  right: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  notes: { paddingHorizontal: space.md, paddingBottom: space.md, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: C.border }
});

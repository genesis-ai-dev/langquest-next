// Feedback, at the bottom of Listen and of Decide (Caleb, 2026-12-03;
// docs/decisions/2026-12-03-a-note-says-what-it-is-on.md): every note made in the review, by what it is on, and the
// sheet that changes or removes one. Loaded when a review shows it (lazyListen.tsx), not with every first visit.
import { Fragment, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import type { Ctx } from '../shell/ctx';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import { Field, GhostBtn, Ico, IconBtn, PrimaryBtn, Sheet, type IconName } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { a11yState } from '../ui/a11yModel';
import { VoiceNote } from '../recording/voiceNote';
import type { NotePlace } from '../recording/notePlace';
import type { ReviewNote } from './reviewDraft';
import { feedbackGroups, itemLabel, type FeedbackGroup } from './feedbackModel';
import { summaryLine, type AnchorLook } from './capture';
import { C, radius, space, target, TINT } from '../ui/theme';

const GROUP_ICON: Record<FeedbackGroup, IconName> = { recording: 'listen', terms: 'key', study: 'idea', change: 'history', helps: 'book', passage: 'layers', replies: 'reply' };

/** A group's name in Feedback: the names the rows it gathers go by on Listen. */
function groupName(g: FeedbackGroup, check: string): string {
  switch (g) {
    case 'recording': return t('review.feedback.recording');
    case 'terms': return t('review.simple.chips.terms');
    case 'study': return t('review.feedback.study');
    case 'change': return t('review.feedback.change');
    case 'helps': return t('checks.forCheck', { check });
    case 'passage': return t('review.simple.chips.passage');
    case 'replies': return t('review.feedback.replies');
  }
}

/**
 * Feedback, at the bottom of Listen and of Decide (Caleb, 2026-12-03): every note made in the review, by what it
 * is on, each with what in its group, played or read, and a pencil that changes or removes it. It opens and closes;
 * closed, it says how many notes each group has. Nobody else sees them until the verdict is sent with them.
 */
export function FeedbackSection(props: {
  ctx: Ctx; notes: ReviewNote[]; look: AnchorLook; check: string; open: boolean; onToggle: () => void; onEdit: (id: string) => void;
  /** Voice notes at a moment from a review begun before notes said what they are on, counted and listed last. */ older?: { count: number; list: ReactNode };
}) {
  const groups = feedbackGroups(props.notes);
  const count = props.notes.length + (props.older?.count ?? 0);
  const title = t('shell.kit.chipCount', { label: t('review.feedback.title'), number: formatNumber(count) });
  const toggle = useHelpSpot(title, t('review.feedback.toggleHelp'), count > 0 ? props.onToggle : undefined);
  const open = props.open && count > 0;
  const summary = summaryLine(groups.map((g) => t('review.feedback.groupCount', { group: groupName(g.group, props.check), count: g.notes.length })));
  const head = (
    <>
      <Ico name="note" size={20} color={TINT.amberText} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[txt.body, styles.fbTitle]} accessibilityRole="header">{title}</Text>
        {!open && count > 0 && summary ? <Text style={[txt.xsStrong, { color: TINT.amberText }]}>{summary}</Text> : null}
      </View>
      {count > 0 ? <Ico name={open ? 'up' : 'down'} size={22} color={TINT.amberText} /> : null}
    </>
  );
  return (
    <View style={styles.fb} testID="review-feedback">
      {count > 0 ? (
        <Pressable onPress={toggle.onPress} accessibilityRole="button" accessibilityLabel={title} {...a11yState({ expanded: open }, 'button')}
          style={({ pressed }) => [styles.fbHead, pressed && styles.pressed]}>
          {head}
          <HelpBadge spot={toggle} />
        </Pressable>
      ) : <View style={styles.fbHead}>{head}</View>}
      {open ? groups.map((g) => (
        <Fragment key={g.group}>
          <Text style={[txt.xsStrong, styles.fbGroup]}>{t('shell.kit.chipCount', { label: groupName(g.group, props.check), number: formatNumber(g.notes.length) })}</Text>
          {g.notes.map((n) => {
            const label = itemLabel(n.anchor, props.look);
            return (
              <HelpRow key={n.id} of="review.reviewNote">
                <View style={styles.fbItem}>
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <View style={styles.fbOn}>
                      <Ico name={GROUP_ICON[g.group]} size={14} color={TINT.amberText} />
                      <Text style={[txt.xsStrong, { color: TINT.amberText, flexShrink: 1 }]}>{label}</Text>
                    </View>
                    {n.text ? <Text style={txt.sm}>{n.text}</Text> : null}
                    {n.hash ? <AudioClip language={props.ctx.language} hashes={[n.hash]} label={t('review.parts.playNote')} /> : null}
                  </View>
                  <IconBtn name="edit" label={t('review.feedback.edit', { what: label })} help={t('review.feedback.editHelp')} color={TINT.amberText} bg={C.card} onPress={() => props.onEdit(n.id)} />
                </View>
              </HelpRow>
            );
          })}
        </Fragment>
      )) : null}
      {open && props.older?.count ? <View style={styles.fbOlder}>{props.older.list}</View> : null}
    </View>
  );
}

/** A note in the review, changed in place: said again, typed again, or removed. Done closes it; a note left empty goes. */
export function EditNoteSheet(props: { ctx: Ctx; note: ReviewNote; label: string; at: NotePlace; onChange: (n: ReviewNote) => void; onRemove: () => void; onClose: () => void }) {
  const { note } = props;
  const put = (text: string | undefined, hash: string | null | undefined) => {
    const { text: _t, hash: _h, ...rest } = note;
    props.onChange({ ...rest, ...(text ? { text } : {}), ...(hash ? { hash } : {}) });
  };
  return (
    <Sheet visible title={t('review.feedback.editTitle')} sub={props.label} onClose={props.onClose}
      footer={<PrimaryBtn label={t('common.done')} help={t('review.screen.sheetDoneHelp')} onPress={props.onClose} />}>
      <VoiceNote ctx={props.ctx} label={t('common.sayIt')} hash={note.hash ?? null} at={props.at} onChange={(h) => put(note.text, h)} />
      <Field value={note.text ?? ''} onChangeText={(x) => put(x, note.hash)} placeholder={t('common.orTypeIt')} help={t('reference.notes.typeHelp')} multiline />
      <GhostBtn label={t('common.remove')} icon="trash" tone="red" help={t('review.simple.removeNoteHelp')} onPress={props.onRemove} />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.6 },
  fb: { borderRadius: radius.lg, borderWidth: 2, borderColor: '#F5D08A', backgroundColor: '#FFFAF0', overflow: 'hidden' },
  fbHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.row, paddingHorizontal: space.md },
  fbTitle: { fontWeight: '800', color: TINT.amberText },
  fbGroup: { color: TINT.amberText, textTransform: 'uppercase', letterSpacing: 0.6, paddingHorizontal: space.md, paddingTop: space.sm, paddingBottom: space.xs,
    borderTopWidth: 1, borderColor: '#F3E2C0' },
  fbItem: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm },
  fbOn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  fbOlder: { padding: space.md, borderTopWidth: 1, borderColor: '#F3E2C0' }
});

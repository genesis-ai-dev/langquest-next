// The record's small parts: its sheets and pills, a missing passage, a clip to play (screens/passage.tsx).
import { newCommandId, type FlowStepStatus, type KindStatus, type PassageNote, type ReviewView } from '@langquest-next/core';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { AudioClip } from '../audio/audioClip';
import { stateLabel } from '../i18n/coreText';
import type { Ctx } from '../shell/ctx';
import { screenTitle, type ScreenId } from '../shell/flow';
import { t } from '../i18n';
import { EmptyState, Field, Header, HelpInfo, Ico, KindIcon, PrimaryBtn, ReasonSheet, Screen, Sheet, SmallBtn, StateMark } from '../ui/kit';
import { txt } from '../ui/textStyles';
import type { RowAction } from './recordTextModel';
import { hasWords, keepInput, noteInput } from './recordInputsModel';
import { rowBar, rowButtons, type SheetRow } from './recordModel';
import { feedbackLead } from './reviewModel';
import { clipSeconds, clock as clockOf } from '../audio/clipTime';
import { feedbackSource, passageCrumbs, type PassageView } from './passageView';
import { authoredText } from '../moderation/reportTargets';
import { C, radius, space, target, TINT } from '../ui/theme';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge } from '../helpMode/helpBadge';
import { Faces } from '../checks/parts';
import { VoiceNote } from '../recording/voiceNote';
import { noteIn } from '../recording/notePlace';
import { useDraft } from '../drafts/useDraft';
import { draftKey, EMPTY_NOTE, isNoteDraft } from '../drafts/draftModel';
import { SavedMark } from '../ui/SavedMark';
import { newId, perform } from './passageCommands';
import { actionHelp, voiceFor } from './recordHelp';
import { markHelp } from './stepMarksModel';

export function Missing(props: { ctx: Ctx; id: ScreenId; crumbsOf?: PassageView; text?: string }) {
  const { ctx } = props;
  return (
    <Screen header={<Header title={screenTitle(props.id)} onBack={ctx.back} {...(props.crumbsOf ? { crumbs: passageCrumbs(ctx, props.crumbsOf, screenTitle(props.id)) } : {})} />}>
      <EmptyState icon="book" title={props.text ?? (ctx.language.state ? t('passage.page.notInLanguage') : t('passage.page.loadingLanguage'))} />
    </Screen>
  );
}

export function PlayRow(props: { ctx: Ctx; hashes: string[]; label: string; sub?: string }) {
  return (
    <View style={styles.playRow}>
      <AudioClip language={props.ctx.language} hashes={props.hashes} label={props.label} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[txt.sm, { fontWeight: '600' }]}>{props.label}</Text>
        {props.sub ? <Text style={txt.xs}>{props.sub}</Text> : null}
      </View>
    </View>
  );
}

export function Label(props: { text: string; color?: string }) {
  return <Text style={[txt.label, props.color ? { color: props.color } : null]}>{props.text}</Text>;
}

/** A teammate's note on the passage, in the lit Record step: hear it (or read it) in place. */
export function NotePill(props: { ctx: Ctx; note: PassageNote }) {
  const { ctx, note } = props;
  const who = ctx.name(note.by);
  const secs = note.blobHash ? clipSeconds(ctx.language.state, [note.blobHash]) : 0;
  return (
    <View style={styles.notePill}>
      {note.blobHash ? <AudioClip language={ctx.language} hashes={[note.blobHash]} label={t('passage.page.playNote', { name: who })} /> : <Ico name="chat" size={18} color={TINT.amberText} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[txt.sm, { fontWeight: '800', color: TINT.amberText }]}>{[t('passage.page.whoseNote', { name: who }), secs > 0 ? clockOf(secs) : ''].filter(Boolean).join(' · ')}</Text>
        {note.text ? <Text style={[txt.sm, { color: TINT.amberText }]} numberOfLines={3}>{authoredText(ctx, note.by, note.text)}</Text> : null}
      </View>
    </View>
  );
}

/** The feedback in the lit "Hear the feedback" step: who, how long, the words; those of a note when notes are all of it. */
export function FeedbackPill(props: { ctx: Ctx; review: ReviewView; notes: readonly PassageNote[] }) {
  const { ctx, review } = props;
  const { text, hash } = feedbackLead(review, props.notes);
  const who = feedbackSource(review, ctx.name);
  const secs = hash ? clipSeconds(ctx.language.state, [hash]) : 0;
  return (
    <View style={styles.notePill}>
      {hash ? (
        <AudioClip language={ctx.language} hashes={[hash]}
          label={who === ctx.name(ctx.session.actorId) ? t('passage.page.playYourFeedback') : t('passage.page.playFeedback', { name: who })} />
      ) : <Ico name="chat" size={18} color={TINT.amberText} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[txt.sm, { fontWeight: '800', color: C.dark }]}>{who}{secs > 0 ? ` · ${clockOf(secs)}` : ''}</Text>
        {text ? <Text style={[txt.sm, { color: C.dark }]} numberOfLines={3}>{t('passage.quote', { text: authoredText(ctx, review.by, text) })}</Text> : null}
      </View>
    </View>
  );
}

/** Keep a version despite feedback, with a reason (REC-5, CORE-2). Undo puts the feedback back. */
export function KeepSheet(props: { ctx: Ctx; v: PassageView; reviewId: string; onClose: () => void }) {
  const { ctx, v } = props;
  return (
    <ReasonSheet visible title={t('passage.keep.title')} tone="amber"
      sub={t('passage.keep.sheetSub')}
      // Voice first, in the person's own words; no preset reasons (demo SIMPLE-9).
      quickReasons={[]} confirmLabel={t('passage.keep.confirm')} voice={voiceFor(ctx)} onClose={props.onClose}
      onConfirm={(r) => {
        props.onClose();
        void perform(ctx, (c) => c.depart(keepInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId: v.unitId, reviewId: props.reviewId, reason: r })),
          t('passage.keep.done'));
      }} />
  );
}

export function AddNoteSheet(props: { ctx: Ctx; v: PassageView; onClose: () => void; say?: boolean }) {
  const { ctx, v } = props;
  // Kept as it is said or typed, only for whoever is writing it, until it is added (decision 127).
  const draft = useDraft(draftKey('note', ctx.session.actorId, v.languageId, v.unitId, 'passage'), EMPTY_NOTE, isNoteDraft);
  const { text, hash } = draft.value;
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await perform(ctx, (c) => c.addNote(noteInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId: v.unitId, text, hash })), t('passage.addNote.done'));
    setBusy(false);
    if (ok) { await draft.clear(); props.onClose(); }
  };
  return (
    <Sheet visible title={props.say ? t('passage.else.sayInstead') : t('common.addNote')}
      sub={props.say ? t('passage.addNote.saySub') : t('passage.addNote.sub')} onClose={props.onClose}
      action={<SavedMark status={draft.status} help={t('saved.draftHelp')} />}
      footer={<PrimaryBtn help={t('help.stock.addNote')} label={t('passage.addNote.save')} disabled={!hasWords(text, hash)} busy={busy} onPress={() => void save()} />}>
      <VoiceNote ctx={ctx} label={t('common.sayIt')} hash={hash} at={noteIn(draft)} onChange={(h) => draft.set((d) => ({ ...d, hash: h }))} />
      <Field help={t('help.stock.typeNote')} value={text} onChangeText={(x) => draft.set((d) => ({ ...d, text: x }))} placeholder={t('common.orTypeIt')} multiline />
    </Sheet>
  );
}

/**
 * One kind of review on a step: its state, who, and its actions (REC-3), as
 * recordModel.ts `stepSheet` gives them. In the step sheet every action
 * shows; on the path (`compact`) only the main button, and More opens the
 * step sheet with the rest (ADR-029).
 */
export function KindActionRow(props: {
  row: SheetRow;
  step: FlowStepStatus;
  first: boolean;
  compact: boolean;
  onAction: (a: RowAction, k: KindStatus, step: FlowStepStatus, askedMe: boolean) => void;
  onMore: () => void;
}) {
  const { row, step } = props;
  const { status, acts } = row;
  const btn = (a: RowAction, tone: 'primary' | 'plain') => (
    <SmallBtn label={a.label} tone={tone} help={actionHelp(a.id)} onPress={() => props.onAction(a, status, step, acts.askedMe)} />
  );
  const { others, compactButtons } = rowBar(acts, props.compact);
  return (
    <View style={[styles.kindRow, !props.first && styles.topBorder]}>
      <View style={styles.rowCenter}>
        <KindIcon kindId={status.kindId} size={40} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[txt.sm, { fontWeight: '700' }]}>{row.name}</Text>
          {row.sub ? <Text style={[txt.xs, { marginTop: 2 }]}>{row.sub}</Text> : null}
        </View>
        <HelpInfo label={stateLabel(status.state)} detail={markHelp(status.state)}>
          <View accessibilityLabel={stateLabel(status.state)}><StateMark state={status.state} size={22} /></View>
        </HelpInfo>
      </View>
      {compactButtons ? (
        <View style={styles.btnWrap}>
          {acts.primary ? <View style={styles.btnCell}>{btn(acts.primary, row.waits ? 'plain' : 'primary')}</View> : null}
          {others > 0 ? (
            <View style={acts.primary ? styles.btnSide : styles.btnCell}>
              <SmallBtn label={acts.primary ? t('passage.page.more') : t('passage.page.options')} help={t('passage.page.moreHelp')} onPress={props.onMore} />
            </View>
          ) : null}
        </View>
      ) : null}
      {!props.compact && acts.undo ? (
        <View style={styles.btnRow}>
          <SmallBtn label={acts.undo.label} icon="undo" help={actionHelp('undo')} onPress={() => props.onAction(acts.undo!, status, step, acts.askedMe)} />
        </View>
      ) : null}
      {!props.compact && rowButtons(acts).length ? (
        // Two to a line while their words fit; a longer one takes the line (decisions.md 139).
        <View style={styles.btnWrap}>
          {acts.primary ? <View style={styles.btnCell}>{btn(acts.primary, row.waits ? 'plain' : 'primary')}</View> : null}
          {acts.second ? <View style={styles.btnCell}>{btn(acts.second, 'plain')}</View> : null}
          {/* help-each: each button does something different */}
          {acts.rest.map((a) => <View key={a.id} style={styles.btnCell}>{btn(a, 'plain')}</View>)}
        </View>
      ) : null}
    </View>
  );
}

/**
 * The Record step's person line, as each check by the team has one
 * (docs/decisions/2026-12-16-the-record-step-shows-who-records-it.md): an
 * empty face and "Ask someone" while nobody is asked, then the faces and names
 * of those asked. A tap opens Ask someone to record (recordModel recordAskLine).
 */
export function RecordAskLine(props: { ctx: Ctx; people: string[]; teams: string[]; onPress: () => void }) {
  const ask = t('passage.record.actions.askSomeone');
  const names = [...props.people.map((id) => props.ctx.name(id)), ...props.teams].join(t('admin.list.separator'));
  const spot = useHelpSpot(ask, t('passage.path.help.askRecord'), props.onPress);
  return (
    <Pressable testID="record-ask-line" onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={names ? `${names}. ${ask}` : ask}
      style={({ pressed }) => [styles.askLine, pressed && { opacity: 0.7 }]}>
      {names ? (
        <>
          {props.people.length ? <Faces people={props.people} size={26} /> : <View style={styles.askFace}><Ico name="people" size={14} color={C.primary} /></View>}
          <Text style={[styles.askText, { color: C.muted }]} numberOfLines={1}>{names}</Text>
        </>
      ) : (
        <>
          <View style={styles.askFace}><Ico name="plus" size={16} color={C.primary} strokeWidth={2.6} /></View>
          <Text style={styles.askText} numberOfLines={1}>{ask}</Text>
        </>
      )}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  askLine: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: target.min, alignSelf: 'flex-start', maxWidth: '100%' },
  askFace: { width: 26, height: 26, borderRadius: 13, borderWidth: 1.5, borderColor: C.primary, borderStyle: 'dashed', alignItems: 'center', justifyContent: 'center' },
  askText: { flexShrink: 1, fontSize: 15, fontWeight: '700', color: C.primary },
  notePill: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, borderRadius: radius.lg, backgroundColor: TINT.amber },
  rowCenter: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  btnRow: { flexDirection: 'row', gap: space.sm },
  btnWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  btnCell: { flexGrow: 1, flexBasis: 'auto', maxWidth: '100%' },
  btnSide: { flexGrow: 0, maxWidth: '100%' },
  kindRow: { paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.md, backgroundColor: C.card },
  topBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  playRow: { flexDirection: 'row', alignItems: 'center', gap: space.md }
});

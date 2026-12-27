// Sheets: a bottom sheet (a dialog on a wide window) and the reason sheet. Part of the kit (kit.tsx).
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './text';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useHelpSpot, useHelpHost } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { HelpBadge, HelpClip, HelpHost, HelpRow } from '../helpMode/helpBadge';
import { lift } from './shadow';
import { C, measure, radius, space, target } from './theme';
import { useLayout } from './useLayout';
import { sheetBack } from './keyboardBack';
import { txt } from './textStyles';
import { ModalCover } from './ModalCover';
import { useSheetOnTop, useShownToast } from './useToastLayer';
import { a11yState } from './a11yModel';
import { IconBtn, PrimaryBtn, type Tone } from './kitButtons';
import { Field } from './kitFields';
import { HelpToggle, KeyboardSafe } from './kitLayout';
import { Badge } from './kitMarks';
import { ToastView } from './kitToast';

/** How much of a sheet's problem always shows, however small the keyboard makes the sheet: a line or two of text, or a banner's title. */
const PROBLEM_KEPT = 48;

/**
 * A bottom sheet: darkened backdrop, rounded top, ✕ to close. Never a flow
 * node. On a wide window it is a centred dialog instead (decisions.md 55).
 */
export function Sheet(props: { visible: boolean; title: string; sub?: string; onClose: () => void; children: ReactNode; footer?: ReactNode;
  /** Beside the title, before ? and ✕: the saved mark of what the sheet keeps as you go (SavedMark.tsx). */ action?: ReactNode;
  /** A phone's Back in a sheet of several steps: the step before, as its own Back does (decision 137). Else Back closes it. */
  onBack?: () => void;
  /** No ✕: a sheet whose every tap is already kept ends with its own Done in the footer, so nothing reads as Cancel (LAN-134). */
  noClose?: boolean;
  /** A badge right after the title, for what the whole sheet is (Share nearby's Experimental). */
  badge?: { label: string; tone?: 'default' | 'green' | 'amber' | 'red' | 'brand' };
  /**
   * What went wrong, or is about to: a save or send that failed, a name already taken. Drawn just
   * above the footer, outside the part that scrolls, and read out as it comes. Never under the
   * fields: the keyboard makes the sheet small, and a line at the end of what scrolls goes out of
   * sight behind the footer's button (sheetProblems.test.ts). Where even this is too tall, it
   * shrinks with the fields and scrolls, keeping its first lines (PROBLEM_KEPT).
   */
  problem?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const wide = useLayout().kind !== 'phone';
  const host = useHelpHost(props.visible);
  // The toast shows on the sheet on top, as the screen's would be hidden under it (toastLayer.ts).
  const onTop = useSheetOnTop(props.visible);
  const [problemHeight, setProblemHeight] = useState(0);
  return (
    <Modal visible={props.visible} transparent animationType={wide ? 'fade' : 'slide'} onRequestClose={sheetBack(props.onBack ?? props.onClose)}>
      <HelpHost id={host}>
      <KeyboardSafe style={[{ flex: 1 }, wide && styles.dialogFrame]}>
        {/* help-ignore: the darkened backdrop; tapping outside the sheet closes it, as everywhere */}
        <Pressable style={wide ? styles.dialogBackdrop : styles.sheetBackdrop} onPress={props.onClose} accessibilityLabel={t('common.close')} />
        <View testID="sheet" style={wide ? styles.dialog : [styles.sheet, { paddingBottom: Math.max(insets.bottom, space.lg) }]}>
          {wide ? null : <View style={styles.sheetGrip} />}
          <View style={styles.sheetHead}>
            <View style={{ flex: 1 }}>
              {props.badge ? (
                <View style={styles.sheetTitleRow}>
                  <Text style={txt.title}>{props.title}</Text>
                  <Badge label={props.badge.label} {...(props.badge.tone ? { tone: props.badge.tone } : {})} />
                </View>
              ) : <Text style={txt.title}>{props.title}</Text>}
              {props.sub ? <Text style={[txt.smMuted, { marginTop: 4 }]}>{props.sub}</Text> : null}
            </View>
            {props.action}
            <HelpToggle testID="sheet-help" />
            {props.noClose ? null : <IconBtn testID="sheet-close" name="close" label={t('common.close')} help={t('help.details.closeSheet')} onPress={props.onClose} bg={C.card} color={C.muted} />}
          </View>
          <HelpClip style={{ flexShrink: 1 }}>
            <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.md, paddingHorizontal: space.xl, paddingBottom: space.lg }} keyboardShouldPersistTaps="handled">
              {props.children}
            </ScrollView>
          </HelpClip>
          {props.problem ? (
            // Shrinks with what scrolls above it, twice as fast, so the field being typed in stays in sight too; never below its first lines.
            <View testID="sheet-problem" style={[styles.sheetProblem, { minHeight: Math.min(problemHeight, PROBLEM_KEPT) }]} accessibilityLiveRegion="polite">
              <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ gap: space.sm }} keyboardShouldPersistTaps="handled"
                onContentSizeChange={(_, h) => setProblemHeight(h)}>{props.problem}</ScrollView>
            </View>
          ) : null}
          {props.footer ? <View style={{ paddingHorizontal: space.xl, gap: space.sm }}>{props.footer}</View> : null}
        </View>
      </KeyboardSafe>
      </HelpHost>
      {onTop ? <SheetToast top={insets.top + space.md} /> : null}
      <ModalCover />
    </Modal>
  );
}

/** The toast, drawn on the sheet on top: at its top, clear of the sheet's buttons. */
function SheetToast(props: { top: number }) {
  const shown = useShownToast();
  return <ToastView toast={shown.toast} onDismiss={shown.dismiss} top={props.top} />;
}

/**
 * Comply or explain, made cheap (design principles, "The cost of
 * explaining"): tap a common reason, say it, or type it. `voice` is the
 * voice-note control from voiceNote.tsx, so this file stays free of I/O.
 */
export function ReasonSheet(props: {
  visible: boolean;
  title: string;
  sub?: string;
  quickReasons: string[];
  confirmLabel: string;
  tone?: Tone;
  footnote?: string;
  voice?: (args: { hash: string | null; onChange: (hash: string | null) => void }) => ReactNode;
  onClose: () => void;
  onConfirm: (r: { reason: string; blobHash?: string }) => void;
}) {
  const [reason, setReason] = useState('');
  const [hash, setHash] = useState<string | null>(null);
  const ready = reason.trim().length > 0 || !!hash;
  return (
    <Sheet visible={props.visible} title={props.title} sub={props.sub} onClose={props.onClose}
      footer={<PrimaryBtn help={t('help.stock.confirmReason')} label={props.confirmLabel} tone={props.tone ?? 'dark'} disabled={!ready}
        // i18n-ignore: stored in the event log as the reason when only a voice note was given; stays English like the rest of the log
        onPress={() => { props.onConfirm({ reason: reason.trim() || 'Explained in a voice note.', ...(hash ? { blobHash: hash } : {}) }); setReason(''); setHash(null); }} />}>
      {props.quickReasons.length > 0 ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
        {props.quickReasons.map((q) => <HelpRow key={q} of="kit.reason"><QuickReason reason={q} on={reason === q} onPick={() => setReason(q)} /></HelpRow>)}
      </View> : null}
      {props.voice ? props.voice({ hash, onChange: setHash }) : null}
      <Field help={t('help.stock.typeReason')} value={reason} onChangeText={setReason} placeholder={props.quickReasons.length ? t('shell.kit.orTypeReason') : t('common.orTypeIt')} multiline />
      <Text style={txt.xs}>{props.footnote ?? t('shell.kit.reasonFootnote')}</Text>
    </Sheet>
  );
}

/** A common reason, one tap to use (ReasonSheet). */
function QuickReason(props: { reason: string; on: boolean; onPick: () => void }) {
  const spot = useHelpSpot(props.reason, t('help.details.quickReason'), props.onPick);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" {...a11yState({ selected: props.on }, 'button')}
      style={({ pressed }) => [styles.quickReason, props.on ? { backgroundColor: C.dark, borderColor: C.dark } : null, pressed && styles.pressed]}>
      <Text style={[txt.sm, { fontWeight: '600', color: props.on ? C.white : C.dark, flexShrink: 1 }]}>{props.reason}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(15,18,28,0.45)' },
  sheet: { backgroundColor: C.bg, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, maxHeight: '88%', paddingTop: space.sm, gap: space.sm },
  dialogFrame: { alignItems: 'center', justifyContent: 'center', padding: space.xl },
  dialogBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(15,18,28,0.45)' },
  dialog: { backgroundColor: C.bg, borderRadius: radius.sheet, width: '100%', maxWidth: measure.sheet, maxHeight: '80%', paddingTop: space.md, paddingBottom: space.xl, gap: space.sm, ...lift({ opacity: 0.2 }) },
  sheetGrip: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.border },
  sheetProblem: { flexShrink: 2, paddingHorizontal: space.xl },
  sheetHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingHorizontal: space.xl, paddingTop: space.sm },
  sheetTitleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  quickReason: { borderRadius: radius.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.card, paddingHorizontal: space.md, paddingVertical: space.sm, minHeight: target.min, justifyContent: 'center', maxWidth: '100%' }
});

// Getting a language ready, read from the record (decision 71, demo
// ADR-039): which of the four questions are answered, what each answer says
// in plain words, who translates there and who is waiting to be let in. The
// language's page (screens/org.tsx LanguageHome) and Get ready
// (screens/getReady.tsx) both read it, so they always agree. Also what each
// of Get ready's questions shares: its props and its quiet Back.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Glyph, Ico, QuietLinks, type GlyphName } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, radius, space, type as T } from '../ui/theme';
import { a11yState } from '../ui/a11yModel';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { QUESTIONS, questionLabel } from './adminModel';
import type { ReadySummary } from './useReadySummary';

/** The four questions as a checklist; each opens its own step screen. */
export function ReadyChecklist(props: { ctx: Ctx; s: ReadySummary }) {
  const { ctx, s } = props;
  return (
    <View style={{ gap: space.md }}>
      {QUESTIONS.map((q, i) => (
        <HelpRow key={q.id} of="ready.question">
          <ChecklistRow icon={q.icon} label={questionLabel(q.id)} sub={s.lines[i]}
            state={s.readiness.done[i] ? 'done' : i === s.readiness.current ? 'now' : 'later'}
            onPress={() => ctx.go('get_ready', { languageId: s.languageId, step: String(i + 1) })} />
        </HelpRow>
      ))}
    </View>
  );
}

/** One of the four questions: done (green tick), now (lit, brand border), or later (muted). */
function ChecklistRow(props: { state: 'done' | 'now' | 'later'; icon: GlyphName; label: string; sub?: string; onPress?: () => void }) {
  const { state } = props;
  // The tick, the lit border and the muted look each say where the question stands: help says it in words.
  const detail = state === 'done' ? (props.sub ? t('admin.checklist.doneHelp', { answer: props.sub }) : t('admin.checklist.answered'))
    : state === 'now' ? t('admin.checklist.nowHelp') : t('admin.checklist.laterHelp');
  const spot = useHelpSpot(props.label, detail, props.onPress);
  return (
    <Pressable onPress={spot.onPress} disabled={!props.onPress} accessibilityRole="button"
      accessibilityLabel={state === 'done' ? t('admin.checklist.doneLabel', { label: props.label }) : props.label}
      {...a11yState({ disabled: !props.onPress, selected: state === 'now' }, 'button')}
      style={({ pressed }) => [styles.checkRow, state === 'now' && styles.checkRowNow, pressed && styles.pressed]}>
      <View style={[styles.checkCircle, state === 'done' ? { backgroundColor: C.green } : state === 'now' ? { backgroundColor: C.primary } : { backgroundColor: C.light }]}>
        {state === 'done' ? <Ico name="check" size={24} color={C.white} strokeWidth={3} />
          : <Glyph name={props.icon} size={22} color={state === 'now' ? C.white : C.muted} />}
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.checkLabel, state === 'later' && { color: C.muted }]}>{props.label}</Text>
        {props.sub && state === 'done' ? <Text style={[txt.sm, { color: C.muted }]} numberOfLines={2}>{props.sub}</Text> : null}
      </View>
      {state !== 'later' ? <Ico name="right" size={22} color={C.muted} /> : null}
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- what each question of Get ready shares ----------------------------------------------

/** What each question of Get ready is given: the language, its header, and on and back. */
export interface StepProps {
  ctx: Ctx;
  lang: string;
  header: ReactNode;
  /** Answered: on to the next question, or back where the admin came from. */
  next: () => void;
  only: boolean;
  /** To the question before, when there is one: on screen for iPhone and the web, which have no Back key (UI audit, finding 48). */
  back?: () => void;
}

/** The footer's quiet Back, one page or question before. */
export function StepBack(props: { onPress?: () => void }) {
  return props.onPress ? <QuietLinks items={[{ label: t('common.back'), icon: 'arrowL', help: t('getReady.backHelp'), onPress: props.onPress }]} /> : null;
}

const styles = StyleSheet.create({
  pressed: { opacity: 0.7 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 74, paddingLeft: 14, paddingRight: 10, paddingVertical: 10, borderRadius: radius.xl, borderWidth: 2, borderColor: C.border, backgroundColor: C.card },
  checkRowNow: { borderColor: C.primary },
  checkCircle: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  checkLabel: { fontSize: T.base, fontWeight: '800', color: C.dark }
});

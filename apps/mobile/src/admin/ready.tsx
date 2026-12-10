// Getting a language ready, read from the record (decision 71, demo
// ADR-039): which of the four questions are answered, what each answer says
// in plain words, who translates there and who is waiting to be let in. The
// language's page (screens/org.tsx LanguageHome) and Get ready
// (screens/getReady.tsx) both read it, so they always agree. Also what each
// of Get ready's questions shares: its props and its quiet Back.
import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { QuietLinks } from '../ui/kit';
import { space } from '../ui/theme';
import { HelpRow } from '../helpMode/helpBadge';
import { ChecklistRow } from './admin';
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

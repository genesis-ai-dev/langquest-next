// The record's page of every version, then its history (decisions.md 83; screens/passage.tsx PassageRecord).
import { ReviewGrid } from './ReviewGrid';
import type { recordTimeline } from '@langquest-next/core';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import type { ScreenId } from '../shell/flow';
import { t } from '../i18n';
import { Disclosure, Ico, Row, ShowMore, SmallBtn } from '../ui/kit';
import { type describeEntry, historySummary, listenersOf, reviewsSummary, type EntryText } from './recordTextModel';
import { VersionsPage } from './versions';
import { historyAction, historyHelp, historyMove, listenerLabel, listenersLine, type recordCan, studyLine, type RecordMove } from './recordModel';
import { HelpRow } from '../helpMode/helpBadge';
import { feedbackSource, versionTitle, when } from './passageView';
import type { usePassage } from './usePassage';
import { ReportFlag } from '../moderation/reportSheet';
import { recordTarget } from '../moderation/reportTargets';
import type { StudyProgress } from '../study/progress';
import { StepMark } from '../study/ui';
import { stepLine } from '../study/studyText';
import { space, TINT, withAlpha } from '../ui/theme';

export const HISTORY_STEP = 20;

function StudyRows(props: { ctx: Ctx; study: StudyProgress; onOpen: (stepId: string) => void }) {
  return (
    <>
      {props.study.steps.map((st) => (
        <HelpRow key={st.step.id} of="passage.studyStep">
          <Row leading={<StepMark status={st} />} label={st.step.title} sub={stepLine(props.ctx, st)} help={t('passage.page.openStudyStepHelp')} onPress={() => props.onOpen(st.step.id)} />
        </HelpRow>
      ))}
    </>
  );
}

/**
 * One entry of the passage's history: who and when first, so a long reason never hides them. Its buttons sit beside
 * or under the entry's own tap, never inside it, so a screen reader reaches each (LAN-496): Undo on your own review
 * is on an entry that opens the review.
 */
function HistoryRow(props: { text: EntryText; when: string; last: boolean; trailing: ReactNode; below?: ReactNode; onPress?: () => void; help?: string;
  /** "Came from Sam's phone, not on the server yet", for a row still nearby here (docs/nearby-sync-plan.md 5.8). */ came?: string | null }) {
  const { text } = props;
  return (
    <Row label={text.title} sub={`${text.who} · ${props.when}${text.sub ? ` — ${text.sub}` : ''}${props.came ? `\n${props.came}` : ''}`} last={props.last} {...(text.struck ? { struck: true } : {})}
      leading={(
        <View style={[styles.historyIcon, { backgroundColor: withAlpha(text.color, 0.1) }]}>
          <Ico name={text.icon} size={16} color={text.color} />
        </View>
      )}
      {...(props.trailing ? { action: props.trailing } : {})} {...(props.below ? { belowAction: props.below } : {})} {...(props.onPress ? { onPress: props.onPress } : {})} {...(props.help ? { help: props.help } : {})} />
  );
}

/** Every version (decisions.md 83): drafts and published versions, then the study, reviews, listeners and history. */
export function RecordVersionsPage(props: {
  ctx: Ctx; v: NonNullable<ReturnType<typeof usePassage>>; setPage: (page: 'path' | 'else' | 'ask' | 'versions') => void;
  p: NonNullable<ReturnType<typeof usePassage>>['p']; can: ReturnType<typeof recordCan>; asker: boolean; picking: boolean;
  doMove: (mv: RecordMove) => void; go: (to: ScreenId, extra?: Record<string, string>) => void; sheets: ReactNode; me: string;
  study: StudyProgress | null; unitId: string; languageId: string; gridIds: string[]; timeline: ReturnType<typeof recordTimeline>;
  historyShown: number; setHistoryShown: (update: (n: number) => number) => void;
  describe: (e: ReturnType<typeof recordTimeline>[number]) => ReturnType<typeof describeEntry>; s: Ctx['session'];
  undoFromHistory: (departureId: string, type: string) => void; withdraw: (requestId: string) => void;
  takeBackReview: (reviewId: string) => void; takeBackNote: (noteId: string) => void; came: (by: string, hlc: string) => string | null;
  setAskTakeId: (takeId: string) => void
}) {
  const {
    ctx, v, setPage, p, can, asker, picking, doMove, go, sheets, me, study, unitId, languageId, gridIds, timeline, historyShown,
    setHistoryShown, describe, s, undoFromHistory, withdraw, takeBackReview, takeBackNote, came, setAskTakeId
  } = props;
  const { live, feedback: listened } = listenersOf(v.state, p);
  const history = (
    <>
      {study ? (
        <Disclosure icon="sparkle" title={t('passage.page.study', { pattern: study.guide.pattern })}
          summary={studyLine(study)}
          {...ctx.details(`passage:${unitId}:${languageId}:study`)}>
          <StudyRows ctx={ctx} study={study} onOpen={(stepId) => go('study_step', { stepId })} />
          <Row icon="sparkle" label={t('passage.page.openStudy')} help={t('passage.page.openStudyHelp')} onPress={() => go('study_guide')} last />
        </Disclosure>
      ) : null}
      {p.versions.length > 0 && gridIds.length > 0 ? (
        <Disclosure icon="chat" title={t('passage.page.reviewsByVersion')} summary={reviewsSummary(p)} {...ctx.details(`passage:${unitId}:${languageId}:reviews`)}>
          <ReviewGrid ctx={ctx} v={v} kindIds={gridIds}
            onVersion={(takeId) => go('version_detail', { takeId })} onReview={(reviewId) => go('review_detail', { reviewId })} />
        </Disclosure>
      ) : null}
      {listened.length > 0 || live.length > 0 ? (
        <Disclosure icon="listen" title={t('passage.page.listeners')}
          summary={listenersLine(live, listened)}
          {...ctx.details(`passage:${unitId}:${languageId}:listeners`)}>
          {live.map((r) => (
            <HelpRow key={r.channel} of="passage.live">
              <Row icon="check" iconColor={TINT.greenText} label={t('passage.page.liveIn', { channel: r.channel, version: versionTitle(r.versionN) })}
                sub={when(r.hlc)} onPress={() => go('version_detail', { takeId: r.takeId })} last={listened.length === 0 && r === live[live.length - 1]} />
            </HelpRow>
          ))}
          {listened.map((r, i) => (
            <HelpRow key={r.id} of="passage.listener">
              <Row icon={r.outcome === 'needs_changes' ? 'chat' : 'check'}
                label={listenerLabel(r)}
                sub={[feedbackSource(r, ctx.name), versionTitle(r.versionN), when(r.hlc)].join(' · ')}
                onPress={() => go('review_detail', { reviewId: r.id })} last={i === listened.length - 1} />
            </HelpRow>
          ))}
        </Disclosure>
      ) : null}
      {timeline.length > 0 ? (
        <Disclosure icon="history" title={t('passage.page.historyTitle')} summary={historySummary(timeline)} {...ctx.details(`passage:${unitId}:${languageId}:history`)}>
          {timeline.slice(0, historyShown).map((e, i) => {
            const entry = describe(e);
            const mv = historyMove(e);
            const onPress = mv ? () => doMove(mv) : undefined;
            const help = historyHelp(e);
            // A note on the whole passage shows only here, so it is reported from here (decisions.md 48);
            // so is someone else's request with words of its own (recordModel.ts `historyAction`).
            const act = historyAction(e, { can, me, assigns: s.can('assign_work') });
            let trailing: ReactNode = null;
            // A worded button goes under the entry, so a long word for it never squeezes the entry to a sliver.
            let below: ReactNode = null;
            if (act?.id === 'undo') below = <SmallBtn label={t('passage.page.undo')} icon="undo" help={t('help.details.undo')} onPress={() => undoFromHistory(act.departureId, act.type)} />;
            if (act?.id === 'withdraw') below = <SmallBtn label={t('passage.page.withdraw')} help={t('passage.page.withdrawHelp')} onPress={() => withdraw(act.requestId)} />;
            if (act?.id === 'undoReview') below = <SmallBtn label={t('passage.page.undo')} icon="undo" help={t('passage.page.actionHelp.undo')} onPress={() => takeBackReview(act.reviewId)} />;
            if (act?.id === 'undoNote') below = <SmallBtn label={t('passage.page.undo')} icon="undo" help={t('passage.page.undoNoteHelp')} onPress={() => takeBackNote(act.noteId)} />;
            if (act?.id === 'reportNote') trailing = <ReportFlag ctx={ctx} target={recordTarget(ctx, 'note', act.noteId, act.by, unitId)} size={36} />;
            if (act?.id === 'reportRequest') trailing = <ReportFlag ctx={ctx} target={recordTarget(ctx, 'request', act.requestId, act.by, unitId)} size={36} />;
            return (
              <HelpRow key={`${e.type}-${e.hlc}-${i}`} of="passage.history">
                <HistoryRow text={entry} when={when(e.hlc)} came={came(e.by, e.hlc)} last={i === Math.min(historyShown, timeline.length) - 1} trailing={trailing} below={below} {...(onPress ? { onPress } : {})} {...(help ? { help } : {})} />
              </HelpRow>
            );
          })}
          <View style={{ paddingHorizontal: space.md, paddingBottom: historyShown < timeline.length ? space.md : 0 }}>
            <ShowMore remaining={timeline.length - historyShown} step={HISTORY_STEP} onMore={() => setHistoryShown((n) => n + HISTORY_STEP)} />
          </View>
        </Disclosure>
      ) : null}
    </>
  );
  return (
    <>
      <VersionsPage ctx={ctx} v={v} canRecord={can.record} go={go} onBack={() => setPage('path')} history={history} pick={picking}
        {...(can.ask && p.flow.steps.length > 0 ? { onAsk: (takeId: string) => { setAskTakeId(takeId); setPage('ask'); } } : {})}
        mayAsk={(by) => by === me || asker} />
      {sheets}
    </>
  );
}

const styles = StyleSheet.create({
  historyIcon: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }
});

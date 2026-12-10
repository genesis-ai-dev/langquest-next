// The record's page asking for the next check (screens/passage.tsx PassageRecord).
import { checkName } from '../admin/adminModel';
import { checkPeople, questionsForKind, type QuestionSpec } from '@langquest-next/core';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import type { ScreenId } from '../shell/flow';
import { t } from '../i18n';
import { Header, PrimaryBtn, QuietLinks, Screen } from '../ui/kit';
import { txt } from '../ui/textStyles';
import { AskCheckCard, TheyAnswer } from './askParts';
import { askButtonLabel, lastCheckLine, nothingToAsk, type recordCan, type recordModel, type usualTargets } from './recordModel';
import { HelpRow } from '../helpMode/helpBadge';
import type { usePassage } from './usePassage';
import { space } from '../ui/theme';

/** Asking for the next check (demo a-ask; decision 91: each check with its people). */
export function RecordAskPage(props: {
  ctx: Ctx; v: NonNullable<ReturnType<typeof usePassage>>; page: string; setPage: (page: 'path' | 'else' | 'ask' | 'versions') => void;
  p: NonNullable<ReturnType<typeof usePassage>>['p']; kinds: NonNullable<ReturnType<typeof usePassage>>['kinds'];
  can: ReturnType<typeof recordCan>; nextKind: ReturnType<typeof recordModel>['nextKind'];
  nextKinds: ReturnType<typeof recordModel>['nextKinds']; go: (to: ScreenId, extra?: Record<string, string>) => void; sheets: ReactNode;
  nextTarget: ReturnType<typeof usualTargets>[string] | undefined;
  sendTo: (kindId: string, questions?: QuestionSpec[], takeId?: string) => void; askQuestions: QuestionSpec[];
  setAskQuestions: (next: QuestionSpec[] | ((qs: QuestionSpec[]) => QuestionSpec[])) => void; me: string;
  setAskKindId: (kindId: string) => void; targets: ReturnType<typeof usualTargets>
}) {
  const {
    ctx, v, page, setPage, p, kinds, can, nextKind, nextKinds, go, sheets, nextTarget, sendTo, askQuestions, setAskQuestions, me,
    setAskKindId, targets
  } = props;
  const close = () => setPage('path');
  return (
    <Screen page={page} header={<Header title={t('passage.published.askTitle')} sub={v.title} onBack={close} close />}
      footer={nextKind && can.ask ? (
        <View style={{ gap: space.xs }}>
          <PrimaryBtn label={askButtonLabel({ target: nextTarget, kindId: nextKind.kindId, kinds, name: ctx.name, p })} icon="send"
            help={nextTarget ? t('passage.ask.sendHelp') : t('passage.page.mainHelp.ask')}
            onPress={() => { close(); sendTo(nextKind.kindId, askQuestions); setAskQuestions([]); }} />
          <QuietLinks items={[
            { label: t('passage.published.someoneElse'), icon: 'people', help: t('passage.published.someoneElseHelp'), onPress: () => { close(); go('ask_someone', { what: 'review', kindId: nextKind.kindId }); } },
            { label: t('common.notNow'), icon: 'clock', help: t('passage.published.notNowHelp'), onPress: close }
          ]} />
        </View>
      ) : <PrimaryBtn label={t('common.done')} icon="check" help={t('passage.published.doneHelp')} onPress={close} />}>
      {nextKind && can.ask ? (
        <View style={{ gap: space.sm }}>
          <Text style={txt.label}>{t('passage.published.nextAsk')}</Text>
          {nextKinds.map((k) => (
            <HelpRow key={k.kindId} of="ask.check">
              <AskCheckCard ctx={ctx} kindId={k.kindId} name={checkName(k.kindId, kinds)} on={k.kindId === nextKind.kindId} radio={nextKinds.length > 1}
                people={checkPeople(v.state, k.kindId).filter((id) => id !== me)} last={lastCheckLine(p, k.kindId, ctx.name)} onPress={() => setAskKindId(k.kindId)} />
            </HelpRow>
          ))}
          {/* With someone to send it to, the questions they'll answer, and more to add. With nobody yet, the button opens Someone else, which has them. */}
          {can.ask && targets[nextKind.kindId] ? <TheyAnswer asked={questionsForKind(v.state, nextKind.kindId)} questions={askQuestions} setQuestions={setAskQuestions}
            {...(ctx.session.can('manage_flows') ? { check: { name: checkName(nextKind.kindId, kinds), open: () => ctx.go('check_editor', { languageId: v.languageId, kindId: nextKind.kindId, part: 'questions' }) } } : {})} /> : null}
        </View>
      ) : can.ask ? (
        <Text style={[txt.smMuted, { textAlign: 'center', marginTop: space.lg }]}>
          {nothingToAsk(p)}
        </Text>
      ) : null}
      {sheets}
    </Screen>
  );
}

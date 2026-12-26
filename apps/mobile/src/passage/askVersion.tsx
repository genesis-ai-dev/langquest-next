// Ask for review, from a version on the Versions page
// (docs/decisions/2026-12-02-ask-for-review-on-any-version.md): the version
// at the top to hear again, then every check of the language's flow, with
// the one this very version needs next picked (core `versionChecks`). Any
// other check may be picked instead, except one behind a checkpoint this
// version has not cleared (decision 29). The check then hears this version,
// not the latest. Asking works as on the record's ask page (decision 91):
// the check's usual people in one tap, or Someone else.
import { checkPeople, questionsForKind, versionChecks, type QuestionSpec, type Version } from '@langquest-next/core';
import { useState } from 'react';
import { View } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { Header, PrimaryBtn, QuietLinks, Screen, SectionLabel } from '../ui/kit';
import { HelpRow } from '../helpMode/helpBadge';
import { space } from '../ui/theme';
import { checkName, reviewTeamName } from '../flows/kindsModel';
import { AskCheckCard, TheyAnswer } from './askParts';
import { ItemCard } from './versions';
import { askButtonLabel, lastCheckLine } from './recordModel';
import { versionTitle, type PassageView } from './passageView';
import { cardDurations } from '../recording/workspaceModel';
import { mmss, totalMs } from '../recording/model';
import type { UsualTarget } from './sendTarget';

export function AskVersionPage(props: {
  ctx: Ctx; v: PassageView; version: Version;
  targets: Partial<Record<string, UsualTarget>>;
  /** Send to the check's usual people, about this version. */
  send: (kindId: string, questions: QuestionSpec[]) => void;
  /** Someone else: the ask screen, with the check and this version. */
  someoneElse: (kindId: string) => void;
  onClose: () => void;
}) {
  const { ctx, v, version } = props;
  const { p, kinds } = v;
  const me = ctx.session.actorId;
  const { checks, next } = versionChecks(p, version.takeId, kinds);
  const [picked, setPicked] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuestionSpec[]>([]);
  const open = checks.filter((c) => c.state !== 'locked');
  const kindId = (picked && open.some((c) => c.kindId === picked) ? picked : undefined) ?? next?.kindId ?? open[0]?.kindId;
  const target = kindId ? props.targets[kindId] : undefined;
  // What this version heard from each check: its own reviews only.
  const own = { reviews: p.reviews.filter((r) => r.takeId === version.takeId), versions: p.versions };
  const durations = cardDurations(v.state, v.unitId);
  const length = t('recording.parts.groupSub', { count: version.cardHashes.length, length: mmss(totalMs(version.cardHashes.map((h) => durations.get(h)))) });

  const footer = kindId ? (
    <View style={{ gap: space.xs }}>
      <PrimaryBtn label={askButtonLabel({ target, kindId, kinds, name: ctx.name, p: own })} icon="send"
        help={target ? t('passage.ask.sendHelp') : t('passage.page.mainHelp.ask')}
        onPress={() => { if (target) props.send(kindId, questions); else props.someoneElse(kindId); setQuestions([]); }} />
      <QuietLinks items={[
        { label: t('passage.published.someoneElse'), icon: 'people', help: t('passage.published.someoneElseHelp'), onPress: () => props.someoneElse(kindId) },
        { label: t('common.notNow'), icon: 'clock', help: t('passage.published.notNowHelp'), onPress: props.onClose }
      ]} />
    </View>
  ) : undefined;

  return (
    <Screen header={<Header title={t('passage.versions.askForReview')} sub={v.title} onBack={props.onClose} close />} footer={footer}>
      <View style={{ gap: space.sm }}>
        <HelpRow of="ask.version">
          <ItemCard ctx={ctx} hashes={version.cardHashes} title={versionTitle(version.n)} lines={[length]} />
        </HelpRow>
        <SectionLabel label={t('passage.published.nextAsk')} />
        {checks.map((c) => {
          const team = c.request?.teamId ? reviewTeamName(c.request.teamId, c.request.team?.name ?? '', kinds) : undefined;
          const who = c.request ? (c.request.profileId ? ctx.name(c.request.profileId, true) : team ?? c.request.guest?.name) : undefined;
          const note = c.state === 'locked' ? t('core.states.locked')
            : c.state === 'asked' ? (who ? t('passage.path.status.askedWho', { who }) : t('passage.path.status.asked')) : null;
          return (
            <HelpRow key={c.kindId} of="ask.check">
              <AskCheckCard ctx={ctx} kindId={c.kindId} name={checkName(c.kindId, kinds)} on={c.kindId === kindId} radio disabled={c.state === 'locked'}
                people={checkPeople(v.state, c.kindId).filter((id) => id !== me)} last={lastCheckLine(own, c.kindId, ctx.name)} note={note}
                onPress={() => setPicked(c.kindId)} />
            </HelpRow>
          );
        })}
        {kindId && target ? <TheyAnswer asked={questionsForKind(v.state, kindId)} questions={questions} setQuestions={setQuestions}
          {...(ctx.session.can('manage_flows') ? { check: { name: checkName(kindId, kinds), open: () => ctx.go('check_editor', { languageId: v.languageId, kindId, part: 'questions' }) } } : {})} /> : null}
      </View>
    </Screen>
  );
}

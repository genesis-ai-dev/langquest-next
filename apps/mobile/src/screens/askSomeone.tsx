// Someone else (ask_someone), from a step of the passage record. Ports the UX
// demo's AskSomeoneScreen (ASK-1..5; ADR-007, 020).
// Loads when first opened (src/shell/lazyScreens.tsx).
import { newCommandId, type QuestionSpec } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Faces } from '../checks/parts';
import { HelpRow } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { AskByLink } from '../passage/AskByLink';
import { askInput, askDoneText, askModel, TEAM, type AskPicks } from '../passage/askModel';
import { TheyAnswer } from '../passage/askParts';
import { OpenLinks } from '../passage/OpenLinks';
import { newId, perform } from '../passage/passageCommands';
import { Label, Missing } from '../passage/recordParts';
import { askCandidates } from '../passage/recordTextModel';
import { usePassage } from '../passage/usePassage';
import { useReviewLink } from '../passage/useReviewLink';
import { VoiceNote } from '../recording/voiceNote';
import type { Ctx } from '../shell/ctx';
import { contractsFor } from '../shell/screenContracts';
import { Card, Chip, ChipWrap, Field, Group, Header, Ico, KindIcon, PrimaryBtn, Row, Screen, SectionLabel, ShowMore } from '../ui/kit';
import { Text } from '../ui/text';
import { txt } from '../ui/textStyles';
import { C, space } from '../ui/theme';
import { PersonAvatar } from '../ui/UserChip';
import { usePerson } from '../ui/usePerson';

const PEOPLE_STEP = 25;

/**
 * A request is a record of asking (ADR-007, ADR-020): who, for what, by
 * when. It asks for exactly what its button belonged to (params `what` and
 * `kindId`); another kind is asked for from its own step.
 */
export function AskSomeone(ctx: Ctx) {
  const v = usePassage(ctx);
  const what: 'record' | 'review' = ctx.params['what'] === 'record' ? 'record' : 'review';
  const kindId = what === 'review' ? ctx.params['kindId'] : undefined;
  const me = ctx.session.actorId;
  const look = usePerson();
  const [mode, setMode] = useState<'team' | 'outside'>('team');
  const [who, setWho] = useState<string | null>(null);
  const link = useReviewLink(ctx);
  const [note, setNote] = useState('');
  const [noteHash, setNoteHash] = useState<string | null>(null);
  const [questions, setQuestions] = useState<QuestionSpec[]>([]);
  const [othersShown, setOthersShown] = useState(PEOPLE_STEP);
  const [busy, setBusy] = useState(false);
  const vState = v?.state;
  const vLanguageId = v?.languageId;
  const orgState = ctx.org.state;
  const lines = ctx.language.lines;
  const candidates = useMemo(() => (vState && vLanguageId !== undefined ? askCandidates(vState, orgState, { languageId: vLanguageId, what, ...(kindId ? { kindId } : {}), me, lines }) : []),
    [vState, vLanguageId, orgState, what, kindId, me, lines]);
  if (!v) return <Missing ctx={ctx} id="ask_someone" />;
  if (what === 'review' && !kindId) {
    return <Missing ctx={ctx} id="ask_someone" crumbsOf={v} text={t('passage.ask.fromItsStep')} />;
  }

  const kind = kindId ? v.kind(kindId) : undefined;
  const picks: AskPicks = { mode, who };
  const model = askModel({ v, org: ctx.org.state, me, name: ctx.name, what, kindId, candidates, picks, lines });
  // The check's team (decision 91): everyone on it gets the request, and it is the first choice.
  const { isRecord, check, title, usual, others, team, teamPeople, chosen, asked, outside, ready } = model;

  // From a version's Ask for review: the check hears that version (docs/decisions/2026-12-02-ask-for-review-on-any-version.md).
  const takeId = what === 'review' ? ctx.params['takeId'] : undefined;
  // Someone without the app gets a review link: made on the server, then shared from here in the person's own messages.
  const mayLink = ctx.session.can('review') || ctx.session.can('translate');
  const message = link.messageOf(v, note);

  const send = async () => {
    if (!ready) return;
    if (outside) return link.made ? link.share(message) : link.make(v, model, takeId);
    setBusy(true);
    const ok = await perform(ctx, (c) => c.ask({ ...askInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId: v.unitId, what, model, note, noteHash, questions }), ...(takeId ? { takeId } : {}) }),
    askDoneText(model, ctx.language.online === false));
    setBusy(false);
    if (ok) ctx.go('passage_record', { unitId: v.unitId, languageId: v.languageId, asked: String(Date.now()) });
  };
  const personRow = (c: { profileId: string; sub: string }, last: boolean) => {
    const on = who === c.profileId;
    return (
      <HelpRow key={c.profileId} of="ask.person">
        <Row testID={`ask-person-${c.profileId}`} leading={<PersonAvatar look={look(c.profileId)} size={36} />} label={ctx.name(c.profileId)} sub={c.sub}
          help={t('passage.ask.personHelp')} onPress={() => setWho(c.profileId)} last={last} role="radio" selected={on}
          right={<View style={[styles.radio, on && { backgroundColor: C.primary, borderColor: C.primary }]}>{on ? <Ico name="check" size={14} color={C.white} strokeWidth={3} /> : null}</View>} />
      </HelpRow>
    );
  };

  return (
    <Screen header={<Header title={title} sub={`${v.title} · ${v.language}`} onBack={ctx.back} close />}
      footer={outside && link.made
        ? <PrimaryBtn label={t('passage.ask.shareLink')} icon="share" help={t('passage.ask.shareMessageHelp')} onPress={() => void send()} />
        : <PrimaryBtn label={model.buttonLabel} help={outside ? t('passage.ask.makeLinkHelp') : t('passage.ask.sendHelp')} disabled={!ready}
          busy={busy || link.making} {...(outside ? { busyLabel: t('passage.ask.makingLink') } : {})} onPress={() => void send()} />}>
      <Card style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {kindId ? <KindIcon kindId={kindId} size={44} /> : <View style={[styles.roundTile, { width: 44, height: 44, borderRadius: 14, backgroundColor: C.light }]}><Ico name="mic" size={22} color={C.primary} /></View>}
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={txt.h3}>{isRecord ? (v.p.recorded ? t('passage.else.newVersion') : t('passage.ask.recordIt')) : check}</Text>
          <Text style={txt.xs}>{isRecord ? t('passage.ask.recordSub') : kind?.description}</Text>
        </View>
      </Card>

      <SectionLabel label={t('passage.ask.who')} />
      {!isRecord && mayLink ? (
        <ChipWrap>
          <Chip label={t('passage.ask.onTeam')} on={mode === 'team'} help={t('passage.ask.onTeamHelp')} onPress={() => setMode('team')} />
          <Chip label={t('passage.ask.withoutApp')} on={mode === 'outside'} help={t('passage.ask.withoutAppHelp')} onPress={() => setMode('outside')} />
        </ChipWrap>
      ) : null}
      {!outside ? (
        <Group>
          {team ? (
            <Row testID="ask-team" leading={<Faces people={teamPeople} size={30} />} sub={teamPeople.map((id) => ctx.name(id)).join(t('admin.list.separator'))}
              label={t('checks.theTeam', { check })} help={t('passage.ask.teamHelp')} onPress={() => setWho(TEAM)} role="radio" selected={chosen === TEAM}
              right={<View style={[styles.radio, chosen === TEAM && { backgroundColor: C.primary, borderColor: C.primary }]}>{chosen === TEAM ? <Ico name="check" size={14} color={C.white} strokeWidth={3} /> : null}</View>} />
          ) : null}
          {usual.length > 0 && !team ? <View style={styles.groupHead}><Label text={check || t('passage.ask.usuallyDoesThis')} color={C.primary} /></View> : null}
          {usual.map((c, i) => personRow(c, i === usual.length - 1 && others.length === 0))}
          {others.length > 0 && (usual.length > 0 || team) ? <View style={[styles.groupHead, styles.topBorder]}><Label text={t('checks.everyoneElse')} /></View> : null}
          {others.slice(0, othersShown).map((c, i) => personRow(c, i === Math.min(others.length, othersShown) - 1))}
          {others.length > othersShown ? (
            <View style={{ padding: space.md }}>
              <ShowMore remaining={others.length - othersShown} step={PEOPLE_STEP} onMore={() => setOthersShown((n) => n + PEOPLE_STEP)} />
            </View>
          ) : null}
          {candidates.length === 0 ? (
            <Text style={[txt.smMuted, { padding: space.lg }]}>{t('passage.ask.nobody')}</Text>
          ) : null}
        </Group>
      ) : (
        <>
          <AskByLink model={model} picks={link.picks} onPick={link.pick} words={note} onWords={setNote} message={message} />
          <OpenLinks ctx={ctx} v={v} madeId={link.madeId} onClosed={link.closed} />
        </>
      )}

      {/* The link's page shows neither a voice note nor questions of the sharer's own, so a link offers none. */}
      {outside ? null : (
        <>
          <SectionLabel label={t('passage.ask.directions')} />
          <VoiceNote ctx={ctx} label={isRecord ? t('passage.ask.sayKeepInMind') : t('passage.ask.sayListenFor')} hash={noteHash} onChange={setNoteHash} />
          <Field help={t('help.stock.typeNote')} value={note} onChangeText={setNote} placeholder={t('passage.ask.orTypeThem')} multiline />
          {!isRecord ? <TheyAnswer asked={asked} questions={questions} setQuestions={setQuestions}
            {...(kindId && ctx.session.can('manage_flows') ? { check: { name: model.check, open: () => ctx.go('check_editor', { languageId: v.languageId, kindId, part: 'questions' }) } } : {})} /> : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  topBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  roundTile: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  groupHead: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' }
});

export const contracts = contractsFor('ask_someone');

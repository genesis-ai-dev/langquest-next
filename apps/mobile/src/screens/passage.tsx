// The passage record and what hangs off it. Ports the UX demo's
// `screens/passage.tsx`: PassageRecordScreen (passage_record),
// VersionDetailScreen (version_detail), ReviewDetailScreen (review_detail)
// and AskSomeoneScreen (ask_someone).
// Requirements CORE-1..11, REC-1..10, ASK-1..5; ADR-005, 007, 012, 013, 014,
// 015, 016, 020, 021, 029, 030 (the path top to bottom: passage/path.tsx).
// Everything shown is derived from the event log
// (core derivePassage and friends); every change is a core command through
// ctx.act, with Undo where the demo offers it.
// Feedback said only aloud is heard before the version is kept as it is:
// "Keep it, say why" waits while it cannot be heard on this device (LAN-317,
// docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md).
import { EarlierNote, EarlierSections } from '../breakup/earlier';
import { isEarlierSection } from '../breakup/earlierSections';
import { Faces } from '../checks/parts';
import { checkName, stepTitle } from '../flows/kindsModel';
import {
  newCommandId, canDeleteVersion, checkPeople, draftsBy, languageName, recordTimeline, type FlowStepStatus, type KindStatus,
  type PassageNote, type QuestionSpec
} from '@langquest-next/core';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useHardwareBack } from '../ui/useHardwareBack';
import { useLasting } from '../ui/useLasting';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import type { ScreenId } from '../shell/flow';
import { t } from '../i18n';
import {
  Banner, Card, Chip, ChipWrap, Disclosure, Field, GhostBtn, Group, Header, Ico, IconBtn, KindIcon, NoteCard, PrimaryBtn, QuietLinks,
  ReasonSheet, Row, Screen, SectionLabel, Sheet, ShowMore, SmallBtn, StateMark, type IconName
} from '../ui/kit';
import { txt } from '../ui/textStyles';
import { shareText } from '../ui/share';
import {
  anchorLabel, askCandidates, channelLabel, describeEntry, gridKindIds, guestMessage, nobodyElseReviews, reviewMark, sendTargetLabel,
  versionReviewsSummary, type RowAction
} from '../passage/recordTextModel';
import { PassagePath } from '../passage/path';
import { parseReportLink } from '../passage/reportLinkModel';
import { TheyAnswer } from '../passage/askParts';
import { askInput, askDoneText, askModel, TEAM, type AskPicks } from '../passage/askModel';
import { changeNoteText, notesSummary, termLabel, termsTiedSummary, versionDetailModel, versionFor } from '../passage/reviewModel';
import { overrideInput, skipInput, undoneText } from '../passage/recordInputsModel';
import { AskVersionPage } from '../passage/askVersion';
import { deleteVersion } from '../passage/deleteVersion';
import { deletesAny } from '../passage/versionsModel';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { cardDurations } from '../recording/workspaceModel';
import { mmss, totalMs } from '../recording/model';
import { VersionRecording } from '../passage/versionParts';
import { useVersesHeld } from '../passage/useVerses';
import { pathSteps, teamSteps, type PathStep, type TeamStep } from '../passage/pathModel';
import {
  heldAtCheckpoint, mainMove, passageNoteFor, noStudyLine, recordAskLine, recordCan, recordModel, recordPathInput, rowMove, sentText, stepMove, stepSheet, studyPathInfo,
  teamStepsOpen, usualTargets, waitingOnAnswer, type RecordMove
} from '../passage/recordModel';
import { clipSeconds } from '../audio/clipTime';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { HelpBadge, HelpRow } from '../helpMode/helpBadge';
import { requestIsMine, sendToInput, teamNameIn } from '../passage/sendTarget';
import { feedbackSource, kindInSentence, outcomeText, passageCrumbs, versionTitle, viaText, when } from '../passage/passageView';
import { usePassage } from '../passage/usePassage';
import { PassageOfflineBar } from '../sync/offline';
import { PassageKeyMarks } from '../keyTerms/KeyMarks';
import { Authored, ReportFlag } from '../moderation/reportSheet';
import { authoredText, recordTarget } from '../moderation/reportTargets';
import { useReviewDrafts } from '../reviewing/useReviewDrafts';
import { UsedLine } from '../sources/used';
import { contractsFor } from '../shell/screenContracts';
import { originWords } from '../nearby/nearbyHistoryModel';
import { useNearbyHistory } from '../nearby/useNearbyHistory';
import { usePassageGuide, useStudyGuide } from '../study/useStudyGuides';
import { studyProgress } from '../study/progress';
import { C, radius, space, TINT, withAlpha } from '../ui/theme';
import { PersonAvatar } from '../ui/UserChip';
import { usePerson } from '../ui/usePerson';
import { ClipPlayer } from '../audio/clipPlayer';
import { VoiceNote } from '../recording/voiceNote';
import { newId, perform } from '../passage/passageCommands';
import { mainHelp, overrideReasons, skipReasons, voiceFor } from '../passage/recordHelp';
import { AddNoteSheet, FeedbackPill, KindActionRow, Label, Missing, NotePill, PlayRow, RecordAskLine } from '../passage/recordParts';
import { HISTORY_STEP, RecordVersionsPage } from '../passage/RecordVersionsPage';
import { RecordElsePage } from '../passage/RecordElsePage';
import { RecordAskPage } from '../passage/RecordAskPage';
import { ReviewDetailPage } from '../passage/ReviewDetailPage';

// ---- shared plumbing -----------------------------------------------------------------

// The record's commands, help lines and small parts are in passage/ (passageCommands.ts, recordHelp.tsx,
// recordParts.tsx); its pages other than the path are passage/Record*Page.tsx, its grid passage/ReviewGrid.tsx.

const PEOPLE_STEP = 25;
/** iOS will not present a sheet while another is still sliding away. */
const SHEET_GAP_MS = 400;
/** How long a passage's guide is waited for before the path says so: one on this device comes sooner. */
const GUIDE_WAIT_SHOWN_MS = 800;

// ---- passage_record ------------------------------------------------------------------

/**
 * A passage as Ryder drew it (decision 71, demo ADR-033): the recording's own
 * steps numbered top to bottom, the lit one in a card, the team's checks
 * numbered on down the same line, and one main button for this person's next step.
 * Everything else is one labelled tap away: "Something else?" (a page of the
 * other ways forward) and "Versions and history" (a page of the person's
 * drafts and every published version to work on freely, then the full
 * record, decisions.md 83). With several drafts, Record opens that page to
 * pick one. Done asks for the next check before coming back here
 * (decision 127).
 */
export function PassageRecord(ctx: Ctx) {
  const v = usePassage(ctx);
  const [openStepId, setOpenStepId] = useState<string | null>(null);
  const [skipping, setSkipping] = useState<{ kindId: string; stepId: string } | null>(null);
  const [overriding, setOverriding] = useState<string | null>(null);
  const [noting, setNoting] = useState<null | 'note' | 'say'>(null);
  // The record's pages: the path, "Something else?", asking for the next check, and every version (decisions.md 83).
  // Done asks for the next check itself (decision 127), so the record opens on the path after it.
  const [page, setPage] = useState<'path' | 'else' | 'ask' | 'versions'>('path');
  // Opened to pick, the Versions page asks which draft, and a tap on one opens it (UI audit, finding 89).
  const [picking, setPicking] = useState(false);
  // Asking someone comes back to the path, where the request shows, even when it started from "Something else?".
  const askedParam = ctx.params['asked'];
  useEffect(() => { if (askedParam) setPage('path'); }, [askedParam]);
  // Done's "Someone else" (decision 127): the version is on the record; choosing who to ask opens from here.
  const askSomeoneParam = ctx.params['askSomeone'];
  const goRef = useRef(ctx.go);
  goRef.current = ctx.go;
  useEffect(() => {
    if (askSomeoneParam && v) goRef.current('ask_someone', { unitId: v.unitId, languageId: v.languageId, what: 'review', kindId: askSomeoneParam });
  }, [askSomeoneParam]); // eslint-disable-line react-hooks/exhaustive-deps -- once per arrival with the param; v is new on every draw
  // Done's "Do the … check" when nobody else could do it (decisions.md 178): the version is on the record; its check opens from here.
  const checkNowParam = ctx.params['checkNow'];
  useEffect(() => {
    if (checkNowParam && v) goRef.current(v.kind(checkNowParam).produces ? 'back_translation' : 'review_capture', { unitId: v.unitId, languageId: v.languageId, kindId: checkNowParam });
  }, [checkNowParam]); // eslint-disable-line react-hooks/exhaustive-deps -- once per arrival with the param; v is new on every draw
  // A report's Open (UI audit, finding 113): the reported version or review opens from here, so Back leads to its passage.
  // The passage may still be loading when the param arrives: wait for it, then open once.
  const reportedParam = ctx.params['reported'];
  const reportedOpened = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!reportedParam || !v || reportedOpened.current === reportedParam) return;
    reportedOpened.current = reportedParam;
    const link = parseReportLink(reportedParam);
    const at = { unitId: v.unitId, languageId: v.languageId };
    if (link?.kind === 'version') goRef.current('version_detail', { ...at, takeId: link.id });
    else if (link?.kind === 'review') goRef.current('review_detail', { ...at, reviewId: link.id });
  }, [reportedParam, !!v]); // eslint-disable-line react-hooks/exhaustive-deps -- once per arrival with the param; v is new on every draw
  // The version Ask for review was tapped on (docs/decisions/2026-12-02-ask-for-review-on-any-version.md): the ask page is about it.
  const [askTakeId, setAskTakeId] = useState<string | null>(null);
  useHardwareBack(page !== 'path', () => { if (page === 'ask' && askTakeId) { setAskTakeId(null); setPage('versions'); } else setPage('path'); });
  const [historyShown, setHistoryShown] = useState(HISTORY_STEP);
  // Which of the checks that happen next the ask page sends (decision 91): the first, unless another is picked.
  const [askKindId, setAskKindId] = useState<string | null>(null);
  // Questions added on the ask page, sent with the request (as Someone else can).
  const [askQuestions, setAskQuestions] = useState<QuestionSpec[]>([]);
  const vState = v?.state;
  const vp = v?.p;
  const vLanguageId = v?.languageId;
  const timeline = useMemo(() => (vState && vp ? recordTimeline(vState, vp) : []), [vState, vp]);
  // An entry still held for a teammate here, and not on the server, says which phone it came from (docs/nearby-sync-plan.md 5.8).
  const cameFrom = useNearbyHistory(ctx);
  const came = (by: string, hlc: string) => {
    const o = cameFrom(by, hlc);
    const words = originWords(o);
    return words ? t(words, { name: o?.from ? ctx.name(o.from) : '' }) : null;
  };
  const { guide, wait: guideWait, missing: noGuideIn } = usePassageGuide(ctx, v?.unitId);
  const saysGuideWait = useLasting(guideWait !== null, GUIDE_WAIT_SHOWN_MS);
  const study = useMemo(() => (vState && vp && guide ? studyProgress(vState, vp, guide) : null), [vState, vp, guide]);
  // No guide here in the guide languages the team chose: one short line says so, where Study would be (LAN-383).
  const noStudy = noStudyLine(study, noGuideIn);
  const versesHeld = useVersesHeld(ctx, v?.state, v?.unitId);
  const me = ctx.session.actorId;
  // A review kept on this phone and not sent: its check's button says Continue (decision 127).
  const flowKinds = useMemo(() => (vp ? vp.flow.steps.flatMap((st) => st.kindIds) : []), [vp]);
  const reviewDrafts = useReviewDrafts(me, vLanguageId, v?.unitId, flowKinds);
  const isAuthor = !!v?.p.latest && v.p.latest.by === me;
  // The version's author asks for its next check (demo ADR-034), and so does a lead who hands out work but does
  // not review, who otherwise had no main button at all (UI audit, finding 90). Reviewers keep "Do the check".
  const asker = isAuthor || (ctx.session.can('assign_work') && !ctx.session.can('review'));
  // Where each of the flow's kinds usually goes; only its author sends a version on (ADR-029).
  const orgState = ctx.org.state;
  const lines = ctx.language.lines;
  const targets = useMemo(
    () => (vState && vp && vLanguageId !== undefined ? usualTargets(vState, orgState, { p: vp, languageId: vLanguageId, me, asker, lines }) : {}),
    [vState, vLanguageId, vp, orgState, me, asker, lines]
  );
  // Nobody else here could check it: its author's own review leads (decisions.md 178).
  const alone = useMemo(() => !!vState && vLanguageId !== undefined && nobodyElseReviews(vState, orgState, { languageId: vLanguageId, me, lines }),
    [vState, vLanguageId, orgState, me, lines]);
  if (!v) return <Missing ctx={ctx} id="passage_record" />;

  const { p, kinds, unitId, languageId } = v;
  // A check's one name on every screen (decision 91): "Peer check", in a sentence "the peer check".
  const nameOf = (kindId: string) => checkName(kindId, kinds);
  const s = ctx.session;
  const can = recordCan(s);
  const params = { unitId, languageId };
  const mine = requestIsMine(v.state, me);
  const teamName = teamNameIn(v.state);
  // A person may keep several drafts (decisions.md 83): with more than one, Record opens Versions to pick.
  const myDrafts = draftsBy(p, me);
  const recordOrPick = () => { if (myDrafts.length > 1) { setPicking(true); setPage('versions'); } else go('workspace'); };
  const openStep = openStepId ? p.steps.find((st) => st.step.id === openStepId) : undefined;
  const anchor = (n: PassageNote) => anchorLabel(n, { state: v.state, p, guide });
  const describe = (e: (typeof timeline)[number]) => describeEntry(e, { p, kinds, name: ctx.name, anchor, guide, hidden: (id) => id !== me && ctx.blocks.has(id) });

  const go = (to: ScreenId, extra: Record<string, string> = {}) => {
    setOpenStepId(null);
    ctx.go(to, { ...params, ...extra });
  };
  /** Close the step sheet first; a second sheet waits until it has gone. */
  const afterSheet = (fn: () => void) => {
    if (!openStepId) return fn();
    setOpenStepId(null);
    setTimeout(fn, SHEET_GAP_MS);
  };
  /** One tap: the kind goes to whoever usually does it, with Undo (ADR-029). */
  const sendTo = (kindId: string, questions: QuestionSpec[] = [], takeId?: string) => {
    const target = targets[kindId];
    if (!target) return go('ask_someone', { what: 'review', kindId, ...(takeId ? { takeId } : {}) });
    setOpenStepId(null);
    const label = sendTargetLabel(target, ctx.name);
    void perform(ctx, (c) => c.ask({ ...sendToInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId, kindId, target }), ...(questions.length ? { questions } : {}), ...(takeId ? { takeId } : {}) }),
      sentText(target, label, ctx.language.online === false));
  };
  /** Carry out a move the record's models decided (recordModel.ts `RecordMove`). */
  const doMove = (mv: RecordMove) => {
    if (mv.id === 'go') go(mv.to, mv.extra);
    else if (mv.id === 'recordOrPick') recordOrPick();
    else setPage('ask');
  };
  const onRowAction = (a: RowAction, k: KindStatus, step: FlowStepStatus, askedMe: boolean) => {
    const mv = rowMove(a, k, { produces: !!v.kind(k.kindId).produces, stepId: step.step.id, askedMe });
    if (!mv) return;
    if (mv.id === 'send') sendTo(mv.kindId);
    else if (mv.id === 'skip') afterSheet(() => setSkipping({ kindId: mv.kindId, stepId: mv.stepId }));
    else if (mv.id === 'undoReview') takeBackReview(mv.reviewId);
    else doMove(mv);
  };
  const sheetOf = (step: FlowStepStatus) => stepSheet({ p, kinds, kind: v.kind, step, can, isAuthor, me, mine, name: ctx.name, teamName, targets, alone });
  const undoFromHistory = (departureId: string, type: string) => void perform(ctx, (c) => c.undoDeparture({ commandId: newCommandId(ctx.session.actorId, newId()), departureId }), undoneText(type));
  const withdraw = (requestId: string) => void perform(ctx, (c) => c.withdrawRequest({ commandId: newCommandId(ctx.session.actorId, newId()), requestId }), t('passage.page.withdrawn'));
  /** Your own review or note, taken back (decisions.md 111): the check is open again, the note gone. */
  const takeBackReview = (reviewId: string) => void perform(ctx, (c) => c.withdrawReviews({ commandId: newCommandId(ctx.session.actorId, newId()), reviewIds: [reviewId] }), t('common.undone'));
  const takeBackNote = (noteId: string) => void perform(ctx, (c) => c.withdrawNote({ commandId: newCommandId(ctx.session.actorId, newId()), noteId }), t('common.undone'));

  // ---- the path ----
  const latestSeconds = p.latest ? clipSeconds(v.state, p.latest.cardHashes) : 0;
  const pathInput = recordPathInput({
    p, kinds, me, name: ctx.name, teamName,
    study: studyPathInfo(study),
    latestSeconds,
    latestVerses: p.latest ? versesHeld(p.latest.cardHashes) : null,
    language: languageName(ctx.org.state, languageId)
  });
  const steps = pathSteps(pathInput);
  const team = teamSteps(pathInput);
  const lit = steps.find((st) => st.state === 'current');

  // An earlier section (decision 80) is kept to be heard, not worked on.
  const earlierHere = isEarlierSection(ctx.language.state, unitId);
  // The main button, and the next check for asking (after publishing, or later from the button).
  const model = recordModel({ p, kinds, kind: v.kind, me, can, steps, mine, asker, askKindId, isAuthor, earlier: earlierHere, alone, reviewDrafts });
  const { answersMine, feedbackReview, myDraft, nextKinds, nextKind } = model;
  const nextTarget = nextKind ? targets[nextKind.kindId] : undefined;
  const m = model.main;
  const main: { label: string; icon: IconName; help: string; onPress: () => void } | null = !m ? null : {
    label: m.label, icon: m.icon, help: mainHelp(m), onPress: () => doMove(mainMove(m))
  };

  const onStep = (st: PathStep): (() => void) | undefined => {
    const mv = stepMove(st, { p, can, earlier: earlierHere, feedbackReview });
    return mv ? () => doMove(mv) : undefined;
  };
  const canAct = teamStepsOpen(can, p);
  const onTeamStep = (step: TeamStep): (() => void) | undefined => (canAct && !earlierHere ? () => setOpenStepId(step.stepId) : undefined);
  const passageNote = passageNoteFor(p, me);
  // The latest version can be heard on the passage itself, by anyone who may see it, not only through Record (LAN-128).
  const listen = p.latest ? (
    <ClipPlayer language={ctx.language} hashes={p.latest.cardHashes} title={versionTitle(p.latest.n)} bare />
  ) : null;
  // Who records it, on the Record step, as each check shows its people (docs/decisions/2026-12-16-the-record-step-shows-who-records-it.md).
  const askLine = recordAskLine(p, { can, earlier: earlierHere });
  const extraFor = (st: PathStep): ReactNode => {
    if (st.kind === 'record' && askLine) {
      const ask = <RecordAskLine ctx={ctx} people={askLine.people} teams={askLine.teams} onPress={() => go('ask_someone', { what: 'record' })} />;
      const note = st.state === 'current' && passageNote ? <NotePill ctx={ctx} note={passageNote} /> : null;
      return note ? <View style={{ gap: space.sm }}>{ask}{note}</View> : ask;
    }
    if (st.kind === 'record' && listen) {
      const note = st.state === 'current' && passageNote ? <NotePill ctx={ctx} note={passageNote} /> : null;
      return note ? <View style={{ gap: space.sm }}>{listen}{note}</View> : listen;
    }
    if (st.state !== 'current') return null;
    if (st.kind === 'record' && passageNote) return <NotePill ctx={ctx} note={passageNote} />;
    if (st.kind === 'feedback' && st.review) return <FeedbackPill ctx={ctx} review={st.review} />;
    return null;
  };
  const gridIds = gridKindIds(p);

  const openSheet = openStep ? sheetOf(openStep) : undefined;
  const sheets = (
    <>
      {openSheet && openStep ? (
        <Sheet visible title={openSheet.title} sub={openSheet.sub || undefined} onClose={() => setOpenStepId(null)}>
          <Group>{openSheet.rows.map((row, i) => (
            <HelpRow key={row.status.kindId} of="passage.stepCheck">
              <KindActionRow row={row} step={openStep} first={i === 0} compact={false}
                onAction={onRowAction} onMore={() => setOpenStepId(openStep.step.id)} />
            </HelpRow>
          ))}</Group>
          {openSheet.movePast ? (
            <GhostBtn label={t('passage.page.movePastThis')} tone="red" help={t('passage.page.movePastHelp')} onPress={() => afterSheet(() => setOverriding(openStep.step.id))} />
          ) : null}
        </Sheet>
      ) : null}
      {skipping ? (
        <ReasonSheet visible title={t('passage.page.skip.title', { kind: nameOf(skipping.kindId) })}
          sub={t('passage.page.skip.sub')}
          quickReasons={skipReasons()} confirmLabel={t('passage.page.skip.confirm')} voice={voiceFor(ctx)} onClose={() => setSkipping(null)}
          onConfirm={(r) => {
            const { kindId, stepId } = skipping;
            setSkipping(null);
            void perform(ctx, (c) => c.depart(skipInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId, kindId, stepId, reason: r })),
              t('passage.page.skip.done', { kind: nameOf(kindId) }));
          }} />
      ) : null}
      {overriding ? (
        <ReasonSheet visible title={t('passage.page.override.title')} tone="red"
          sub={t('passage.page.override.sub')}
          quickReasons={overrideReasons()} confirmLabel={t('passage.page.override.confirm')} voice={voiceFor(ctx)} onClose={() => setOverriding(null)}
          onConfirm={(r) => {
            const stepId = overriding;
            setOverriding(null);
            void perform(ctx, (c) => c.depart(overrideInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId, stepId, reason: r })),
              t('passage.page.override.done'));
          }} />
      ) : null}
      {noting ? <AddNoteSheet ctx={ctx} v={v} say={noting === 'say'} onClose={() => setNoting(null)} /> : null}
    </>
  );

  // ---- Something else? (demo a-else) ----
  if (page === 'else') {
    return <RecordElsePage v={v} page={page} setPage={setPage} p={p} kinds={kinds} can={can} answersMine={answersMine} myDraft={myDraft}
      isAuthor={isAuthor} alone={alone} canAct={canAct} setSkipping={setSkipping} setOverriding={setOverriding} setNoting={setNoting}
      doMove={doMove} go={go} sheets={sheets} lit={lit} />;
  }

  // ---- Ask for review on one version (docs/decisions/2026-12-02-ask-for-review-on-any-version.md) ----
  const askVersion = page === 'ask' && askTakeId ? p.versions.find((x) => x.takeId === askTakeId) : undefined;
  if (askVersion) {
    const back = () => { setAskTakeId(null); setPage('versions'); };
    return (
      <>
        <AskVersionPage ctx={ctx} v={v} version={askVersion} targets={targets} onClose={back}
          send={(kindId, questions) => { back(); sendTo(kindId, questions, askVersion.takeId); }}
          someoneElse={(kindId) => { back(); go('ask_someone', { what: 'review', kindId, takeId: askVersion.takeId }); }} />
        {sheets}
      </>
    );
  }

  // ---- Ask for a check (demo a-ask; decision 91: each check with its people). Done asks in its own tap (decision 127). ----
  if (page === 'ask') {
    return <RecordAskPage ctx={ctx} v={v} page={page} setPage={setPage} p={p} kinds={kinds} can={can} nextKind={nextKind}
      nextKinds={nextKinds} go={go} sheets={sheets} nextTarget={nextTarget} sendTo={sendTo} askQuestions={askQuestions}
      setAskQuestions={setAskQuestions} me={me} setAskKindId={setAskKindId} targets={targets} />;
  }

  // ---- every version (decisions.md 83): drafts, published versions, then the history ----
  if (page === 'versions') {
    return <RecordVersionsPage ctx={ctx} v={v} setPage={setPage} p={p} can={can} asker={asker} picking={picking} doMove={doMove} go={go}
      sheets={sheets} me={me} study={study} unitId={unitId} languageId={languageId} gridIds={gridIds} timeline={timeline}
      historyShown={historyShown} setHistoryShown={setHistoryShown} describe={describe} s={s} undoFromHistory={undoFromHistory}
      withdraw={withdraw} takeBackReview={takeBackReview} takeBackNote={takeBackNote} came={came} setAskTakeId={setAskTakeId} />;
  }

  // ---- the path ----
  const waiting = waitingOnAnswer({ p, kinds, answersMine, name: ctx.name });
  const held = earlierHere ? undefined : heldAtCheckpoint(p, can, !!main);
  const footer = (
    <View style={{ gap: space.xs }}>
      {main ? <PrimaryBtn label={main.label} icon={main.icon} help={main.help} onPress={main.onPress} /> : null}
      <QuietLinks items={[
        { label: t('passage.else.title'), icon: 'help', help: t('passage.page.elseHelp'), onPress: () => setPage('else') },
        { label: t('passage.page.history'), icon: 'list', help: t('passage.page.historyHelp'), onPress: () => { setPicking(false); setPage('versions'); } }
      ]} />
    </View>
  );
  return (
    <Screen page={page} header={<Header title={v.title} sub={v.language} onBack={ctx.back} />} footer={footer}>
      {/* Whether this passage comes along without a connection, and the button that takes it along, first (decisions.md 61, 166). */}
      <PassageOfflineBar ctx={ctx} unitId={unitId} />
      {/* A key word here has a new word, said after the newest version (docs/decisions/2026-12-02-key-word-change-flags.md). */}
      <PassageKeyMarks ctx={ctx} v={v} {...(can.record ? { onRecord: recordOrPick } : {})} />
      {waiting ? <Text style={[txt.sm, { color: TINT.amberText }]}>{waiting}</Text> : null}
      {held ? (
        <View style={{ gap: space.sm }}>
          <Banner icon="lock" tone="amber" title={t('passage.page.heldAt', { check: kindInSentence(stepTitle(held.step.kindIds, kinds)) })} />
          <View style={{ alignSelf: 'flex-start' }}>
            <SmallBtn label={t('passage.page.movePastThis')} icon="lock" help={t('passage.page.movePastHelp')} onPress={() => setOverriding(held.step.id)} />
          </View>
        </View>
      ) : null}
      <EarlierNote ctx={ctx} unitId={unitId} languageId={languageId} />
      {/* A guide that has not come yet, where its steps will be: without this the passage looks as if it had none. */}
      {saysGuideWait ? (
        <View testID="path-guide-wait" style={styles.guideWait}>
          <Ico name="star" size={18} color={C.muted} />
          <Text style={[txt.smMuted, { flexShrink: 1 }]}>{guideWait === 'connection' ? t('passage.path.connectForGuides') : t('getReady.helps.lookingForGuides')}</Text>
        </View>
      ) : noStudy ? (
        <View testID="path-no-study" style={styles.guideWait}>
          <Ico name="star" size={18} color={C.muted} />
          <Text style={[txt.smMuted, { flexShrink: 1 }]}>{noStudy}</Text>
        </View>
      ) : null}
      <PassagePath ctx={ctx} steps={steps} team={team} peopleOf={(kindId) => checkPeople(v.state, kindId)} onStep={onStep} onTeamStep={onTeamStep} extraFor={extraFor} />
      <EarlierSections ctx={ctx} unitId={unitId} languageId={languageId} />
      {sheets}
    </Screen>
  );
}

// ---- version_detail (REC-9) --------------------------------------------------------------

/**
 * One version: what changed and why, its takes, the key terms tied to it,
 * its reviews and notes. Its footer edits it into a new draft, and deletes
 * it while it is the person's latest and nobody has checked it (LAN-83).
 */
export function VersionDetail(ctx: Ctx) {
  const v = usePassage(ctx);
  const guide = useStudyGuide(ctx, v?.unitId);
  // Deleting the version asks first (LAN-83).
  const [asking, setAsking] = useState(false);
  if (!v) return <Missing ctx={ctx} id="version_detail" />;
  const { p, unitId, languageId } = v;
  const version = versionFor(p, ctx.params['takeId']);
  if (!version) return <Missing ctx={ctx} id="version_detail" crumbsOf={v} text={t('passage.version.nothingRecorded')} />;
  const { title, reviews, prompted, terms, notes } = versionDetailModel(v, version);
  // A deleted version opens as what it was, with when and by whom it was deleted (LAN-83).
  const gone = p.deletedVersions.find((x) => x.takeId === version.takeId);
  const key = (part: string) => `version:${unitId}:${languageId}:${version.takeId}:${part}`;
  const params = { unitId, languageId };
  const canEdit = recordCan(ctx.session).record;
  const deletable = canEdit && canDeleteVersion(p, version.takeId, ctx.session.actorId, deletesAny(ctx.session));
  const durations = cardDurations(v.state, unitId);
  const footer = canEdit ? (
    <View style={styles.versionFooter}>
      <View style={{ flex: 1 }}>
        <PrimaryBtn label={t('common.edit')} icon="edit" help={t('passage.versions.editVersionHelp')} onPress={() => ctx.go('workspace', { ...params, from: version.takeId })} />
      </View>
      {deletable ? (
        <IconBtn name="trash" label={t('passage.versions.delete', { name: title })} help={t('passage.versions.deleteVersionHelp')} bg={TINT.red} color={TINT.redText}
          onPress={() => setAsking(true)} />
      ) : null}
    </View>
  ) : undefined;
  return (
    <Screen footer={footer} header={<Header title={title} crumbs={passageCrumbs(ctx, v, title)} onBack={ctx.back}
      sub={gone ? `${t('passage.record.entry.versionDeleted', { n: version.n })} · ${ctx.name(gone.deleted.by)} · ${when(gone.deleted.hlc)}` : `${ctx.name(version.by)} · ${when(version.hlc)}`}
      action={<ReportFlag ctx={ctx} target={recordTarget(ctx, 'version', version.takeId, version.by, unitId)} />} />}>
      <Card>
        <Label text={version.n === 1 ? t('passage.version.note') : t('passage.version.whatChanged')} />
        <Authored ctx={ctx} by={version.by}>
          <Text style={txt.body}>{changeNoteText(version)}</Text>
          {version.changeBlobHash ? <PlayRow ctx={ctx} hashes={[version.changeBlobHash]} label={t('passage.version.changeAloud')} /> : null}
        </Authored>
        {prompted.map((r) => (
          <HelpRow key={r.id} of="version.inResponse">
            <InResponseLink label={t('passage.version.inResponseTo', { kind: checkName(r.kindId, v.kinds), who: feedbackSource(r, ctx.name) })}
              onPress={() => ctx.go('review_detail', { ...params, reviewId: r.id })} />
          </HelpRow>
        ))}
      </Card>

      <SectionLabel label={t('passage.version.recording')} />
      <Authored ctx={ctx} by={version.by}>
        <VersionRecording ctx={ctx} state={v.state} unitId={unitId} title={title} hashes={version.cardHashes} />
      </Authored>
      <UsedLine ctx={ctx} state={v.state} subject={{ takeId: version.takeId }} detailsKey={key('used')} />

      {terms.length > 0 || reviews.length > 0 || notes.length > 0 ? <SectionLabel label={t('passage.version.details')} /> : null}
      {terms.length > 0 ? (
        <Disclosure icon="book" title={t('passage.version.keyTerms')}
          summary={termsTiedSummary(terms)}
          {...ctx.details(key('terms'))}>
          {terms.map(({ term, note }, i) => (
            <HelpRow key={term.termId} of="version.term">
              <Row icon="book" label={termLabel(term)} {...(note ? { sub: note } : {})}
                help={t('passage.version.termHelp')}
                onPress={() => ctx.go('key_term_detail', { ...params, termId: term.termId })} last={i === terms.length - 1} />
            </HelpRow>
          ))}
        </Disclosure>
      ) : null}
      {reviews.length > 0 ? (
        <Disclosure icon="chat" title={t('passage.version.reviews')} summary={versionReviewsSummary(reviews, v.kinds)} {...ctx.details(key('reviews'))}>
          {reviews.map((r, i) => {
            const kind = { ...v.kind(r.kindId), name: checkName(r.kindId, v.kinds) };
            return (
              <HelpRow key={r.id} of="version.review">
                <Row leading={kind.produces ? <KindIcon kindId={r.kindId} size={36} /> : <StateMark state={reviewMark(r)} size={24} />}
                  label={`${kind.name} · ${outcomeText(kind, r.outcome)}`} sub={`${feedbackSource(r, ctx.name)} · ${when(r.hlc)} · ${viaText(r, ctx.name)}`}
                  help={t('passage.page.openReviewHelp')}
                  onPress={() => ctx.go('review_detail', { ...params, reviewId: r.id })} last={i === reviews.length - 1} />
              </HelpRow>
            );
          })}
        </Disclosure>
      ) : (
        <Text style={[txt.smMuted, { paddingHorizontal: space.xs }]}>{t('passage.version.noReviews')}</Text>
      )}
      {notes.length > 0 ? (
        <Disclosure icon="note" title={t('passage.version.notes')}
          summary={notesSummary(notes, (by, text) => authoredText(ctx, by, text))} {...ctx.details(key('notes'))}>
          <View style={{ padding: space.md, gap: space.sm }}>
            {notes.map((n) => (
              <HelpRow key={n.id} of="version.note">
                <Authored ctx={ctx} by={n.by}>
                  <NoteCard anchor={anchorLabel(n, { state: v.state, p, guide })} by={ctx.name(n.by)} when={when(n.hlc)}
                    {...(n.text ? { text: n.text } : {})}
                    {...(n.blobHash ? { audio: <PlayRow ctx={ctx} hashes={[n.blobHash]} label={t('common.voiceNote')} /> } : {})}
                    action={<ReportFlag ctx={ctx} target={recordTarget(ctx, 'note', n.id, n.by, unitId)} size={36} />} />
                </Authored>
              </HelpRow>
            ))}
          </View>
        </Disclosure>
      ) : null}
      {deletable ? (
        <ConfirmDelete visible={asking} name={title} sub={t('recording.parts.groupSub', { count: version.cardHashes.length, length: mmss(totalMs(version.cardHashes.map((h) => durations.get(h)))) })}
          onClose={() => setAsking(false)} onConfirm={() => { setAsking(false); deleteVersion(ctx, v, version, ctx.back); }} />
      ) : null}
    </Screen>
  );
}

/** "In response to the peer check from Ana": opens the feedback this version answered. */
function InResponseLink(props: { label: string; onPress: () => void }) {
  const spot = useHelpSpot(props.label, t('passage.version.inResponseHelp'), props.onPress);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="link" style={({ pressed }) => [styles.inlineLink, pressed && { opacity: 0.6 }]}>
      <Ico name="chat" size={16} color={C.primary} />
      <Text style={[txt.link, { flex: 1 }]}>{props.label}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- review_detail (REC-10) --------------------------------------------------------------

/**
 * One review: outcome and source, feedback, answers, what it captured, and
 * the response; the author can answer it (passage/ReviewDetailPage.tsx).
 */
export function ReviewDetail(ctx: Ctx) {
  return <ReviewDetailPage ctx={ctx} />;
}

// ---- ask_someone (ASK-1..5) --------------------------------------------------------------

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
  const [guestName, setGuestName] = useState('');
  const [contact, setContact] = useState('');
  const [channel, setChannel] = useState<'whatsapp' | 'sms'>('whatsapp');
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
  const picks: AskPicks = { mode, who, guestName, contact };
  const guestText = guestMessage({ name: guestName, passage: v.title, language: v.language });
  const model = askModel({ v, org: ctx.org.state, me, name: ctx.name, what, kindId, candidates, picks, lines });
  // The check's team (decision 91): everyone on it gets the request, and it is the first choice.
  const { isRecord, check, title, usual, others, team, teamPeople, chosen, asked, outside, ready } = model;

  const send = async () => {
    if (!ready) return;
    setBusy(true);
    // From a version's Ask for review: the check hears that version (docs/decisions/2026-12-02-ask-for-review-on-any-version.md).
    const takeId = what === 'review' ? ctx.params['takeId'] : undefined;
    const ok = await perform(ctx, (c) => c.ask({ ...askInput({ commandId: newCommandId(ctx.session.actorId, newId()), unitId: v.unitId, what, model, picks, channel, note, noteHash, questions }), ...(takeId ? { takeId } : {}) }),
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
      footer={<PrimaryBtn label={model.buttonLabel}
        help={outside ? t('passage.ask.sendOutsideHelp') : t('passage.ask.sendHelp')} disabled={!ready} busy={busy} onPress={() => void send()} />}>
      <Card style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
        {kindId ? <KindIcon kindId={kindId} size={44} /> : <View style={[styles.roundTile, { width: 44, height: 44, borderRadius: 14, backgroundColor: C.light }]}><Ico name="mic" size={22} color={C.primary} /></View>}
        <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
          <Text style={txt.h3}>{isRecord ? (v.p.recorded ? t('passage.else.newVersion') : t('passage.ask.recordIt')) : check}</Text>
          <Text style={txt.xs}>{isRecord ? t('passage.ask.recordSub') : kind?.description}</Text>
        </View>
      </Card>

      <SectionLabel label={t('passage.ask.who')} />
      {!isRecord ? (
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
        <View style={{ gap: space.sm }}>
          <Field value={guestName} onChangeText={setGuestName} placeholder={t('passage.ask.guestName')} autoCapitalize="words" />
          <View style={styles.btnRow}>
            <Chip label={channelLabel('whatsapp')} on={channel === 'whatsapp'} help={t('passage.ask.whatsappHelp')} onPress={() => setChannel('whatsapp')} />
            <Chip label={channelLabel('sms')} on={channel === 'sms'} help={t('passage.ask.smsHelp')} onPress={() => setChannel('sms')} />
          </View>
          <Field label={t('passage.ask.phoneNeeded')} value={contact} onChangeText={setContact} placeholder={t('passage.ask.phone')} keyboardType="phone-pad" help={t('passage.ask.phoneHelp')} />
          {/* The app sends nothing to someone without it yet: the request is saved on the record, and the message is theirs to send (UI audit, finding 87). */}
          <View style={styles.preview}>
            <Label text={t('passage.ask.sendYourself', { channel: channelLabel(channel) })} color={TINT.greenText} />
            <Text style={txt.sm}>{guestText}</Text>
            <View style={{ alignSelf: 'flex-start' }}>
              <SmallBtn label={t('passage.ask.shareMessage')} icon="share" help={t('passage.ask.shareMessageHelp')} onPress={() => void shareText(guestText).then((r) => {
                if (r === 'copied') ctx.toast(t('reports.field.copied'));
                else if (r === 'failed') ctx.toast(t('org.qr.couldNotShare'), 'problem');
              })} />
            </View>
          </View>
        </View>
      )}

      <SectionLabel label={t('passage.ask.directions')} />
      <VoiceNote ctx={ctx} label={isRecord ? t('passage.ask.sayKeepInMind') : t('passage.ask.sayListenFor')} hash={noteHash} onChange={setNoteHash} />
      <Field value={note} onChangeText={setNote} placeholder={t('passage.ask.orTypeThem')} multiline />

      {!isRecord ? <TheyAnswer asked={asked} questions={questions} setQuestions={setQuestions}
        {...(kindId && ctx.session.can('manage_flows') ? { check: { name: model.check, open: () => ctx.go('check_editor', { languageId: v.languageId, kindId, part: 'questions' }) } } : {})} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  versionFooter: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  guideWait: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  btnRow: { flexDirection: 'row', gap: space.sm },
  topBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: C.border },
  roundTile: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  inlineLink: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 48 },
  groupHead: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.xs },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: C.border, alignItems: 'center', justifyContent: 'center' },
  preview: { backgroundColor: TINT.green, borderRadius: radius.lg, padding: space.md, gap: 6, borderWidth: 1, borderColor: withAlpha(C.green, 0.2) }
});

export const contracts = contractsFor('passage_record', 'version_detail', 'review_detail', 'ask_someone');


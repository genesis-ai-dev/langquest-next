// Doing the work: recording (demo `screens/translate.tsx` WorkspaceScreen,
// flow nodes `workspace` and `back_translation`). REC-W1..6, REV-5, TERM-4;
// ADR-015 (a back translation makes content, it isn't a verdict), ADR-028
// (Publish confirms; the big red record button), ADR-029 (one Help button).
//
// The workspace is the simple redesign's (decision 71; demo ADR-034, ADR-036;
// demo simple/translator.tsx Workspace and Publish): reference on top, the
// recorder below, one divider with five stops (the reference as one line,
// a third, half, two thirds, the recorder as one line), opening at half and
// staying where it was left. The reference takes whatever is attached, one
// chip each: the Bible (play, Back 10 s, a Bible picker, notes on verses and
// moments), the guide, key words (a tile for each, the team's word on it; a tap opens its
// sheet over the recorder, never another screen, so a key word never ends a
// recording, LAN-233, docs/decisions/2026-11-17-key-words-tiles-sheet-in-place.md; a switch there puts the team's words in the
// Bible's text), notes, and everything recorded so far. Playing the Bible while recording pauses the
// microphone and recording resumes when it stops (listen, speak, listen;
// LAN-23). The recorder shows the parts recorded under one card and the
// next part lit; when the passage has verses they are grouped into cards by
// verse, with a space beside each part to tap a verse in (decisions.md 82); the big red button and Done are in the footer, or in
// the recorder's one line. Each part has its own delete, and the card one
// for all; a deleted part's place takes the next part, and with it the
// deleted part's verses, so a part said wrong is said again where it was
// (LAN-83). While the parts are still a version's, the card is named for it. Done is its own screen inside this one, so
// nothing recorded or offered is lost on the way. Parts split by what the
// microphone hears, the room and the voice, with nothing to set (LAN-82).
// The card's ⋯ opens Clean up, which takes background noise out of the
// parts on this phone; the person hears each part both ways and picks, and
// a part kept as recorded wears a grey ear (decision 179). A part with lots
// of background noise wears an orange warning that opens Clean up for it
// alone (decision 181).
// Parts are dragged up and down by a grip (the moved part loses its verses,
// to be labelled again), a mark on the line between two parts opens a place
// there to record into, the parts just recorded are shaded until the next
// recording, and Undo and Redo take back and bring back any change to the
// parts as new events: nothing here offers an Undo that runs out (Caleb,
// 2026-10-16).
//
// Every change persists: each part is kept as the draft on the record, so
// nothing is lost if you leave; the saved mark in the header turns from a
// spinner to a check as each part is kept (decision 127). Done (it was
// Publish) opens a last look that sends the version to the people who do its
// next check in the same tap. A person may keep several
// drafts of a passage (decisions.md 83): the workspace opens one of them, a
// new one from a version's parts, or a new empty one, and publishes that one.
// While any part of the draft cannot be heard on this device (not here
// offline, or not yet sent from the phone it was said on), the whole draft
// is locked until it is: nothing changes it, nothing new is recorded into
// it and Done waits. The parts that are here still play, a banner says why
// (a part only on another device of the person's own says to bring that
// device online), and its New version starts an empty draft here, which is
// never locked. A Done screen open when the device goes offline stays open:
// those parts are on the server already (LAN-317,
// docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md).
// Back translation: the same tools, but you
// listen to the latest version and what you save is content for the next
// check, not a version.
import { keyTermsForUnit, madeFromStep, newestContent, RECORD_STEP, type KeyWordDoc, type PassageNote } from '@langquest-next/core';
import type { KeyWordList } from '../keyTerms/listsModel';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import type { Ctx } from '../shell/ctx';
import { screenTitle } from '../shell/flow';
import { HelpBadge, HelpClip, HelpQuiet } from '../helpMode/helpBadge';
import { useHelpSpot } from '../helpMode/useHelpMode';
import { t } from '../i18n';
import { Banner, EmptyState, Header, Ico, LinkBtn, Screen, SmallBtn } from '../ui/kit';
import { RevealScroll } from '../ui/RevealScroll';
import { txt } from '../ui/textStyles';
import { ReferenceRecordings } from '../passage/passageSourceAudio';
import { passageCrumbs, versionTitle, type PassageView } from '../passage/passageView';
import { usePassage } from '../passage/usePassage';
import { RecorderProblem, SaveProblem } from '../recording/parts';
import { SplitPane } from '../recording/SplitPane';
import { MIN_BOTTOM, MIN_BOTTOM_RECORDING } from '../recording/splitModel';
import { ourWords } from '../keyTerms/model';
import { useOurWordsInBible } from '../keyTerms/useOurWordsInBible';
import { RecordingView } from '../recording/RecordingView';
import { ConfirmDelete } from '../ui/ConfirmDelete';
import { VerseTile } from '../recording/verseParts';
import { emptyDraftParams, sameCards, termsInText } from '../recording/workspaceModel';
import { useWorkspace } from '../recording/useWorkspace';
import { DragScrollContext } from '../ui/useDragRows';
import { getReferenceSlides } from '../passage/passageResources';
import { contractsFor } from '../shell/screenContracts';
import { BackTranslationBody } from '../recording/btWorkspace';
import { GuideNav, GuideStep } from '../study/guide';
import { mmss, recorderLines, refChips, totalMs, type RefChip } from '../recording/model';
import { startedFrom } from '../passage/versionsModel';
import { RefChips, type ChipItem } from '../recording/blocks';
import { checkName } from '../flows/kindsModel';
import { PublishScreen } from '../recording/publish';
import { draftKey } from '../drafts/draftModel';
import { SavedMark } from '../ui/SavedMark';
import { useSaveStatus } from '../ui/useSaveStatus';
import { RecorderBar, RecorderFooter, RecorderPane } from '../recording/recorder';
import { CleanUpSheet, type CleanUpPart } from '../recording/CleanUpSheet';
import { BibleBar, BiblePane, EarlierPane, KeyWordsPane, NotesPane, RequestNote } from '../helps/reference';
import { DictionaryPane } from '../helps/lazyDictionary';
import { useDictionaries } from '../helps/useDictionaries';
import { useStudyGuide } from '../study/useStudyGuides';
import { studyProgress } from '../study/progress';
import { C, space } from '../ui/theme';
import { NoteStepContext } from '../checks/noteStep';
import { PartNotesProvider } from '../passage/PartNotes';
import { anyFrom, fromFilter } from '../checks/showsModel';

// ---- Workspace ---------------------------------------------------------------------

/** Clean up's sheet while it is closed. */
const NO_PARTS: CleanUpPart[] = [];

export function Workspace(ctx: Ctx) {
  const v = usePassage(ctx);
  // A new version started from a locked draft's banner opens here, empty, as Versions' New version does (LAN-317).
  const [startedEmpty, setStartedEmpty] = useState(false);
  if (!v) return <Missing ctx={ctx} title={screenTitle('workspace')} />;
  const here = startedEmpty ? { ...ctx, params: emptyDraftParams(ctx.params) } : ctx;
  // Each draft opened is its own workspace (decisions.md 83).
  const which = ['draftId', 'from', 'fresh'].map((k) => here.params[k] ?? '').join(':');
  // Notes written while recording are the recording's (decisions.md 130).
  // A part the checks left notes on shows them where it is recorded (decisions.md 149).
  return (
    <NoteStepContext.Provider value={RECORD_STEP}>
      <PartNotesProvider ctx={ctx} v={v}>
        <WorkspaceBody key={`${v.unitId}:${v.languageId}:${which}`} ctx={here} v={v} onStartEmpty={() => setStartedEmpty(true)} />
      </PartNotesProvider>
    </NoteStepContext.Provider>
  );
}

function Missing(props: { ctx: Ctx; title: string; text?: string }) {
  return (
    <Screen header={<Header title={props.title} onBack={props.ctx.back} close />}>
      <EmptyState icon="mic" title={props.text ?? t('translate.missing')} sub={props.text ? undefined : t('translate.missingSub')} />
    </Screen>
  );
}

function WorkspaceBody({ ctx, v, onStartEmpty }: { ctx: Ctx; v: PassageView; onStartEmpty: () => void }) {
  const { state, unitId, languageId, p } = v;
  const me = ctx.session.actorId;
  const {
    latest, nextN, isFirst, mine, draft, startFrom, startCards, name, root,
    list, pending, locked, lockedYours, changed, recorderGroupTitle, split, setSplit, publishParam, setConfirming, doneOpen,
    rec, loop, session, recording, composeError, setComposeError, saving, blocked,
    remove, askingAll, setAskingAll, removeAll, move, cleaningUp, setCleaningUp, keepCleanUp, dragScroll, undoRedo,
    revising, request, answers,
    usage, shows, bible, verseKeys, marks, setMarks, justSaid, show, choose, tied, canTie,
    publishing, nextUp, targets, selfCheck, publish,
    offer, parts, rows, target, targetN, nextIndex, openCleanUp, sessionIndex, targetLabel, record
  } = useWorkspace(ctx, v);

  // ---- reference (REC-W1, REC-W5; demo ADR-036): what is attached, one chip each ----
  const sourceWords = useMemo(() => (bible.rows ? bible.rows.map((r) => r.text).join(' ') : null), [bible.rows]);
  const unitTerms = useMemo(() => keyTermsForUnit(state, unitId), [state, unitId]);
  const trayTerms = useMemo(() => {
    const shown = sourceWords ? termsInText(sourceWords, unitTerms) : unitTerms;
    const extra = unitTerms.filter((t) => tied.has(t.termId) && !shown.includes(t));
    return [...shown, ...extra];
  }, [sourceWords, unitTerms, tied]);
  // The team's words after each key word in the Bible's text, when chosen and this step shows the text (LAN-233).
  const [oursInBible, setOursInBible] = useOurWordsInBible();
  const showOurs = shows.bibleText && oursInBible;
  const ours = useMemo(() => ourWords(unitTerms), [unitTerms]);
  const guide = useStudyGuide(ctx, unitId);
  const study = useMemo(() => (guide ? studyProgress(state, p, guide) : null), [state, p, guide]);
  // Notes and earlier work from the steps the recording shows (decisions.md 130).
  const notesFrom = useMemo(() => fromFilter(state, RECORD_STEP, 'notes'), [state]);
  const earlierFrom = useMemo(() => fromFilter(state, RECORD_STEP, 'earlier'), [state]);
  const notes = useMemo<PassageNote[]>(() => p.notes.filter((n) => n.anchor.kind !== 'study' && notesFrom(n.kindId ?? RECORD_STEP)), [p.notes, notesFrom]);
  const guideItem = guide ? guide.id.split('~')[0] ?? guide.id : null;
  useEffect(() => {
    if (guide && guideItem) usage.offer([{ itemId: guideItem, name: `${guide.pattern} · ${guide.passage}`, kind: 'guide', opened: false, ref: guide.passage }]);
  }, [guide, guideItem, usage]);
  const references = useMemo(() => getReferenceSlides(state, unitId), [state, unitId]);
  useEffect(() => {
    usage.offer(references.map((r) => ({ itemId: r.id, name: r.label, kind: r.id.startsWith('source:') ? 'source' as const : 'note' as const, opened: false })));
  }, [references, usage]);
  const hasEarlier = p.versions.length > 0 || p.reviews.length > 0;
  // The team's dictionaries, when the recording shows them (docs/decisions/2026-12-07-dictionaries-are-a-kind-of-reference-material.md).
  const dictionaries = useDictionaries(ctx);
  const chipIds = refChips('workspace', {
    bible: bible.hasVerses && (shows.bibleAudio || shows.bibleText), guide: !!study && (shows.guideAudio || shows.guideText),
    dictionary: shows.dictionary && dictionaries.length > 0,
    // Answering feedback keeps Earlier, where the feedback is.
    terms: shows.terms, notes: anyFrom(state, RECORD_STEP, 'notes'), earlier: hasEarlier && (anyFrom(state, RECORD_STEP, 'earlier') || !!revising)
  });
  // Opens on the Bible; answering feedback, on Earlier, where the feedback is (demo ADR-036).
  const [chipState, setChip] = useState<RefChip>(revising && hasEarlier ? 'earlier' : 'bible');
  const chip = chipIds.includes(chipState) ? chipState : chipIds[0] ?? null;
  const [verse, setVerse] = useState<string | null>(null);
  const [stepState, setStep] = useState<number | null>(null);
  const step = study ? Math.min(study.steps.length - 1, stepState ?? study.next?.index ?? 0) : 0;
  const openChip = (c: RefChip) => {
    setChip(c);
    if (c === 'guide' && guideItem) usage.open(guideItem);
  };
  const chips: ChipItem<RefChip>[] = chipIds.map((c) => ({
    bible: { id: 'bible' as const, label: t('translate.chips.bible'), icon: 'book' as const, hint: t('translate.chips.bibleHint') },
    guide: { id: 'guide' as const, label: t('translate.chips.guide'), icon: 'star' as const, hint: t('translate.chips.guideHint') },
    terms: { id: 'terms' as const, label: t('translate.chips.terms'), icon: 'key' as const, hint: t('translate.chips.termsHint') },
    dictionary: { id: 'dictionary' as const, label: t('translate.chips.dictionary'), icon: 'search' as const, hint: t('translate.chips.dictionaryHint') },
    notes: { id: 'notes' as const, label: t('translate.chips.notes'), icon: 'note' as const, count: notes.length, hint: t('translate.chips.notesHint') },
    earlier: { id: 'earlier' as const, label: t('translate.chips.earlier'), icon: 'clock' as const, hint: t('translate.chips.earlierHint') }
  })[c]);

  const slotTile = targetLabel ? <VerseTile verses={verseKeys} label={targetLabel} same={targetLabel.kind === 'join'} /> : null;
  const problem = rec.failureCount > 0
    ? <SaveProblem message={rec.error || t('translate.partNotSaved')} retryLabel={t('translate.retrySaving')} busy={rec.busy} onRetry={() => void rec.retryFailed()} />
    : composeError ? <SaveProblem message={composeError} onRetry={() => setComposeError('')} />
    : rec.error ? <RecorderProblem rec={rec} /> : null;
  const scope = { unitId, languageId };

  // Every change is kept as it happens: the mark turns from a spinner to a check as each part is kept.
  const savedStatus = useSaveStatus(saving, list.length > 0 && !(startCards && sameCards(list, startCards)) || !!draft, rec.failureCount > 0 || !!composeError);

  // Done's screen waits while the draft is locked, even when the Versions page asked for it.
  if (doneOpen) {
    return (
      <PublishScreen ctx={ctx} v={v} n={nextN} first={isFirst} cards={list} totalMs={totalMs(parts.map((x) => x.durationMs))}
        bible={bible.option?.abbreviation} busy={publishing} answers={answers} tied={canTie ? tied.size : 0}
        {...(revising ? { revisingKind: checkName(revising.kindId, v.kinds) } : {})}
        draftKey={draftKey('publish', me, languageId, unitId, root ?? 'new')}
        next={nextUp ? { kinds: nextUp.kinds, ...(nextUp.pick ? { pick: nextUp.pick } : {}), targets, selfCheck } : null}
        onClose={() => (publishParam ? ctx.back() : setConfirming(false))} onDone={publish} />
    );
  }

  // Which draft this is, when the person keeps more than one, and the version it started from when not the latest.
  const fromN = startedFrom(p.versions, startFrom);
  const several = mine.length + (draft ? 0 : 1) > 1;
  const recordingName = several ? name : t('translate.recordingVersion', { n: nextN });
  const recordingSub = fromN && fromN !== latest?.n ? t('passage.versions.nameFrom', { name: recordingName, version: versionTitle(fromN) }) : recordingName;
  const recorderLine = split >= 1;
  return (
    <Screen fixed
      // Help numbers go to the few parts that matter here (LAN-135): the header's stay dim and explain when tapped.
      header={<HelpQuiet><Header title={v.title} sub={recordingSub} crumbs={passageCrumbs(ctx, v, screenTitle('workspace'))} onBack={ctx.back} close
        action={<SavedMark status={savedStatus} help={t('saved.draftHelp')} />} /></HelpQuiet>}
      footer={recorderLine ? undefined : (
        <RecorderFooter count={list.length} nextIndex={sessionIndex} phase={loop.phase} recordDisabled={saving || rec.failureCount > 0 || (!!locked && !session)}
          publishDisabled={!changed || blocked || !!locked || rec.failureCount > 0} onRecord={record} onPublish={() => setConfirming(true)} undo={undoRedo}
          silence={{ on: rec.silence, onToggle: () => rec.setSilence(!rec.silence) }} />
      )}>
      <SplitPane memoryKey="workspace" minBottom={session ? MIN_BOTTOM_RECORDING : MIN_BOTTOM} onFraction={setSplit}
        topStyle={styles.refPane} bottomStyle={styles.wsRecordPane}
        top={({ compact, open }) => compact ? (
          chipIds.includes('bible') && shows.bibleAudio ? <BibleBar bible={bible} onOpen={open} /> : <ReferenceBar onOpen={open} />
        ) : (
          <View style={{ flex: 1 }}>
            <RefChips items={chips} value={chip} onChange={openChip} />
            {chip === 'guide' && study ? <GuideNav ctx={ctx} sp={study} index={step} onIndex={setStep} /> : null}
            <HelpClip style={{ flex: 1 }}>
              {/* The Bible scrolls its own words under a player that stays put (LAN-130). */}
              {/* While help is on, only its play button takes a number here; the verses explain when tapped (LAN-135). */}
              {chip === 'bible' ? (
                <HelpQuiet>
                <BiblePane ctx={ctx} v={v} bible={bible} terms={unitTerms} tied={tied} canNote={!recording} selected={verse} onSelect={setVerse}
                  hear={shows.bibleAudio} read={shows.bibleText} scroll={styles.paneBody} listen={loop.hooks} {...(showOurs ? { ours } : {})}
                  footer={<ReferenceRecordings ctx={ctx} unitId={unitId} disabled={false} listen={loop.hooks} onPlay={usage.open} />}
                  {...(recording ? {} : {
                    onTerm: (termId: string) => ctx.go('key_term_detail', { ...scope, termId, ...(draft ? { draftId: draft.takeId } : {}) }),
                    onMoreBibles: () => ctx.go('bible_explore', scope)
                  })} />
                </HelpQuiet>
              ) : (
              <RevealScroll style={{ flex: 1 }} contentContainerStyle={styles.paneBody} keyboardShouldPersistTaps="handled">
                {chip === 'guide' && study && guide ? (
                  <>
                    <GuideStep key={study.steps[step]!.step.id} ctx={ctx} v={v} guide={guide} status={study.steps[step]!} spoken={!shows.guideText && shows.guideAudio} read={shows.guideText}
                      canContribute={!recording} onTerm={(termId) => ctx.go('key_term_detail', { ...scope, termId, ...(draft ? { draftId: draft.takeId } : {}) })} />
                    <LinkBtn label={t('translate.openStudy')} help={t('translate.openStudyHelp')} style={{ alignSelf: 'center' }} onPress={() => ctx.go('study_step', { ...scope, stepId: study.steps[step]!.step.id })} />
                  </>
                ) : chip === 'terms' ? (
                  <KeyWordsPane ctx={ctx} v={v} terms={trayTerms} rows={bible.rows} bibleName={bible.option?.abbreviation ?? ''} bibleLanguage={bible.option?.language} draftTakeId={draft?.takeId} canTie={canTie} disabled={blocked}
                    listen={loop.hooks} recording={recording}
                    {...(shows.bibleText && chipIds.includes('bible') ? { ourWordsInBible: { on: oursInBible, onChange: setOursInBible } } : {})}
                    canHear={chipIds.includes('bible') && bible.timed && !bible.audioAbsent}
                    onHear={(key) => { if (!bible.playVerse(key)) return false; setChip('bible'); setVerse(key); return true; }}
                    allTerms={() => ctx.go('key_terms', scope)}
                    {...(recording ? {} : { onWordPage: (list: KeyWordList, word: KeyWordDoc) => ctx.go('key_term_detail', { ...scope, listId: list.itemId, wordId: word.id, ...(draft ? { draftId: draft.takeId } : {}) }) })} />
                ) : chip === 'dictionary' ? (
                  <DictionaryPane ctx={ctx} unitId={unitId} />
                ) : chip === 'notes' ? (
                  <NotesPane ctx={ctx} v={v} notes={notes} disabled={blocked} top={request ? <RequestNote ctx={ctx} request={request} /> : undefined} />
                ) : chip === 'earlier' ? (
                  <EarlierPane ctx={ctx} v={v} from={revising ? (s) => s === revising.kindId || earlierFrom(s) : earlierFrom} {...(revising ? { focusReviewId: revising.id } : {})} />
                ) : null}
              </RevealScroll>
              )}
            </HelpClip>
          </View>
        )}
        bottom={({ compact, open, height, room }) => session ? (
          // While recording, the pane is the recording view: what is being said, the waveform, and an X back to the parts.
          <RecordingView rec={rec} phase={loop.phase} partNumber={targetN} count={list.length + rec.sessionKept} noun="part" onLeave={() => void loop.finish()} onResume={loop.resumeNow} onStop={loop.stop} onDiscard={() => void loop.discard()}
            {...(slotTile ? { tile: slotTile } : {})} />
        ) : compact ? (
          <RecorderBar count={list.length} nextIndex={nextIndex} phase={loop.phase} disabled={saving || rec.failureCount > 0 || !!locked} locked={!!locked} onRecord={record} onOpen={open} undo={undoRedo} />
        ) : (
          <HelpClip style={{ flex: 1 }}>
            <DragScrollContext.Provider value={dragScroll.scroll}>
              <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.recordBody} accessibilityLabel={t('translate.yourRecording')} {...dragScroll.props}>
                {locked ? (
                  // To record without it, a new version starts here, empty (LAN-317); not while something just said is still being kept.
                  <Banner icon="notOnPhone" tone="amber" title={t('translate.lockedTitle')}
                    body={t(locked === 'offline' ? 'translate.lockedOffline' : lockedYours ? 'translate.lockedNotUploadedYours' : 'translate.lockedNotUploaded', { newVersion: t('passage.versions.newVersion') })}
                    action={<SmallBtn label={t('passage.versions.newVersion')} icon="plus" help={t('passage.versions.newVersionHelp')} disabled={blocked || pending.length > 0} onPress={onStartEmpty} />} />
                ) : null}
                {problem}
                <RecorderPane ctx={ctx} parts={parts} phase={loop.phase} capturing={rec.vadCapturing} small={height < 360} disabled={blocked} locked={!!locked}
                  onDelete={(h, label) => void remove(h, label)} onDeleteAll={() => setAskingAll(true)} onRoom={room} onResume={loop.resumeNow}
                  {...(offer.offered.length > 0 ? { onCleanUp: () => openCleanUp() } : {})}
                  {...(recorderGroupTitle ? { title: recorderGroupTitle } : {})}
                  rows={rows} target={target} onChoose={choose} onMove={(from, to) => void move(from, to)} fresh={justSaid} show={show}
                  verses={{ keys: verseKeys, marks, onMarks: setMarks }} />
              </ScrollView>
            </DragScrollContext.Provider>
          </HelpClip>
        )} />
      <ConfirmDelete visible={askingAll} name={recorderLines(list.length).group} title={t('recording.recorder.deleteAllAsk')} confirmLabel={t('recording.recorder.deleteAll')}
        sub={t('recording.parts.groupSub', { count: list.length, length: mmss(totalMs(parts.map((x) => x.durationMs))) })}
        onClose={() => setAskingAll(false)} onConfirm={() => { setAskingAll(false); void removeAll(); }} />
      <CleanUpSheet ctx={ctx} open={!!cleaningUp} parts={cleaningUp?.parts ?? NO_PARTS} before={cleaningUp?.before ?? 0} onClose={() => setCleaningUp(null)} onUse={keepCleanUp} />
    </Screen>
  );
}

/** The reference at one line, when there is no Bible to show there: a tap brings it back to half. */
function ReferenceBar(props: { onOpen: () => void }) {
  const spot = useHelpSpot(t('translate.openReference'), t('translate.openReferenceHelp'), props.onOpen);
  return (
    <Pressable onPress={spot.onPress} accessibilityRole="button" accessibilityLabel={t('translate.openReference')} style={({ pressed }) => [styles.bar, pressed && { opacity: 0.7 }]}>
      <Ico name="book" size={18} color={C.primary} />
      <Text style={[txt.sm, { flex: 1, fontWeight: '700' }]} numberOfLines={3}>{t('translate.dragDown')}</Text>
      <HelpBadge spot={spot} />
    </Pressable>
  );
}

// ---- Back translation --------------------------------------------------------------

export function BackTranslation(ctx: Ctx) {
  const v = usePassage(ctx);
  const kindId = ctx.params['kindId'] ?? '';
  if (!v) return <Missing ctx={ctx} title={screenTitle('back_translation')} />;
  const kind = v.kind(kindId);
  if (!v.p.latest || !kind.produces) return <Missing ctx={ctx} title={screenTitle('back_translation')} text={t('backTranslation.noRecording')} />;
  // Made from another step's content (docs/decisions/2026-12-04-back-translation-in-stages.md): the newest it made,
  // with the version that content was made from; nothing to say back until that step has made something.
  const fromStep = madeFromStep(v.kinds, kind.id);
  const source = fromStep ? newestContent(v.p, fromStep) : undefined;
  const of = source ? v.p.versions.find((x) => x.n === source.versionN) : v.p.latest;
  if (fromStep && (!source || !of)) {
    return <Missing ctx={ctx} title={screenTitle('back_translation')} text={t('backTranslation.noSource', { step: checkName(fromStep, v.kinds) })} />;
  }
  // The same split workspace, with only the version being back-translated on top (simple/btWorkspace.tsx).
  return <NoteStepContext.Provider value={kind.id}><BackTranslationBody key={`${v.unitId}:${v.languageId}:${kindId}`} ctx={ctx} v={v} kind={kind} of={of!} {...(source ? { source } : {})} /></NoteStepContext.Provider>;
}

const styles = StyleSheet.create({
  bar: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, minHeight: 48, backgroundColor: C.card },
  // The workspace (demo ADR-036): the reference on the screen's ground, the recorder on white.
  refPane: { backgroundColor: C.bg },
  wsRecordPane: { backgroundColor: C.card },
  recordBody: { paddingHorizontal: space.lg, paddingTop: space.md, paddingBottom: space.lg, gap: space.md },
  paneBody: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.lg, gap: space.md }
});

export const contracts = contractsFor('workspace', 'back_translation');

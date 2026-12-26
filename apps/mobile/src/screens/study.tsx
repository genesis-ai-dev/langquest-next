// Study (ng-langquest-ux src/screens/study.tsx; the simple redesign's
// reader, decision 71, demo ADR-035, simple/translator.tsx Study,
// StudySteps, StudyDoc, StudyLesson): one reader for whatever reference
// material is attached to the passage, for both flow nodes (`study_guide`
// opens at the next step, `study_step` at the one named). Requirements
// STUDY-1..7; ADR-018 (guides are reference material with steps) and
// ADR-019 (the material keeps its own format; the passage is one tap away).
//
// Chips switch between what is attached, in the recording workspace's
// order (Guide, Bible, Key words, Notes). A guide with steps has the step
// bar (‹ 2/6 Setting the stage ▾ ›; ▾ lists every step, grouped, with done
// marks); a step with audio has its player (Back 10 s, Note at a moment);
// its text shows glossary words to tap, pictures as cards and its callouts.
// The passage is docked at the bottom when it has source audio; a guide on
// an outline item (no verses) has no Bible chip and no dock. Nothing here
// names the method a guide follows. Finishing a step is the drafting
// team's (Translate), recorded with who and when, and undoable (STUDY-4);
// the study is advice: nothing waits on it (STUDY-6). App only: Write a
// guide (`guide_editor`), from the steps sheet, for whoever manages
// reference material; the editor itself is in src/guides/.
import { newCommandId, checkShows, commands, keyTermsForUnit, RECORD_STEP, type EventSpec, type PassageNote } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useMemo, useRef, useState } from 'react';
import { type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { Text } from '../ui/text';
import { guideCredit } from '../sources/licence';
import type { Ctx } from '../shell/ctx';
import { screenTitle } from '../shell/flow';
import { HelpClip } from '../helpMode/helpBadge';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { EmptyState, GhostBtn, Header, Ico, PrimaryBtn, Screen, SmallBtn } from '../ui/kit';
import { useHardwareBack } from '../ui/useHardwareBack';
import { txt } from '../ui/textStyles';
import type { PassageView } from '../passage/passageView';
import { usePassage } from '../passage/usePassage';
import { termsInText } from '../recording/workspaceModel';
import { noteExpected } from '../diagnostics/report';
import { contractsFor } from '../shell/screenContracts';
import { GuideNav, GuideStep } from '../study/guide';
import { refChips, stepAfterDone, type RefChip } from '../recording/model';
import { Dock, RefChips, type ChipItem } from '../recording/blocks';
import { BiblePane, KeyWordsPane, NotesPane } from '../helps/reference';
import { useBible } from '../helps/useBible';
import type { StudyGuide as Guide } from '../study/guides';
import { usePassageGuide } from '../study/useStudyGuides';
import { studyProgress, type StudyProgress } from '../study/progress';
import type { ChosenGuideLanguage } from '../reference/guideSets';
import type { GuideWait } from '../study/prefetchModel';
import { noGuideWords } from '../passage/recordModel';
import { stepLine } from '../study/studyText';
import { space, TINT } from '../ui/theme';
import { NoteStepContext } from '../checks/noteStep';
import { MoreBelow } from '../ui/MoreBelow';
import { RevealScroll } from '../ui/RevealScroll';
import { useMoreBelow } from '../ui/useMoreBelow';

/**
 * The passage, its guide and the team's progress, derived from the record;
 * and, with no guide, what it still waits for (`wait`) and the guide set's
 * languages the team chose that have none for it (`missing`, LAN-383).
 */
function useStudy(ctx: Ctx): ({ v: PassageView; guide: Guide; sp: StudyProgress } | { v: PassageView | null; guide: null; sp: null }) & { wait: GuideWait; missing: ChosenGuideLanguage | null } {
  const v = usePassage(ctx);
  const state = ctx.language.state;
  const { guide, wait, missing } = usePassageGuide(ctx, v?.unitId);
  const vp = v?.p;
  const sp = useMemo(() => (state && vp && guide ? studyProgress(state, vp, guide) : null), [state, vp, guide]);
  if (!v || !guide || !sp) return { v, guide: null, sp: null, wait, missing };
  return { v, guide, sp, wait, missing };
}

function Missing(props: { ctx: Ctx; title: string; v: PassageView | null; wait: GuideWait; missing: ChosenGuideLanguage | null }) {
  // A guide still coming says so, and the guide language the team chose with none here says that, as the passage's path does (LAN-383).
  const words = props.v ? noGuideWords(props.missing, props.wait) : { title: t('study.screen.notInLanguage') };
  return (
    <Screen header={<Header title={props.v?.title ?? props.title} sub={t('study.screen.study')} onBack={props.ctx.back} close />}>
      <EmptyState icon="star" title={words.title} {...(words.sub ? { sub: words.sub } : {})} {...(words.busy ? { busy: true } : {})} />
    </Screen>
  );
}

// ---- the reader (STUDY-2..5, STUDY-7) ------------------------------------------------------

// The study is the drafting team's, so notes written in it are the recording's (decisions.md 130).
export function StudyGuide(ctx: Ctx) {
  return <NoteStepContext.Provider value={RECORD_STEP}><StudyReader ctx={ctx} title={screenTitle('study_guide')} /></NoteStepContext.Provider>;
}

export function StudyStep(ctx: Ctx) {
  return <NoteStepContext.Provider value={RECORD_STEP}><StudyReader ctx={ctx} title={screenTitle('study_step')} stepId={ctx.params['stepId']} /></NoteStepContext.Provider>;
}

function StudyReader(props: { ctx: Ctx; title: string; stepId?: string }) {
  const { ctx } = props;
  const { v, guide, sp, wait, missing } = useStudy(ctx);
  // The study is the drafting team's: it shows what the recorder shows (decisions.md 130).
  const state0 = ctx.language.state;
  const shows = useMemo(() => (state0 ? checkShows(state0, RECORD_STEP) : null), [state0]);
  const bible = useBible(ctx, v?.unitId ?? null, v?.languageId ?? null, shows ? { shows: { audio: shows.bibleAudio, text: shows.bibleText } } : {});
  const [chipState, setChip] = useState<RefChip>('guide');
  // Moving on changes the step, not the screen (STUDY-4).
  const [indexState, setIndexState] = useState<number | null>(null);
  // The steps this screen showed before, so a phone's Back retraces them (decision 137).
  const [trail, setTrail] = useState<number[]>([]);
  // Back: from Bible, Key words or Notes to the guide, as "Back to the guide" does; then the step before; then out.
  // Where the footer and Back return to from a chip: the chip a key word's headphones came from, else the guide (UI audit, finding 41).
  const [backChip, setBackChip] = useState<RefChip | null>(null);
  const pickChip = (c: RefChip) => { setBackChip(null); setChip(c); };
  useHardwareBack(chipState !== 'guide' || trail.length > 0, () => {
    if (chipState !== 'guide') { pickChip(backChip ?? 'guide'); return; }
    setIndexState(trail[trail.length - 1] ?? null);
    setTrail(trail.slice(0, -1));
  });
  const [verse, setVerse] = useState<string | null>(null);
  const state = ctx.language.state;
  const sourceWords = useMemo(() => (bible.rows ? bible.rows.map((r) => r.text).join(' ') : null), [bible.rows]);
  const vp = v?.p;
  const vUnit = v?.unitId;
  const terms = useMemo(() => {
    if (!state || vUnit === undefined) return [];
    const all = keyTermsForUnit(state, vUnit);
    return sourceWords ? termsInText(sourceWords, all) : all;
  }, [state, vUnit, sourceWords]);
  const vNotes = vp?.notes;
  const notes = useMemo<PassageNote[]>(() => (vNotes ? vNotes.filter((n) => n.anchor.kind !== 'study') : []), [vNotes]);
  const page = useRef<ScrollViewInstance>(null);
  const more = useMoreBelow(page);
  if (!v || !guide || !sp) return <Missing ctx={ctx} title={props.title} v={v} wait={wait} missing={missing} />;

  const scope = { unitId: v.unitId, languageId: v.languageId };
  const canStudy = ctx.session.can('translate');
  const canContribute = canStudy || ctx.session.can('review') || ctx.session.can('fill_reference');
  const named = props.stepId ? sp.steps.findIndex((st) => st.step.id === props.stepId) : -1;
  const index = Math.min(sp.steps.length - 1, Math.max(0, indexState ?? (named >= 0 ? named : sp.next?.index ?? 0)));
  const setIndex = (i: number) => { if (i === index) return; setTrail([...trail, index]); setIndexState(i); };
  const status = sp.steps[index]!;
  const chipIds = refChips('study', {
    guide: true, bible: bible.hasVerses && (shows?.bibleAudio !== false || shows?.bibleText !== false),
    terms: terms.length > 0 && shows?.terms !== false, notes: notes.length > 0 && shows?.notes !== false, earlier: false
  });
  const chip = chipIds.includes(chipState) ? chipState : 'guide';
  const chips: ChipItem<RefChip>[] = chipIds.map((c) => ({
    guide: { id: 'guide' as const, label: t('study.screen.chips.guide'), icon: 'star' as const, hint: t('study.screen.chips.guideHint') },
    bible: { id: 'bible' as const, label: t('study.screen.chips.bible'), icon: 'book' as const, hint: t('study.screen.chips.bibleHint') },
    terms: { id: 'terms' as const, label: t('study.screen.chips.terms'), icon: 'key' as const, hint: t('study.screen.chips.termsHint') },
    dictionary: { id: 'dictionary' as const, label: t('translate.chips.dictionary'), icon: 'search' as const, hint: t('translate.chips.dictionaryHint') },
    notes: { id: 'notes' as const, label: t('study.screen.chips.notes'), icon: 'note' as const, count: notes.length, hint: t('study.screen.chips.notesHint') },
    earlier: { id: 'earlier' as const, label: t('study.screen.chips.earlier'), icon: 'clock' as const }
  })[c]);
  const openTerm = (termId: string) => ctx.go('key_term_detail', { ...scope, termId });

  const mark = (isDone: boolean): EventSpec[] => {
    const now = ctx.language.state ?? state!;
    return commands(now, indexesFor(now)).markStudyStep({
      commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), unitId: v!.unitId, guideId: guide.id, stepId: status.step.id, done: isDone
    });
  };
  async function done() {
    if (!state || !guide || !sp || status.done) return;
    const next = stepAfterDone(sp.steps.map((st) => ({ done: !!st.done })), index);
    try {
      const said = next !== null ? t('study.screen.stepDone', { step: status.step.title, done: sp.doneCount + 1, total: sp.steps.length }) : t('study.screen.allDone');
      await ctx.act(mark(true), said);
    } catch (e) {
      // ctx.act already said "Not saved"; stay on this step.
      noteExpected('study: mark step', e);
      return;
    }
    if (next !== null) setIndex(next);
  }
  /** A step marked done by mistake is not done again, whenever someone sees it (decisions.md 111). */
  async function undoDone() {
    if (!state || !status.done) return;
    try {
      await ctx.act(mark(false), t('common.undone'));
    } catch (e) {
      noteExpected('study: unmark step', e);
    }
  }

  const allDone = !sp.next;
  const recorded = v.p.versions.length > 0;
  const backTo = chips.find((c) => c.id === backChip && c.id !== chip && c.id !== 'guide');
  const footer = chip !== 'guide' ? (
    <PrimaryBtn help={t('help.stock.goBack')} label={backTo ? t('study.screen.backTo', { chip: backTo.label }) : t('study.screen.backToGuide')} icon="arrowL" onPress={() => pickChip(backTo?.id ?? 'guide')} />
  ) : canStudy && !status.done ? (
    <PrimaryBtn label={t('study.screen.doneWithStep')} icon="check" help={t('study.screen.doneWithStepHelp')} onPress={() => void done()} />
  ) : (
    <>
      {status.done ? (
        <View style={s.doneLine}>
          <Ico name="check" size={16} color={TINT.greenText} />
          <Text style={[txt.xsStrong, { color: TINT.greenText, flexShrink: 1 }]}>{stepLine(ctx, status)}</Text>
          {canStudy ? <SmallBtn label={t('passage.page.undo')} icon="undo" help={t('study.screen.undoDoneHelp')} onPress={() => void undoDone()} /> : null}
        </View>
      ) : null}
      {allDone && canStudy ? (
        <PrimaryBtn help={t('help.stock.openWorkspace')} label={recorded ? t('study.screen.openWorkspace') : t('study.screen.recordFirstDraft')} icon="mic" onPress={() => ctx.go('workspace', scope)} />
      ) : sp.steps[index + 1] ? (
        <GhostBtn label={t('study.screen.nextStep', { step: sp.steps[index + 1]!.step.title })} help={t('study.screen.nextStepHelp')} onPress={() => setIndex(index + 1)} />
      ) : null}
    </>
  );

  // Whoever manages reference material edits the organization's own guide, or adapts anyone else's (guides/GuideEditor.tsx).
  const origin = guide.origin;
  // Who made the material and its license, as its license asks (a study@1 guide carries both in its source line):
  // the license once, by its one name, and a team's name, never an e-mail address (LAN-2).
  const credit = guideCredit(guide) || (guide.source ? t('study.screen.source', { source: guide.source }) : '');
  const sheetFooter = (
    <View style={{ gap: space.sm, paddingTop: space.sm }}>
      {credit ? <Text style={txt.xs}>{credit}</Text> : null}
      {ctx.session.can('manage_reference') && origin ? (
        origin.itemId
          ? <SmallBtn label={t('study.screen.editGuide')} icon="edit" help={t('study.screen.editGuideHelp')} onPress={() => ctx.go('guide_editor', { itemId: origin.itemId!, languageId: v.languageId })} />
          : <SmallBtn label={t('study.screen.adaptGuide')} icon="edit" help={t('study.screen.adaptGuideHelp')} onPress={() => ctx.go('guide_editor', { from: origin.docHash, languageId: v.languageId })} />
      ) : null}
      <Text style={txt.xs}>{sp.noteCount ? t('study.screen.addedStaysNotes', { count: sp.noteCount }) : t('study.screen.addedStays')}</Text>
    </View>
  );

  const dock = bible.hasAudio && chip !== 'bible' && shows?.bibleAudio !== false;
  return (
    <Screen fixed footer={footer}
      header={<Header title={v.title} sub={t('study.screen.study')} onBack={ctx.back} close />}>
      <RefChips items={chips} value={chip} onChange={pickChip} />
      {chip === 'guide' ? <GuideNav ctx={ctx} sp={sp} index={index} onIndex={setIndex} sheetFooter={sheetFooter} /> : null}
      <HelpClip style={{ flex: 1 }}>
        <RevealScroll scroller={page} {...more.scrollProps} style={{ flex: 1 }} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {chip === 'guide' ? (
            <GuideStep key={status.step.id} ctx={ctx} v={v} guide={guide} status={status} spoken={shows?.guideAudio !== false} read={shows?.guideText !== false} canContribute={canContribute} onTerm={openTerm} />
          ) : chip === 'bible' ? (
            <BiblePane ctx={ctx} v={v} bible={bible} terms={terms} canNote={canContribute} selected={verse} onSelect={setVerse}
              hear={shows?.bibleAudio !== false} read={shows?.bibleText !== false}
              onTerm={openTerm} onMoreBibles={() => ctx.go('bible_explore', scope)} />
          ) : chip === 'terms' ? (
            <KeyWordsPane ctx={ctx} v={v} terms={terms} rows={bible.rows} bibleName={bible.option?.abbreviation ?? ''} bibleLanguage={bible.option?.language} draftTakeId={v.p.draftTakeId} canTie={false}
              canHear={chipIds.includes('bible') && bible.timed && !bible.audioAbsent}
              onHear={(key) => {
                if (!bible.playVerse(key)) return false;
                setBackChip('terms'); setChip('bible'); setVerse(key);
                return true;
              }} />
          ) : (
            <NotesPane ctx={ctx} v={v} notes={notes} canAdd={canContribute} />
          )}
        </RevealScroll>
        <MoreBelow show={more.show} onPress={more.scrollDown} />
      </HelpClip>
      {dock ? (
        <Dock title={t('study.screen.passageDock', { title: v.title })} sub={bible.line()} playing={bible.player.playing} available={!bible.player.loading}
          onToggle={bible.player.toggle} onBack10={() => bible.player.skip(-10)} backDisabled={!bible.player.started} />
      ) : null}
    </Screen>
  );
}

const s = StyleSheet.create({
  body: { paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.xl, gap: space.md },
  doneLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }
});

// Write a guide (app only) is screens/guideEditor.tsx: it loads when first opened.

export const contracts = contractsFor('study_guide', 'study_step');

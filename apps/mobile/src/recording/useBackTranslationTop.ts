// The top of the back translation workspace (btWorkspace.tsx): the version,
// and what the check shows beside it (decisions.md 130), one chip each.
import { checkShows, keyTermsForUnit, RECORD_STEP, type KindDef, type PassageNote, type Version } from '@langquest-next/core';
import { useMemo, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import type { PassageView } from '../passage/passageView';
import type { ChipItem } from './blocks';
import { anyFrom, fromFilter } from '../checks/showsModel';
import { useBible } from '../helps/useBible';
import { useStudyGuide } from '../study/useStudyGuides';
import { studyProgress } from '../study/progress';

type TopChip = 'version' | 'bible' | 'guide' | 'terms' | 'notes' | 'earlier';

export type BackTop = ReturnType<typeof useBackTranslationTop>;

export function useBackTranslationTop(ctx: Ctx, v: PassageView, kind: KindDef, of: Version, madeInto: string | undefined) {
  const { state, unitId, languageId, p } = v;
  // What this check shows beside the version (decisions.md 130); out of the box a back translation shows nothing else.
  const shows = useMemo(() => checkShows(state, kind.id), [state, kind.id]);
  const bible = useBible(ctx, unitId, languageId, { shows: { audio: shows.bibleAudio, text: shows.bibleText } });
  const guide = useStudyGuide(ctx, unitId);
  const study = useMemo(() => (guide ? studyProgress(state, p, guide) : null), [state, p, guide]);
  const unitTerms = useMemo(() => keyTermsForUnit(state, unitId), [state, unitId]);
  const notesFrom = useMemo(() => fromFilter(state, kind.id, 'notes'), [state, kind.id]);
  const earlierFrom = useMemo(() => fromFilter(state, kind.id, 'earlier'), [state, kind.id]);
  const passageNotes = useMemo<PassageNote[]>(() => p.notes.filter((n) => n.anchor.kind !== 'study' && notesFrom(n.kindId ?? RECORD_STEP)), [p.notes, notesFrom]);
  const topChips: ChipItem<TopChip>[] = [
    { id: 'version', label: madeInto ?? t('backTranslation.chips.version', { n: of.n }), icon: 'mic' },
    ...(bible.hasVerses && (shows.bibleAudio || shows.bibleText) ? [{ id: 'bible' as const, label: t('translate.chips.bible'), icon: 'book' as const, hint: t('translate.chips.bibleHint') }] : []),
    ...(study && (shows.guideAudio || shows.guideText) ? [{ id: 'guide' as const, label: t('translate.chips.guide'), icon: 'star' as const, hint: t('translate.chips.guideHint') }] : []),
    ...(shows.terms ? [{ id: 'terms' as const, label: t('translate.chips.terms'), icon: 'key' as const, hint: t('translate.chips.termsHint') }] : []),
    ...(anyFrom(state, kind.id, 'notes') ? [{ id: 'notes' as const, label: t('translate.chips.notes'), icon: 'chat' as const, count: passageNotes.length, hint: t('translate.chips.notesHint') }] : []),
    ...(anyFrom(state, kind.id, 'earlier') ? [{ id: 'earlier' as const, label: t('translate.chips.earlier'), icon: 'clock' as const, hint: t('translate.chips.earlierHint') }] : [])
  ];
  const [topState, setTop] = useState<TopChip>('version');
  const top = topChips.some((c) => c.id === topState) ? topState : 'version';
  const [verse, setVerse] = useState<string | null>(null);
  const [guideStep, setGuideStep] = useState<number | null>(null);
  const gStep = study ? Math.min(study.steps.length - 1, guideStep ?? study.next?.index ?? 0) : 0;

  return {
    chips: topChips, top, setTop, verse, setVerse, shows, bible, guide, study, step: study?.steps[gStep], gStep, setGuideStep, unitTerms, passageNotes, earlierFrom,
    /** Plays a verse of the Bible on top, from a key word; false when it cannot be heard. */
    hearVerse: (key: string) => { if (!bible.playVerse(key)) return false; setTop('bible'); setVerse(key); return true; }
  };
}

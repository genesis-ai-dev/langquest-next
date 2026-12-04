// Words for the review screen (reviewing/review.tsx).
import type { KeyTermView, PassageNote, ReviewView } from '@langquest-next/core';
import { t } from '../i18n';
import type { StudyProgress } from '../study/progress';

export interface BackgroundData {
  terms: KeyTermView[];
  notes: PassageNote[];
  anchor: (n: PassageNote) => string;
  olderVersion: (n: PassageNote) => string | undefined;
  study: StudyProgress | null;
  earlier: ReviewView[];
}

/**
 * The Background row's line: what there is, in the translator's name ("The
 * passage, Deng's notes, earlier checks"). `you` when the translator is the
 * person looking ("your notes"). The key words and the study are on Listen.
 */
export function backgroundLine(d: BackgroundData, translator: { id: string; name: string; you: boolean }): string {
  const parts = [t('review.simple.bgLine.passage')];
  if (d.notes.length) {
    parts.push(!d.notes.every((n) => n.by === translator.id) ? t('review.simple.bgLine.notes')
      : translator.you ? t('review.simple.bgLine.yourNotes') : t('review.simple.bgLine.theirNotes', { name: translator.name }));
  }
  if (d.earlier.length) parts.push(t('review.simple.bgLine.earlier'));
  return parts.join(', ');
}

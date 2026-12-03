// What a shared word is called where only text fits (a title, a toast, a
// screen reader's label): its word, or, for a word that is only said in a
// language with no writing, "Recorded word" and its length
// (docs/decisions/2026-12-03-shared-key-words-are-recorded.md). Where the
// word itself shows, a pill shows a waveform and the length (SaidWord).
import type { SharedKeyTerm, SharedKeyTermRecording } from '@langquest-next/core';
import { t } from '../i18n';
import { formatClock } from '../i18n/format';

/** A word's text, or the name of its recording when it has no text. */
export function wordName(text: string, recording?: Pick<SharedKeyTermRecording, 'durationMs'> | null): string {
  return text || (recording ? t('sharedWords.say.name', { length: formatClock(recording.durationMs) }) : '');
}

/** A shared word's name. */
export const sharedWordName = (w: Pick<SharedKeyTerm, 'term' | 'recording'>): string => wordName(w.term, w.recording);

/** A shared word's name, or nothing when there is no such word. */
export const nameOrNone = (w: Pick<SharedKeyTerm, 'term' | 'recording'> | null | undefined): string => (w ? sharedWordName(w) : '');

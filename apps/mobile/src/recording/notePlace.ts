// Which draft on this phone a voice note goes into, and which of its notes it is (useNoteRecorder.ts).
import type { Draft } from '../drafts/useDraft';
import { noteKeyOf } from './recordingJournalModel';

/** The draft a voice note goes into. */
export interface NotePlace {
  /** Which of the draft's voice notes this is; null while the draft's key is not known. */
  key: string | null;
  /** The draft has been read: a note can go into it. */
  loaded: boolean;
  /** The version it is about, when the draft is one version's (a review). */
  takeId?: string;
  /** Writes the draft now: until it is written, the note could still be lost. */
  writeNow: Draft<unknown>['writeNow'];
}

/** The place of a draft's voice note; `note` names which, when the draft has several. */
export function noteIn(draft: Pick<Draft<unknown>, 'key' | 'loaded' | 'writeNow'>, note = 'note'): NotePlace {
  return { key: draft.key && noteKeyOf(draft.key, note), loaded: draft.loaded, writeNow: draft.writeNow };
}

// The recorder of a voice note (voiceNote.tsx, bigVoice.tsx, reviewing/reviewVoice.tsx).
// A note that belongs to a draft kept on this phone gets into that draft
// also when its save failed or the app closed first: it comes back when the
// draft opens, as a back translation's part does (LAN-611, useWaitingTakes.ts).
import { useEffect, useInsertionEffect, useRef } from 'react';
import type { AudioLanguage } from '../audio/audioTally';
import type { NotePlace } from './notePlace';
import { useRecorder } from './useRecorder';
import type { RecordedCard } from './useTakeDelivery';

/**
 * `onNote` keeps what was said. Without `at` nothing comes back: the form
 * keeps nothing on the phone either. `empty` says that nothing is kept there
 * yet. `several`: each recording is one more, none takes the place of another.
 */
export function useNoteRecorder(onNote: (card: RecordedCard) => void, language: AudioLanguage | null | undefined, at: NotePlace | undefined, empty: boolean, several = false) {
  const latest = useRef(onNote);
  const letGo = useRef<ReturnType<typeof useRecorder>['letGo'] | null>(null);
  const key = at?.key ?? undefined;
  const takeId = at?.takeId;
  // The recorder has already put the file in the blob store; the hash is
  // all the note needs. No journal target: nothing is appended until the
  // note itself is saved.
  const persist = async (card: RecordedCard) => {
    latest.current(card);
    if (!key || !at) return;
    if (!(await at.writeNow())) return false;
    if (!several) void letGo.current?.(key, takeId);
  };
  const rec = useRecorder(persist, undefined, language, key ? { key, ...(takeId ? { takeId } : {}) } : undefined);
  const { takeWaiting } = rec;
  useInsertionEffect(() => { latest.current = onNote; letGo.current = rec.letGo; });
  const ready = !!at?.loaded && empty;
  useEffect(() => { if (ready && key) void takeWaiting(key, takeId); }, [ready, key, takeId, takeWaiting]);
  return rec;
}

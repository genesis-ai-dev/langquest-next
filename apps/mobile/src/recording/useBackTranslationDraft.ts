// A back translation in progress, kept on this phone (REV-5, decision 30):
// the recorded parts are cards in the blob store that nothing on the record
// names until Save puts them in one `produceContent`. So deleting a part is
// final, and nothing half-made ever reaches the grow-only review. The list
// is in AsyncStorage (keyed by language, person, passage and kind;
// see workspaceModel.ts) so it survives leaving the screen or a restart.
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Card } from '@langquest-next/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { t } from '../i18n';
import { noteExpected, reportError } from '../diagnostics/report';
import { recorderFaultCode } from '../diagnostics/recorderFaultModel';
import { parseBackTranslationDraft, withoutPart, withPart, type BackTranslationDraft } from './workspaceModel';

/** A draft that could not be read is never overwritten: writes refuse until it can be. */
class DraftUnreadable extends Error {
  override name = 'DraftUnreadable';
}

export function useBackTranslationDraft(key: string, fromTakeId: string) {
  const [draft, setDraft] = useState<BackTranslationDraft | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [problem, setProblem] = useState('');
  const current = useRef<BackTranslationDraft | null>(null);
  // Every read and write goes through one chain, starting with the load, so
  // parts that land quickly one after another are all kept, in order.
  const chain = useRef<Promise<unknown> | null>(null);
  const mounted = useRef(true);
  const started = useCallback(() => {
    if (chain.current) return chain.current;
    chain.current = AsyncStorage.getItem(key).then((raw) => {
      current.current = parseBackTranslationDraft(raw);
      if (mounted.current) { setDraft(current.current); setLoaded(true); }
    }, (e: unknown) => {
      const id = reportError('back translation draft: read', e);
      if (mounted.current) { setProblem(t('recording.backTranslation.draftUnreadable', { code: id })); setLoaded(true); }
      throw new DraftUnreadable('draft unreadable'); // i18n-ignore: an internal error's message, never shown
    });
    chain.current.catch(() => undefined); // reported above; writes see the refusal
    return chain.current;
  }, [key]);
  useEffect(() => {
    mounted.current = true;
    void started();
    return () => { mounted.current = false; };
  }, [started]);

  const write = useCallback((change: (d: BackTranslationDraft | null) => BackTranslationDraft | null): Promise<void> => {
    const run = started().then(async () => {
      const next = change(current.current);
      if (next && next.cards.length > 0) await AsyncStorage.setItem(key, JSON.stringify(next));
      else await AsyncStorage.removeItem(key);
      current.current = next && next.cards.length > 0 ? next : null;
      if (mounted.current) setDraft(current.current);
    });
    // A failed write leaves the chain usable; an unreadable draft keeps refusing.
    // The caller says it failed (a part's save is the recorder's); it is counted here, a full phone apart.
    chain.current = run.catch((e: unknown) => {
      if (e instanceof DraftUnreadable) throw e;
      noteExpected('back translation draft: write', e, recorderFaultCode(e) === 'nospace' ? 'nospace' : 'write');
    });
    return run;
  }, [key, started]);

  return {
    draft,
    loaded,
    /** Set when the stored draft could not be read. */
    problem,
    /** A recorded part, made from this version unless it says another; resolves once it is on disk, so the recorder keeps the file until then. */
    add: useCallback((card: Card, madeFrom = fromTakeId) => write((d) => withPart(d, madeFrom, card)), [write, fromTakeId]),
    remove: useCallback((hash: string) => write((d) => withoutPart(d, hash)), [write]),
    /** Every piece at once, as Undo or Redo puts them. */
    replace: useCallback((cards: Card[]) => write((d) => ({ fromTakeId: d?.fromTakeId ?? fromTakeId, cards })), [write, fromTakeId]),
    /** After Save: the parts are on the record now. */
    clear: useCallback(() => write(() => null), [write])
  };
}

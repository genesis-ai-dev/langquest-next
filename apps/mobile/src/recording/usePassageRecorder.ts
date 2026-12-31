// The recorder of a passage's workspace (useWorkspace.ts): each part it saves
// goes on the record, and uploads wait until the microphone closes.
import { newCommandId, commands } from '@langquest-next/core';
import { useCallback, useEffect, useInsertionEffect, useRef } from 'react';
import { t } from '../i18n';
import type { PassageView } from '../passage/passageView';
import type { Ctx } from '../shell/ctx';
import { indexesFor } from '../sync/indexes';
import { useListenLoop } from './useListenLoop';
import { useRecorder } from './useRecorder';
import type { RecordedCard } from './useTakeDelivery';

export function usePassageRecorder(ctx: Ctx, v: Pick<PassageView, 'unitId' | 'languageId'>) {
  const { unitId, languageId } = v;
  // Cards arrive from the recorder already saved (addRecording, id chosen
  // before any save step, journaled against this passage). The latest
  // render's context is used so a card is never saved against stale state.
  const latestCtx = useRef(ctx);
  useInsertionEffect(() => { latestCtx.current = ctx; });
  const persist = useCallback(async (card: RecordedCard) => {
    const current = latestCtx.current;
    const s = current.language.state;
    if (!s) throw new Error(t('translate.orgLoading'));
    // The card's id is the journal's, which names nobody. Whoever is signed in now writes the event.
    const commandId = newCommandId(current.session.actorId, card.id);
    await current.language.run(commands(s, indexesFor(s)).addRecording({
      commandId, recordingId: commandId, unitId, kind: 'target',
      card: { hash: card.ref.hash, durationMs: card.durationMs, format: card.ref.format }
    }));
    current.language.triggerUpload();
  }, [unitId]);
  const rec = useRecorder(persist, { orgId: ctx.language.orgId, languageId, unitId });
  const loop = useListenLoop(rec);
  const session = loop.phase !== 'off';
  const recording = session || rec.manualOn;
  // Uploads wait while the microphone is open (useLanguage `isDeferred`), so
  // the parts of a session go up when it ends, not at the next minute's tick (G10.3).
  const recorderIdle = !recording && !rec.busy;
  const triggerUpload = ctx.language.triggerUpload;
  const wasActive = useRef(false);
  useEffect(() => {
    if (!recorderIdle) { wasActive.current = true; return; }
    if (wasActive.current) { wasActive.current = false; triggerUpload(); }
  }, [recorderIdle, triggerUpload]);

  return { rec, loop, session, recording };
}

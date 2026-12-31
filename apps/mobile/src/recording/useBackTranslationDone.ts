// The end of a back translation (btWorkspace.tsx): its notes at moments, kept
// until it is done (decision 127), and Done, which puts the parts on the
// record in one go and asks whoever does the next check.
import { newCommandId, commands, type EventSpec, type KindDef, type ReviewView, type Version } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import type { PassageView } from '../passage/passageView';
import { EMPTY_BACK_NOTES, isBackNotesDraft, noteText, piecesInOrder } from './backTranslationParts';
import { useDraft } from '../drafts/useDraft';
import { forgetNotesOf } from './recordingJournal';
import { noteIn } from './notePlace';
import { draftKey } from '../drafts/draftModel';
import { goesWhenConnected, sentText } from '../passage/recordModel';
import { sendTargetLabel } from '../passage/recordTextModel';
import { sendToInput } from '../passage/sendTarget';
import type { DoneAsk } from './publish';
import { useNextCheck } from './useNextCheck';
import { failureMessage, reportError } from '../diagnostics/report';
import { capitalize, shippedBackTranslation } from './backTranslationText';
import type { BackTranslating } from './useBackTranslation';

export type BackDone = ReturnType<typeof useBackTranslationDone>;

export function useBackTranslationDone(ctx: Ctx, v: PassageView, kind: KindDef, of: Version, made: ReviewView | undefined, b: BackTranslating) {
  const { state, unitId, languageId, p } = v;
  const produces = kind.produces!;
  const shipped = shippedBackTranslation(kind);
  const me = ctx.session.actorId;
  const requestId = ctx.params['requestId'];
  const request = (requestId ? p.requests.find((r) => r.id === requestId) : undefined)
    ?? p.openRequests.find((r) => r.what === 'review' && r.kindId === kind.id && r.profileId === me);
  const pieces = piecesInOrder(b.parts);
  // ---- notes at moments, and Done ----
  // Kept as they are said or typed, only for whoever is making it, until it is done (decision 127).
  const said = useDraft(draftKey('bt', me, languageId, unitId, kind.id), EMPTY_BACK_NOTES, isBackNotesDraft);
  const { notes, noteHash } = said.value;
  const setNoteHash = (h: string | null) => said.set((d) => ({ ...d, noteHash: h }));
  /** A moment's note left with ✕: what was said goes, also when it never saved. */
  const dropNote = () => { setNoteHash(null); if (said.key) void forgetNotesOf(said.key); };
  const [noteAt, setNoteAt] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const { nextUp, targets, selfCheck } = useNextCheck(ctx, v, kind.id);
  async function publish(extra: string, ask: DoneAsk) {
    const note = noteText(notes, extra);
    const sendTo = ask && 'kindId' in ask ? targets[ask.kindId] : undefined;
    const offline = ctx.language.online === false;
    let message = goesWhenConnected(shipped ? t('backTranslation.published') : t('backTranslation.whatPublished', { what: capitalize(produces.what) }), offline);
    let specs: EventSpec[];
    try {
      const c = commands(state, indexesFor(state));
      specs = c.produceContent({
        commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), fromTakeId: of.takeId, kindId: kind.id, cards: pieces,
        ...(note ? { note } : {}), ...(noteHash ? { noteBlobHash: noteHash } : {}), ...(request ? { requestId: request.id } : {}), ...(made ? { of: made.id } : {})
      });
      if (ask && 'kindId' in ask && sendTo) {
        const asked = c.ask(sendToInput({ commandId: newCommandId(ctx.session.actorId, Crypto.randomUUID()), unitId, kindId: ask.kindId, target: sendTo }));
        specs = [...specs, ...asked];
        message = sentText(sendTo, sendTargetLabel(sendTo, ctx.name), offline);
      }
    } catch (e) {
      ctx.toast(t('backTranslation.notPublished', { reason: failureMessage('back translation: save', e) }), 'problem');
      return;
    }
    setSaving(true);
    try {
      // Taken back from the record's History (Undo on it, Withdraw on the asking), not a toast (decisions 111, 134).
      await ctx.act(specs, message);
    } catch {
      setSaving(false); // ctx.act said what went wrong
      return;
    }
    // On the record now; a draft left behind is harmless (saved parts are never offered again).
    await b.drafts.clear().catch((e: unknown) => { reportError('back translation: clear draft', e); });
    b.forgetHistory();
    await said.clear();
    setSaving(false);
    setConfirming(false);
    // Back to the record, where who was asked shows; Someone else, or the check done now, opens there with the check chosen.
    const someone = ask && 'someoneElse' in ask ? ask.someoneElse : ask && 'kindId' in ask && !sendTo ? ask.kindId : undefined;
    const checkNow = ask && 'checkNow' in ask ? ask.checkNow : undefined;
    ctx.go('passage_record', { unitId, languageId, ...(checkNow ? { checkNow } : someone ? { askSomeone: someone } : { asked: `bt:${Date.now()}` }) });
  }

  return { request, pieces, said, setNoteHash, dropNote, noteAtDraft: noteIn(said), noteAt, setNoteAt, confirming, setConfirming, saving, publish, next: nextUp ? { kinds: nextUp.kinds, targets, selfCheck } : null };
}

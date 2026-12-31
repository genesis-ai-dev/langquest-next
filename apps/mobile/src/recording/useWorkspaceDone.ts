// Done on the recording workspace (useWorkspace.ts): the parts become a
// version, and the next check is asked for in the same tap (REC-W3, REC-W4;
// decision 127).
import { newCommandId, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { failureMessage } from '../diagnostics/report';
import { t } from '../i18n';
import type { PassageView } from '../passage/passageView';
import { goesWhenConnected, sentText } from '../passage/recordModel';
import { sendTargetLabel } from '../passage/recordTextModel';
import { sendToInput } from '../passage/sendTarget';
import type { Ctx } from '../shell/ctx';
import type { useUsage } from '../sources/useUsage';
import { indexesFor } from '../sync/indexes';
import type { DoneAsk } from './publish';
import { useNextCheck } from './useNextCheck';
import { publishSpecs } from './workspaceModel';

export function useWorkspaceDone(ctx: Ctx, v: PassageView, d: {
  /** Done's screen is open, over parts that can be heard here. */
  open: boolean;
  list: string[];
  /** The take the version continues. */
  parent: () => string | null;
  /** The key words tied to it, for someone who may tie them. */
  tied: ReadonlySet<string> | null;
  used: () => ReturnType<ReturnType<typeof useUsage>['items']>;
  /** It is on the record. */
  onDone: () => void;
}) {
  const { state, unitId, languageId, p } = v;
  const me = ctx.session.actorId;
  const nextN = p.nextVersionN;
  const [publishing, setPublishing] = useState(false);
  const { nextUp, targets, selfCheck } = useNextCheck(ctx, v);
  async function publish(note: string, noteBlobHash: string | null, ask: DoneAsk): Promise<boolean> {
    if (!d.open) return false;
    const commandId = newCommandId(me, Crypto.randomUUID());
    let specs: EventSpec[];
    const sendTo = ask && 'kindId' in ask ? targets[ask.kindId] : undefined;
    const offline = ctx.language.online === false;
    // Sent on in the same write, so it is never published and forgotten (History's Withdraw takes the asking back).
    const sent = ask && 'kindId' in ask && sendTo ? { kindId: ask.kindId, questions: ask.questions, to: sendTo } : null;
    const message = sent ? sentText(sent.to, sendTargetLabel(sent.to, ctx.name), offline) : goesWhenConnected(t('translate.versionPublished', { n: nextN }), offline);
    try {
      specs = publishSpecs(state, indexesFor(state), {
        version: {
          commandId, unitId, cardHashes: d.list, actorId: me, parentTakeId: d.parent(),
          ...(note.trim() ? { note: note.trim() } : {}), ...(noteBlobHash ? { noteBlobHash } : {})
        },
        tied: d.tied, used: d.used(),
        ask: sent ? { ...sendToInput({ commandId: newCommandId(me, Crypto.randomUUID()), unitId, kindId: sent.kindId, target: sent.to }), ...(sent.questions.length ? { questions: sent.questions } : {}) } : null
      });
    } catch (e) {
      ctx.toast(t('translate.notPublished', { reason: failureMessage('workspace: publish', e) }), 'problem');
      return false;
    }
    setPublishing(true);
    try {
      // Taken back from the record's History (Withdraw), not a toast (decision 134).
      await ctx.act(specs, message);
      d.onDone();
      // The voice note said on the Done screen was kept while uploads waited: send it now.
      ctx.language.triggerUpload();
      // Back to the record, where the version and who was asked show; Someone else, or the check done now, opens there with the check chosen.
      const someone = ask && 'someoneElse' in ask ? ask.someoneElse : ask && 'kindId' in ask && !sendTo ? ask.kindId : undefined;
      const checkNow = ask && 'checkNow' in ask ? ask.checkNow : undefined;
      ctx.go('passage_record', { unitId, languageId, ...(checkNow ? { checkNow } : someone ? { askSomeone: someone } : { asked: `${nextN}:${Date.now()}` }) });
      return true;
    } catch { return false; /* ctx.act said what went wrong */ }
    finally { setPublishing(false); }
  }

  return { publishing, nextUp, targets, selfCheck, publish };
}

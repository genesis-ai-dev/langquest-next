// Clean up on the recording workspace (decision 179, useWorkspace.ts): the
// parts it is offered for, the sheet for them, and the picks as one change.
import { cleanUpOf, commands, decodeHlc, newCommandId, type CleanUpChoice, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { failureMessage } from '../diagnostics/report';
import { t } from '../i18n';
import { formatDay } from '../i18n/format';
import type { PassageView } from '../passage/passageView';
import type { Ctx } from '../shell/ctx';
import { indexesFor } from '../sync/indexes';
import { CLEAN_UP_TOOL, cleanUpOffer } from './cleanUpModel';
import type { CleanUpPart } from './CleanUpSheet';
import { partLabel } from './model';
import type { Part } from './recorder';
import { cleanUpNoteOf, type CleanUpNote, type PartsSnap, type SlotRow } from './workspaceModel';

export function useWorkspaceCleanUp(ctx: Ctx, v: PassageView, c: {
  list: string[]; rows: readonly SlotRow[]; durations: ReadonlyMap<string, number>;
  /** Nothing may change now: something is being recorded or saved, or cannot be heard here. */
  busy: boolean;
  /** The take a change continues, and the parts as they are now. */
  parent: () => string | null; now: () => PartsSnap;
  change: (specs: EventSpec[], step: { before: PartsSnap; after: PartsSnap }, message: string) => Promise<boolean>;
  onCleaned: (hashes: string[]) => void;
}) {
  const { state, unitId } = v;
  const { list, rows, durations } = c;
  const me = ctx.session.actorId;
  // The ⋯ on the card opens it for the parts it is offered for, as they were
  // when it opened; the picks become one change, which Undo takes back.
  const [cleaningUp, setCleaningUp] = useState<{ parts: CleanUpPart[]; before: number } | null>(null);
  async function keepCleanUp(choices: CleanUpChoice[], limitDb: number | null): Promise<boolean> {
    if (c.busy || choices.length === 0) return false;
    const how = { tool: CLEAN_UP_TOOL, ...(limitDb === null ? {} : { limitDb }) };
    let specs: EventSpec[];
    try {
      specs = commands(state, indexesFor(state)).cleanUpParts({ commandId: newCommandId(me, Crypto.randomUUID()), unitId, actorId: me, cardHashes: list, parentTakeId: c.parent(), parts: choices, ...how });
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: failureMessage('workspace: clean up', e) }), 'problem');
      return false;
    }
    const before = c.now();
    const swap = new Map(choices.flatMap((x) => (x.use === 'cleaned' ? [[x.hash, x.cleaned.hash] as const] : [])));
    const notes = (pick: (x: CleanUpChoice) => CleanUpNote | null) => Object.fromEntries(choices.map((x) => [x.hash, pick(x)]));
    const after: PartsSnap = {
      list: list.map((h) => swap.get(h) ?? h), marks: before.marks,
      cleanUps: notes((x) => (x.use === 'cleaned' ? { use: 'cleaned', cleanedHash: x.cleaned.hash, cleanedFormat: x.cleaned.format, ...how } : { use: 'original', ...how }))
    };
    const one = choices.length === 1 ? choices[0]! : null;
    const name = one ? cleaningUp?.parts.find((p) => p.hash === one.hash)?.label ?? partLabel(list.indexOf(one.hash)) : '';
    const message = !one ? t('translate.partsCleaned', { count: choices.length })
      : one.use === 'cleaned' ? t('translate.partCleaned', { part: name }) : t('translate.partKept', { part: name });
    if (!await c.change(specs, { before: { ...before, cleanUps: notes((x) => cleanUpNoteOf(state, unitId, x.hash)) }, after }, message)) return false;
    // The cleaned sounds go up now, and show as a new recording does.
    ctx.language.triggerUpload();
    c.onCleaned([...swap.values()]);
    return true;
  }

  const offer = cleanUpOffer(state, unitId, list);
  const offered = new Set(offer.offered);
  const parts: Part[] = list.map((hash, i) => {
    // Tried in Clean up and kept as recorded: the grey ear says who, and when (decision 179).
    const note = cleanUpOf(state, unitId, hash);
    const kept = note?.value.use === 'original' ? { by: ctx.name(note.value.actorId), when: formatDay(decodeHlc(note.hlc).wallMs) } : null;
    // A noisy part's warning opens Clean up for it alone (decision 181).
    return { hash, ...(durations.has(hash) ? { durationMs: durations.get(hash)! } : {}), ...(kept ? { kept } : {}),
      ...(offered.has(i) ? { cleanUp: () => openCleanUp([i]) } : {}) };
  });
  // The ⋯ opens Clean up for every part it is offered for; a noisy part's warning, for that part alone.
  const openCleanUp = (which: readonly number[] = offer.offered) => {
    if (c.busy) return;
    const names = new Map(rows.flatMap((r) => (r.kind === 'part' ? [[r.index, partLabel(r.n - 1)] as const] : [])));
    setCleaningUp({ parts: which.map((i) => ({ hash: list[i]!, label: names.get(i) ?? partLabel(i), ...(parts[i]?.durationMs !== undefined ? { durationMs: parts[i].durationMs } : {}) })),
      before: which === offer.offered ? offer.before.length : 0 });
  };

  return { offer, parts, cleaningUp, setCleaningUp, keepCleanUp, openCleanUp };
}

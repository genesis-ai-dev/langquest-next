// Back translation, as it is being made (btWorkspace.tsx): the parts and what
// is said for each, kept on this phone until Done (decision 30), the part
// being said, the recorder that listens and speaks in turns (LAN-23), and
// Undo and Redo (Caleb, 2026-10-16).
import type { KindDef, ReviewView, Version } from '@langquest-next/core';
import { useCallback, useEffect, useInsertionEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { unheardOf } from '../audio/clipReachModel';
import { useClipsReach } from '../audio/useClipsReach';
import { usePartVerses } from '../passage/useVerses';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatNumber } from '../i18n/format';
import type { PassageView } from '../passage/passageView';
import { useBackTranslationDraft } from './useBackTranslationDraft';
import { backParts, nextPart, partAfter, pieceFor, sourceParts, type BackPart } from './backTranslationParts';
import { useListenLoop } from './useListenLoop';
import { backTranslationDraftKey, cardDurations, parsePiecesHistory, piecesHistoryKey, unsavedParts, type PiecesSnap } from './workspaceModel';
import { useUndoHistory } from '../drafts/useUndoHistory';
import { forgetUndoHistory } from '../drafts/undoHistory';
import { didStep, redoStep, undoStep } from '../ui/undoModel';
import { failureMessage } from '../diagnostics/report';
import { useRecorder } from './useRecorder';
import type { RecordedCard } from './useTakeDelivery';
import { spanName } from './verseModel';

export type BackTranslating = ReturnType<typeof useBackTranslation>;

/** What is said back of each part, the recorder that says it, and Undo; `made` is the content it is made from, when that is another step's. */
export function useBackTranslation(ctx: Ctx, v: PassageView, kind: KindDef, of: Version, made: ReviewView | undefined) {
  const { state, unitId, languageId, p } = v;
  const me = ctx.session.actorId;
  const draftKey = backTranslationDraftKey({ languageId, actorId: me, unitId, kindId: kind.id });
  const drafts = useBackTranslationDraft(draftKey, of.takeId);
  const unsaved = useMemo(() => unsavedParts(state, drafts.draft), [state, drafts.draft]);
  const durations = useMemo(() => cardDurations(state, unitId), [state, unitId]);
  const source = useMemo(() => sourceParts(of.cardHashes, (h) => durations.get(h)), [of.cardHashes, durations]);
  // Each part's verses, when the version has them (decisions.md 82); a part without one just has its number.
  const partVerses = usePartVerses(ctx, state, unitId, of.cardHashes);
  const verseOf = (i: number) => { const l = partVerses.rows[i]?.label; return l ? spanName(partVerses.verses, l.s, l.e) : null; };
  const parts = useMemo(() => backParts(source, unsaved), [source, unsaved]);
  // What the content it is made from said for each part, by part.
  const heardParts = useMemo(() => (made ? backParts(source, made.artifacts ?? []) : null), [made, source]);
  const madeFrom = drafts.draft && unsaved.length > 0 && drafts.draft.fromTakeId !== of.takeId
    ? p.versions.find((x) => x.takeId === drafts.draft!.fromTakeId) : undefined;

  // The part being worked on: the next one to say, until the person picks another.
  const [picked, setPicked] = useState<number | null>(null);
  const focus = Math.min(picked ?? nextPart(parts), Math.max(0, parts.length - 1));
  const part = parts[focus];
  // A part that cannot be heard on this device is not said back from here (LAN-317,
  // docs/decisions/2026-11-20-unheard-recordings-are-not-judged-or-changed.md): Record and Note wait, and the footer says why.
  // What was said before stays, and Done still sends it.
  const heardHashes = useMemo<string[]>(() => (part ? (heardParts ? heardParts[part.index]?.cards.map((c) => c.hash) ?? [] : [part.hash]) : []), [part, heardParts]);
  const partUnheard = unheardOf(useClipsReach(ctx.language, heardHashes));
  const focusRef = useRef(focus);
  useInsertionEffect(() => { focusRef.current = focus; });

  // Each piece lands in the draft already saying which part it is about: the one it was said for, also after a
  // Retry or a restart (LAN-611).
  const add = drafts.add;
  const persist = useCallback(async (card: RecordedCard) => {
    const at = card.place;
    const piece = { hash: card.ref.hash, durationMs: card.durationMs, format: card.ref.format };
    await add(at?.atMs === undefined ? piece : pieceFor({ startMs: at.atMs }, piece), at?.takeId);
  }, [add]);
  const rec = useRecorder(persist, undefined, ctx.language, part ? { key: draftKey, takeId: of.takeId, atMs: part.startMs } : undefined);
  // A piece too short to keep is said (decisions.md 106).
  const loop = useListenLoop(rec);
  const session = loop.phase !== 'off';
  const recording = session || rec.manualOn;
  const [working, setWorking] = useState(false);
  const blocked = recording || rec.busy || working || !drafts.loaded || !!drafts.problem;

  // When a part has been said and recording stops, the next part to say lights up.
  const saidFor = useRef<number | null>(null);
  useEffect(() => {
    // A session keeps to the part it started on: "the next part to say" moves as soon as a piece
    // lands, and every later piece of the same session would otherwise go to the part after it.
    if (session) { saidFor.current = focusRef.current; setPicked((p) => p ?? focusRef.current); return; }
    if (saidFor.current === null || rec.busy) return;
    const was = saidFor.current;
    if (parts[was]?.cards.length) { saidFor.current = null; setPicked(partAfter(parts, was)); }
  }, [session, rec.busy, parts]);

  // ---- undo and redo (Caleb, 2026-10-16) ----
  // Kept beside the draft on this phone until Done, as the draft is.
  const historyKey = piecesHistoryKey({ languageId, actorId: me, unitId, kindId: kind.id });
  const { history, loaded: historyLoaded, set: setHistory } = useUndoHistory(historyKey, parsePiecesHistory);
  const piecesNow = (): PiecesSnap => [...(drafts.draft?.cards ?? [])];
  // What was said here and never saved comes back once the draft and its history are read (LAN-611).
  const ready = drafts.loaded && !drafts.problem && historyLoaded;
  const { takeWaiting } = rec;
  useEffect(() => { if (ready) void takeWaiting(draftKey); }, [ready, takeWaiting, draftKey]);
  // The parts a recording or an undo changed are shaded until the next recording.
  const [justSaid, setJustSaid] = useState<ReadonlySet<number>>(() => new Set());
  const partsOf = (cards: readonly { hash: string }[]) => {
    const hashes = new Set(cards.map((c) => c.hash));
    return new Set(parts.filter((x) => x.cards.some((c) => hashes.has(c.hash))).map((x) => x.index));
  };
  // The pieces as a recording session, a Retry or parts that come back found them, until what it added is one change to undo.
  const [session0, setSession0] = useState<PiecesSnap | null>(null);
  if (ready && (recording || rec.busy) && !session0) setSession0(piecesNow());
  const settled = !recording && !rec.busy;
  const nowCards = drafts.draft?.cards;
  useEffect(() => {
    const start = session0;
    if (!start) return;
    const was = new Set(start.map((c) => c.hash));
    const added = (nowCards ?? []).filter((c) => !was.has(c.hash));
    setJustSaid((prev) => { const next = partsOf(added); return prev.size === next.size && [...next].every((i) => prev.has(i)) ? prev : next; });
    if (!settled) return;
    setSession0(null);
    setHistory((h) => didStep(h, { before: start, after: [...(nowCards ?? [])], what: t('translate.newRecording') }));
  }, [session0, settled, nowCards]); // eslint-disable-line react-hooks/exhaustive-deps -- partsOf and setHistory read only what this render shows

  async function clearPart(target: BackPart) {
    // A part that cannot be heard here keeps what was said for it: it could not be said again (LAN-317).
    if (blocked || target.cards.length === 0 || (target.index === focus && partUnheard)) return;
    setWorking(true);
    const before = piecesNow();
    const gone = new Set(target.cards.map((c) => c.hash));
    try {
      for (const c of target.cards) await drafts.remove(c.hash);
      setPicked(target.index);
      const what = t('backTranslation.partDeleted', { n: formatNumber(target.index + 1) });
      setHistory((h) => didStep(h, { before, after: before.filter((c) => !gone.has(c.hash)), what }));
      AccessibilityInfo.announceForAccessibility(what);
    } catch (e) {
      ctx.toast(t('backTranslation.notDeleted', { reason: failureMessage('back translation: delete part', e) }), 'problem');
    } finally { setWorking(false); }
  }

  async function travel(which: 'undo' | 'redo') {
    if (blocked || !historyLoaded) return;
    const step = which === 'undo' ? undoStep(history) : redoStep(history);
    if (!step) return;
    setWorking(true);
    try {
      await drafts.replace(step.to);
      setHistory(step.history);
      const was = new Set(step.from.map((c) => c.hash));
      setJustSaid(partsOf(step.to.filter((c) => !was.has(c.hash))));
      AccessibilityInfo.announceForAccessibility(step.what ? t(which === 'undo' ? 'common.undoneWhat' : 'common.redoneWhat', { what: step.what })
        : which === 'undo' ? t('common.undone') : t('translate.redone'));
    } catch (e) {
      ctx.toast(t(which === 'undo' ? 'common.notUndone' : 'common.notSaved', { reason: failureMessage(`back translation: ${which}`, e) }), 'problem');
    } finally { setWorking(false); }
  }
  const lastDone = history.done[history.done.length - 1];
  const lastUndone = history.undone[history.undone.length - 1];

  return {
    drafts, parts, part, focus, setPicked, verseOf, madeFrom, heardHashes, partUnheard, rec, loop, session, recording, blocked, justSaid, clearPart, travel,
    canUndo: !!lastDone && !blocked && historyLoaded, canRedo: !!lastUndone && !blocked && historyLoaded, undoWhat: lastDone?.what, redoWhat: lastUndone?.what,
    /** Its undo history ends with the draft. */
    forgetHistory: () => forgetUndoHistory(historyKey)
  };
}

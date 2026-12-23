// The recording workspace's state and every write it makes (screens/translate.tsx
// draws it): which draft is open (decisions.md 83), the parts and where the
// next one goes (LAN-83), composing what is said into the draft as it lands
// (REC-W2), deleting, moving, cleaning up (decision 179), verse labels
// (decisions.md 82), Undo and Redo (Caleb, 2026-10-16), and Done (REC-W3,
// REC-W4; decision 127). The rules and the events they mean are
// workspaceModel.ts.
import { newCommandId, checkShows, commands, partMarksFor, RECORD_STEP, versesInChapter, type EventSpec, type PartMark } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useEffect, useInsertionEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { indexesFor } from '../sync/indexes';
import { versionTitle, type PassageView } from '../passage/passageView';
import { startedFrom } from '../passage/versionsModel';
import { useUndoHistory } from '../drafts/useUndoHistory';
import { forgetUndoHistory } from '../drafts/undoHistory';
import { didStep, emptyHistory, redoStep, undoStep } from '../ui/undoModel';
import type { UndoRedoProps } from '../ui/undoRedo';
import { failureMessage } from '../diagnostics/report';
import { useBible } from '../helps/useBible';
import { useUsage } from '../sources/useUsage';
import { catalogVerses } from '../sources/model';
import { useClipsReach } from '../audio/useClipsReach';
import { canHear, unheardOf } from '../audio/clipReachModel';
import { unsentOf } from '../audio/clipsAvailable';
import { partLabel, recorderLines } from './model';
import { pendingPassageCards } from './recordingFlow';
import { rememberedSplit } from './splitModel';
import { partsInPlace, recordPlaces, type Aim, type Hole } from './recordPlaceModel';
import { useAnswering } from './useAnswering';
import { useComposeDraft } from './useComposeDraft';
import { useDragScroll } from './useDragScroll';
import { useOpenDraft } from './useOpenDraft';
import { usePassageRecorder } from './usePassageRecorder';
import { useWorkspaceCleanUp } from './useWorkspaceCleanUp';
import { useWorkspaceDone } from './useWorkspaceDone';
import { passageVerseKeys } from './verseModel';
import {
  canPublish, cardDurations, clearListSpecs, doneShows, marksKeepingLabels, marksOf, movedList, partMaker, removeCardSpecs, restoreSpecs, sameCards,
  changedParts, historyFits, parsePartsHistory, partsHistoryKey, tiedTermIds, type PartsHistory, type PartsSnap, type RecordTarget, type SlotRow
} from './workspaceModel';

/** Said to a screen reader where a toast used to say it: the change shows on the card. */
const say = (message: string) => AccessibilityInfo.announceForAccessibility(message);

/** The workspace for one draft of a passage: what screens/translate.tsx's WorkspaceBody draws, and what its buttons do. */
export function useWorkspace(ctx: Ctx, v: PassageView) {
  const { state, unitId, languageId, p } = v;
  const me = ctx.session.actorId;
  const stateRef = useRef(state);
  useInsertionEffect(() => { stateRef.current = state; });
  const idx = indexesFor(state);
  const latest = p.latest;
  const nextN = p.nextVersionN;
  const isFirst = !latest;

  const { mine, root, draft, startFrom, startCards, name, parentNow, draftIn, adopt } = useOpenDraft(ctx, v, stateRef);

  // ---- the list of takes (REC-W2) ----
  const pendingCards = useMemo(() => pendingPassageCards(state, unitId, me), [state, unitId, me]);
  const pending = useMemo(() => pendingCards.map((c) => c.hash), [pendingCards]);
  const durations = useMemo(() => cardDurations(state, unitId), [state, unitId]);
  const draftCards = draft?.cardHashes;
  const [cleared, setCleared] = useState(false);
  // Where what is said next goes (LAN-83): the end, a gap (before a part:
  // verses left for later, decisions.md 82, or a deleted part's place), or
  // over a part, which it replaces. Tapping the end, a gap or a part
  // chooses; deleting a part chooses its place. `mark` is the verses the
  // first part said there takes; the rest are more of them.
  const [aim, setAim] = useState<Aim>({ kind: 'end' });
  // A deleted part's place, kept open as a gap until something is recorded into it (one at a time).
  const [hole, setHole] = useState<Hole | null>(null);
  // The card's rows as last drawn, for what a tap chose.
  const rowsRef = useRef<SlotRow[]>([]);
  const list = useMemo(() => partsInPlace({
    ...(draftCards ? { draftCards } : {}), ...(startCards ? { latestCards: startCards } : {}), pending, cleared
  }, aim), [draftCards, startCards, pending, cleared, aim]);
  // Part of the draft cannot be heard here: nothing changes it and Done waits until it is (LAN-317).
  const reach = useClipsReach(ctx.language, list);
  const locked = unheardOf(reach);
  // Not uploaded yet, and every part still away is this person's own: it is on another device of theirs, which they can bring online.
  const lockedYours = locked === 'notSent' && unsentOf(ctx.language, list).every((h) => partMaker(state, unitId, h) === me);
  const changed = canPublish(list, latest?.cardHashes);
  // While the parts are still the version's they started from, the card is named for it (LAN-83).
  const fromVersion = startedFrom(p.versions, startFrom);
  const recorderGroupTitle = fromVersion && startCards && sameCards(list, startCards) ? versionTitle(fromVersion) : undefined;
  const [split, setSplit] = useState(() => rememberedSplit('workspace'));
  // Publish from the Versions page opens the publish screen at once.
  const publishParam = ctx.params['publish'] === '1';
  const [confirming, setConfirming] = useState(publishParam);
  // Whether the draft could be heard here while Done was open: then going offline does not close it (workspaceModel `doneShows`).
  const [heardAtDone, setHeardAtDone] = useState(false);
  const heardWhileOpen = confirming && (heardAtDone || canHear(reach));
  if (heardWhileOpen !== heardAtDone) setHeardAtDone(heardWhileOpen);
  const doneOpen = doneShows({ asked: confirming, locked, heardWhileOpen });
  // Done asked for while the draft is locked is dropped, not kept waiting: its screen would open by itself, later, when the audio arrives.
  useEffect(() => { if (confirming && !doneOpen) setConfirming(false); }, [confirming, doneOpen]);

  const { rec, loop, session, recording } = usePassageRecorder(ctx, v);

  // The verses of the passage, set once the Bible's range is known (below); read by the compose effect.
  const verseKeysRef = useRef<string[]>([]);
  const { composing, composeError, setComposeError } = useComposeDraft(ctx, v, { list, pending, aim, setAim, hole, setHole, verses: verseKeysRef, parentNow, adopt });
  // A place is recorded into for one session; then the next part is at the end again.
  const filling = useRef(false);
  useEffect(() => {
    if (recording) { if (aim.kind !== 'end') filling.current = true; return; }
    if (!rec.busy && filling.current) { filling.current = false; setAim({ kind: 'end' }); }
  }, [recording, rec.busy, aim.kind]);

  // ---- deleting a take ----
  const [working, setWorking] = useState(false);
  const saving = rec.busy || composing || working;
  const blocked = saving || recording;
  /**
   * Writes a change to the parts; says what went wrong, and puts the list back, when it is not kept.
   * `quiet`: a verse label, which shows at once and blocks nothing while it is written.
   */
  async function change(specs: EventSpec[], step: { before: PartsSnap; after: PartsSnap }, message: string, nowCleared = cleared, quiet = false) {
    const wasCleared = cleared;
    adopt(specs);
    if (!quiet) setWorking(true);
    // Set first so the list does not flash back to the latest version's takes.
    setCleared(nowCleared);
    try {
      await ctx.language.run(specs);
      setHistory((h) => didStep(h, { ...step, what: message }));
      say(message);
      return true;
    } catch (e) {
      setCleared(wasCleared);
      ctx.toast(t('common.notSaved', { reason: failureMessage('workspace: change parts', e) }), 'problem');
      return false;
    } finally { if (!quiet) setWorking(false); }
  }
  async function remove(hash: string, label = partLabel(Math.max(0, list.indexOf(hash)))) {
    if (blocked || locked) return;
    // Its place stays open, chosen: what is said next goes there, taking its verses (LAN-83).
    const at = list.indexOf(hash);
    const was = { aim, hole };
    const next = at >= 0 && at < list.length - 1 ? list[at + 1]! : null;
    const mark = at >= 0 ? marks[at] ?? undefined : undefined;
    setHole(next ? { before: next, ...(mark ? { mark } : {}) } : null);
    setAim(next ? { kind: 'gap', before: next, ...(mark ? { mark } : {}) } : { kind: 'end' });
    const { specs, cleared: nowCleared } = removeCardSpecs(state, idx, {
      commandId: newCommandId(me, Crypto.randomUUID()), unitId, actorId: me, list, hash, pending: new Set(pending), parentTakeId: parentNow(),
      ...(draft ? { draftTakeId: draft.takeId } : {}), ...(startCards ? { latestCards: startCards } : {})
    });
    const before = snapNow();
    const left = list.filter((h) => h !== hash);
    if (!await change(specs, { before, after: { list: left, marks: marksOf(left, before) } }, t('translate.partDeleted', { part: label }), nowCleared)) {
      setAim(was.aim);
      setHole(was.hole);
    }
  }

  /** Every part off the list, to start over (LAN-83), once the person said yes. Undo brings them all back. */
  const [askingAll, setAskingAll] = useState(false);
  async function removeAll() {
    if (blocked || locked || list.length === 0) return;
    const label = recorderLines(list.length).group;
    const specs = clearListSpecs(state, idx, {
      commandId: newCommandId(me, Crypto.randomUUID()), unitId, list, pending: new Set(pending), parentTakeId: parentNow(), ...(draft ? { draftTakeId: draft.takeId } : {})
    });
    setAim({ kind: 'end' });
    setHole(null);
    await change(specs, { before: snapNow(), after: { list: [], marks: [] } }, t('translate.partDeleted', { part: label }), true);
  }

  /**
   * A part dragged by its grip (Caleb, 2026-10-16): the list in its new order
   * becomes the draft, and the moved part loses its verses, to be labelled
   * again where it is now; every other part keeps the verses it showed.
   */
  async function move(from: number, to: number) {
    if (blocked || locked || from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return;
    const before = snapNow();
    const moved = movedList(list, from, to);
    const hash = list[from]!;
    const after: PartsSnap = { list: moved, marks: verseKeys.length > 0 ? marksKeepingLabels(before, moved, verseKeys.length, new Set([hash])) : marksOf(moved, before) };
    const { specs } = restoreSpecs(state, idx, {
      commandId: newCommandId(me, Crypto.randomUUID()), unitId, actorId: me, to: after, verses: verseKeys, parentTakeId: parentNow(),
      ...(draft ? { draftTakeId: draft.takeId } : {}), ...(startCards ? { latestCards: startCards } : {})
    });
    // A deleted part's place is not kept across a move; what was chosen by a part stays with it.
    setHole(null);
    if (aim.kind === 'gap' && !aim.insert && hole?.before === aim.before) setAim({ kind: 'end' });
    await change(specs, { before, after }, t('translate.partMoved', { part: partLabel(from), place: partLabel(to) }));
  }

  // ---- undo and redo (Caleb, 2026-10-16) ----
  // Every change to the parts on this screen can be taken back and brought
  // back again while it is open: each is written as new events that put the
  // parts as they were, never by removing what was written.
  // Kept with the draft on this phone until it is published (usePartsHistory.ts).
  const historyKey = root ? partsHistoryKey({ languageId, actorId: me, unitId, draftId: root }) : null;
  const { history: storedHistory, loaded: historyLoaded, set: setHistory } = useUndoHistory(historyKey, parsePartsHistory);
  // The recorder pane scrolls while a part is held near its top or bottom.
  const dragScroll = useDragScroll();
  const snapNow = (): PartsSnap => ({ list: [...list], marks: list.map((_, i) => marks[i] ?? null) });
  async function travel(which: 'undo' | 'redo') {
    if (blocked || locked || !historyLoaded) return;
    const step = which === 'undo' ? undoStep(history) : redoStep(history);
    if (!step) return;
    const s = stateRef.current;
    const now = snapNow();
    const { specs, cleared: nowCleared } = restoreSpecs(s, indexesFor(s), {
      commandId: newCommandId(me, Crypto.randomUUID()), unitId, actorId: me, to: step.to, from: step.from, now, verses: verseKeys, parentTakeId: draftIn(s)?.takeId ?? parentNow(),
      ...(draft ? { draftTakeId: draft.takeId } : {}), ...(startCards ? { latestCards: startCards } : {})
    });
    const wasCleared = cleared;
    adopt(specs);
    setWorking(true);
    setCleared(nowCleared);
    setAim({ kind: 'end' });
    setHole(null);
    try {
      await ctx.language.run(specs);
      setHistory(step.history);
      // What changed is shaded, as a new recording is, and brought into view, so the tap visibly did something.
      const changedNow = changedParts(now, step.to);
      setJustSaid(new Set(changedNow));
      if (changedNow[0]) setShow({ hash: changedNow[0], at: Date.now() });
      say(step.what ? t(which === 'undo' ? 'common.undoneWhat' : 'common.redoneWhat', { what: step.what })
        : which === 'undo' ? t('common.undone') : t('translate.redone'));
    } catch (e) {
      setCleared(wasCleared);
      ctx.toast(t(which === 'undo' ? 'common.notUndone' : 'common.notSaved', { reason: failureMessage(`workspace: ${which}`, e) }), 'problem');
    } finally { setWorking(false); }
  }

  const { revising, request, answers } = useAnswering(ctx, p);

  // ---- reference (REC-W1, REC-W5; demo ADR-036): what is attached, one chip each ----
  // What was offered and used here goes on the record with the version (docs/reference-material.md).
  const usage = useUsage();
  // What the recorder shows is the language's to say (decisions.md 130).
  const shows = useMemo(() => checkShows(state, RECORD_STEP), [state]);
  const bible = useBible(ctx, unitId, languageId, { listen: loop.hooks, usage, hidden: doneOpen, shows: { audio: shows.bibleAudio, text: shows.bibleText } });
  // ---- verse labels on the parts (decisions.md 82) ----
  const v11n = bible.passage.versification;
  const verseKeys = useMemo(() => passageVerseKeys(bible.passage.range,
    (b, c) => (v11n ? versesInChapter(v11n, b, c) : undefined) ?? catalogVerses(b, c)), [bible.passage.range, v11n]);
  useInsertionEffect(() => { verseKeysRef.current = verseKeys; });
  const storedMarks = useMemo(() => partMarksFor(state, unitId, list, verseKeys), [state, unitId, list, verseKeys]);
  // What was just tapped shows at once; the record catches up a moment later.
  const [shownMarks, setShownMarks] = useState<{ list: string[]; marks: PartMark[] } | null>(null);
  useEffect(() => { setShownMarks(null); }, [state]);
  const marks = shownMarks && sameCards(shownMarks.list, list) ? shownMarks.marks : storedMarks;

  // ---- what was just recorded (Caleb, 2026-10-16) ----
  // A recording session is one change: its parts are shaded on the card
  // until the next session starts, and Undo takes the whole session back.
  const [session0, setSession0] = useState<PartsSnap | null>(null);
  const [justSaid, setJustSaid] = useState<ReadonlySet<string>>(() => new Set());
  const [show, setShow] = useState<{ hash: string; at: number } | null>(null);
  const settling = recording || rec.busy || composing || pending.length > 0;
  // A history the draft has moved on from (changed on another phone) would undo that work: it is not offered.
  const history: PartsHistory = historyFits(storedHistory, list) || settling || working ? storedHistory : emptyHistory;
  if (recording && !session0) setSession0({ list: [...list], marks: list.map((_, i) => marks[i] ?? null) });
  const sessionNew = session0 ? list.filter((h) => !session0.list.includes(h)) : null;
  useEffect(() => {
    const start = session0;
    if (!start || !sessionNew) return;
    setJustSaid((was) => (was.size === sessionNew.length && sessionNew.every((h) => was.has(h)) ? was : new Set(sessionNew)));
    if (settling) return;
    setSession0(null);
    // Back from the red view, the first part just said is brought into view on the open card.
    if (sessionNew[0]) setShow({ hash: sessionNew[0], at: Date.now() });
    setHistory((h) => didStep(h, { before: start, after: { list: [...list], marks: list.map((_, i) => marks[i] ?? null) }, what: t('translate.newRecording') }));
  }, [sessionNew?.join(), settling, list, marks]); // eslint-disable-line react-hooks/exhaustive-deps -- sessionNew is read by its joined value
  // A verse label is plain to see and easy to change again, so it says nothing (Caleb, 2026-10-16); Undo takes it back.
  const setMarks = (next: PartMark[], message: string) => {
    if (locked) return;
    const before = snapNow();
    const cards = list;
    let specs: EventSpec[];
    try {
      specs = commands(state, idx).setCardVerses({ commandId: newCommandId(me, Crypto.randomUUID()), unitId, cards, marks: next, verses: verseKeys });
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: failureMessage('workspace: verse labels', e) }), 'problem');
      return;
    }
    if (specs.length === 0) return;
    setShownMarks({ list: cards, marks: next });
    void change(specs, { before, after: { list: [...cards], marks: next } }, message, cleared, true).then((kept) => { if (!kept) setShownMarks(null); });
  };
  // Tapping the end, a gap or a part chooses where what is said next goes; tapping it again goes back to the end.
  const choose = (to: RecordTarget) => {
    if (blocked || locked) return;
    const same = (to.kind === 'end' && aim.kind === 'end') || (to.kind === 'gap' && aim.kind === 'gap' && aim.before === list[to.before])
      || (to.kind === 'over' && aim.kind === 'over' && aim.hash === list[to.index]);
    if (same || to.kind === 'end') { setAim({ kind: 'end' }); return; }
    if (to.kind === 'gap') {
      const before = list[to.before];
      if (!before) return;
      // A deleted part's verses, or the verses the gap leaves out.
      const row = rowsRef.current.find((r) => r.kind === 'gap' && r.before === to.before);
      // No gap there: the mark on the line above a part opens one (Caleb, 2026-10-16).
      if (!row) { setAim({ kind: 'gap', before, insert: true }); return; }
      const label = row.kind === 'gap' ? row.label : null;
      const mark: PartMark | undefined = hole?.before === before ? hole.mark : label ? { t: 'set', s: label.s, e: label.e } : undefined;
      setAim({ kind: 'gap', before, ...(mark ? { mark } : {}) });
      return;
    }
    const hash = list[to.index];
    if (!hash) return;
    const mark = marks[to.index] ?? undefined;
    const n = rowsRef.current.find((r) => r.kind === 'part' && r.index === to.index)?.n ?? to.index + 1;
    setAim({ kind: 'over', hash, n, ...(mark ? { mark } : {}) });
  };
  // A review note's Open names the part it is on: the workspace opens with that part chosen, once, so what is
  // said next records over it (docs/decisions/2026-12-03-a-note-says-what-it-is-on.md).
  const notedPart = ctx.params['part'];
  const aimedAtNote = useRef(false);
  useEffect(() => {
    if (aimedAtNote.current || !notedPart || blocked || locked) return;
    const index = list.indexOf(notedPart);
    if (index < 0) return;
    aimedAtNote.current = true;
    choose({ kind: 'over', index });
  }, [notedPart, list, blocked, locked]); // eslint-disable-line react-hooks/exhaustive-deps -- once, when the noted part is in the list: choose reads the rows as drawn then
  const tied = useMemo(() => tiedTermIds(state, draft?.takeId ?? startFrom), [state, draft?.takeId, startFrom]);
  // Tying a term is reference work (KeyTermLinked needs fill_reference), so
  // only someone who may tie carries ties onto the version they publish.
  const canTie = ctx.session.can('fill_reference');

  const { publishing, nextUp, targets, selfCheck, publish } = useWorkspaceDone(ctx, v, {
    open: doneOpen, list, parent: () => draft?.takeId ?? parentNow(), tied: canTie ? tied : null, used: () => usage.items(),
    onDone: () => {
      // The draft is over, and so is its undo history.
      if (historyKey) forgetUndoHistory(historyKey);
      setConfirming(false);
    }
  });

  // The parts card's rows and where the next part goes (LAN-83), and the verses it takes, for the recording view's title.
  const { rows, target, targetN, targetLabel } = recordPlaces({ list, marks, verses: verseKeys.length, aim, hole });
  useInsertionEffect(() => { rowsRef.current = rows; });
  const nextIndex = targetN - 1;
  const { offer, parts, cleaningUp, setCleaningUp, keepCleanUp, openCleanUp } = useWorkspaceCleanUp(ctx, v, {
    list, rows, durations, busy: blocked || !!locked, parent: parentNow, now: snapNow, change, onCleaned: (hashes) => setJustSaid(new Set(hashes))
  });
  // While a session is open its parts are not in the list yet (LAN-82): the next one's number is the session's.
  const sessionIndex = (rec.sessionNext ?? targetN) - 1;
  const record = () => void loop.toggle();
  const lastDone = history.done[history.done.length - 1];
  const lastUndone = history.undone[history.undone.length - 1];
  const undoRedo: UndoRedoProps = {
    canUndo: !!lastDone && !blocked && !locked && historyLoaded, canRedo: !!lastUndone && !blocked && !locked && historyLoaded,
    ...(lastDone?.what ? { undoWhat: lastDone.what } : {}), ...(lastUndone?.what ? { redoWhat: lastUndone.what } : {}),
    onUndo: () => void travel('undo'), onRedo: () => void travel('redo')
  };

  return {
    // which draft
    latest, nextN, isFirst, mine, draft, startFrom, startCards, name, root,
    // the parts, and whether they can be changed
    list, pending, locked, lockedYours, changed, recorderGroupTitle, split, setSplit, publishParam, setConfirming, doneOpen,
    rec, loop, session, recording, composeError, setComposeError, saving, blocked,
    remove, askingAll, setAskingAll, removeAll, move, cleaningUp, setCleaningUp, keepCleanUp, dragScroll, undoRedo,
    // feedback being answered, or a request
    revising, request, answers,
    // the reference, and the verses on the parts
    usage, shows, bible, verseKeys, marks, setMarks, justSaid, show, choose, tied, canTie,
    // Done
    publishing, nextUp, targets, selfCheck, publish,
    // the card's rows, and where the next part goes
    offer, parts, rows, target, targetN, nextIndex, openCleanUp, sessionIndex, targetLabel, record
  };
}

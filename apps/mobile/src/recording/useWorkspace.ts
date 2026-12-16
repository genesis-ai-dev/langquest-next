// The recording workspace's state and every write it makes (screens/translate.tsx
// draws it): which draft is open (decisions.md 83), the parts and where the
// next one goes (LAN-83), composing what is said into the draft as it lands
// (REC-W2), deleting, moving, cleaning up (decision 179), verse labels
// (decisions.md 82), Undo and Redo (Caleb, 2026-10-16), and Done (REC-W3,
// REC-W4; decision 127). The rules and the events they mean are
// workspaceModel.ts.
import {
  newCommandId, checkShows, cleanUpOf, commands, decodeHlc, derivePartVerses, derivePassage, draftsBy, partMarksFor, RECORD_STEP, skippedVerses, versesInChapter,
  type CleanUpChoice, type EventSpec, type LanguageState, type PartLabel, type PartMark
} from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import type { Ctx } from '../shell/ctx';
import { t } from '../i18n';
import { formatDay } from '../i18n/format';
import { indexesFor } from '../sync/indexes';
import { versionTitle, type PassageView } from '../passage/passageView';
import { draftName, draftOf, startedFrom } from '../passage/versionsModel';
import { goesWhenConnected, nextAfterDone, recordCan, sentText, usualTargets } from '../passage/recordModel';
import { nobodyElseReviews, sendTargetLabel } from '../passage/recordTextModel';
import { sendToInput } from '../passage/sendTarget';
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
import type { CleanUpPart } from './CleanUpSheet';
import { CLEAN_UP_TOOL, cleanUpOffer } from './cleanUpModel';
import { partLabel, recorderLines } from './model';
import type { DoneAsk } from './publish';
import type { Part } from './recorder';
import { pendingPassageCards } from './recordingFlow';
import { rememberedSplit } from './splitModel';
import { useDragScroll } from './useDragScroll';
import { useListenLoop } from './useListenLoop';
import { useRecorder, type RecordedCard } from './useRecorder';
import { passageVerseKeys } from './verseModel';
import {
  canPublish, cardDurations, cleanUpNoteOf, clearListSpecs, doneShows, draftToOpen, labelAt, marksForSaid, marksKeepingLabels, marksOf, movedList, partMaker,
  publishSpecs, removeCardSpecs, restoreSpecs, sameCards, slotRows, targetNumber, changedParts, historyFits, parsePartsHistory, partsHistoryKey, tiedTermIds, workingCards,
  type CleanUpNote, type PartsHistory, type PartsSnap, type RecordTarget, type SlotRow
} from './workspaceModel';

/**
 * Where what is said next goes, by card (LAN-83): the end, before a part (a
 * gap), or over a part. `insert`: a place opened on the line between two
 * parts, where what is said has no verses yet.
 */
type Aim = { kind: 'end' } | { kind: 'gap'; before: string; mark?: PartMark; insert?: true } | { kind: 'over'; hash: string; n: number; mark?: PartMark };

/** Said to a screen reader where a toast used to say it: the change shows on the card. */
const say = (message: string) => AccessibilityInfo.announceForAccessibility(message);

/** The workspace for one draft of a passage: what screens/translate.tsx's WorkspaceBody draws, and what its buttons do. */
export function useWorkspace(ctx: Ctx, v: PassageView) {
  const { state, unitId, languageId, p } = v;
  const me = ctx.session.actorId;
  const idx = indexesFor(state);
  const latest = p.latest;
  const nextN = p.nextVersionN;
  const isFirst = !latest;

  // ---- which draft (decisions.md 83) ----
  // A person may keep several drafts. `draftId` opens one (by the take it
  // started with); `from` starts a new one from a version's parts and
  // `fresh` an empty one; with none of them, their latest draft, else a new
  // one from the latest version. `root` names the draft once it is saved;
  // `tip` is its newest take seen here, which the next change continues.
  const fromParam = ctx.params['from'];
  const fresh = ctx.params['fresh'] === '1';
  const mine = useMemo(() => draftsBy(p, me), [p, me]);
  const draftId = ctx.params['draftId'];
  const startsNew = !!fromParam || fresh;
  const [root, setRoot] = useState<string | null>(() => draftToOpen(mine, draftId, startsNew));
  const tipRef = useRef<string | null>(null);
  // The draft asked for may reach this device after the workspace opened (a
  // fresh device still catching up with the record): until this workspace
  // has kept a change of its own, it follows the draft it was opened for.
  const awaited = root || tipRef.current ? null : draftToOpen(mine, draftId, startsNew);
  useEffect(() => { if (awaited) setRoot(awaited); }, [awaited]);
  const rootRef = useRef(root);
  rootRef.current = root ?? awaited;
  const draft = draftOf(mine, rootRef.current);
  if (draft) tipRef.current = draft.takeId;
  // What the draft started from: a version's parts, or nothing.
  const startFrom = draft || tipRef.current ? (draft?.basedOnTakeId ?? (rootRef.current ? state.takes[rootRef.current]?.parentTakeId ?? undefined : undefined))
    : fromParam && state.submissions[fromParam] ? fromParam : fresh ? undefined : latest?.takeId;
  const startCards = startFrom ? state.takes[startFrom]?.cardHashes : undefined;
  /** What the next change continues: this draft's newest take, else what it starts from. */
  const parentNow = useCallback(() => (tipRef.current && stateRef.current.takes[tipRef.current] ? tipRef.current : startFrom ?? null), [startFrom]);
  /** This draft in a later state (an Undo runs after the record moved on). */
  const draftIn = (s: LanguageState) => draftOf(draftsBy(derivePassage(s, unitId), me), rootRef.current);
  const name = draftName(mine, rootRef.current);
  /** A draft saved for the first time is named by its first take from then on. */
  const adopt = (specs: readonly EventSpec[]) => {
    if (tipRef.current) return;
    const take = (x: EventSpec) => (x.payload as { takeId: string }).takeId;
    const archived = new Set(specs.filter((x) => x.type === 'v1.TakeArchived').map(take));
    const composed = specs.find((x) => x.type === 'v1.TakeComposed' && !archived.has(take(x)));
    if (!composed) return;
    rootRef.current = tipRef.current = take(composed);
    setRoot(rootRef.current);
  };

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
  const [hole, setHole] = useState<{ before: string; mark?: PartMark } | null>(null);
  const insertBefore = aim.kind === 'gap' ? aim.before : aim.kind === 'over' ? aim.hash : null;
  // The card's rows as last drawn, for what a tap chose.
  const rowsRef = useRef<SlotRow[]>([]);
  const list = useMemo(() => {
    const base = workingCards({
      ...(draftCards ? { draftCards } : {}), ...(startCards ? { latestCards: startCards } : {}), pending, cleared
    });
    if (!insertBefore || !base.includes(insertBefore)) return base;
    const fresh = new Set(pending.filter((h) => !draftCards?.includes(h)));
    const rest = base.filter((h) => !fresh.has(h));
    const at = rest.indexOf(insertBefore);
    const said = base.filter((h) => fresh.has(h));
    // Over a part: what was said takes its place, once something was said.
    const over = aim.kind === 'over' && said.length > 0 ? 1 : 0;
    return [...rest.slice(0, at), ...said, ...rest.slice(at + over)];
  }, [draftCards, startCards, pending, cleared, insertBefore, aim.kind]);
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
  const heardAtDone = useRef(false);
  if (!confirming) heardAtDone.current = false;
  else if (canHear(reach)) heardAtDone.current = true;
  const doneOpen = doneShows({ asked: confirming, locked, heardWhileOpen: heardAtDone.current });
  // Done asked for while the draft is locked is dropped, not kept waiting: its screen would open by itself, later, when the audio arrives.
  useEffect(() => { if (confirming && !doneOpen) setConfirming(false); }, [confirming, doneOpen]);

  // Cards arrive from the recorder already saved (addRecording, id chosen
  // before any save step, journaled against this passage). The latest
  // render's context is used so a card is never saved against stale state.
  const latestCtx = useRef(ctx);
  latestCtx.current = ctx;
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

  // Every change persists (REC-W2): saved cards not yet in a take are
  // composed into the draft as soon as they land, so the list on the record
  // is always what is on screen.
  const [composing, setComposing] = useState(false);
  const [composeError, setComposeError] = useState('');
  const composeLock = useRef(false);
  useEffect(() => {
    if (pending.length === 0 || composeLock.current || composeError) return;
    composeLock.current = true;
    setComposing(true);
    let specs: EventSpec[];
    const commandId = newCommandId(me, Crypto.randomUUID());
    try {
      specs = commands(state, idx).keepTake({ commandId, unitId, cardHashes: list, actorId: me, parentTakeId: parentNow() });
      // The verses of what was said in a place: its own, or none (workspaceModel `marksForSaid`, decisions.md 124).
      const verses = verseKeysRef.current;
      if (insertBefore && verses.length > 0) {
        const marks = marksForSaid(list, partMarksFor(state, unitId, list, verses), new Set(pending), aim.kind === 'end' ? undefined : aim.mark,
          verses.length, aim.kind === 'gap' && !!aim.insert);
        specs = [...specs, ...commands(state, idx).setCardVerses({ commandId: newCommandId(me, Crypto.randomUUID()), unitId, cards: list, marks, verses })];
      }
    } catch (e) {
      composeLock.current = false;
      setComposing(false);
      setComposeError(failureMessage('workspace: compose draft', e));
      return;
    }
    adopt(specs);
    // Recorded over a part: the part is gone from the draft now, so what comes
    // next goes after what was just said. Undo brings the old part back.
    if (aim.kind === 'over') {
      const fresh = new Set(pending);
      const first = list.findIndex((h) => fresh.has(h));
      const after = list.slice(first).find((h) => !fresh.has(h)) ?? null;
      // The hole was before the part just replaced: it is before what replaced it now.
      if (hole?.before === aim.hash && list[first]) setHole({ ...hole, before: list[first]! });
      say(t('translate.partReplaced', { part: partLabel(aim.n - 1) }));
      setAim(after ? { kind: 'gap', before: after, ...(aim.mark ? { mark: { t: 'join' } } : {}) } : { kind: 'end' });
    } else if (aim.kind === 'gap') {
      // Parts said after the first in a place are more of its verses; the hole is filled.
      if (aim.mark) setAim({ ...aim, mark: { t: 'join' } });
      if (hole?.before === aim.before) setHole(null);
    }
    ctx.language.run(specs)
      .catch((e: unknown) => setComposeError(t('translate.partsNotInDraft', { reason: failureMessage('workspace: save draft', e) })))
      .finally(() => { composeLock.current = false; setComposing(false); });
    // `composing` is a dependency so a card that landed mid-compose is composed next.
  }, [state, pending, list, composing, composeError, ctx.language, idx, unitId, me, insertBefore, parentNow, aim, hole]);
  // The verses of the passage, set once the Bible's range is known (below); read by the compose effect.
  const verseKeysRef = useRef<string[]>([]);
  // A place is recorded into for one session; then the next part is at the end again.
  const filling = useRef(false);
  useEffect(() => {
    if (recording) { if (aim.kind !== 'end') filling.current = true; return; }
    if (!rec.busy && filling.current) { filling.current = false; setAim({ kind: 'end' }); }
  }, [recording, rec.busy, aim.kind]);

  // ---- deleting a take ----
  const [working, setWorking] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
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

  // ---- Clean up (decision 179) ----
  // The ⋯ on the card opens it for the parts it is offered for, as they were
  // when it opened; the picks become one change, which Undo takes back.
  const [cleaningUp, setCleaningUp] = useState<{ parts: CleanUpPart[]; before: number } | null>(null);
  async function keepCleanUp(choices: CleanUpChoice[], limitDb: number | null): Promise<boolean> {
    if (blocked || locked || choices.length === 0) return false;
    const how = { tool: CLEAN_UP_TOOL, ...(limitDb === null ? {} : { limitDb }) };
    let specs: EventSpec[];
    try {
      specs = commands(state, idx).cleanUpParts({ commandId: newCommandId(me, Crypto.randomUUID()), unitId, actorId: me, cardHashes: list, parentTakeId: parentNow(), parts: choices, ...how });
    } catch (e) {
      ctx.toast(t('common.notSaved', { reason: failureMessage('workspace: clean up', e) }), 'problem');
      return false;
    }
    const before = snapNow();
    const swap = new Map(choices.flatMap((c) => (c.use === 'cleaned' ? [[c.hash, c.cleaned.hash] as const] : [])));
    const notes = (pick: (c: CleanUpChoice) => CleanUpNote | null) => Object.fromEntries(choices.map((c) => [c.hash, pick(c)]));
    const after: PartsSnap = {
      list: list.map((h) => swap.get(h) ?? h), marks: before.marks,
      cleanUps: notes((c) => (c.use === 'cleaned' ? { use: 'cleaned', cleanedHash: c.cleaned.hash, cleanedFormat: c.cleaned.format, ...how } : { use: 'original', ...how }))
    };
    const one = choices.length === 1 ? choices[0]! : null;
    const name = one ? cleaningUp?.parts.find((p) => p.hash === one.hash)?.label ?? partLabel(list.indexOf(one.hash)) : '';
    const message = !one ? t('translate.partsCleaned', { count: choices.length })
      : one.use === 'cleaned' ? t('translate.partCleaned', { part: name }) : t('translate.partKept', { part: name });
    if (!await change(specs, { before: { ...before, cleanUps: notes((c) => cleanUpNoteOf(state, unitId, c.hash)) }, after }, message)) return false;
    // The cleaned sounds go up now, and show as a new recording does.
    ctx.language.triggerUpload();
    setJustSaid(new Set([...swap.values()]));
    return true;
  }

  // ---- undo and redo (Caleb, 2026-10-16) ----
  // Every change to the parts on this screen can be taken back and brought
  // back again while it is open: each is written as new events that put the
  // parts as they were, never by removing what was written.
  // Kept with the draft on this phone until it is published (usePartsHistory.ts).
  const historyKey = rootRef.current ? partsHistoryKey({ languageId, actorId: me, unitId, draftId: rootRef.current }) : null;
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

  // ---- context: feedback being answered, or a request (REC-W6) ----
  const reviseId = ctx.params['reviewId'];
  const revising = reviseId ? p.reviews.find((r) => r.id === reviseId) : undefined;
  const requestId = ctx.params['requestId'];
  const request = (requestId ? p.requests.find((r) => r.id === requestId) : undefined)
    ?? p.openRequests.find((r) => r.what === 'record' && (!r.profileId || r.profileId === me));
  // Publishing answers every open feedback on the latest version (REC-W4).
  const answers = useMemo(() => {
    const out = [...p.awaitingResponse];
    if (revising && !out.some((r) => r.id === revising.id) && !revising.response) out.unshift(revising);
    return out;
  }, [p.awaitingResponse, revising]);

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
  verseKeysRef.current = verseKeys;
  const storedMarks = useMemo(() => partMarksFor(state, unitId, list, verseKeys), [state, unitId, list, verseKeys]);
  // What was just tapped shows at once; the record catches up a moment later.
  const [shownMarks, setShownMarks] = useState<{ list: string[]; marks: PartMark[] } | null>(null);
  useEffect(() => { setShownMarks(null); }, [state]);
  const marks = shownMarks && sameCards(shownMarks.list, list) ? shownMarks.marks : storedMarks;

  // ---- what was just recorded (Caleb, 2026-10-16) ----
  // A recording session is one change: its parts are shaded on the card
  // until the next session starts, and Undo takes the whole session back.
  const session0 = useRef<PartsSnap | null>(null);
  const [justSaid, setJustSaid] = useState<ReadonlySet<string>>(() => new Set());
  const [show, setShow] = useState<{ hash: string; at: number } | null>(null);
  const settling = recording || rec.busy || composing || pending.length > 0;
  // A history the draft has moved on from (changed on another phone) would undo that work: it is not offered.
  const history: PartsHistory = historyFits(storedHistory, list) || settling || working ? storedHistory : emptyHistory;
  if (recording && !session0.current) session0.current = { list: [...list], marks: list.map((_, i) => marks[i] ?? null) };
  const sessionNew = session0.current ? list.filter((h) => !session0.current!.list.includes(h)) : null;
  useEffect(() => {
    const start = session0.current;
    if (!start || !sessionNew) return;
    setJustSaid((was) => (was.size === sessionNew.length && sessionNew.every((h) => was.has(h)) ? was : new Set(sessionNew)));
    if (settling) return;
    session0.current = null;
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

  // ---- Done: publishing, and asking for the next check in the same tap (REC-W3, REC-W4; decision 127) ----
  const [publishing, setPublishing] = useState(false);
  // Who it goes to next: the step that will be open once this version is on the record, and each check's usual people.
  const can = recordCan(ctx.session);
  const orgState = ctx.org.state;
  const nextUp = useMemo(() => (can.ask ? nextAfterDone(p, { publishing: true }) : undefined), [p, can.ask]);
  const lines = ctx.language.lines;
  const targets = useMemo(() => (nextUp ? usualTargets(state, orgState, { p, languageId, me, asker: true, lines }) : {}), [nextUp, state, orgState, p, languageId, me, lines]);
  // Nobody else here could check it: Done does the next check now (decisions.md 178).
  const selfCheck = useMemo(() => !!nextUp && can.review && nobodyElseReviews(state, orgState, { languageId, me, lines }), [nextUp, can.review, state, orgState, languageId, me, lines]);
  async function publish(note: string, noteBlobHash: string | null, ask: DoneAsk): Promise<boolean> {
    if (!doneOpen) return false;
    const commandId = newCommandId(me, Crypto.randomUUID());
    let specs: EventSpec[];
    const sendTo = ask && 'kindId' in ask ? targets[ask.kindId] : undefined;
    const offline = ctx.language.online === false;
    // Sent on in the same write, so it is never published and forgotten (History's Withdraw takes the asking back).
    const sent = ask && 'kindId' in ask && sendTo ? { kindId: ask.kindId, questions: ask.questions, to: sendTo } : null;
    const message = sent ? sentText(sent.to, sendTargetLabel(sent.to, ctx.name), offline) : goesWhenConnected(t('translate.versionPublished', { n: nextN }), offline);
    try {
      specs = publishSpecs(state, idx, {
        version: {
          commandId, unitId, cardHashes: list, actorId: me, parentTakeId: draft?.takeId ?? parentNow(),
          ...(note.trim() ? { note: note.trim() } : {}), ...(noteBlobHash ? { noteBlobHash } : {})
        },
        tied: canTie ? tied : null, used: usage.items(),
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
      // Done: the draft is over, and so is its undo history.
      if (historyKey) forgetUndoHistory(historyKey);
      // The voice note said on the Done screen was kept while uploads waited: send it now.
      ctx.language.triggerUpload();
      setConfirming(false);
      // Back to the record, where the version and who was asked show; Someone else, or the check done now, opens there with the check chosen.
      const someone = ask && 'someoneElse' in ask ? ask.someoneElse : ask && 'kindId' in ask && !sendTo ? ask.kindId : undefined;
      const checkNow = ask && 'checkNow' in ask ? ask.checkNow : undefined;
      ctx.go('passage_record', { unitId, languageId, ...(checkNow ? { checkNow } : someone ? { askSomeone: someone } : { asked: `${nextN}:${Date.now()}` }) });
      return true;
    } catch { return false; /* ctx.act said what went wrong */ }
    finally { setPublishing(false); }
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
  // The parts card's rows (parts, and gaps a part can be recorded into) and where the next part goes (LAN-83).
  const verseLabels = verseKeys.length > 0 ? derivePartVerses(marks, verseKeys.length).labels : [];
  const dataGaps = skippedVerses(verseLabels).map((g) => ({ before: g.before, label: { s: g.s, e: g.e, kind: 'set' as const } }));
  const holeAt = hole ? list.indexOf(hole.before) : -1;
  const openAt = aim.kind === 'gap' && aim.insert ? list.indexOf(aim.before) : -1;
  const rows = slotRows(list.length, dataGaps, holeAt >= 0 ? { before: holeAt, label: labelAt(marks, holeAt, hole?.mark, verseKeys.length) } : null,
    openAt >= 0 ? openAt : null);
  const target: RecordTarget = aim.kind === 'gap' && list.includes(aim.before) ? { kind: 'gap', before: list.indexOf(aim.before) }
    : aim.kind === 'over' && list.includes(aim.hash) ? { kind: 'over', index: list.indexOf(aim.hash) } : { kind: 'end' };
  const targetN = targetNumber(rows, target);
  rowsRef.current = rows;
  const nextIndex = targetN - 1;
  // The ⋯ opens Clean up for every part it is offered for; a noisy part's warning, for that part alone.
  const openCleanUp = (which: readonly number[] = offer.offered) => {
    if (blocked || locked) return;
    const names = new Map(rows.flatMap((r) => (r.kind === 'part' ? [[r.index, partLabel(r.n - 1)] as const] : [])));
    setCleaningUp({ parts: which.map((i) => ({ hash: list[i]!, label: names.get(i) ?? partLabel(i), ...(parts[i]?.durationMs !== undefined ? { durationMs: parts[i].durationMs } : {}) })),
      before: which === offer.offered ? offer.before.length : 0 });
  };
  // While a session is open its parts are not in the list yet (LAN-82): the next one's number is the session's.
  const sessionIndex = (rec.sessionNext ?? targetN) - 1;
  // The verses the next part takes, for the recording view's title.
  const targetLabel = target.kind === 'over' ? verseLabels[target.index] ?? null
    : target.kind === 'gap' ? (rows.find((r) => r.kind === 'gap' && r.before === target.before) as { label: PartLabel | null } | undefined)?.label
      ?? labelAt(marks, target.before, aim.kind === 'gap' ? aim.mark : undefined, verseKeys.length) : null;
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
    latest, nextN, isFirst, mine, draft, startFrom, startCards, name, rootRef,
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

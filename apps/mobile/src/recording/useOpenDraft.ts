// Which draft of a passage the workspace has open (decisions.md 83,
// useWorkspace.ts), what it started from, and what its next change continues.
import { derivePassage, draftsBy, type EventSpec, type LanguageState } from '@langquest-next/core';
import { useCallback, useEffect, useInsertionEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { draftName, draftOf } from '../passage/versionsModel';
import type { PassageView } from '../passage/passageView';
import type { Ctx } from '../shell/ctx';
import { draftToOpen } from './workspaceModel';

/** `stateRef` is the language's record as it is now, for what a saved part does between two draws. */
export function useOpenDraft(ctx: Ctx, v: PassageView, stateRef: RefObject<LanguageState>) {
  const { state, unitId, p } = v;
  const me = ctx.session.actorId;
  const { latest } = p;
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
  // The draft asked for may reach this device after the workspace opened (a
  // fresh device still catching up with the record): until this workspace
  // has kept a change of its own, it follows the draft it was opened for.
  const awaited = root ? null : draftToOpen(mine, draftId, startsNew);
  useEffect(() => { if (awaited) setRoot(awaited); }, [awaited]);
  const current = root ?? awaited;
  const draft = draftOf(mine, current);
  const [tip, setTip] = useState<string | null>(null);
  if (draft && draft.takeId !== tip) setTip(draft.takeId);
  // Both as they are now, for what a tap or a saved part does between two draws.
  const rootRef = useRef(current);
  const tipRef = useRef(tip);
  useInsertionEffect(() => {
    rootRef.current = current;
    tipRef.current = tip;
  });
  // What the draft started from: a version's parts, or nothing.
  const startFrom = draft || tip ? (draft?.basedOnTakeId ?? (current ? state.takes[current]?.parentTakeId ?? undefined : undefined))
    : fromParam && state.submissions[fromParam] ? fromParam : fresh ? undefined : latest?.takeId;
  const startCards = startFrom ? state.takes[startFrom]?.cardHashes : undefined;
  /** What the next change continues: this draft's newest take, else what it starts from. */
  const parentNow = useCallback(() => (tipRef.current && stateRef.current.takes[tipRef.current] ? tipRef.current : startFrom ?? null), [startFrom, stateRef]);
  /** This draft in a later state (an Undo runs after the record moved on). */
  const draftIn = (s: LanguageState) => draftOf(draftsBy(derivePassage(s, unitId), me), rootRef.current);
  const name = draftName(mine, current);
  /** A draft saved for the first time is named by its first take from then on. */
  const adopt = useCallback((specs: readonly EventSpec[]) => {
    if (tipRef.current) return;
    const take = (x: EventSpec) => (x.payload as { takeId: string }).takeId;
    const archived = new Set(specs.filter((x) => x.type === 'v1.TakeArchived').map(take));
    const composed = specs.find((x) => x.type === 'v1.TakeComposed' && !archived.has(take(x)));
    if (!composed) return;
    const first = take(composed);
    rootRef.current = tipRef.current = first;
    setRoot(first);
    setTip(first);
  }, []);

  return { mine, root, draft, startFrom, startCards, name, parentNow, draftIn, adopt };
}

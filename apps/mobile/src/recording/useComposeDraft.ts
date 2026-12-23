// Each part said on the recording workspace goes into the draft as it lands
// (REC-W2, useWorkspace.ts), at the end or in the place chosen for it.
import { commands, newCommandId, partMarksFor, type EventSpec } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { AccessibilityInfo } from 'react-native';
import { failureMessage } from '../diagnostics/report';
import { t } from '../i18n';
import type { PassageView } from '../passage/passageView';
import type { Ctx } from '../shell/ctx';
import { indexesFor } from '../sync/indexes';
import { partLabel } from './model';
import { placeOf, type Aim, type Hole } from './recordPlaceModel';
import { marksForSaid } from './workspaceModel';

export function useComposeDraft(ctx: Ctx, v: PassageView, w: {
  /** The parts as they should be, and those of them no take holds yet. */
  list: string[]; pending: string[];
  aim: Aim; setAim: (aim: Aim) => void; hole: Hole | null; setHole: (hole: Hole | null) => void;
  /** The passage's verses, once the Bible's range is known. */
  verses: RefObject<string[]>;
  parentNow: () => string | null; adopt: (specs: readonly EventSpec[]) => void;
}) {
  const { state, unitId } = v;
  const me = ctx.session.actorId;
  const { list, pending, aim, setAim, hole, setHole, verses: verseKeysRef, parentNow, adopt } = w;
  const insertBefore = placeOf(aim);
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
      specs = commands(state, indexesFor(state)).keepTake({ commandId, unitId, cardHashes: list, actorId: me, parentTakeId: parentNow() });
      // The verses of what was said in a place: its own, or none (workspaceModel `marksForSaid`, decisions.md 124).
      const verses = verseKeysRef.current;
      if (insertBefore && verses.length > 0) {
        const marks = marksForSaid(list, partMarksFor(state, unitId, list, verses), new Set(pending), aim.kind === 'end' ? undefined : aim.mark,
          verses.length, aim.kind === 'gap' && !!aim.insert);
        specs = [...specs, ...commands(state, indexesFor(state)).setCardVerses({ commandId: newCommandId(me, Crypto.randomUUID()), unitId, cards: list, marks, verses })];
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
      AccessibilityInfo.announceForAccessibility(t('translate.partReplaced', { part: partLabel(aim.n - 1) }));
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
  }, [state, pending, list, composing, composeError, ctx.language, unitId, me, insertBefore, parentNow, adopt, aim, hole, setAim, setHole, verseKeysRef]);

  return { composing, composeError, setComposeError };
}

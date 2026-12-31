// Which sources are offered and which one this person chose, shared by the
// Bible card (helps/useBible.ts), key words and Break up book.
import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type { Ctx } from '../shell/ctx';
import { savedValue, TEXT, type SavedValue } from '../storage/savedValue';
import { filesetsFor, sourceUsed } from './model';
import type { Usage } from './useUsage';
import { useSources, type PassageSources } from './useSources';

const choices = new Map<string, SavedValue<string | null>>();

function choiceOf(key: string): SavedValue<string | null> {
  let held = choices.get(key);
  if (!held) choices.set(key, held = savedValue(key, TEXT));
  return held;
}

/** The version chosen last for this language on this phone, shared by the recorder, the study and the review. */
export function useChoice(key: string): [string | null, (itemId: string) => void] {
  // Read through the key each time: a page that stays open while its language changes shows that language's own choice.
  const saved = choiceOf(key);
  useEffect(() => saved.load(), [saved]);
  const chosen = () => saved.get().value;
  const choose = useCallback((itemId: string) => saved.change(() => itemId), [saved]);
  return [useSyncExternalStore(saved.subscribe, chosen, chosen), choose];
}

/** Put every source offered for this passage in the screen's record of what was used. */
export function useOffer(usage: Usage | undefined, passage: PassageSources): void {
  useEffect(() => {
    if (!usage || !passage.range) return;
    usage.offer(passage.options.map((o) => {
      const f = filesetsFor(o, passage.range!.book);
      return sourceUsed(o, { ref: passage.ref, opened: false, filesets: [f.text, f.audio].filter((x): x is string => !!x) });
    }));
  }, [usage, passage.options, passage.range, passage.ref]);
}

/**
 * Offer the passage's sources to the record without showing them: for a
 * screen where the reader sits behind a disclosure (the reviewer's
 * Background), so what was offered is recorded whether or not it was opened.
 */
export function useOfferedSources(ctx: Ctx, unitId: string | undefined, languageId: string | undefined, usage: Usage | undefined): void {
  const passage = useSources(ctx, unitId, languageId);
  useOffer(usage, passage);
}

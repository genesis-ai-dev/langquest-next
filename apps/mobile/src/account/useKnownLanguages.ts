// The languages the person using the phone knows (knownLanguagesKept.ts):
// what they chose, or the app's language when they chose none.
import { useEffect, useMemo, useState } from 'react';
import { readerLanguage } from '../reference/languages';
import { knownOrApp } from '../reference/knownModel';
import { bringKnown, keptKnown, onKnown } from './knownLanguagesKept';

/** What the person chose (empty when nothing), and `knows`: that, or the app's language. */
export function useKnownLanguages(actorId: string | null | undefined): { chosen: string[]; knows: string[]; loaded: boolean } {
  const [chosen, setChosen] = useState<string[] | null>(null);
  useEffect(() => {
    if (!actorId) return;
    let live = true;
    void keptKnown(actorId).then((l) => { if (live) setChosen(l ?? []); });
    void bringKnown(actorId).catch(() => undefined);
    const off = onKnown((who, list) => { if (live && who === actorId) setChosen(list); });
    return () => { live = false; off(); };
  }, [actorId]);
  const knows = useMemo(() => knownOrApp(chosen, readerLanguage()), [chosen]);
  return { chosen: chosen ?? [], knows, loaded: chosen !== null };
}

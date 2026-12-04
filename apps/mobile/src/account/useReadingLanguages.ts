// The languages the person using the phone reads (readingLanguages.ts):
// what they chose, or the app's language when they chose none.
import { useEffect, useMemo, useState } from 'react';
import { readerLanguage } from '../reference/languages';
import { readingOrApp } from '../reference/readingModel';
import { bringReading, keptReading, onReading } from './readingLanguages';

/** What the person chose (empty when nothing), and `reads`: that, or the app's language. */
export function useReadingLanguages(actorId: string | null | undefined): { chosen: string[]; reads: string[]; loaded: boolean } {
  const [chosen, setChosen] = useState<string[] | null>(null);
  useEffect(() => {
    if (!actorId) return;
    let live = true;
    void keptReading(actorId).then((l) => { if (live) setChosen(l ?? []); });
    void bringReading(actorId).catch(() => undefined);
    const off = onReading((who, list) => { if (live && who === actorId) setChosen(list); });
    return () => { live = false; off(); };
  }, [actorId]);
  const reads = useMemo(() => readingOrApp(chosen, readerLanguage()), [chosen]);
  return { chosen: chosen ?? [], reads, loaded: chosen !== null };
}

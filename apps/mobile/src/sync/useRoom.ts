// The room a download sheet says this device has: the phone's free room as
// the blob store reads it (`roomBytes`), or in the browser what it lets the
// app keep (`navigator.storage.estimate`: its quota less what the app keeps
// already). Null where neither says.
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { noteExpected } from '../diagnostics/report';

export function useRoom(known: number | null): number | null {
  const [web, setWeb] = useState<number | null>(null);
  useEffect(() => {
    if (known !== null || Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.storage?.estimate) return;
    let live = true;
    navigator.storage.estimate().then((e) => {
      if (live && typeof e.quota === 'number') setWeb(Math.max(0, e.quota - (e.usage ?? 0)));
    }).catch((e: unknown) => noteExpected('room: estimate', e));
    return () => { live = false; };
  }, [known]);
  return known ?? web;
}

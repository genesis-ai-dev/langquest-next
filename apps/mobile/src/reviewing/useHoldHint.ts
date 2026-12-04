// The first-time hint on Listen (Caleb, 2026-12-03; docs/decisions/2026-12-03-a-note-says-what-it-is-on.md):
// a finger that holds the first part and a short line, until this person makes their first hold or taps
// the line away. Kept on this phone for each account; another phone shows it once more.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useState } from 'react';
import { noteExpected } from '../diagnostics/report';

const keyOf = (actorId: string) => `hint:holdToNote:${actorId}`;

/** Whether to show the hint now (false until this phone has answered), and what puts it away for good. */
export function useHoldHint(actorId: string): { show: boolean; done: () => void } {
  const [show, setShow] = useState(false);
  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(keyOf(actorId))
      .then((seen) => { if (live) setShow(seen !== '1'); })
      .catch((e: unknown) => noteExpected('hold hint: read', e));
    return () => { live = false; };
  }, [actorId]);
  const done = useCallback(() => {
    setShow(false);
    AsyncStorage.setItem(keyOf(actorId), '1').catch((e: unknown) => noteExpected('hold hint: write', e));
  }, [actorId]);
  return { show, done };
}

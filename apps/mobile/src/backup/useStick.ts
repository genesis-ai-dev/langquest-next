import { useEffect, useState } from 'react';
import { reportError } from '../diagnostics/report';
import type { StickNow } from './backupModel';
import { stickNow } from './backupPhone';

/** How often the phone is asked whether a stick was plugged in: it tells an app of none by itself. */
const LOOK_MS = 1500;

/** What the phone says of the stick while `on`, looked at again and again, since a person plugs it in when the sheet says so. */
export function useStick(actorId: string, what: 'kept' | 'saved', on: boolean, first: boolean): StickNow {
  const [stick, setStick] = useState<StickNow>({ names: null, opens: first });
  useEffect(() => {
    if (!on) return;
    let left = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = async () => {
      const now = await stickNow(actorId, what);
      if (left) return;
      setStick((was) => (was.opens === now.opens && was.names?.join('\n') === now.names?.join('\n') ? was : now));
      // A build that cannot say has nothing new to tell.
      if (now.names) timer = setTimeout(again, LOOK_MS);
    };
    const again = () => { void look().catch((e: unknown) => reportError('backup: stick', e)); };
    again();
    return () => { left = true; clearTimeout(timer); };
  }, [actorId, what, on]);
  return stick;
}

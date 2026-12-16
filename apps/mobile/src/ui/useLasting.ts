// Whether something has gone on for a while, for a wait too short to mention.
import { useEffect, useState } from 'react';

/** True once `on` has held for `ms`, and false the moment it ends: a wait over sooner is never shown, so nothing blinks in and out. */
export function useLasting(on: boolean, ms: number): boolean {
  const [lasted, setLasted] = useState(false);
  useEffect(() => {
    if (!on) return;
    const timer = setTimeout(() => setLasted(true), ms);
    return () => { clearTimeout(timer); setLasted(false); };
  }, [on, ms]);
  return on && lasted;
}

import { useEffect, useState } from 'react';
import type { AuthResult } from './signInFlow';

/**
 * A way in being tried (signInFlow.ts): busy while it runs, the words for
 * its refusal, and whether an address has to be confirmed first.
 */
export function useAuthStep(): { busy: boolean; error: string; checkEmail: boolean; run: (step: () => Promise<AuthResult>) => Promise<AuthResult> } {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [checkEmail, setCheckEmail] = useState(false);
  async function run(step: () => Promise<AuthResult>) {
    setBusy(true);
    setError('');
    try {
      const result = await step();
      if (result.kind === 'error') setError(result.text);
      if (result.kind === 'check-email') setCheckEmail(true);
      return result;
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, checkEmail, run };
}

/**
 * The time now, ticking each second until `until`, then still: the count
 * down to when a pattern may be drawn again after too many tries (the app
 * lock, and signing back in with a pattern).
 */
export function useNow(until: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until <= Date.now()) return;
    setNow(Date.now());
    const tick = setInterval(() => {
      const at = Date.now();
      setNow(at);
      if (at >= until) clearInterval(tick);
    }, 1000);
    return () => clearInterval(tick);
  }, [until]);
  return now;
}

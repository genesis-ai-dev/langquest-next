import { useState } from 'react';
import type { Ctx } from './ctx';

/**
 * Does a screen about one passage have that passage's whole record in
 * memory yet? A language kept on disk (decisions.md 143) brings a passage
 * in when it opens (`usePassagesInMemory`), and until then the state holds
 * only part of it: drawn early, a recorded passage would read as not
 * started. Asked until the passage first arrives; a screen once shown
 * stays, even if a later passage pushes this one out of memory behind it.
 *
 * Until its language is open and lists the passage nothing is known of it:
 * the screen says what it can, and this asks again at the next draw. A
 * passage of another language starts that way (the Inbox, a push), and
 * settled then, it later drew as not started (LAN-657).
 */
export function usePassageReady(ctx: Ctx | null, params: Record<string, string> | undefined): 'ready' | 'waiting' | 'notHere' {
  const [shown, setShown] = useState(false);
  if (shown || !ctx) return 'ready';
  const { language } = ctx;
  const unitId = params?.['unitId'];
  if (unitId) {
    const open = (params['languageId'] ?? language.languageId) === language.languageId;
    if (!open || !language.state?.units[unitId]) return 'ready';
    // A passage whose rows are still on the server, with no connection to fetch them (decisions.md 147): say so rather than wait.
    if (!language.isLoaded(unitId)) return language.online === false && !language.isFilled(unitId) ? 'notHere' : 'waiting';
  }
  setShown(true);
  return 'ready';
}

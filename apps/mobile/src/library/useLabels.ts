// What other organizations' library items are called in the language the
// app shows (labels.ts, decision 195).
import { useEffect, useState } from 'react';
import { readerLanguage } from '../reference/languages';
import { labelsNow, loadLabels, onLabels } from './labels';
import type { Labels } from './labelsModel';

/** The names in the language showing, re-rendering when they arrive. */
export function useLabels(): Labels {
  const [, bump] = useState(0);
  useEffect(() => onLabels(() => bump((n) => n + 1)), []);
  return labelsNow(readerLanguage());
}

/**
 * Read them once a session, for the organization signed in to
 * (shell/SyncEffects.tsx); the server's only once there is a session to ask with.
 */
export function useLabelsLoad(orgId: string, signedIn: boolean): void {
  const language = readerLanguage();
  useEffect(() => { void loadLabels(orgId, language, signedIn); }, [orgId, language, signedIn]);
}

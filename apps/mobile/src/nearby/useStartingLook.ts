import type { StartingLook } from './startingLookModel';

/** What Share nearby's "Starting…" says (useStartingLook.native.ts): the web shares nothing nearby, so never slow. */
export function useStartingLook(_starting: boolean): StartingLook {
  return 'starting';
}

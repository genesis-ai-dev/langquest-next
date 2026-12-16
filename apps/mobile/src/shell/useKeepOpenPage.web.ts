// A browser keeps its page in the address (web/webHistory.ts), so it keeps
// no page on each move; only the update line keeps one before its reload
// (reopen.ts). useKeepOpenPage.ts is the phones' version.
import type { Route } from './nav';

export function useKeepOpenPage(_o: { looked: boolean; signedIn: boolean; firstTime: boolean; actorId: string; stack: readonly Route[] }): void {}

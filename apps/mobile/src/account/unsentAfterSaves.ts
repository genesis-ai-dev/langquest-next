import type { SyncInspection } from '@langquest-next/sync';
import { waitForSaves } from '../storage/savesBeforeRestart';

/** The open streams, as sign-out and deletion see them (`ctx.org`, `ctx.language`). */
export interface UnsentStreams {
  actorId: string;
  /** `unsentFiles`: the shared words' recordings still to send, whose changes may have gone up already (LAN-779). */
  org: { inspect: () => Promise<SyncInspection | null>; unsentFiles: () => Promise<readonly unknown[]> };
  /** The open language; `refused` when this session cannot deliver to it, so its events do not hold anyone back (useUnsent). */
  language: { refused: string | null; inspect: () => Promise<SyncInspection | null> };
  /** Does work wait outside the open streams (useUnsentElsewhere)? Asked where leaving would lose it: not at a phone's sign-out, which keeps it. */
  elsewhere?: () => Promise<boolean>;
}

/**
 * Does this session still have changes to send once the writes it queued have landed? `useUnsent` counts the changes
 * on disk, and a tap shows at once while its write can land seconds later, behind a sync's (LAN-540). Sign-out and
 * deletion ask this as the person confirms, and a browser or a deletion does not go on when it says yes: on the web
 * sign-out forgets the databases, and a deleted account can never send. A write still queued at the limit counts.
 */
export async function unsentAfterSaves(s: UnsentStreams): Promise<boolean> {
  if (await waitForSaves() === 'timeout') return true;
  const holds = (i: SyncInspection | null) => !!i && (i.saving > 0 || i.pending.some((p) => p.event.actorId === s.actorId));
  const [org, language, files] = await Promise.all([s.org.inspect(), s.language.refused ? null : s.language.inspect(), s.org.unsentFiles()]);
  return holds(org) || holds(language) || files.length > 0 || (await s.elsewhere?.() ?? false);
}

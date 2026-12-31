import { ORG_STREAM } from '@langquest-next/core';
import type { WaitingWork } from '@langquest-next/sync';
import { useEffect, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { getStore } from '../storage/store';
import { elsewhereStreams } from './uploadsModel';
import { useSyncStatus } from './useSyncStatus';
import { waitingIn } from './waitingElsewhere';

/** Work of one of the organization's other languages saved on this device and not yet uploaded. */
interface WaitingElsewhere {
  languageId: string;
  name: string;
  /** As people count their work (waitingWork.ts), as that language's session last counted it before it closed. */
  work: WaitingWork;
}

/**
 * What waits to upload in the organization's other languages (decisions.md
 * 166). A phone syncs the language it has open, so what was made in another
 * stays on the device until that language is next open: "All uploaded" may
 * not be said while any of it waits. Read again after each sync.
 */
export function useWaitingElsewhere(ctx: Ctx): WaitingElsewhere[] {
  const orgId = ctx.language.orgId;
  const open = ctx.language.languageId;
  const me = ctx.session.actorId;
  const languages = ctx.languages;
  const { lastSync, pending } = useSyncStatus();
  const [rows, setRows] = useState<WaitingElsewhere[]>([]);
  useEffect(() => {
    let alive = true;
    void (async () => {
      const store = await getStore();
      const changes = new Map<string, number>();
      for (const streamId of elsewhereStreams(await store.pendingStreamsBy(me), orgId, open, ORG_STREAM)) {
        changes.set(streamId, await store.pendingCountBy(orgId, streamId, me));
      }
      const out: WaitingElsewhere[] = [];
      for (const l of languages) {
        if (l.languageId === open) continue;
        const work = await waitingIn(store, orgId, l.languageId, changes.get(l.languageId) ?? 0);
        if (!work) continue;
        out.push({ languageId: l.languageId, name: l.name, work });
      }
      if (alive) setRows(out);
    })().catch(() => {});
    return () => { alive = false; };
  }, [orgId, open, me, languages, lastSync, pending]);
  return rows;
}

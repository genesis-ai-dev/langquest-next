import { ORG_STREAM } from '@langquest-next/core';
import { filesWaitingKey, readWork, workWaitingKey, type WaitingWork } from '@langquest-next/sync';
import { useEffect, useState } from 'react';
import type { Ctx } from '../shell/ctx';
import { getStore } from '../storage/store';
import { elsewhereStreams, workCount } from './uploadsModel';
import { useSyncStatus } from './useSyncStatus';

/** Work of one of the organization's other languages saved on this device and not yet uploaded. */
export interface WaitingElsewhere {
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
        const files = Number(await store.meta(filesWaitingKey(orgId, l.languageId))) || 0;
        const c = changes.get(l.languageId) ?? 0;
        // Only the log and the files say whether anything waits; the session's count says how much, as people count it.
        if (files === 0 && c === 0) continue;
        const saved = readWork(await store.meta(workWaitingKey(orgId, l.languageId)));
        // Saved before this count was kept, or not yet: at least one passage, or one thing done, so "All uploaded" is never said over it.
        const work = saved && workCount(saved) > 0 ? saved : { passages: files > 0 ? 1 : 0, teammates: 0, other: files > 0 ? 0 : 1 };
        out.push({ languageId: l.languageId, name: l.name, work });
      }
      if (alive) setRows(out);
    })().catch(() => {});
    return () => { alive = false; };
  }, [orgId, open, me, languages, lastSync, pending]);
  return rows;
}

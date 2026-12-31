import { ORG_STREAM, type OrgState } from '@langquest-next/core';
import { ensureDeviceId, ORG_MATERIALIZER, SyncClient } from '@langquest-next/sync';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useState } from 'react';
import { diagnostics } from '../diagnostics/diagnostics';
import { noteExpected } from '../diagnostics/report';
import type { Ctx } from '../shell/ctx';
import { getStore } from '../storage/store';
import { serverTransport } from '../sync/serverTransport';
import { useSyncStatus } from '../sync/useSyncStatus';
import { streamKey, unsentElsewhere, type UnsentElsewhere } from '../sync/waitingElsewhere';

/** Languages the server refused this person when they were last open in this run: what waits there cannot go, so it holds nobody back (decisions.md 12). */
const refused = new Set<string>();

/**
 * This person's unsent work outside the open language, in every organization on this device (LAN-682). A browser's
 * sign-out and deleting the account wait for it as they do for the open language's (`useUnsent`): a device sends only
 * the language it has open, and both would leave the rest nowhere to go from. `rows` is what the screen names, read
 * again after each sync; `ask` reads it as the person confirms, and rejects when it cannot be read, so nothing goes on.
 * `on` is false where the work stays: a phone's sign-out.
 */
export function useUnsentElsewhere(ctx: Ctx, on = true): { rows: UnsentElsewhere[]; ask: () => Promise<boolean> } {
  const { orgId, languageId } = ctx.language;
  const { actorId } = ctx.session;
  const org = ctx.org.state;
  const { lastSync, pending, pendingUp } = useSyncStatus();
  const [rows, setRows] = useState<UnsentElsewhere[]>([]);
  const refusal = ctx.language.refused;
  useEffect(() => {
    if (refusal) refused.add(streamKey(orgId, languageId));
    else if (lastSync !== 'never' && lastSync !== 'offline') refused.delete(streamKey(orgId, languageId));
  }, [refusal, lastSync, orgId, languageId]);
  const read = useCallback(async () => {
    const store = await getStore();
    // Another organization is read from this device alone, as the storage list reads it (offlineSpace/readSpace.ts).
    const orgState = async (id: string): Promise<OrgState | null> => {
      if (id === orgId) return org;
      const deviceId = await ensureDeviceId(store, () => Crypto.randomUUID());
      return new SyncClient<OrgState>({
        materializer: ORG_MATERIALIZER, orgId: id, streamId: ORG_STREAM, actorId, deviceId, store, transport: serverTransport(), diag: diagnostics
      }).load('other');
    };
    return unsentElsewhere(store, { actorId, orgId, languageId, refused, orgState });
  }, [orgId, languageId, actorId, org]);
  useEffect(() => {
    if (!on) return;
    let alive = true;
    read().then((r) => { if (alive) setRows(r); }).catch((e: unknown) => noteExpected('unsent elsewhere', e));
    return () => { alive = false; };
  }, [on, read, lastSync, pending, pendingUp]);
  const ask = useCallback(async () => {
    const now = await read();
    setRows(now);
    return now.length > 0;
  }, [read]);
  return { rows, ask };
}

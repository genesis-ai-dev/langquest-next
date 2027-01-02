import { OrgSession, ensureDeviceId, type OrgStatus, type SyncClient, type SyncInspection } from '@langquest-next/sync';
import { emptyOrgState, type BlobRef, type EventPayloads, type OrgEventType, type OrgState } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { getStore } from '../storage/store';
import { countTap, keepSaves } from '../storage/savesBeforeRestart';
import { getBlobStore } from './blobs';
import { trackSync } from './syncActivity';
import { onGateOpen } from './firstContactGate';
import { onWake } from './wake';
import { lastHeardAt } from '../server/sessionSafeFetch';
import { serverTransport } from './serverTransport';
import { diagnostics, flushDiagnostics } from '../diagnostics/diagnostics';
import { noteExpected, reportError } from '../diagnostics/report';
import { watchLocalStore } from './storeProbe';
import { StatusStore, type OrgStatusStore } from './syncStatusStore';
import type { MediaRow } from '../reference/openMediaModel';

export interface OrgHandle {
  /** Public editions for the current reader and language, outside the fold. */
  media?: readonly MediaRow[];
  /**
   * A new object on every change, but its fields (members, library, ...) are
   * the fold's own, changed in place. Hooks depend on `state`, never on a
   * field of it, or they miss the change.
   */
  state: OrgState | null;
  /**
   * Events and recordings not yet sent tick during a sync, so they are not here: components
   * that show them call `useSyncStatus().orgPending`; the app gives it this store.
   */
  syncStatus: OrgStatusStore;
  append: <T extends OrgEventType>(type: T, payload: EventPayloads[T]) => Promise<void>;
  sync: () => Promise<void>;
  live: boolean;
  inspect: () => Promise<SyncInspection | null>;
  /** The shared words' recordings here still to send (`OrgSession.unsentFiles`); rejects when this device's files cannot be read. */
  unsentFiles: () => Promise<BlobRef[]>;
  /** Send those again now: Sync now asks. `uploadAsked` counts the asks, for what sends them (useSharedRecordingUploads.ts). */
  triggerUpload: () => void;
  uploadAsked: number;
  /** Read up to date from the server at least once this session. */
  pulled: boolean;
  /** The first sync attempt has finished, reached or not: the local fold is as good as it will get offline. */
  settled: boolean;
  /**
   * Bumped when a pulled event changed a membership or a role. The open
   * language's client then re-queues work refused for want of one.
   */
  membershipEpoch: number;
  /** The organization's client while a session is open, for a starting copy a teammate sends a newcomer (docs/nearby-sync-plan.md 14.1, 4). */
  client: () => SyncClient<OrgState> | null;
}

const NOTHING_YET: OrgStatus = { pending: 0, work: 0, live: false, pulled: false, settled: false, membershipEpoch: 0 };

/**
 * The organization stream on this device (decision 63): roles,
 * memberships, languages, the library. The stream itself is an
 * `OrgSession` in packages/sync (decisions.md 104); this hook opens one
 * with the phone's store and transport and follows it into React state.
 * With no organization (a guest, or an account in none yet) there is no
 * stream to sync: an empty fold, settled at once, and every write a no-op.
 */
export function useOrg(orgId: string | null, actorId: string): OrgHandle {
  const sessionRef = useRef<OrgSession | null>(null);
  const [state, setState] = useState<OrgState | null>(null);
  const [status, setStatus] = useState<OrgStatus>(NOTHING_YET);
  const syncStatus = useMemo<OrgStatusStore>(() => new StatusStore({ pending: 0, work: 0 }), []);
  const [uploadAsked, triggerUpload] = useReducer((n: number) => n + 1, 0);
  // A stream that would not open (the store, the device id) goes to the error boundary with its id,
  // rather than "Opening the organization" for ever with nothing said.
  const [openFailed, setOpenFailed] = useState<Error | null>(null);

  // Back on screen or back online: sync now rather than at the end of a backoff.
  useEffect(() => onWake(() => sessionRef.current?.wake()), []);
  // And when a newcomer's first contact opens the gate that turned every sync away (firstContactGate.android.ts).
  useEffect(() => onGateOpen(() => sessionRef.current?.wake()), []);

  useEffect(() => {
    if (!orgId) {
      setState(emptyOrgState());
      setStatus({ ...NOTHING_YET, settled: true });
      syncStatus.set({ pending: 0, work: 0 });
      return;
    }
    let cancelled = false;
    let opened: OrgSession | null = null;
    let stop = () => {};
    let stopSaves = () => {};
    let stopFiles = () => {};
    watchLocalStore();
    (async () => {
      const store = await getStore();
      const deviceId = await ensureDeviceId(store, () => Crypto.randomUUID());
      const session = await OrgSession.open({
        orgId, actorId, deviceId, store,
        transport: serverTransport(),
        client: { newId: () => Crypto.randomUUID(), diag: diagnostics, heardAt: lastHeardAt },
        aroundSync: trackSync,
        // A phone that never opens a language still delivers its diagnostics.
        onSettled: () => { void flushDiagnostics().catch(() => {}); }
      });
      if (cancelled) { session.close(); return; }
      opened = session;
      sessionRef.current = session;
      // The app's own restarts wait for the organization's writes too (LAN-458).
      stopSaves = keepSaves(session.client);
      // A new object on every change to the fold; its fields are the fold's own (OrgHandle.state).
      stop = session.subscribe((what) => {
        if (what === 'state') setState({ ...session.state });
        const now = session.status;
        setStatus((prev) => (prev.live === now.live && prev.pulled === now.pulled && prev.settled === now.settled && prev.membershipEpoch === now.membershipEpoch ? prev : now));
        syncStatus.set({ pending: now.pending, work: now.work });
      });
      session.start();
      // The files open beside the log, which does not wait for them.
      void getBlobStore().then((s) => {
        if (cancelled) return;
        const look = () => session.filesChanged((hash) => s.has(hash));
        stopFiles = s.onChange(look);
        look();
      }, (e: unknown) => noteExpected('organization files', e));
    })().catch((e: unknown) => {
      // Left meanwhile (a sign-out closing the store, another organization): nothing waits on it.
      if (cancelled) { noteExpected('open organization stream', e); return; }
      reportError('open organization stream', e);
      setOpenFailed(e instanceof Error ? e : new Error('open organization stream failed'));
    });
    return () => {
      cancelled = true;
      stop();
      stopSaves();
      stopFiles();
      opened?.close();
      sessionRef.current = null;
    };
  }, [orgId, actorId, syncStatus]);

  const sync = useCallback(async () => { await sessionRef.current?.sync(); }, []);
  const append = useCallback(async <T extends OrgEventType>(type: T, payload: EventPayloads[T]) => {
    await countTap(sessionRef.current?.append(type, payload));
  }, []);
  const inspect = useCallback(() => sessionRef.current?.inspect() ?? Promise.resolve(null), []);
  const unsentFiles = useCallback(async () => {
    await getBlobStore();
    return sessionRef.current?.unsentFiles() ?? [];
  }, []);
  const client = useCallback(() => sessionRef.current?.client ?? null, []);
  const { live, pulled, settled, membershipEpoch } = status;
  const handle = useMemo(
    () => ({ state, syncStatus, append, sync, live, inspect, unsentFiles, triggerUpload, uploadAsked, pulled, settled, membershipEpoch, client }),
    [state, syncStatus, append, sync, live, inspect, unsentFiles, uploadAsked, pulled, settled, membershipEpoch, client]
  );
  // To the nearest error boundary, which says so with an id to read to support.
  if (openFailed) throw openFailed;
  return handle;
}

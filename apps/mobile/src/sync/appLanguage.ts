import { DEFAULT_TRANSFER_BUDGET_BYTES, TransferBudget } from '@langquest-next/sync';
import * as Crypto from 'expo-crypto';
import { getBlobStore, RECORDING_RESERVE_BYTES } from './blobs';
import { downloadBlob, uploadBlob } from '../server/blobTransport';
import { diagnostics, flushDiagnostics, registerDeviceProbe, timedTransfer } from '../diagnostics/diagnostics';
import { noteExpected, reportError } from '../diagnostics/report';
import { DEV_LAUNCH } from '../diagnostics/appBuild';
import { getRecordingJournal } from '../recording/recordingJournal';
import { cutWav, deleteRecorderFile } from '../audio/wavCut';
import { isRecording } from '../recording/recorderState';
import { getStore } from '../storage/store';
import { nearbyFilesFor, nearbyMakerFor } from '../nearby/nearbyPhone';
import { lastHeardAt } from '../server/sessionSafeFetch';
import { serverTransport } from './serverTransport';
import { trackSync } from './syncActivity';
import type { LanguagePlatform } from './openLanguage';
import type { RecoveryEnv } from './recoverRecordings';

/**
 * Keep this much free for recording, and cap the cache. Level 1 evicts only what the server can give
 * back; on a phone, level 2 can also free teammates' recordings marked nearby, never this person's own
 * unsent work, and the cap leaves those alone (docs/nearby-sync-plan.md 5.6).
 */
const LIMITS = { minFreeBytes: RECORDING_RESERVE_BYTES, maxTotalBytes: 2 * 1024 * 1024 * 1024 };

/** One budget per device, shared by every language's workers. */
const transferBudget = new TransferBudget(DEFAULT_TRANSFER_BUDGET_BYTES);

/** The phone's own pieces for a language session: its store, files, server and measuring. */
export async function appLanguagePlatform(): Promise<LanguagePlatform> {
  const store = await getStore();
  const files = await getBlobStore();
  return {
    store, files,
    transport: serverTransport(),
    budget: transferBudget,
    limits: LIMITS,
    isDeferred: isRecording,
    client: {
      // Hermes has no global crypto.randomUUID.
      newId: () => Crypto.randomUUID(),
      // A long catch-up shares the thread with taps and the meter.
      yieldBetweenPages: () => new Promise<void>((resolve) => setTimeout(resolve, 0)),
      diag: diagnostics,
      heardAt: lastHeardAt
    },
    aroundSync: trackSync,
    build: DEV_LAUNCH,
    newId: () => Crypto.randomUUID(),
    send: uploadBlob,
    fetch: downloadBlob,
    timedTransfer,
    registerProbe: registerDeviceProbe,
    settled: (f, blobsWanted) => { void flushDiagnostics({ ...(f.sized ? { blobCacheBytes: f.totalBytes() } : {}), blobsWanted }).catch(() => {}); },
    reportError: (where, error) => { reportError(where, error); },
    // A phone's file gives each person and organization one nearby half; on the web there is none.
    nearby: nearbyMakerFor,
    nearbyFiles: nearbyFilesFor
  };
}

/** The phone's journal, audio cutter and reporting for finishing an interrupted recording. */
export function appRecoveryEnv(): RecoveryEnv {
  return { journal: getRecordingJournal(), cut: cutWav, deleteChunk: deleteRecorderFile, reportError, noteExpected };
}

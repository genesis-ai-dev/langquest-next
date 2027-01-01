import { ensureDeviceId, SyncClient, type SyncClientOptions } from '@langquest-next/sync';
import type { LanguageState } from '@langquest-next/core';
import * as Crypto from 'expo-crypto';
import { DEV_LAUNCH } from '../diagnostics/appBuild';
import { getStore } from '../storage/store';
import { serverTransport } from './serverTransport';

/**
 * A client of a language in this phone's own store, for a language that is
 * not open. It keeps the language as the open one does (openLanguage.ts:
 * `keepOnDisk`, and the same build). One that holds the whole language in
 * memory cannot read that checkpoint: its `load` takes it for another
 * reducer's and drops it, and the phone no longer has the language until it
 * downloads it again (LAN-722). `test/storedLanguage.test.ts` holds every
 * client of the app's store to it.
 */
export async function storedLanguage(c: { orgId: string; languageId: string; actorId: string; diag?: SyncClientOptions['diag'] }): Promise<SyncClient<LanguageState>> {
  const store = await getStore();
  const newId = () => Crypto.randomUUID();
  return new SyncClient<LanguageState>({
    orgId: c.orgId, streamId: c.languageId, actorId: c.actorId, deviceId: await ensureDeviceId(store, newId), store, transport: serverTransport(), newId,
    keepOnDisk: true, build: DEV_LAUNCH, ...(c.diag ? { diag: c.diag } : {})
  });
}

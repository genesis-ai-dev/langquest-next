import { ORG_STREAM, PERSON_ORG } from '@langquest-next/core';
import type { BackupEvents } from '@langquest-next/core/backup';
import type { NearbySigned, NearbySigner } from './nearbyIntake';
import { signBatch } from './nearbySender';
import { nearbyKept } from './nearbyKept';
import { nearbyKey } from './nearbyKey';
import { inTurn } from './streamTurns';
import type { EventStore } from './types';

/**
 * A backup signs what is still unsigned before it is written (docs/backups.md), as Share nearby does
 * before a summary, so the web app can deliver it as its author's (decision 236). It works on the
 * store alone, in every language with unsent work: a backup is also written with no language open, as
 * when the app is left while it starts, and that work used to go unsigned with nothing said (2026-12-22).
 */

/** How the signing went: `no-key` and `no-certificate` are why work stays unsigned where nearby is off. */
export type BackupSigning = 'ok' | 'no-key' | 'no-certificate' | 'failed';

export interface BackupSigned {
  /** Changes signed just now. */
  events: number;
  signing: BackupSigning;
  /** The class of what was thrown, for `failed`. */
  error?: string;
}

export interface BackupSigner {
  /** Whoever is signed in; the signer also holds the certificates of the others on this phone. */
  actorId: string;
  deviceId: () => Promise<string>;
  /** This phone's signer for an organization; null with no key. */
  signerFor: (orgId: string) => Promise<NearbySigner | null>;
}

const isLanguage = (orgId: string, streamId: string) => orgId !== PERSON_ORG && streamId !== ORG_STREAM;

/** Signs the unsent work of these organizations' languages, each in its stream's turn. One that fails leaves the rest signed, and nothing throws: a backup is written either way. */
export async function signUnsent(store: EventStore, orgIds: ReadonlySet<string>, by: BackupSigner): Promise<BackupSigned> {
  const out: BackupSigned = { events: 0, signing: 'ok' };
  const say = (signing: BackupSigning) => { if (out.signing !== 'failed') out.signing = signing; };
  const failed = (e: unknown) => { out.signing = 'failed'; out.error = e instanceof Error ? e.name : 'unknown'; };
  const signers = new Map<string, NearbySigner | null>();
  try {
    const deviceId = await by.deviceId();
    for (const { orgId, streamId } of await store.unsentStreams()) {
      if (!orgIds.has(orgId) || !isLanguage(orgId, streamId)) continue;
      try {
        if (!signers.has(orgId)) signers.set(orgId, await by.signerFor(orgId));
        const signer = signers.get(orgId);
        if (!signer) { say('no-key'); continue; }
        const signed = await signStream(store, orgId, streamId, { actorId: by.actorId, deviceId }, signer);
        out.events += signed.events;
        if (signed.noCertificate > 0) say('no-certificate');
      } catch (e) {
        failed(e);
      }
    }
  } catch (e) {
    failed(e);
  }
  return out;
}

async function signStream(store: EventStore, orgId: string, streamId: string, who: { actorId: string; deviceId: string }, signer: NearbySigner): Promise<NearbySigned> {
  const key = (what: string, by?: string) => nearbyKey(orgId, streamId, what, by);
  const host = { store, orgId, streamId, ...who, key, commit: store.commit.bind(store), ...nearbyKept(store, key) };
  const signed: NearbySigned = { batches: 0, events: 0, unbound: 0, noCertificate: 0, unsafeNumber: false };
  const walked = { after: null as string | null };
  while (await inTurn(store, orgId, streamId, () => signBatch(host, signer, signed, walked)));
  return signed;
}

/** How many of the changes waiting to go up a backup holds unsigned: only their author can deliver them through the web app. */
export const unsignedWork = (pieces: readonly BackupEvents[]): number =>
  pieces.reduce((n, p) => n + (p.batch || !isLanguage(p.orgId, p.streamId) ? 0 : p.rows.filter((r) => r.status === 'pending').length), 0);
